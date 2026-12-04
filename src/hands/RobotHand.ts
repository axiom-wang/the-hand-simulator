import * as THREE from 'three';
import type { Actuator, ActuatorDynamics, Chain, ChainMode, ColliderSpec, HandSpec, HumanPose, Joint, Link, Materials } from './types';
import { clamp, clamp01 } from '../core/math';

const _q = new THREE.Quaternion();

export interface JointOpts {
  name: string;
  pos: [number, number, number];
  /** rest orientation of the pivot (euler XYZ radians) */
  rot?: [number, number, number];
  quat?: THREE.Quaternion;
  axis: [number, number, number];
  min: number;
  max: number;
  kind?: 'revolute' | 'prismatic';
  initial?: number;
}

/** Authoring helper handed to each HandSpec.build(). Frame: wrist at origin, fingers +Y, palm faces +Z, thumb on +X. */
export class HandBuilder {
  constructor(public hand: RobotHand, public mat: Materials) {}
  get base() {
    return this.hand.mirror;
  }
  group(parent: THREE.Object3D, pos: [number, number, number] = [0, 0, 0], rot?: [number, number, number]) {
    const g = new THREE.Group();
    g.position.set(...pos);
    if (rot) g.rotation.set(...rot);
    parent.add(g);
    return g;
  }
  joint(parent: THREE.Object3D, o: JointOpts): { index: number; node: THREE.Group } {
    const node = new THREE.Group();
    node.name = o.name;
    node.position.set(...o.pos);
    if (o.quat) node.quaternion.copy(o.quat);
    else if (o.rot) node.rotation.set(...o.rot);
    parent.add(node);
    const index = this.adoptJoint(node, o, o.initial ?? o.min);
    return { index, node };
  }
  adoptJoint(node: THREE.Object3D, o: Pick<JointOpts, "name" | "axis" | "min" | "max" | "kind">, initial = 0) {
    const j: Joint = {
      name: o.name,
      node,
      kind: o.kind ?? 'revolute',
      axis: new THREE.Vector3(...o.axis).normalize(),
      min: o.min,
      max: o.max,
      q: initial,
      baseQuat: node.quaternion.clone(),
      basePos: node.position.clone(),
    };
    this.hand.joints.push(j);
    const index = this.hand.joints.length - 1;
    this.hand.setJoint(index, j.q);
    return index;
  }
  link(node: THREE.Object3D, name: string, collider: ColliderSpec, opts: { tip?: boolean; palm?: boolean; sphereR?: number } = {}) {
    const spheres = makeSpheres(collider, opts.sphereR);
    const link: Link = {
      name,
      node,
      collider,
      chain: -1,
      depth: 0,
      spheres,
      tip: !!opts.tip,
      world: spheres.map(() => new THREE.Vector3()),
      palm: !!opts.palm,
    };
    this.hand.links.push(link);
    return this.hand.links.length - 1;
  }
  chain(o: { name: string; joints: number[]; weights?: number[]; mode: ChainMode; adaptive?: boolean; stiffness: number; maxForce: number; finger: number }) {
    const nodes = o.joints.map(i => this.hand.joints[i].node);
    const c: Chain = {
      root: nodes.find(n => nodes.every(child => isAncestor(n, child))) ?? nodes[0],
      name: o.name,
      joints: o.joints,
      weights: o.weights ?? o.joints.map(() => 1),
      links: [],
      mode: o.mode,
      adaptive: !!o.adaptive,
      stiffness: o.stiffness,
      maxForce: o.maxForce,
      force: 0,
      deficit: 0,
      sensed: 0,
      finger: o.finger,
    };
    this.hand.chains.push(c);
    return this.hand.chains.length - 1;
  }
  actuator(name: string, dyn: ActuatorDynamics, maps: { joint: number; ratio?: number; offset?: number }[], initial = 0) {
    const a: Actuator = {
      name,
      cmd: initial,
      pos: initial,
      vel: 0,
      dyn,
      maps: maps.map((m) => ({ joint: m.joint, ratio: m.ratio ?? 1, offset: m.offset ?? 0 })),
    };
    this.hand.actuators.push(a);
    return this.hand.actuators.length - 1;
  }
  add(parent: THREE.Object3D, obj: THREE.Object3D) {
    parent.add(obj);
    return obj;
  }
}

