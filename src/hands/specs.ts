import * as THREE from 'three';
import type { HandBuilder } from './RobotHand';
import type { Actuator, HandId, HandSpec, HumanPose } from './types';
import { anthroStyles, buildFinger, buildThumb, FINGERS, wristFlange } from './anthro';
import { bellowsGeo, cylGeo, decal, mesh, rboxGeo, roundedCylGeo, sphereGeo } from './geom';
import { clamp01, invLerp, smoothstep } from '../core/math';

const pinchClose = (p: HumanPose) => 1 - invLerp(0.022, 0.1, p.pinchDist);

/**
 * Pinch assist (as in teleoperation retargeting, e.g. DexPilot): when the player's thumb and
 * index tips meet, blend the robot's thumb/index actuators toward a configuration where the
 * robot's tips meet too — joint-by-joint copying alone rarely makes different hands touch.
 * Configurations found by numerical search (tools/pinch-search.mjs).
 */
const PINCH_POSE: Record<string, Record<string, number>> = {
  bionic: { index: 0.61, 'thumb-rot': 0.887, 'thumb-bend': 0.315 },
  tendon: { 'thumb-opp': 0.867, 'thumb-0': 0.409, 'thumb-1': 0.54, 'thumb-2': 0.434, 'index-0': 0.372, 'index-1': 0.967, 'index-2': 0.175 },
};
function pinchAssist(id: string, pose: HumanPose, act: Actuator[]) {
  const w = 1 - smoothstep(0.018, 0.048, pose.pinchDist);
  if (w <= 0) return;
  const target = PINCH_POSE[id];
  for (const a of act) {
    const v = target[a.name];
    if (v !== undefined) a.cmd = a.cmd + (v - a.cmd) * w;
  }
}

