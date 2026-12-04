import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { HandBuilder } from './RobotHand';
import type { Actuator, HumanPose } from './types';
import { clamp01 } from '../core/math';

export type Model = 'prima1' | 'flex2';
type JointDef = {
  name: string; child: string; type: string; gltfAxis: [number, number, number];
  limit: { lower: number; upper: number; effort: number; velocity: number };
  mimic?: { joint: string; multiplier: number; offset: number };
};
interface Config {
  joints: JointDef[];
  tips: Record<string, string>;
  presets: { curl: Record<string, number> };
}
const prefixes = ['TH', 'FF', 'MF', 'RF', 'LF'];
const names = ['thumb', 'index', 'middle', 'ring', 'pinky'];
export function classifyJoints<J extends Pick<JointDef, 'name' | 'type' | 'mimic'>>(config: { joints: J[]; presets: Config['presets'] }) {
  const movable = config.joints.filter(j => j.type === 'revolute');
  const active = movable.filter(j => !j.mimic);
  const fingers = prefixes.map(prefix => {
    const joints = movable.filter(j => j.name.startsWith(prefix) && j.name !== 'LF5');
    const flex = joints.filter(j => config.presets.curl[j.name]);
    const side = joints.filter(j => !j.mimic && !flex.includes(j));
    return { joints, flex, side, abd: side[0], mimic: joints.filter(j => j.mimic) };
  });
  return { fingers, active, locked: active.filter(j => j.name.startsWith('WR')), arch: active.find(j => j.name === 'LF5') };
}
const span = (j: JointDef) => j.limit.upper - j.limit.lower;
const position = (n: THREE.Object3D) => n.getWorldPosition(new THREE.Vector3());
function node(root: THREE.Object3D, name: string) {
  const n = root.getObjectByName(name);
  if (!n) throw new Error('Missing Xynova link: ' + name);
  return n;
}
function prepare(scene: THREE.Group, config: Config, model: Model) {
  const roles = classifyJoints(config);
  const palmName = model === 'prima1' ? 'base_link' : 'WR2_Link';
  const palm = node(scene, palmName);
  const wrist = position(palm);
  const tip = (prefix: string) => position(node(scene, config.tips[prefix]));
  const y = tip('MF').sub(wrist).normalize();
  const x = position(node(scene, 'FF4_Link')).sub(position(node(scene, 'LF4_Link')));
  x.addScaledVector(y, -x.dot(y)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  // Determine the palm-facing side from actual forward flexion, including reflected frames.
  const middle = roles.fingers[2].flex[0];
  const pivot = node(scene, middle.child);
  const before = tip('MF');
  const rest = pivot.quaternion.clone();
  pivot.rotateOnAxis(new THREE.Vector3(...middle.gltfAxis), 0.1);
  if (tip('MF').sub(before).dot(z) < 0) z.negate();
  pivot.quaternion.copy(rest);
  const aligned = new THREE.Group();
  aligned.matrix.copy(new THREE.Matrix4().makeBasis(x, y, z).setPosition(wrist).invert());
  aligned.matrix.decompose(aligned.position, aligned.quaternion, aligned.scale);
  // Keep wrist joint frames for registration, omit all visuals outside the hand subtree.
  scene.traverse(o => { if (o instanceof THREE.Mesh) o.visible = false; });
  palm.traverse(o => { if (o instanceof THREE.Mesh) { o.visible = true; o.castShadow = true; } });
  aligned.add(scene);
  aligned.updateMatrixWorld(true);
  const openTip = tip('MF');
  const forces = roles.fingers.map((f,i) => f.flex[0].limit.effort /
    tip(prefixes[i]).distanceTo(position(node(scene, f.flex[0].child))));
  const abdSign = roles.fingers.map((f,i) => {
    const n = node(scene, f.abd.child), q = n.quaternion.clone(), start = tip(prefixes[i]);
    n.rotateOnAxis(new THREE.Vector3(...f.abd.gltfAxis), 0.05);
    const sign = Math.sign(tip(prefixes[i]).x - start.x) || 1;
    n.quaternion.copy(q);
    return sign;
  });
  const response = Math.max(...roles.active.filter(j => !roles.locked.includes(j)).map(j => span(j) / j.limit.velocity));
  const actuatorIndex = new Map(roles.active.map((j, i) => [j, i]));
  return { aligned, config, roles, palmName, forces, abdSign, response, openTip, actuatorIndex };
}
const assets = new Map<Model, ReturnType<typeof prepare>>();
function asset(model: Model) {
  const result = assets.get(model);
  if (!result) throw new Error('Hand assets have not loaded: ' + model);
  return result;
}
let loading: Promise<void> | undefined;
export function loadXynovaHands() {
  return loading ??= Promise.all((['prima1','flex2'] as const).map(async model => {
    const path = './xynova/' + model + '/' + model + '-right';
    const [gltf, config] = await Promise.all([new GLTFLoader().loadAsync(path + '.glb'), fetch(path + '.json').then(r => {
      if (!r.ok) throw new Error('Could not load ' + r.url);
      return r.json() as Promise<Config>;
    })]);
    assets.set(model, prepare(gltf.scene, config, model));
  })).then(() => {}).catch(err => { loading = undefined; throw err; });
}
export function handMetrics(model: Model) {
  const a = asset(model);
  return { count: a.roles.active.length, grip: Math.round(a.forces[1] * 10) / 10, ms: Math.round(a.response * 1000) };
}

function visualBox(link: THREE.Object3D, tip?: THREE.Object3D) {
  const box = new THREE.Box3();
  const inv = link.matrixWorld.clone().invert();
  const maxDistance = tip ? 1.5 * position(link).distanceTo(position(tip)) : Infinity;
  const point = new THREE.Vector3();
  for (const child of link.children.filter(c => c.name.startsWith('visual__'))) child.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    const geometry = o.geometry;
    const local = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    const vertices = geometry.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i).applyMatrix4(local);
      // Ignore detached geometry beyond a distal phalanx (Flex 2 thumb mesh).
      if (point.lengthSq() <= maxDistance * maxDistance) box.expandByPoint(point);
    }
  });
  return box;
}

