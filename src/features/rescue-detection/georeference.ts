import type { PixelBox } from "./types";

/**
 * Estimates where a person seen in the drone camera stands on the ground, from the drone's
 * position, height and heading and the camera's tilt and field of view (flat-ground model).
 * The error grows with distance, so an honest accuracy radius is returned with each estimate.
 */

export interface DronePose {
  lat: number;
  lng: number;
  /** Height above ground in metres. */
  altitude: number;
  /** Compass heading in degrees (0 = north). */
  heading: number;
}

export interface CameraModel {
  /** Degrees below the horizon at the image centre. */
  pitchDeg: number;
  horizontalFovDeg: number;
  verticalFovDeg: number;
}

/** A typical gimballed survey camera tilted for an oblique view. */
export const DEFAULT_CAMERA: CameraModel = {
  pitchDeg: 40,
  horizontalFovDeg: 70,
  verticalFovDeg: 45,
};

const M_PER_DEG_LAT = 111_320;
const rad = (deg: number) => (deg * Math.PI) / 180;

export function estimateGroundPosition(
  box: PixelBox,
  frame: { width: number; height: number },
  pose: DronePose,
  camera: CameraModel = DEFAULT_CAMERA,
) {
  // The person's feet: bottom-centre of the box.
  const u = (box.x + box.width / 2) / frame.width - 0.5;
  const v = (box.y + box.height) / frame.height - 0.5;
  // Angle below the horizon to that pixel; never flatter than 8° so far points stay finite.
  const depression = Math.max(8, camera.pitchDeg + v * camera.verticalFovDeg);
  const forward = Math.max(1, pose.altitude) / Math.tan(rad(depression));
  const slant = Math.hypot(forward, pose.altitude);
  const lateral = slant * Math.tan(rad(u * camera.horizontalFovDeg));

  // Rotate (forward, right) into (north, east) by the drone heading.
  const h = rad(pose.heading);
  const north = forward * Math.cos(h) - lateral * Math.sin(h);
  const east = forward * Math.sin(h) + lateral * Math.cos(h);

  const lat = pose.lat + north / M_PER_DEG_LAT;
  const lng = pose.lng + east / (M_PER_DEG_LAT * Math.cos(rad(pose.lat)));
  // GNSS error plus a share of the range for attitude / flat-ground error.
  const accuracyMeters = Math.round(5 + slant * 0.08);
  return { lat, lng, accuracyMeters, rangeMeters: Math.round(slant) };
}
