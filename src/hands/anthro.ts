import * as THREE from 'three';
import type { HandBuilder } from './RobotHand';
import type { Materials } from './types';
import { capsuleGeo, cylGeo, mesh, rboxGeo, roundedCylGeo, sphereGeo, taperBoxGeo } from './geom';

/** Human-like finger layout (metres), right hand: fingers +Y, palm faces +Z, thumb +X. */
export const FINGERS = [
  { name: 'index', base: [0.03, 0.094, 0.0], len: [0.044, 0.026, 0.021], w: 0.0192, splay: 0.07 },
  { name: 'middle', base: [0.0085, 0.098, 0.0], len: [0.048, 0.029, 0.022], w: 0.0196, splay: 0.0 },
  { name: 'ring', base: [-0.0125, 0.094, 0.0], len: [0.045, 0.028, 0.021], w: 0.0186, splay: -0.06 },
  { name: 'pinky', base: [-0.0325, 0.085, 0.0], len: [0.036, 0.022, 0.019], w: 0.0168, splay: -0.13 },
] as const;
export const THUMB = { base: [0.03, 0.026, 0.009] as const, len: [0.042, 0.033, 0.028], w: 0.0205 };

export interface AnthroStyle {
  phalanx: (b: HandBuilder, node: THREE.Object3D, len: number, w: number, seg: number, isTip: boolean, finger: number) => void;
  knuckle: (b: HandBuilder, node: THREE.Object3D, w: number, seg: number, finger: number) => void;
}

export interface FingerJoints {
  abd?: number;
  joints: number[]; // flex joints proximal→distal
  tipNode: THREE.Object3D;
}

/**
 * Build one long finger (index..pinky). Creates optional abduction joint then 3 flex joints,
 * each with a capsule link proxy.
 */
export function buildFinger(b: HandBuilder, palm: THREE.Object3D, fi: number, style: AnthroStyle, withAbd: boolean): FingerJoints {
  const f = FINGERS[fi];
  let parent: THREE.Object3D = palm;
  let abd: number | undefined;
  if (withAbd) {
    const a = b.joint(parent, { name: `${f.name}-abd`, pos: [f.base[0], f.base[1], f.base[2]], rot: [0, 0, -f.splay * 0.5], axis: [0, 0, -1], min: -0.32, max: 0.32, initial: 0 });
    abd = a.index;
    parent = a.node;
  }
  const joints: number[] = [];
  const limits: [number, number][] = [
    [-0.12, 1.55],
    [0, 1.75],
    [0, 1.35],
  ];
  let node: THREE.Object3D = parent;
  for (let s = 0; s < 3; s++) {
    const pos: [number, number, number] = s === 0 ? (withAbd ? [0, 0, 0] : [f.base[0], f.base[1], f.base[2]]) : [0, f.len[s - 1], 0];
    const rot: [number, number, number] | undefined = s === 0 && !withAbd ? [0, 0, -f.splay * 0.5] : undefined;
    const j = b.joint(node, { name: `${f.name}-${s}`, pos, rot, axis: [1, 0, 0], min: limits[s][0], max: limits[s][1], initial: 0.05 });
    joints.push(j.index);
    node = j.node;
    const isTip = s === 2;
    style.knuckle(b, node, f.w, s, fi + 1);
    style.phalanx(b, node, f.len[s], f.w, s, isTip, fi + 1);
    const r = f.w * 0.5;
    b.link(node, `${f.name}-${s}`, { type: 'capsule', a: new THREE.Vector3(0, r * 0.6, 0.0), b: new THREE.Vector3(0, f.len[s] - r * (isTip ? 0.95 : 0.4), 0.0), r }, { tip: isTip });
  }
  const tipNode = new THREE.Object3D();
  tipNode.position.set(0, f.len[2] - f.w * 0.3, f.w * 0.35);
  node.add(tipNode);
  b.hand.anchors.set(`tip${fi + 1}`, tipNode);
  return { abd, joints, tipNode };
}

export function buildThumb(b: HandBuilder, palm: THREE.Object3D, style: AnthroStyle): FingerJoints & { opp: number } {
  const T = THUMB;
  const OPP_MAX = 1.45;
  // Opposition swings the thumb about the palm's long axis: q=0 lies beside the palm,
  // q=OPP_MAX points out of the palm (+Z) toward the grasp volume.
  const opp = b.joint(palm, { name: 'thumb-opp', pos: [T.base[0], T.base[1], T.base[2]], rot: [0, OPP_MAX, 0], axis: [0, -1, 0], min: 0, max: OPP_MAX, initial: 0.4 });
  // rest frame (opposed pose): local Y along the thumb, local X = flex axis so flexing curls toward +Y (the fingertips)
  const d0 = new THREE.Vector3(-0.12, 0.42, 1).normalize();
  const xAxis = new THREE.Vector3(-1, 0, 0);
  xAxis.addScaledVector(d0, -xAxis.dot(d0)).normalize();
  const zAxis = new THREE.Vector3().crossVectors(xAxis, d0).normalize();
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, d0, zAxis));
  const limits: [number, number][] = [
    [-0.3, 1.0],
    [-0.05, 1.0],
    [0, 1.25],
  ];
  const joints: number[] = [];
  let node: THREE.Object3D = opp.node;
  for (let s = 0; s < 3; s++) {
    const j = b.joint(node, {
      name: `thumb-${s}`,
      pos: s === 0 ? [0, 0, 0] : [0, T.len[s - 1], 0],
      quat: s === 0 ? quat : undefined,
      axis: [1, 0, 0],
      min: limits[s][0],
      max: limits[s][1],
      initial: 0.1,
    });
    joints.push(j.index);
    node = j.node;
    const isTip = s === 2;
    style.knuckle(b, node, T.w, s, 0);
    style.phalanx(b, node, T.len[s], T.w * (s === 0 ? 1.12 : 1), s, isTip, 0);
    const r = T.w * 0.5 * (s === 0 ? 1.1 : 1);
    b.link(node, `thumb-${s}`, { type: 'capsule', a: new THREE.Vector3(0, s === 0 ? r * 1.2 : r * 0.6, 0), b: new THREE.Vector3(0, T.len[s] - r * (isTip ? 0.95 : 0.4), 0), r }, { tip: isTip });
  }
  const tipNode = new THREE.Object3D();
  tipNode.position.set(0, T.len[2] - T.w * 0.3, T.w * 0.35);
  node.add(tipNode);
  b.hand.anchors.set('tip0', tipNode);
  return { opp: opp.index, joints, tipNode };
}

