/** Asks the Rescue Detection studio to run the bundled sample and confirm the best person. */
export const PRESENT_DETECT_EVENT = "aeroguard:present-detect";
/** Fired by the studio once the AI has drawn its boxes (before the operator confirms). */
export const PRESENT_DETECTED_EVENT = "aeroguard:present-detected";
/** Fired by the studio if the guided detection could not run. */
export const PRESENT_DETECT_FAILED_EVENT = "aeroguard:present-detect-failed";

/** Set by the landing page's "Start guided demo" button: start as soon as the console opens. */
export const PRESENT_AUTOSTART_KEY = "aegis.presenter.autostart";

/** Asks the rescue board to open a person's card (detail: the rescue target id). */
export const OPEN_RESCUE_TARGET_EVENT = "aegis:open-rescue-target";
