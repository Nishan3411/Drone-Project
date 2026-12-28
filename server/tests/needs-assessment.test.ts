import { describe, expect, it } from "vitest";
import {
  assessNeeds,
  waterAroundBox,
  waterOnGround,
} from "../../src/features/rescue-detection/needs-assessment";

const WIDTH = 400;
const HEIGHT = 300;
const WATER = [150, 135, 115] as const;
const GRASS = [40, 130, 50] as const;
const VEHICLE = [230, 170, 10] as const;
type Area = { x: number; y: number; width: number; height: number };

function scene(ground: readonly number[], vehicle?: Area) {
  const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const onVehicle =
        vehicle &&
        x >= vehicle.x &&
        x < vehicle.x + vehicle.width &&
        y >= vehicle.y &&
        y < vehicle.y + vehicle.height;
      pixels.set([...(onVehicle ? VEHICLE : ground), 255], (y * WIDTH + x) * 4);
    }
  return pixels;
}
const assess = (pixels: Uint8ClampedArray, box: Area) =>
  assessNeeds({
    box,
    others: [],
    waterFraction: waterAroundBox(pixels, WIDTH, HEIGHT, box),
    groundWaterFraction: waterOnGround(pixels, WIDTH, HEIGHT, box),
  });
const person = { x: 190, y: 100, width: 20, height: 50 };
const vehicle = { x: 150, y: 80, width: 100, height: 90 };

describe("needs assessment", () => {
  it("sees that someone inside a vehicle in a flood is trapped", () => {
    const pixels = scene(WATER, vehicle);
    // The vehicle fills everything right next to them, which used to read as dry ground.
    expect(waterAroundBox(pixels, WIDTH, HEIGHT, person)).toBeLessThan(0.2);
    const result = assess(pixels, person);
    expect(result).toMatchObject({ situation: "in_water", priority: 1, payloadKind: "rescue_kit" });
    expect(result.reasons[0]).toContain("Cut off");
  });

  it("does not raise an alarm for the same vehicle on dry land", () => {
    const result = assess(scene(GRASS, vehicle), person);
    expect(result).toMatchObject({ situation: "on_dry_ground", priority: 3 });
    expect(result.label).not.toMatch(/safe/i);
  });

  it("ignores the ground when the person is at the bottom edge of the picture", () => {
    const box = { ...person, y: HEIGHT - person.height };
    expect(waterOnGround(scene(WATER), WIDTH, HEIGHT, box)).toBeUndefined();
    expect(assess(scene(WATER), box).situation).toBe("in_water");
  });
});
