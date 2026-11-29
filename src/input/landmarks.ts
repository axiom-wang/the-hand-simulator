import * as THREE from 'three';
import type { HumanPose } from '../hands/types';
import { createHumanPose } from '../hands/types';
import { clamp, clamp01, invLerp, OneEuro } from '../core/math';

export interface LM {
  x: number;
  y: number;
  z: number;
}

/** Raw per-frame measurement derived from MediaPipe landmarks (robot/mirror space). */
export interface HandMeasurement {
  pose: HumanPose;
  /** palm frame in robot space (Y up, Z toward viewer, mirrored like a selfie) */
  T: THREE.Vector3;
  F: THREE.Vector3;
  N: THREE.Vector3;
  /** robot chirality matching the mirror image: +1 right, −1 left */
  chirality: 1 | -1;
  /** palm centre in mirrored, normalised image coords (0..1) */
  cx: number;
  cy: number;
  /** apparent palm size (image-height units) */
  scale: number;
}

const v = () => new THREE.Vector3();
const P: THREE.Vector3[] = Array.from({ length: 21 }, v);
const _a = v(), _b = v(), _c = v();

/** unsigned angle between a and b, signed by whether b bends toward n relative to a */
function flexAngle(a: THREE.Vector3, b: THREE.Vector3, n: THREE.Vector3) {
  const la = a.length(), lb = b.length();
  if (la < 1e-6 || lb < 1e-6) return 0;
  const cos = clamp(a.dot(b) / (la * lb), -1, 1);
  const ang = Math.acos(cos);
  _c.copy(b).addScaledVector(a, -a.dot(b) / (la * la));
  return _c.dot(n) >= 0 ? ang : -ang;
}

const ABD_NEUTRAL = [0, 0.1, 0.0, -0.08, -0.17];

const FINGER_IDX = [
  [1, 2, 3, 4],
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
];

/**
 * Convert MediaPipe world + image landmarks into a chirality-agnostic HumanPose
 * plus palm frame and screen position. `rawLabel` is MediaPipe's handedness for a
 * NON-mirrored frame (which therefore equals the mirror-image chirality).
 */
export function measure(world: LM[], image: LM[], rawLabel: string, aspect: number, out?: HandMeasurement): HandMeasurement {
  const m: HandMeasurement = out ?? { pose: createHumanPose(), T: v(), F: v(), N: v(), chirality: 1, cx: 0.5, cy: 0.5, scale: 0.2 };
  for (let i = 0; i < 21; i++) P[i].set(-world[i].x, -world[i].y, -world[i].z);
  m.chirality = rawLabel === 'Left' ? -1 : 1;
  const F = m.F.copy(P[9]).sub(P[0]).normalize();
  const T = m.T.copy(P[5]).sub(P[17]);
  T.addScaledVector(F, -T.dot(F)).normalize();
  const N = m.N.crossVectors(T, F).multiplyScalar(m.chirality).normalize();
  const pose = m.pose;
  // long fingers
  for (let f = 1; f <= 4; f++) {
    const [mcp, pip, dip, tip] = FINGER_IDX[f];
    const meta = _a.copy(P[mcp]).sub(P[0]);
    const b1 = _b.copy(P[pip]).sub(P[mcp]);
    // MCP flexion measured in the (F, N) plane so in-plane splay doesn't read as flexion
    const fl0 = Math.atan2(b1.dot(N), b1.dot(F)) - Math.atan2(meta.dot(N), meta.dot(F));
    const b2 = v().copy(P[dip]).sub(P[pip]);
    const b3 = v().copy(P[tip]).sub(P[dip]);
    const fl1 = Math.abs(flexAngle(b1, b2, N));
    const fl2 = Math.abs(flexAngle(b2, b3, N));
    pose.flex[f * 3] = fl0;
    pose.flex[f * 3 + 1] = fl1;
    pose.flex[f * 3 + 2] = fl2;
    // abduction: in-plane angle of the proximal phalanx relative to the palm axis, minus the
    // natural splay of a relaxed open hand (so a relaxed hand maps to the robot's neutral)
    const ab = Math.atan2(b1.dot(T), b1.dot(F)) - ABD_NEUTRAL[f];
    pose.abd[f] = clamp(ab * (Math.abs(fl0) < 1.0 ? 1 : 1 - (Math.abs(fl0) - 1)), -0.5, 0.5);
    pose.curl[f] = clamp01((Math.max(0, fl0) * 0.9 + fl1 + fl2 * 0.6) / 3.3);
  }
  // thumb
  {
    const meta = _a.copy(P[2]).sub(P[1]);
    const prox = _b.copy(P[3]).sub(P[2]);
    const dist = v().copy(P[4]).sub(P[3]);
    const whole = v().copy(P[4]).sub(P[1]);
    const oppAng = Math.atan2(whole.dot(N), Math.max(1e-4, whole.dot(T)));
    pose.thumbOpp = invLerp(0.1, 1.25, oppAng);
    const inPlane = Math.atan2(meta.dot(F), meta.dot(T));
    pose.flex[0] = clamp(inPlane - 0.75, -0.25, 0.95);
    pose.flex[1] = Math.abs(flexAngle(meta, prox, N));
    pose.flex[2] = Math.abs(flexAngle(prox, dist, N));
    const tipToIndexBase = P[4].distanceTo(P[5]) / Math.max(1e-4, P[0].distanceTo(P[9]));
    pose.curl[0] = clamp01(0.45 * invLerp(0.95, 0.35, tipToIndexBase) + 0.55 * clamp01((pose.flex[1] + pose.flex[2]) / 1.5));
  }
  pose.pinchDist = P[4].distanceTo(P[8]);
  pose.grip = (pose.curl[1] + pose.curl[2] + pose.curl[3] + pose.curl[4]) / 4;
  // screen position & scale (image coords mirrored)
  const ids = [0, 5, 9, 17];
  let cx = 0, cy = 0;
  for (const i of ids) {
    cx += image[i].x;
    cy += image[i].y;
  }
  m.cx = 1 - cx / 4;
  m.cy = cy / 4;
  // apparent size: max ratio (2D/3D) over palm segments is robust to foreshortening
  const segs = [
    [0, 5],
    [0, 17],
    [5, 17],
    [0, 9],
  ];
  let best = 0;
  for (const [i, j] of segs) {
    const dx = (image[i].x - image[j].x) * aspect;
    const dy = image[i].y - image[j].y;
    const l2 = Math.hypot(dx, dy);
    const l3 = Math.hypot(world[i].x - world[j].x, world[i].y - world[j].y, world[i].z - world[j].z);
    if (l3 > 1e-4) best = Math.max(best, l2 / l3);
  }
  m.scale = best * 0.085; // ≈ palm length in image-height units
  return m;
}

