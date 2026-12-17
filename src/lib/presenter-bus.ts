/** Asks the Rescue Detection studio to run the bundled sample and confirm the best person. */
export const PRESENT_DETECT_EVENT = "aeroguard:present-detect";
/** Fired by the studio once the AI has drawn its boxes (before the operator confirms). */
export const PRESENT_DETECTED_EVENT = "aeroguard:present-detected";
/** Fired by the studio if the guided detection could not run. */
export const PRESENT_DETECT_FAILED_EVENT = "aeroguard:present-detect-failed";
