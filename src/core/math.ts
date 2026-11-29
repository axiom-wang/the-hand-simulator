import * as THREE from 'three';

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number) => clamp01((v - a) / (b - a));
export const smoothstep = (a: number, b: number, v: number) => {
  const t = invLerp(a, b, v);
  return t * t * (3 - 2 * t);
};
export const damp = (current: number, target: number, lambda: number, dt: number) =>
  lerp(current, target, 1 - Math.exp(-lambda * dt));
export const approach = (current: number, target: number, maxDelta: number) => {
  const d = target - current;
  if (Math.abs(d) <= maxDelta) return target;
  return current + Math.sign(d) * maxDelta;
};
export const DEG = Math.PI / 180;

/** Deterministic PRNG (mulberry32) so procedural content is stable between sessions. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One Euro filter (Casiez et al. 2012). Low jitter at rest, low lag when moving.
 */
export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  constructor(public minCutoff = 1.0, public beta = 0.0, public dCutoff = 1.0) {}
  private static alpha(cutoff: number, dt: number) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }
  reset(v?: number) {
    this.x = v ?? null;
    this.dx = 0;
  }
  get value() {
    return this.x ?? 0;
  }
  filter(v: number, dt: number): number {
    if (this.x === null || !isFinite(v)) {
      this.x = isFinite(v) ? v : this.x ?? 0;
      return this.x;
    }
    dt = Math.max(dt, 1e-4);
    const dv = (v - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (dv - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (v - this.x);
    return this.x;
  }
}

export class OneEuroVec3 {
  fx: OneEuro;
  fy: OneEuro;
  fz: OneEuro;
  constructor(minCutoff = 1, beta = 0, dCutoff = 1) {
    this.fx = new OneEuro(minCutoff, beta, dCutoff);
    this.fy = new OneEuro(minCutoff, beta, dCutoff);
    this.fz = new OneEuro(minCutoff, beta, dCutoff);
  }
  reset() {
    this.fx.reset();
    this.fy.reset();
    this.fz.reset();
  }
  filter(v: THREE.Vector3, dt: number, out = v) {
    return out.set(this.fx.filter(v.x, dt), this.fy.filter(v.y, dt), this.fz.filter(v.z, dt));
  }
}

const _q = new THREE.Quaternion();
/** Rotate `from` toward `to` by at most maxAngle radians. */
export function rotateTowards(from: THREE.Quaternion, to: THREE.Quaternion, maxAngle: number) {
  const angle = from.angleTo(to);
  if (angle < 1e-6) return from.copy(to);
  const t = Math.min(1, maxAngle / angle);
  return from.slerp(_q.copy(to), t);
}

export function quatFromBasis(x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3, out = new THREE.Quaternion()) {
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  return out.setFromRotationMatrix(m);
}

/** Signed angle (radians) from a to b around axis n (all vectors need not be normalised). */
export function signedAngle(a: THREE.Vector3, b: THREE.Vector3, n: THREE.Vector3) {
  const cross = _v1.crossVectors(a, b);
  return Math.atan2(cross.dot(n) / (n.length() || 1), a.dot(b));
}
const _v1 = new THREE.Vector3();

export function formatTime(seconds: number) {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${String(m).padStart(2, '0')}:${r.toFixed(1).padStart(4, '0')}`;
}
