export const RESCUE_OBJECT_CLASSES = [
  "person",
  "dog",
  "cat",
  "horse",
  "cow",
  "elephant",
  "bird",
] as const;

export type RescueObjectClass = (typeof RESCUE_OBJECT_CLASSES)[number];

const rescueClassSet = new Set<string>(RESCUE_OBJECT_CLASSES);

export function resolveRescueClass(modelLabel: string): RescueObjectClass | null {
  const normalized = modelLabel.trim().toLowerCase();
  return rescueClassSet.has(normalized) ? (normalized as RescueObjectClass) : null;
}

export function isAnimalClass(value: RescueObjectClass) {
  return value !== "person";
}
