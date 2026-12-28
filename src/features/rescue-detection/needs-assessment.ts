import type { RescuePayloadKind } from "@/lib/mission-types";
import type { PixelBox } from "./types";

/**
 * Works out what kind of help a detected person most likely needs, from what is visible around
 * them in the frame. These are transparent heuristics, not a trained model: every suggestion
 * comes with its reasons, and an operator confirms it before anything is sent.
 */

export type RescueSituation = "in_water" | "lying_down" | "stranded" | "on_dry_ground";

export interface NeedsAssessment {
  situation: RescueSituation;
  /** Short operator-facing summary, e.g. "Trapped in flood water". */
  label: string;
  payloadKind: RescuePayloadKind;
  /** 1 = critical, 2 = high, 3 = low. */
  priority: 1 | 2 | 3;
  /** People in the same group, including this one: one drop point can serve them all. */
  groupSize: number;
  /** Share of the area around the person that looks like flood water (0..1). */
  waterFraction: number;
  reasons: string[];
}

export const PAYLOAD_LABEL: Record<RescuePayloadKind, string> = {
  rescue_kit: "Rescue kit (life jacket, rope, whistle)",
  medicine: "First-aid / medical kit",
  food: "Food and drinking water",
};

export const PRIORITY_LABEL = { 1: "Critical", 2: "High", 3: "Low" } as const;

/**
 * Flood water in daylight footage is muddy brown or grey: low-to-medium saturation and fairly
 * bright, with a red/yellow cast rather than the green of vegetation.
 */
export function isFloodWaterPixel(r: number, g: number, b: number) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const value = max / 255;
  const saturation = max === 0 ? 0 : (max - min) / max;
  if (value < 0.38) return false;
  if (saturation < 0.22) return true; // grey / silty water
  // Muddy brown: red >= green > blue, not strongly saturated.
  return saturation < 0.5 && r >= g && g > b && r - b < 110;
}

/** Fraction of a ring of pixels around the box that looks like flood water. */
export function waterAroundBox(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  box: PixelBox,
) {
  const pad = Math.max(6, box.width * 0.6);
  const x0 = Math.max(0, Math.round(box.x - pad));
  const x1 = Math.min(width, Math.round(box.x + box.width + pad));
  const y0 = Math.max(0, Math.round(box.y - pad * 0.5));
  const y1 = Math.min(height, Math.round(box.y + box.height + pad));
  const step = Math.max(1, Math.round(Math.min(box.width, box.height) / 20));
  let sampled = 0;
  let water = 0;
  for (let y = y0; y < y1; y += step)
    for (let x = x0; x < x1; x += step) {
      const inside = x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
      if (inside) continue;
      const i = (y * width + x) * 4;
      sampled += 1;
      if (isFloodWaterPixel(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!)) water += 1;
    }
  return sampled ? water / sampled : 0;
}

/**
 * Fraction of the ground below and beside a person that looks like flood water. Someone on or
 * inside a vehicle has only the vehicle right next to them, so this looks past it. It starts at
 * their feet: higher up, a drone sees grey walls and sky, which look like silty water.
 * Undefined when the person is at the bottom edge and too little ground is visible.
 */
export function waterOnGround(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  box: PixelBox,
): number | undefined {
  const reach = Math.max(box.height, box.width) * 2.5;
  const feet = box.y + box.height;
  const x0 = Math.max(0, Math.round(box.x - reach));
  const x1 = Math.min(width, Math.round(box.x + box.width + reach));
  const y0 = Math.max(0, Math.round(feet));
  const y1 = Math.min(height, Math.round(feet + reach));
  if (y1 - y0 < box.height * 0.25) return undefined;
  const step = Math.max(1, Math.round(reach / 60));
  let sampled = 0;
  let water = 0;
  for (let y = y0; y < y1; y += step)
    for (let x = x0; x < x1; x += step) {
      const i = (y * width + x) * 4;
      sampled += 1;
      if (isFloodWaterPixel(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!)) water += 1;
    }
  return sampled ? water / sampled : undefined;
}

/** Other people close enough to count as one group (within ~1.5 body heights). */
export function groupMembers(box: PixelBox, others: readonly PixelBox[]) {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const reach = Math.max(box.height, box.width) * 1.5;
  return others.filter((other) => {
    const ox = other.x + other.width / 2;
    const oy = other.y + other.height / 2;
    return Math.hypot(ox - cx, oy - cy) <= reach;
  }).length;
}

export function assessNeeds(input: {
  box: PixelBox;
  /** Boxes of the other people in the same frame. */
  others: readonly PixelBox[];
  waterFraction: number;
  /** From `waterOnGround`, when enough ground is visible. */
  groundWaterFraction?: number | undefined;
  /** Seconds the person has been tracked without moving, if known. */
  stationarySec?: number;
}): NeedsAssessment {
  const { box, others, stationarySec = 0 } = input;
  const beside = input.waterFraction;
  const ground = input.groundWaterFraction ?? 0;
  const waterFraction = Math.max(beside, ground);
  const groupSize = 1 + groupMembers(box, others);
  const lying = box.width > box.height * 1.15;
  const inWater = beside >= 0.45 || ground >= 0.55;
  const reasons: string[] = [];

  if (inWater && beside < 0.45)
    reasons.push(
      `Cut off: flood water covers ${Math.round(ground * 100)}% of the ground below and around them`,
    );
  else if (inWater)
    reasons.push(`Surrounded by flood water (${Math.round(beside * 100)}% of nearby area)`);
  else if (waterFraction >= 0.2)
    reasons.push(`Flood water nearby (${Math.round(waterFraction * 100)}% of nearby area)`);
  else
    reasons.push(
      `Little or no flood water seen around them (${Math.round(waterFraction * 100)}% water)`,
    );
  if (lying) reasons.push("Body is horizontal: possibly injured or unconscious");
  if (groupSize > 1)
    reasons.push(`${groupSize} people together in one spot: one drop can reach all`);
  if (stationarySec >= 8) reasons.push(`Not moving for ${Math.round(stationarySec)} s`);

  if (inWater)
    return {
      situation: "in_water",
      label: lying ? "In flood water, possibly injured" : "Trapped in flood water",
      payloadKind: "rescue_kit",
      priority: 1,
      groupSize,
      waterFraction,
      reasons,
    };
  if (lying)
    return {
      situation: "lying_down",
      label: "Possibly injured",
      payloadKind: "medicine",
      priority: waterFraction >= 0.2 ? 1 : 2,
      groupSize,
      waterFraction,
      reasons,
    };
  if (waterFraction >= 0.2 || stationarySec >= 8)
    return {
      situation: "stranded",
      label: "Stranded, cut off by water",
      payloadKind: "food",
      priority: 2,
      groupSize,
      waterFraction,
      reasons,
    };
  return {
    situation: "on_dry_ground",
    label: "No flood water seen nearby",
    payloadKind: "food",
    priority: 3,
    groupSize,
    waterFraction,
    reasons,
  };
}