/* ───────────────────────────── PX-1 · parallel gripper ───────────────────────────── */
const pincer: HandSpec = {
  id: 'pincer',
  code: 'PX-1',
  name: '钳',
  nameEn: 'PINCER',
  kind: '平行夹爪',
  kindEn: 'PARALLEL GRIPPER',
  dof: 1,
  actuatorCount: 1,
  drive: '伺服电机 · 丝杠',
  driveEn: 'SERVO · LEAD SCREW',
  gripN: 120,
  responseMs: 290,
  sensing: 'none',
  sensingLabel: '无',
  friction: 0.35,
  quote: '工厂里最可靠的那只手。它不知道什么是鸡蛋。',
  quoteEn: 'The most reliable hand in any factory. It has never heard of eggs.',
  form: 'claw',
  graspCenter: [0, 0, 0.098],
  pressStiffness: 5000,
  pressMax: 200,
  build(b: HandBuilder) {
    const m = b.mat;
    const base = b.base;
    // flange & body (approach axis +Z)
    base.add(mesh(roundedCylGeo(0.032, 0.026, 0.003), m.metal, { pos: [0, 0, -0.034], rot: [Math.PI / 2, 0, 0] }));
    base.add(mesh(cylGeo(0.0326, 0.004, 40), m.shellDark, { pos: [0, 0, -0.02], rot: [Math.PI / 2, 0, 0] }));
    const body = b.group(base, [0, 0, 0.008]);
    body.add(mesh(rboxGeo(0.094, 0.064, 0.052, 0.009), m.metal, {}));
    body.add(mesh(rboxGeo(0.0952, 0.05, 0.03, 0.004), m.shellDark, { pos: [0, 0, 0.006] }));
    const label = decal('PX-1', 0.04, 0.01, '#f2f0ea');
    label.position.set(-0.018, 0.0, 0.0215);
    label.rotation.set(0, 0, 0);
    // decal on the top face (+Y) and the front (+Z → faces camera in some framings)
    const top = decal('PX-1  ·  1 DOF', 0.06, 0.01, '#1b1b1b');
    top.position.set(-0.008, 0.0322, -0.008);
    top.rotation.set(-Math.PI / 2, 0, 0);
    body.add(top);
    const led = mesh(rboxGeo(0.008, 0.003, 0.004, 0.0012), m.led, { pos: [0.034, 0.0322, -0.016] });
    body.add(led);
    b.hand.onVisualUpdate.push((_dt, hand) => {
      const f = hand.chains[0]?.force ?? 0;
      (m.led as THREE.MeshStandardMaterial).emissiveIntensity = 0.8 + Math.min(2.5, f / 20);
    });
    // rail
    body.add(mesh(rboxGeo(0.1, 0.014, 0.012, 0.003), m.metalDark, { pos: [0, 0, 0.032] }));
    b.link(body, 'body', { type: 'box', center: new THREE.Vector3(0, 0, 0.0), half: new THREE.Vector3(0.047, 0.032, 0.026) }, { palm: true, sphereR: 0.012 });

    const jaws: number[] = [];
    for (const side of [1, -1]) {
      const j = b.joint(base, { name: side > 0 ? 'jaw-a' : 'jaw-b', kind: 'prismatic', pos: [side * 0.046, 0, 0.04], axis: [-side, 0, 0], min: 0, max: 0.0435, initial: 0.0 });
      jaws.push(j.index);
      const n = j.node;
      // carriage
      n.add(mesh(rboxGeo(0.018, 0.022, 0.016, 0.003), m.metalDark, { pos: [side * 0.009, 0, 0] }));
      // finger plate (inner face at x=0 of node)
      n.add(mesh(rboxGeo(0.009, 0.024, 0.07, 0.0025), m.metal, { pos: [side * 0.0045, 0, 0.042] }));
      // serrated inner face strip
      for (let k = 0; k < 6; k++) n.add(mesh(rboxGeo(0.0012, 0.02, 0.0022, 0.0004), m.metalDark, { pos: [side * 0.0003, 0, 0.034 + k * 0.0075] }));
      n.add(mesh(cylGeo(0.0024, 0.0102, 12), m.pin, { pos: [side * 0.0045, 0.0085, 0.012], rot: [0, 0, Math.PI / 2] }));
      n.add(mesh(cylGeo(0.0024, 0.0102, 12), m.pin, { pos: [side * 0.0045, -0.0085, 0.012], rot: [0, 0, Math.PI / 2] }));
      b.link(n, side > 0 ? 'jaw-a' : 'jaw-b', { type: 'box', center: new THREE.Vector3(side * 0.0045, 0, 0.045), half: new THREE.Vector3(0.0045, 0.012, 0.032) }, { tip: true, sphereR: 0.0045 });
    }
    b.chain({ name: 'jaw-a', joints: [jaws[0]], mode: 'coupled', stiffness: 2600 * 0.0435, maxForce: 120, finger: 0 });
    b.chain({ name: 'jaw-b', joints: [jaws[1]], mode: 'coupled', stiffness: 2600 * 0.0435, maxForce: 120, finger: 1 });
    b.actuator('grip', { type: 'rate', speed: 3.4 }, jaws.map((joint) => ({ joint })));
    b.hand.anchor('grasp', base, [0, 0, 0.098]);
    b.hand.anchor('cable', base, [0, 0, -0.047]);
  },
  retarget(pose, act) {
    act[0].cmd = Math.max(pinchClose(pose), pose.grip * 0.98);
  },
};

