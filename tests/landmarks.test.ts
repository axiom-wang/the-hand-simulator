import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { measure, palmRotation, type LM } from '../src/input/landmarks';

/**
 * Build MediaPipe-style world landmarks for a hand seen by a (non-mirrored) webcam.
 * We author in robot/mirror space (Y up, Z toward viewer) then convert: mp = (-X, -Y, -Z).
 * A real right hand appears as a LEFT hand in mirror space (thumb toward -X when palm faces viewer).
 */
function synth(opts: { flex: number[][]; abd: number[]; rot?: THREE.Quaternion; thumbOpp?: number }) {
  const T = new THREE.Vector3(-1, 0, 0); // thumb side (left hand facing viewer)
  const F = new THREE.Vector3(0, 1, 0);
  const N = new THREE.Vector3(0, 0, 1);
  const q = opts.rot ?? new THREE.Quaternion();
  const P: THREE.Vector3[] = Array.from({ length: 21 }, () => new THREE.Vector3());
  const wrist = new THREE.Vector3(0, -0.04, 0);
  P[0].copy(wrist);
  const bases = [
    [0.03, 0.09], // index (t, f)
    [0.008, 0.095],
    [-0.013, 0.09],
    [-0.032, 0.082],
  ];
  const lens = [
    [0.04, 0.025, 0.02],
    [0.044, 0.028, 0.021],
    [0.041, 0.027, 0.02],
    [0.033, 0.02, 0.018],
  ];
  for (let f = 0; f < 4; f++) {
    const mcp = wrist.clone().addScaledVector(T, bases[f][0]).addScaledVector(F, bases[f][1]);
    const idx = 5 + f * 4;
    P[idx].copy(mcp);
    // bone direction starts along F rotated by abduction toward T, then flexes toward N
    let dir = F.clone().applyAxisAngle(N.clone().multiplyScalar(-1).cross(new THREE.Vector3()).length() ? N : N, 0);
    dir = F.clone().multiplyScalar(Math.cos(opts.abd[f + 1])).addScaledVector(T, Math.sin(opts.abd[f + 1]));
    const side = new THREE.Vector3().crossVectors(dir, N).normalize(); // flex axis
    let cur = mcp.clone();
    let angle = 0;
    for (let s = 0; s < 3; s++) {
      angle += opts.flex[f + 1][s];
      const d = dir.clone().multiplyScalar(Math.cos(angle)).addScaledVector(N, Math.sin(angle));
      cur = cur.clone().addScaledVector(d, lens[f][s]);
      P[idx + 1 + s].copy(cur);
      void side;
    }
  }
  // thumb: CMC near wrist on thumb side, pointing along T+F, opposition tilts toward N
  const opp = opts.thumbOpp ?? 0.4;
  const cmc = wrist.clone().addScaledVector(T, 0.025).addScaledVector(F, 0.02);
  P[1].copy(cmc);
  const tdir = T.clone().multiplyScalar(Math.cos(0.8)).addScaledVector(F, Math.sin(0.8)).multiplyScalar(Math.cos(opp)).addScaledVector(N, Math.sin(opp)).normalize();
  let cur = cmc.clone();
  for (let s = 0; s < 3; s++) {
    cur = cur.clone().addScaledVector(tdir, [0.04, 0.03, 0.025][s]);
    P[2 + s].copy(cur);
  }
  // rotate whole hand about the palm centre and convert to MediaPipe raw camera coords
  const c = P[9].clone().add(P[0]).multiplyScalar(0.5);
  const world: LM[] = P.map((p) => {
    const r = p.clone().sub(c).applyQuaternion(q);
    return { x: -r.x, y: -r.y, z: -r.z };
  });
  // image landmarks: simple orthographic projection around the image centre
  const image: LM[] = world.map((w) => ({ x: 0.5 + w.x * 2.5, y: 0.5 + w.y * 2.5 * (4 / 3), z: w.z }));
  return { world, image };
}

const zeros = () => [0, 0, 0, 0, 0].map(() => [0, 0, 0]);

describe('landmark measurement', () => {
  it('detects mirror chirality from MediaPipe label (raw frame)', () => {
    const { world, image } = synth({ flex: zeros(), abd: [0, 0, 0, 0, 0] });
    expect(measure(world, image, 'Left', 4 / 3).chirality).toBe(-1);
    expect(measure(world, image, 'Right', 4 / 3).chirality).toBe(1);
  });

  it('open hand facing the camera gives identity palm rotation and ~zero flex', () => {
    const { world, image } = synth({ flex: zeros(), abd: [0, 0, 0, 0, 0] });
    const m = measure(world, image, 'Left', 4 / 3);
    const q = palmRotation(m);
    expect(q.angleTo(new THREE.Quaternion())).toBeLessThan(0.1);
    for (let f = 1; f <= 4; f++) {
      expect(Math.abs(m.pose.flex[f * 3 + 1])).toBeLessThan(0.05);
      expect(m.pose.curl[f]).toBeLessThan(0.1);
    }
  });

  it('recovers finger flexion angles', () => {
    const flex = zeros();
    flex[2] = [0.6, 1.0, 0.5]; // middle finger
    flex[1] = [0.2, 0.3, 0.1];
    const { world, image } = synth({ flex, abd: [0, 0, 0, 0, 0] });
    const m = measure(world, image, 'Left', 4 / 3);
    expect(m.pose.flex[2 * 3]).toBeCloseTo(0.6, 1);
    expect(m.pose.flex[2 * 3 + 1]).toBeCloseTo(1.0, 1);
    expect(m.pose.flex[2 * 3 + 2]).toBeCloseTo(0.5, 1);
    expect(m.pose.flex[1 * 3 + 1]).toBeCloseTo(0.3, 1);
    expect(m.pose.curl[2]).toBeGreaterThan(m.pose.curl[1]);
  });

  it('recovers abduction sign (toward thumb positive)', () => {
    const { world, image } = synth({ flex: zeros(), abd: [0, 0.2, 0, -0.15, -0.25] });
    const m = measure(world, image, 'Left', 4 / 3);
    // relative spread is what matters (absolute values include the neutral-splay offset)
    // measured relative to the natural open-hand splay (index +0.1, ring −0.08)
    // (compare against the middle finger so the synthetic palm-axis tilt cancels)
    expect(m.pose.abd[1] - m.pose.abd[2]).toBeCloseTo(0.1, 1);
    expect(m.pose.abd[3] - m.pose.abd[2]).toBeCloseTo(-0.07, 1);
  });

  it('palm rotation follows a wrist tilt (fingers toward camera)', () => {
    const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.5);
    const { world, image } = synth({ flex: zeros(), abd: [0, 0, 0, 0, 0], rot: tilt });
    const m = measure(world, image, 'Left', 4 / 3);
    const q = palmRotation(m);
    expect(q.angleTo(tilt)).toBeLessThan(0.1);
  });

  it('fist gives high grip and small pinch distance relative to open hand', () => {
    const fist = [0, 1, 2, 3, 4].map(() => [1.3, 1.5, 1.0]);
    const a = synth({ flex: fist, abd: [0, 0, 0, 0, 0], thumbOpp: 1.0 });
    const b = synth({ flex: zeros(), abd: [0, 0, 0, 0, 0] });
    const mf = measure(a.world, a.image, 'Left', 4 / 3);
    const mo = measure(b.world, b.image, 'Left', 4 / 3);
    expect(mf.pose.grip).toBeGreaterThan(0.8);
    expect(mo.pose.grip).toBeLessThan(0.1);
    expect(mf.pose.thumbOpp).toBeGreaterThan(mo.pose.thumbOpp);
  });
});
