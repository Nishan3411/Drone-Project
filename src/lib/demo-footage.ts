export interface FloodClip {
  url: string;
  /** The seconds that show people who need help; the clip loops between them. */
  start: number;
  end: number;
  /** Shown on screen wherever the clip plays. */
  credit: string;
}

/** The scout's camera in demo mode. Made with AI, so the page always says so. */
export const DEMO_CLIP: FloodClip = {
  url: "/samples/aeroguard-flood-720p.mp4",
  start: 0,
  end: 7.8,
  credit: "AI-generated demo video, not a real event",
};
export const DEMO_POSTER = "/samples/aeroguard-flood-poster.webp";

/** Real rescue footage, offered as a second video to scan. */
export const REAL_CLIP: FloodClip = {
  url: "/samples/flood-rescue.webm",
  start: 12,
  end: 43,
  credit: "Footage: Indian Air Force / Govt. of India, Chitravati river floods (GODL-India)",
};