/* ───────────────────────────── SF-3 · pneumatic soft gripper ───────────────────────────── */
const SOFT_SEGS = 6;
const soft: HandSpec = {
  id: 'soft',
  code: 'SF-3',
  name: '软',
  nameEn: 'SOFT',
  kind: '气动软体手',
  kindEn: 'PNEUMATIC SOFT GRIPPER',
  dof: 1,
  actuatorCount: 1,
  drive: '气压 0–60 kPa',
  driveEn: 'PNEUMATIC 0–60 kPa',
  gripN: 3.6,
  responseMs: 480,
  sensing: 'pressure',
  sensingLabel: '气压',
  friction: 1.1,
  quote: '永远温柔，永远犹豫。',
  quoteEn: 'Always gentle. Never decisive.',
  form: 'claw',
  graspCenter: [0, 0, 0.074],
  pressStiffness: 120,
  pressMax: 4,
  build(b: HandBuilder) {
    const m = b.mat;
    const base = b.base;
    base.add(mesh(roundedCylGeo(0.03, 0.02, 0.003), m.metal, { pos: [0, 0, -0.03], rot: [Math.PI / 2, 0, 0] }));
    const puck = b.group(base, [0, 0, 0]);
    puck.add(mesh(roundedCylGeo(0.047, 0.032, 0.008, 56), m.shell, { pos: [0, 0, -0.004], rot: [Math.PI / 2, 0, 0] }));
    puck.add(mesh(cylGeo(0.0474, 0.004, 56), m.shellDark, { pos: [0, 0, -0.016], rot: [Math.PI / 2, 0, 0] }));
    puck.add(mesh(roundedCylGeo(0.036, 0.004, 0.0015, 48), m.siliconeInner, { pos: [0, 0, 0.0125], rot: [Math.PI / 2, 0, 0] }));
    // air fitting with accent collar
    const fit = b.group(puck, [0.0, 0.047, -0.006], [0, 0, 0]);
    fit.add(mesh(cylGeo(0.0055, 0.012, 16), m.metal, { pos: [0, 0.004, 0] }));
    fit.add(mesh(cylGeo(0.0062, 0.004, 16), m.accent, { pos: [0, 0.008, 0] }));
    const lab = decal('SF-3', 0.03, 0.009, '#1b1b1b', 'center');
    lab.position.set(0, -0.0475, -0.004);
    lab.rotation.set(Math.PI / 2, 0, 0);
    puck.add(lab);
    b.link(puck, 'puck', { type: 'box', center: new THREE.Vector3(0, 0, -0.004), half: new THREE.Vector3(0.034, 0.034, 0.016) }, { palm: true, sphereR: 0.014 });

    const joints: number[] = [];
    const segL = 0.0138;
    const w = 0.0195;
    for (let k = 0; k < 3; k++) {
      const phi = Math.PI / 2 + (k * 2 * Math.PI) / 3;
      const c = Math.cos(phi), s = Math.sin(phi);
      const Y = new THREE.Vector3(0, 0, 1);
      const Z = new THREE.Vector3(-c, -s, 0);
      const X = new THREE.Vector3().crossVectors(Y, Z);
      const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
      const mount = b.group(puck, [c * 0.027, s * 0.027, 0.014]);
      mount.quaternion.copy(quat);
      mount.add(mesh(rboxGeo(w * 1.15, 0.006, w * 1.05, 0.002), m.shellDark, { pos: [0, 0.002, 0] }));
      let node: THREE.Object3D = mount;
      const fj: number[] = [];
      for (let sgi = 0; sgi < SOFT_SEGS; sgi++) {
        const j = b.joint(node, { name: `soft${k}-${sgi}`, pos: [0, sgi === 0 ? 0.005 : segL, 0], axis: [1, 0, 0], min: -0.045, max: 0.3, initial: 0 });
        fj.push(j.index);
        node = j.node;
        const isTip = sgi === SOFT_SEGS - 1;
        // ribbed bellows (outer, −Z) and flat strain-limiting layer (inner, +Z)
        node.add(mesh(bellowsGeo(w, segL * 0.46, w * 0.8), m.silicone, { pos: [0, segL * 0.27, -w * 0.08] }));
        node.add(mesh(bellowsGeo(w, segL * 0.46, w * 0.8), m.silicone, { pos: [0, segL * 0.75, -w * 0.08] }));
        node.add(mesh(rboxGeo(w * 0.94, segL * 1.02, w * 0.14, w * 0.05), m.siliconeInner, { pos: [0, segL / 2, w * 0.36] }));
        if (isTip) node.add(mesh(sphereGeo(w * 0.5, 20), m.silicone, { pos: [0, segL * 1.02, 0], scale: [1, 0.8, 0.95] }));
        b.link(node, `soft${k}-${sgi}`, { type: 'capsule', a: new THREE.Vector3(0, segL * 0.15, 0.0), b: new THREE.Vector3(0, segL * (isTip ? 1.05 : 0.85), 0.0), r: w * 0.5 }, { tip: isTip });
      }
      joints.push(...fj);
      b.chain({ name: `finger${k}`, joints: fj, mode: 'sequential', adaptive: true, stiffness: 5.5, maxForce: 1.2, finger: k + 1 });
    }
    b.actuator('pressure', { type: 'lag', tau: 0.2, speed: 2.2 }, joints.map((joint) => ({ joint, offset: 0.09 })));
    b.hand.anchor('grasp', base, [0, 0, 0.074]);
    b.hand.anchor('cable', base, [0, 0, -0.04]);
  },
  retarget(pose, act) {
    act[0].cmd = Math.max(pose.grip, pinchClose(pose) * 0.9);
  },
};