/** Temporal smoothing for measurements (One Euro per channel). */
export class MeasurementFilter {
  private flex = Array.from({ length: 15 }, () => new OneEuro(1.6, 0.35));
  private abd = Array.from({ length: 5 }, () => new OneEuro(1.2, 0.3));
  private curl = Array.from({ length: 5 }, () => new OneEuro(1.8, 0.6));
  private opp = new OneEuro(1.2, 0.4);
  private pinch = new OneEuro(1.4, 6);
  private grip = new OneEuro(1.8, 0.6);
  private frame = Array.from({ length: 6 }, () => new OneEuro(1.4, 0.8));
  private pos = [new OneEuro(1.6, 3.5), new OneEuro(1.6, 3.5), new OneEuro(0.9, 1.5)];
  private chiralityVotes = 0;
  chirality: 1 | -1 = -1;
  readonly out: HandMeasurement = { pose: createHumanPose(), T: v(), F: v(), N: v(), chirality: -1, cx: 0.5, cy: 0.5, scale: 0.2 };

  reset() {
    for (const f of [...this.flex, ...this.abd, ...this.curl, this.opp, this.pinch, this.grip, ...this.frame, ...this.pos]) f.reset();
  }

  apply(m: HandMeasurement, dt: number): HandMeasurement {
    const o = this.out;
    for (let i = 0; i < 15; i++) o.pose.flex[i] = this.flex[i].filter(m.pose.flex[i], dt);
    for (let i = 0; i < 5; i++) {
      o.pose.abd[i] = this.abd[i].filter(m.pose.abd[i], dt);
      o.pose.curl[i] = this.curl[i].filter(m.pose.curl[i], dt);
    }
    o.pose.thumbOpp = this.opp.filter(m.pose.thumbOpp, dt);
    o.pose.pinchDist = this.pinch.filter(m.pose.pinchDist, dt);
    o.pose.grip = this.grip.filter(m.pose.grip, dt);
    // chirality with hysteresis
    this.chiralityVotes = clamp(this.chiralityVotes + m.chirality, -8, 8);
    if (this.chiralityVotes >= 6) this.chirality = 1;
    if (this.chiralityVotes <= -6) this.chirality = -1;
    o.chirality = this.chirality;
    // palm frame (filter T and F, rebuild orthonormal frame)
    const T = o.T.set(this.frame[0].filter(m.T.x, dt), this.frame[1].filter(m.T.y, dt), this.frame[2].filter(m.T.z, dt));
    const F = o.F.set(this.frame[3].filter(m.F.x, dt), this.frame[4].filter(m.F.y, dt), this.frame[5].filter(m.F.z, dt)).normalize();
    T.addScaledVector(F, -T.dot(F)).normalize();
    o.N.crossVectors(T, F).multiplyScalar(this.chirality).normalize();
    o.cx = this.pos[0].filter(m.cx, dt);
    o.cy = this.pos[1].filter(m.cy, dt);
    o.scale = this.pos[2].filter(m.scale, dt);
    return o;
  }
}

/** Rotation of the player's palm in robot space, for a robot of given chirality (identity = palm facing viewer, fingers up). */
export function palmRotation(m: HandMeasurement, out = new THREE.Quaternion()) {
  const x = _a.copy(m.T).multiplyScalar(m.chirality);
  const mat = new THREE.Matrix4().makeBasis(x, m.F, m.N);
  return out.setFromRotationMatrix(mat);
}
