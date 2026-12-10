// Live webcam → HumanPose for the ghost hand (P8). Reuses the showcase's MediaPipe pipeline
// (src/input/camera.ts CameraTracker → src/input/landmarks.ts measure + filter) unchanged.
import * as T from 'three';
import { measure, palmRotation, type HandMeasurement, type LM } from '../../../input/landmarks';
import type { HumanPose } from './human';

/**
 * Convert a (filtered) HandMeasurement, e.g. `tracker.measurement` of a running CameraTracker,
 * into a ghost-hand pose. Finger joints map one to one; the thumb is rebuilt from MediaPipe's
 * opposition / in-plane angle; the palm arch follows the little finger's curl. Wrist channels
 * are left at 0: orient the ghost's holder with `liveHandQuaternion(m)` instead.
 * The ghost side to use is `m.chirality === 1 ? 'right' : 'left'` (mirror image, like a selfie).
 */
export function poseFromMeasurement(m: HandMeasurement): HumanPose {
  const p = m.pose, f = p.flex, a = p.abd;
  const pose: HumanPose = {
    th_opp: -.2 + 1.5 * T.MathUtils.clamp(p.thumbOpp, 0, 1),
    th_abd: T.MathUtils.clamp(.15 - .8 * f[0], -.6, .9),
    th_mcp: .9 * f[1], th_ip: f[2],
    arch: .4 * T.MathUtils.clamp(p.curl[4], 0, 1),
  };
  (['ix', 'md', 'rg', 'pk'] as const).forEach((k, i) => {
    pose[`${k}_mcp`] = f[(i + 1) * 3]; pose[`${k}_pip`] = f[(i + 1) * 3 + 1]; pose[`${k}_dip`] = f[(i + 1) * 3 + 2];
    pose[`${k}_abd`] = a[i + 1];
  });
  return pose;
}
/** Convenience for raw MediaPipe results (world + image landmarks, handedness label). Unfiltered. */
export function poseFromLandmarks(world: LM[], image: LM[], label: string, aspect = 4 / 3) {
  const m = measure(world, image, label, aspect);
  return { pose: poseFromMeasurement(m), measurement: m };
}
/**
 * Orientation for the ghost's holder from the live palm frame: identity = palm facing the
 * camera (+Z), fingers up (+Y), mirrored like a selfie. Matches the kit's hand frame.
 */
export function liveHandQuaternion(m: HandMeasurement, out = new T.Quaternion()) { return palmRotation(m, out); }