/* ───────────────────────────── BX-6 · linkage bionic hand ───────────────────────────── */
const bionic: HandSpec = {
  id: 'bionic',
  code: 'BX-6',
  name: '仿',
  nameEn: 'BIONIC',
  kind: '连杆仿生手',
  kindEn: 'LINKAGE BIONIC HAND',
  dof: 6,
  actuatorCount: 6,
  drive: '微型电机 · 连杆',
  driveEn: 'MICRO MOTORS · LINKAGES',
  gripN: 10,
  responseMs: 620,
  sensing: 'current',
  sensingLabel: '电流估算',
  friction: 0.72,
  quote: '它长得像手，可每根手指只有一个念头。',
  quoteEn: 'It looks like a hand — but each finger has only one idea.',
  form: 'anthro',
  graspCenter: [0.01, 0.1, 0.05],
  pressStiffness: 2200,
  pressMax: 60,
  build(b: HandBuilder) {
    const m = b.mat;
    const base = b.base;
    wristFlange(b, base, m);
    const palm = b.group(base, [0, 0, 0]);
    palm.add(mesh(rboxGeo(0.09, 0.086, 0.032, 0.012), m.shell, { pos: [0, 0.053, -0.001] }));
    palm.add(mesh(rboxGeo(0.07, 0.06, 0.004, 0.005), m.shellDark, { pos: [-0.003, 0.052, -0.0158] }));
    palm.add(mesh(rboxGeo(0.07, 0.05, 0.004, 0.006), m.softTouch, { pos: [-0.004, 0.06, 0.0146] }));
    palm.add(mesh(rboxGeo(0.03, 0.026, 0.004, 0.007), m.softTouch, { pos: [0.026, 0.026, 0.0136] }));
    const lab = decal('BX-6', 0.03, 0.009, '#efede7');
    lab.position.set(-0.012, 0.074, -0.0196);
    lab.rotation.set(0, Math.PI, 0);
    palm.add(lab);
    const led = mesh(rboxGeo(0.006, 0.0025, 0.003, 0.001), m.led, { pos: [0.022, 0.074, -0.0192] });
    palm.add(led);
    b.link(palm, 'palm', { type: 'box', center: new THREE.Vector3(0, 0.054, 0), half: new THREE.Vector3(0.044, 0.042, 0.0155) }, { palm: true, sphereR: 0.0125 });
    const style = anthroStyles.bionic(m);
    const thumb = buildThumb(b, palm, style);
    const fingerJoints = FINGERS.map((_, i) => buildFinger(b, palm, i, style, false));
    b.chain({ name: 'thumb', joints: [thumb.opp, ...thumb.joints], weights: [0, 1, 1, 1], mode: 'coupled', stiffness: 42, maxForce: 10, finger: 0 });
    fingerJoints.forEach((f, i) => b.chain({ name: FINGERS[i].name, joints: f.joints, mode: 'coupled', stiffness: 42, maxForce: 10, finger: i + 1 }));
    const dyn = { type: 'rate', speed: 1.65 } as const;
    fingerJoints.forEach((f, i) =>
      b.actuator(FINGERS[i].name, dyn, [
        { joint: f.joints[0], offset: 0.072, ratio: 0.86 },
        { joint: f.joints[1], ratio: 0.88 },
        { joint: f.joints[2], ratio: 0.8 },
      ]),
    );
    b.actuator('thumb-rot', { type: 'rate', speed: 1.2 }, [{ joint: thumb.opp, ratio: 1 }], 0.2);
    b.actuator('thumb-bend', dyn, [
      { joint: thumb.joints[0], offset: 0.2, ratio: 0.65 },
      { joint: thumb.joints[1], offset: 0.08, ratio: 0.8 },
      { joint: thumb.joints[2], ratio: 0.85 },
    ]);
    b.hand.anchor('grasp', base, [0.01, 0.1, 0.05]);
    b.hand.anchor('cable', base, [0, -0.028, 0]);
  },
  retarget(pose, act) {
    for (let i = 0; i < 4; i++) act[i].cmd = pose.curl[i + 1];
    act[4].cmd = pose.thumbOpp;
    act[5].cmd = pose.curl[0];
    pinchAssist('bionic', pose, act);
  },
};