/** Wrist flange shared by anthropomorphic hands. */
export function wristFlange(b: HandBuilder, parent: THREE.Object3D, m: Materials, dark = false) {
  const g = b.group(parent, [0, 0, 0]);
  g.add(mesh(roundedCylGeo(0.029, 0.022, 0.003), dark ? m.metalDark : m.metal, { pos: [0, -0.006, -0.001] }));
  g.add(mesh(cylGeo(0.0296, 0.0032, 36), m.shellDark, { pos: [0, 0.0055, -0.001] }));
  g.add(mesh(roundedCylGeo(0.022, 0.012, 0.002), m.metalDark, { pos: [0, -0.022, -0.001] }));
  return g;
}

export const anthroStyles = {
  bionic(m: Materials): AnthroStyle {
    return {
      knuckle(b, node, w, seg) {
        const pin = mesh(cylGeo(w * 0.36, w * 1.06, 24), m.shellDark, { rot: [0, 0, Math.PI / 2] });
        node.add(pin);
        const cap = mesh(cylGeo(w * 0.16, w * 1.12, 16), m.pin, { rot: [0, 0, Math.PI / 2] });
        node.add(cap);
        void seg;
        void b;
      },
      phalanx(b, node, len, w, seg, isTip) {
        const gap = w * 0.42;
        const L = len - gap * (isTip ? 0.5 : 1);
        const shell = mesh(taperBoxGeo(w, L, w * 0.88, w * 0.32, isTip ? 0.1 : 0.06), m.shell, { pos: [0, gap * 0.5 + L / 2, -w * 0.02] });
        node.add(shell);
        if (isTip) {
          node.add(mesh(rboxGeo(w * 0.8, L * 0.72, w * 0.16, w * 0.07), m.rubber, { pos: [0, gap * 0.5 + L * 0.5, w * 0.42] }));
          node.add(mesh(sphereGeo(w * 0.43, 20), m.shell, { pos: [0, len - w * 0.4, -w * 0.02], scale: [1.08, 0.75, 1] }));
        } else {
          // linkage rod on the back of the finger
          node.add(mesh(capsuleGeo(w * 0.07, L * 0.8, 8), m.metalDark, { pos: [w * 0.24, gap * 0.5 + L / 2, -w * 0.5] }));
          node.add(mesh(rboxGeo(w * 0.62, L * 0.5, w * 0.1, w * 0.04), m.rubber, { pos: [0, gap * 0.5 + L * 0.5, w * 0.42] }));
        }
        void b;
        void seg;
      },
    };
  },
  tendon(m: Materials): AnthroStyle {
    return {
      knuckle(b, node, w) {
        node.add(mesh(cylGeo(w * 0.3, w * 1.12, 24), m.metal, { rot: [0, 0, Math.PI / 2] }));
        node.add(mesh(cylGeo(w * 0.33, w * 0.5, 24), m.metalDark, { rot: [0, 0, Math.PI / 2] }));
        void b;
      },
      phalanx(b, node, len, w, seg, isTip) {
        const gap = w * 0.38;
        const L = len - gap * (isTip ? 0.5 : 1);
        const body = mesh(taperBoxGeo(w * 0.92, L, w * 0.8, w * 0.28, isTip ? 0.12 : 0.05), m.metalDark, { pos: [0, gap * 0.5 + L / 2, -w * 0.04] });
        node.add(body);
        // tendon on the back (extensor) & palm side (flexor)
        node.add(mesh(cylGeo(w * 0.045, L * 0.98, 6), m.tendon, { pos: [0, gap * 0.5 + L / 2, -w * 0.47] }));
        node.add(mesh(cylGeo(w * 0.045, L * 0.9, 6), m.tendon, { pos: [w * 0.28, gap * 0.5 + L / 2, w * 0.33] }));
        node.add(mesh(cylGeo(w * 0.045, L * 0.9, 6), m.tendon, { pos: [-w * 0.28, gap * 0.5 + L / 2, w * 0.33] }));
        if (isTip) {
          node.add(mesh(sphereGeo(w * 0.47, 24), m.sensor, { pos: [0, len - w * 0.55, w * 0.06], scale: [0.98, 1.3, 0.92] }));
          node.add(mesh(rboxGeo(w * 0.36, w * 0.1, w * 0.06, w * 0.02), m.accent, { pos: [0, gap * 0.5 + L * 0.25, -w * 0.43] }));
        } else {
          node.add(mesh(rboxGeo(w * 0.72, L * 0.62, w * 0.12, w * 0.05), m.sensor, { pos: [0, gap * 0.5 + L * 0.5, w * 0.38] }));
        }
        void b;
        void seg;
      },
    };
  },
};
