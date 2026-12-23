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
  let first = true;
  return text
    .split(/(\s+)/)
    .map((word) => {
      if (!/[A-Z]/.test(word)) return word;
      // Codes and ids such as RESCUE-01, AEGIS-D02 or PX4 keep their case.
      let out = /\d/.test(word)
        ? word
        : word
            .split(/([-/&·])/)
            .map((part) => (ACRONYMS.has(part) ? part : part.toLowerCase()))
            .join("");
      if (first) {
        out = out.charAt(0).toUpperCase() + out.slice(1);
        first = false;
      }
      return out;
    })
    .join("");
}

/** Status codes for people: "IN_PROGRESS" -> "In progress", "AT_BASE" -> "At base". */
export function humanize(code: string) {
  return sentenceCase(code.replaceAll("_", " "));
}

/** "Rahul Desai" -> "RD"; falls back to "?" for an empty name. */
export function initials(name: string | undefined) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return ((parts[0]![0] ?? "") + (parts.length > 1 ? (parts.at(-1)![0] ?? "") : "")).toUpperCase();
}