/* ───────────────────────────── TX-20 · tendon dexterous hand ───────────────────────────── */
const tendon: HandSpec = {
  id: 'tendon',
  code: 'TX-20',
  name: '腱',
  nameEn: 'TENDON',
  kind: '腱驱灵巧手',
  kindEn: 'TENDON-DRIVEN DEXTEROUS HAND',
  dof: 20,
  actuatorCount: 20,
  drive: '电机 · 腱绳',
  driveEn: 'MOTORS · TENDONS',
  gripN: 6,
  responseMs: 150,
  sensing: 'tactile',
  sensingLabel: '指尖触觉',
  friction: 0.85,
  quote: '最接近你的那只手，也最难伺候。',
  quoteEn: 'The closest thing to yours. And the hardest to please.',
  form: 'anthro',
  graspCenter: [0.01, 0.1, 0.05],
  pressStiffness: 1400,
  pressMax: 40,
  build(b: HandBuilder) {
    const m = b.mat;
    const base = b.base;
    wristFlange(b, base, m, true);
    const palm = b.group(base, [0, 0, 0]);
    palm.add(mesh(rboxGeo(0.088, 0.086, 0.028, 0.01), m.metalDark, { pos: [0, 0.053, -0.002] }));
    palm.add(mesh(rboxGeo(0.07, 0.05, 0.004, 0.006), m.softTouch, { pos: [-0.004, 0.06, 0.0122] }));
    palm.add(mesh(rboxGeo(0.03, 0.026, 0.004, 0.007), m.softTouch, { pos: [0.026, 0.025, 0.0112] }));
    // tendon bundle running into the wrist on the back
    for (let i = 0; i < 5; i++) {
      const x = -0.03 + i * 0.015;
      palm.add(mesh(cylGeo(0.0011, 0.09, 6), m.tendon, { pos: [x * 0.8, 0.045, -0.0168] }));
    }
    palm.add(mesh(rboxGeo(0.07, 0.018, 0.006, 0.003), m.metal, { pos: [0, 0.014, -0.0165] }));
    const lab = decal('TX-20', 0.034, 0.009, '#d9d6cf');
    lab.position.set(-0.012, 0.078, -0.0164);
    lab.rotation.set(0, Math.PI, 0);
    palm.add(lab);
    b.link(palm, 'palm', { type: 'box', center: new THREE.Vector3(0, 0.054, -0.001), half: new THREE.Vector3(0.043, 0.042, 0.0135) }, { palm: true, sphereR: 0.0115 });
    const style = anthroStyles.tendon(m);
    const thumb = buildThumb(b, palm, style);
    const fingerJoints = FINGERS.map((_, i) => buildFinger(b, palm, i, style, true));
    b.chain({ name: 'thumb', joints: [thumb.opp, ...thumb.joints], weights: [0, 1, 1, 1], mode: 'sequential', stiffness: 30, maxForce: 6, finger: 0 });
    fingerJoints.forEach((f, i) => b.chain({ name: FINGERS[i].name, joints: [f.abd!, ...f.joints], weights: [0, 1, 1, 1], mode: 'sequential', stiffness: 30, maxForce: 6, finger: i + 1 }));
    const dyn = { type: 'spring', freq: 4.2, zeta: 0.42, speed: 9 } as const;
    // thumb: opposition + 3 flex
    b.actuator('thumb-opp', dyn, [{ joint: thumb.opp }], 0.2);
    thumb.joints.forEach((j, k) => b.actuator(`thumb-${k}`, dyn, [{ joint: j }], 0.1));
    fingerJoints.forEach((f, i) => {
      b.actuator(`${FINGERS[i].name}-abd`, dyn, [{ joint: f.abd! }], 0.5);
      f.joints.forEach((j, k) => b.actuator(`${FINGERS[i].name}-${k}`, dyn, [{ joint: j }], 0.07));
    });
    b.hand.anchor('grasp', base, [0.01, 0.1, 0.05]);
    b.hand.anchor('cable', base, [0, -0.028, 0]);
  },
  retarget(pose, act) {
    // actuator order: thumb-opp, thumb0..2, then per finger: abd, j0, j1, j2
    const lim = (q: number, lo: number, hi: number) => clamp01((q - lo) / (hi - lo));
    act[0].cmd = pose.thumbOpp;
    act[1].cmd = lim(pose.flex[0], -0.25, 0.95);
    act[2].cmd = lim(pose.flex[1], -0.1, 1.0);
    act[3].cmd = lim(pose.flex[2], 0, 1.3);
    for (let f = 1; f <= 4; f++) {
      const o = 4 + (f - 1) * 4;
      act[o].cmd = lim(pose.abd[f], -0.32, 0.32);
      act[o + 1].cmd = lim(pose.flex[f * 3], -0.12, 1.55);
      act[o + 2].cmd = lim(pose.flex[f * 3 + 1], 0, 1.75);
      act[o + 3].cmd = lim(pose.flex[f * 3 + 2], 0, 1.35);
    }
    pinchAssist('tendon', pose, act);
  },
};

export const HAND_SPECS: Record<HandId, HandSpec> = { pincer, soft, bionic, tendon };
