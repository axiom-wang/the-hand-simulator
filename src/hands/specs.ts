import * as THREE from 'three';
import type { HandBuilder } from './RobotHand';
import type { Actuator, HandId, HandSpec, HumanPose } from './types';
import { buildXynovaHand, handMetrics, retargetXynova, type Model } from './xynova';
import { bellowsGeo, cylGeo, decal, mesh, rboxGeo, roundedCylGeo, sphereGeo } from './geom';
import { invLerp, smoothstep } from '../core/math';

const pinchClose = (p: HumanPose) => 1 - invLerp(0.022, 0.1, p.pinchDist);

/**
 * Pinch assist (as in teleoperation retargeting, e.g. DexPilot): when the player's thumb and
 * index tips meet, blend the robot's thumb/index actuators toward a configuration where the
 * robot's tips meet too — joint-by-joint copying alone rarely makes different hands touch.
 * Configurations found by numerical search (tools/pinch-search.mjs).
 */
const PINCH_POSE: Record<string, Record<string, number>> = {
  prima1: { TH5: 0.468, TH4: 0.291, TH3: 0.471, TH2: 0.406, TH1: 0.836, FF4: 0.604, FF3: 0.625, FF2: 0.643, FF1: 0.990 },
  flex2: { TH4: 0.140, TH3: 0.829, TH2: 0.862, TH1: 0.154, FF4: 0.579, FF3: 0.414, FF2: 0.998 },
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

function xynovaSpec(id: Model, code: string): HandSpec {
  const prima = id === 'prima1';
  return {
    id, code, name: code, nameEn: 'XYNOVA', kind: '曦诺拟人手', kindEn: 'ANTHROPOMORPHIC HAND',
    get dof() { return handMetrics(id).count; },
    get actuatorCount() { return handMetrics(id).count; },
    drive: prima ? '独立关节' : '四指末节随动', driveEn: prima ? 'INDEPENDENT JOINTS' : 'COUPLED DISTAL JOINTS',
    get gripN() { return handMetrics(id).grip; },
    get responseMs() { return handMetrics(id).ms; },
    sensing: 'current', sensingLabel: '电流估算', friction: prima ? 0.72 : 0.85,
    quote: prima ? '四指可以侧摆，三个屈曲关节可以独立转动。' : '四指的末节跟随中节一起弯曲。',
    quoteEn: prima ? 'Each finger can spread and flex independently.' : 'Each distal finger joint follows its middle joint.',
    form: 'anthro', graspCenter: [0,0,0], pressStiffness: prima ? 2200 : 1400, pressMax: prima ? 60 : 40,
    build: b => buildXynovaHand(b, id),
    retarget(pose, act) { retargetXynova(id, pose, act); pinchAssist(id, pose, act); },
  };
}

export const HAND_SPECS: Record<HandId, HandSpec> = {
  pincer, soft, prima1: xynovaSpec('prima1', 'Prima 1'), flex2: xynovaSpec('flex2', 'Flex 2'),
};