function makeSpheres(c: ColliderSpec, sphereR?: number): { c: THREE.Vector3; r: number }[] {
  const out: { c: THREE.Vector3; r: number }[] = [];
  if (c.type === 'capsule') {
    const len = c.a.distanceTo(c.b);
    const n = Math.max(2, Math.ceil(len / (c.r * 0.8)) + 1);
    for (let i = 0; i < n; i++) out.push({ c: c.a.clone().lerp(c.b, i / (n - 1)), r: c.r });
  } else {
    const h = c.half;
    const r = sphereR ?? Math.min(h.x, h.y, h.z);
    const nx = Math.max(1, Math.round((h.x * 2) / (r * 1.4)));
    const ny = Math.max(1, Math.round((h.y * 2) / (r * 1.4)));
    const nz = Math.max(1, Math.round((h.z * 2) / (r * 1.4)));
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++)
        for (let k = 0; k < nz; k++) {
          const fx = nx === 1 ? 0 : (i / (nx - 1)) * 2 - 1;
          const fy = ny === 1 ? 0 : (j / (ny - 1)) * 2 - 1;
          const fz = nz === 1 ? 0 : (k / (nz - 1)) * 2 - 1;
          out.push({ c: new THREE.Vector3(c.center.x + fx * (h.x - r), c.center.y + fy * (h.y - r), c.center.z + fz * (h.z - r)), r });
        }
  }
  return out;
}

/**
 * Runtime kinematic model of a robot hand: joints, links (with collision proxies),
 * compliant chains and actuator dynamics. Geometry is authored as a right hand and
 * mirrored through `mirror.scale.x` for left hands.
 */
export class RobotHand {
  readonly root = new THREE.Group();
  readonly mirror = new THREE.Group();
  joints: Joint[] = [];
  links: Link[] = [];
  chains: Chain[] = [];
  actuators: Actuator[] = [];
  qTarget!: Float32Array;
  chirality: 1 | -1 = 1;
  /** world-space reference points other systems may query */
  readonly anchors = new Map<string, THREE.Object3D>();
  /** visual-only animated parts (fans, LEDs…) */
  onVisualUpdate: ((dt: number, hand: RobotHand) => void)[] = [];