export function buildXynovaHand(b: HandBuilder, model: Model) {
  const { aligned, config, roles, forces, palmName } = asset(model);
  const root = aligned.clone(true);
  b.base.add(root);
  root.updateWorldMatrix(true, true);
  const palm = node(root, palmName);
  const palmBox = visualBox(palm);
  b.link(palm, 'palm', { type: 'box', center: palmBox.getCenter(new THREE.Vector3()), half: palmBox.getSize(new THREE.Vector3()).multiplyScalar(0.5) }, { palm: true });
  const ids = new Map<JointDef, number>();
  for (const j of config.joints.filter(j => j.type === 'revolute')) {
    const locked = roles.locked.includes(j);
    ids.set(j, b.adoptJoint(node(root, j.child), { name: j.name, axis: j.gltfAxis, min: locked ? 0 : j.limit.lower, max: locked ? 0 : j.limit.upper }));
  }
  roles.fingers.forEach((f,i) => {
    const name = names[i];
    const tip = node(root, config.tips[prefixes[i]]);
    b.hand.anchors.set('tip' + i, tip);
    const fingers = [...f.flex, ...f.mimic];
    const ordered = [...f.side, ...fingers];
    if (i === 4 && roles.arch) ordered.unshift(roles.arch);
    b.chain({ name, joints: ordered.map(j => ids.get(j)!), weights: ordered.map(j => +fingers.includes(j)),
      mode: 'coupled', finger: i, stiffness: 4 * forces[i], maxForce: forces[i] });
    for (const j of ordered) {
      const isTip = j.child === prefixes[i] + '1_Link';
      const n = node(root, j.child), box = visualBox(n, isTip ? tip : undefined);
      if (box.isEmpty()) continue;
      const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
      const axis = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
      const radius = Math.min(size.getComponent((axis+1)%3), size.getComponent((axis+2)%3)) / 2;
      const offset = new THREE.Vector3().setComponent(axis, size.getComponent(axis)/2 - radius);
      let a = center.clone().sub(offset), end = center.clone().add(offset);
      const distal = n.worldToLocal(position(tip));
      if (a.distanceToSquared(distal) < end.distanceToSquared(distal)) [a, end] = [end, a];
      const k = fingers.indexOf(j);
      b.link(n, k >= 0 ? name + '-' + k : name + '-' + j.name, {
        type: 'capsule', a, b: end, r: radius,
      }, { tip: isTip });
    }
  });
  for (const j of roles.active) {
    const followers = config.joints.filter(other => other.mimic?.joint === j.name);
    const speed = Math.min(...[j,...followers].map(def => def.limit.velocity/span(def)));
    b.actuator(j.name, { type: 'rate', speed }, [{ joint: ids.get(j)! }, ...followers.map(def => ({ joint: ids.get(def)!, ratio: span(j)/span(def), offset: 0 }))], -j.limit.lower/span(j));
  }
  // Measure a half grasp with neutral lateral joints and half opposition.
  for (const f of roles.fingers) {
    for (const j of [...f.flex, ...f.mimic]) b.hand.setJoint(ids.get(j)!, j.limit.upper/2);
  }
  const opp = roles.fingers[0].abd;
  b.hand.setJoint(ids.get(opp)!, opp.limit.upper/2);
  const center = position(b.hand.anchors.get('tip0')!).lerp(position(b.hand.anchors.get('tip1')!), 0.5);
  b.base.worldToLocal(center).toArray(b.hand.spec.graspCenter);
  b.hand.anchor('grasp', b.base, b.hand.spec.graspCenter);
  b.hand.anchor('cable', b.base, [0,0,0]);
}
export function retargetXynova(model: Model, pose: HumanPose, actuators: Actuator[]) {
  const { roles, abdSign, actuatorIndex } = asset(model);
  function angle(j: JointDef, q: number) {
    actuators[actuatorIndex.get(j)!].cmd = clamp01((q - j.limit.lower) / span(j));
  }
  roles.fingers.forEach((f,i) => {
    f.flex.forEach((j,k) => angle(j, pose.flex[i*3+k]));
    if (i === 0) {
      angle(f.abd, pose.thumbOpp * f.abd.limit.upper);
      if (f.side[1]) angle(f.side[1], pose.abd[0]);
    } else angle(f.abd, pose.abd[i] * abdSign[i]);
  });
  if (roles.arch) angle(roles.arch, pose.curl[4] * roles.arch.limit.upper);
}


export function fingerReach(model: Model, graspCenter: [number, number, number]) {
  return asset(model).openTip.distanceTo(new THREE.Vector3(...graspCenter));
}
