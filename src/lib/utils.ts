import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const ACRONYMS = new Set([
  "AI",
  "GPS",
  "ID",
  "RTH",
  "C2",
  "ETA",
  "UTC",
  "GNSS",
  "YOLO",
  "CPU",
  "SIH",
  "RTK",
  "API",
  "PX4",
  "OSM",
]);

/**
 * "FLIGHT PATH REPLAY" -> "Flight path replay", keeping acronyms ("AI DETECTION" -> "AI detection").
 * Text that is not fully upper case is returned unchanged.
 */
export function sentenceCase(text: string) {
  if (text !== text.toUpperCase() || !/[A-Z]/.test(text)) return text;
  return text
    .split(/(\s+|[-·/&])/)
    .map((word, i) => {
      if (ACRONYMS.has(word) || /\d/.test(word)) return word;
      const lower = word.toLowerCase();
      return i === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
    })
    .join("");
}