  constructor(public spec: HandSpec, public materials: Materials) {
    this.root.name = `hand-${spec.id}`;
    this.root.add(this.mirror);
    const b = new HandBuilder(this, materials);
    spec.build(b);
    this.qTarget = new Float32Array(this.joints.length);
    // assign links to chains: a link belongs to the first chain whose joint is an ancestor
    for (let li = 0; li < this.links.length; li++) {
      const link = this.links[li];
      for (let ci = 0; ci < this.chains.length; ci++) {
        const chain = this.chains[ci];
        let depth = -1;
        for (let d = chain.joints.length - 1; d >= 0; d--) {
          if (isAncestor(this.joints[chain.joints[d]].node, link.node)) {
            depth = d;
            break;
          }
        }
        if (depth >= 0) {
          link.chain = ci;
          link.depth = depth;
          chain.links.push(li);
          break;
        }
      }
    }
    this.computeTargets();
    for (let i = 0; i < this.joints.length; i++) this.setJoint(i, this.qTarget[i]);
    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = o.castShadow ?? true;
      }
    });
  }

  anchor(name: string, parent: THREE.Object3D, pos: [number, number, number], rot?: [number, number, number]) {
    const o = new THREE.Object3D();
    o.position.set(...pos);
    if (rot) o.rotation.set(...rot);
    parent.add(o);
    this.anchors.set(name, o);
    return o;
  }

  setChirality(c: 1 | -1) {
    this.chirality = c;
    this.mirror.scale.x = c;
    this.mirror.traverse((o) => {
      if (o.userData.decal) o.scale.x = c * Math.abs(o.scale.x || 1);
    });
  }

  setJoint(i: number, q: number) {
    const j = this.joints[i];
    j.q = q;
    if (j.kind === 'revolute') {
      _q.setFromAxisAngle(j.axis, q);
      j.node.quaternion.copy(j.baseQuat).multiply(_q);
    } else {
      j.node.position.copy(j.basePos).addScaledVector(j.axis, q);
    }
  }

  /** Map actuator positions onto joint targets. */
  computeTargets() {
    for (let i = 0; i < this.joints.length; i++) this.qTarget[i] = NaN;
    for (const a of this.actuators) {
      for (const m of a.maps) {
        const j = this.joints[m.joint];
        const t = clamp01(m.offset + m.ratio * a.pos);
        const v = j.min + (j.max - j.min) * t;
        this.qTarget[m.joint] = isNaN(this.qTarget[m.joint]) ? v : this.qTarget[m.joint] + (v - j.min);
      }
    }
    for (let i = 0; i < this.joints.length; i++) {
      const j = this.joints[i];
      if (isNaN(this.qTarget[i])) this.qTarget[i] = j.q;
      else this.qTarget[i] = clamp(this.qTarget[i], j.min, j.max);
    }
  }

  retarget(pose: HumanPose) {
    this.spec.retarget(pose, this.actuators);
    for (const a of this.actuators) a.cmd = clamp01(a.cmd);
  }

  /** Advance actuator dynamics; returns mean absolute actuator speed (for audio). */
  stepActuators(dt: number): number {
    let speed = 0;
    for (const a of this.actuators) {
      const prev = a.pos;
      const d = a.dyn;
      if (d.type === 'rate') {
        const delta = a.cmd - a.pos;
        const step = d.speed * dt;
        a.pos += Math.abs(delta) < step ? delta : Math.sign(delta) * step;
      } else if (d.type === 'lag') {
        let v = (a.cmd - a.pos) / d.tau;
        v = clamp(v, -d.speed, d.speed);
        a.pos += v * dt;
      } else {
        const w = 2 * Math.PI * d.freq;
        const acc = w * w * (a.cmd - a.pos) - 2 * d.zeta * w * a.vel;
        a.vel += acc * dt;
        a.vel = clamp(a.vel, -d.speed, d.speed);
        a.pos += a.vel * dt;
      }
      a.pos = clamp(a.pos, -0.05, 1.05);
      a.vel = (a.pos - prev) / dt;
      speed += Math.abs(a.vel);
    }
    this.computeTargets();
    return this.actuators.length ? speed / this.actuators.length : 0;
  }

  /** Normalised closure 0..1 of the whole hand (for HUD/audio). */
  closure(): number {
    let s = 0;
    let n = 0;
    for (const c of this.chains) {
      for (let k = 0; k < c.joints.length; k++) {
        const w = c.weights[k];
        if (!w) continue;
        const j = this.joints[c.joints[k]];
        s += w * ((j.q - j.min) / (j.max - j.min || 1));
        n += w;
      }
    }
    return n ? s / n : 0;
  }

  totalForce() {
    let f = 0;
    for (const c of this.chains) f += c.force;
    return f;
  }

  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.material && (m.material as THREE.Material).userData?.disposable) (m.material as THREE.Material).dispose();
    });
  }
}

function isAncestor(a: THREE.Object3D, b: THREE.Object3D) {
  let n: THREE.Object3D | null = b;
  while (n) {
    if (n === a) return true;
    n = n.parent;
  }
  return false;
}
