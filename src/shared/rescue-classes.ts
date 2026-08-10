export const RESCUE_OBJECT_CLASSES = [
  "person",
  "dog",
  "cat",
  "horse",
  "cow",
  "sheep",
  "elephant",
  "bird",
  "bear",
  "zebra",
  "giraffe",
] as const;

export const COCO_RESCUE_CLASS_IDS = {
  person: 0,
  bird: 14,
  cat: 15,
  dog: 16,
  horse: 17,
  sheep: 18,
  cow: 19,
  elephant: 20,
  bear: 21,
  zebra: 22,
  giraffe: 23,
} as const;

export type RescueObjectClass = (typeof RESCUE_OBJECT_CLASSES)[number];

const rescueClassSet = new Set<string>(RESCUE_OBJECT_CLASSES);

export function resolveRescueClass(modelLabel: string): RescueObjectClass | null {
  const normalized = modelLabel.trim().toLowerCase();
  return rescueClassSet.has(normalized) ? (normalized as RescueObjectClass) : null;
}

export function isAnimalClass(value: RescueObjectClass) {
  return value !== "person";
}
