import * as THREE from 'three';
import { Task, type HudModel, type TaskEnv, type TaskMeta, type TaskResult } from './Task';
import { RAP, Prop } from '../physics/world';
import type { CameraShot } from '../render/stage';
import { defaultWorkspace, type Workspace } from '../input/controller';
import type { Chain, HandId, Link } from '../hands/types';
import type { RobotHand } from '../hands/RobotHand';
import { GROUP_PROP, latheGeometry, mats } from './kit';
import { audio } from '../audio/audio';
import { clamp, formatTime, smoothstep } from '../core/math';

/* ───────────────────────────── the pen ───────────────────────────── */
const PEN_L = 0.14; // m
const PEN_R = 0.0045; // 9 mm barrel
const PEN_D = PEN_R * 2;
const PEN_MASS = 0.012; // kg
/** the metal tip pulls the centre of mass a few mm toward the writing end (−Y) */
const COM_SHIFT = -0.004;
const MAT_TOP = 0.0028; // desk mat thickness
/** collision groups: a freshly released pen ignores the hand for a moment (it starts inside it) */
const GROUP_PEN_GHOST = (0x0001 << 16) | 0x0005;

/**
 * Tunables of the 1-DoF thumbaround model (exposed on the task as `cfg` for play-tests).
 * The pen turns about the thumb tip in a plane roughly parallel to the palm: θ, ω.
 */
const CFG = {
  /** closure travel of the middle finger during which it pushes the pen */
  stroke: 0.13,
  /** angle the pen turns while still being pushed (rad) */
  pushAngle: 0.3,
  /** lever arm of the fingertip contact about the thumb pivot (m): ω0 = v_tip / lever */
  lever: 0.018,
  /** share of a finger's rated force that acts tangentially on the pen during the push */
  forceShare: 0.4,
  /** pivot friction (rad/s² per unit μ) from the pen's weight on the thumb */
  fric0: 20,
  /** centripetal friction: the faster it turns, the harder it presses on the thumb (1/rad per unit μ) */
  fric2: 0.105,
  /** air / rolling drag (1/s) */
  drag: 0.5,
  /** fastest arrival the fingers can absorb (rad/s) */
  catchMax: 14,
  /** a pen that stalls within this angle of a full turn falls into the fingers anyway */
  catchSlack: 0.5,
  /** middle / index finger may be at most this much more curled than at the flick to catch */
  openTol: 0.14,
  /** pivot (thumb tip) acceleration that knocks a spinning pen off (m/s²) */
  jerk: 28,
  /** maximum tilt of the spin plane from horizontal (rad) */
  tilt: 0.75,
  /** seconds on the table before the next pen */
  respawn: 1.1,
};

type Phase = 'empty' | 'seated' | 'push' | 'spin' | 'sag' | 'free';
type Fail = 'finger' | 'over' | 'under' | 'jerk' | 'tilt' | 'table' | 'open' | 'squirt' | 'soft' | 'drop';

interface Seat {
  valid: boolean;
  /** pivot (world) */
  P: THREE.Vector3;
  /** rest direction of the pen axis (pivot → long end) */
  a0: THREE.Vector3;
  /** spin axis, signed so that +θ is the direction the flick pushes */
  n: THREE.Vector3;
  /** pivot → pen centre along the axis */
  dc: number;
  /** pivot → rest contact distance */
  reach: number;
  why: 'open' | 'fist' | 'gap' | 'shut' | null;
}
const newSeat = (): Seat => ({ valid: false, P: new THREE.Vector3(), a0: new THREE.Vector3(0, 1, 0), n: new THREE.Vector3(0, 0, 1), dc: 0, reach: 0, why: null });

/** mouse grip that forms each hand's seat (PX-1: jaws ≈ 15 mm apart, its retarget adds a pinch term) */
const READY_GRIP: Record<HandId, number> = { pincer: 0.79, soft: 0, bionic: 0.28, tendon: 0.28 };

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _u = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const G = new THREE.Vector3(0, -9.81, 0);

function penProfileTip(): [number, number][] {
  // steel writing cone, ball point at y = −0.07
  return [
    [0.0, -0.07],
    [0.00035, -0.06995],
    [0.0006, -0.0697],
    [0.00085, -0.0692],
    [0.0012, -0.0688],
    [0.0024, -0.0652],
    [0.0033, -0.0612],
    [0.0037, -0.0596],
    [0.0039, -0.0588],
    [0.0043, -0.0582],
    [0.00452, -0.0574],
    [0.00452, -0.0548],
    [0.0, -0.0548],
  ];
}
function penProfileBarrel(): [number, number][] {
  return [
    [0.0, -0.0552],
    [0.0044, -0.0552],
    [0.0045, -0.0546],
    [0.0045, 0.0598],
    [0.00445, 0.0612],
    [0.0042, 0.0624],
    [0.0037, 0.0634],
    [0.0029, 0.0641],
    [0.0, 0.0643],
  ];
}
function penProfileButton(): [number, number][] {
  return [
    [0.0, 0.0636],
    [0.0024, 0.0636],
    [0.0025, 0.0642],
    [0.0025, 0.0682],
    [0.0023, 0.0693],
    [0.0018, 0.0699],
    [0.0, 0.07],
  ];
}

/* ───────────────────────────── task ───────────────────────────── */

export class PenTask extends Task {
  readonly meta: TaskMeta = {
    id: 'pen',
    index: '03',
    title: '转笔',
    titleEn: 'PEN SPIN',
    verb: '让笔绕拇指转一圈',
    goal: '用中指把笔弹出去，让它绕拇指转一圈，再接住',
    human: '很多人在课堂上无师自通',
    robot: '2023 年，研究者借助大语言模型自动设计奖励函数，才在仿真中教会机械手转笔',
  };
  /** live-tunable model constants (play-tests poke these) */
  cfg = CFG;

  private penMesh!: THREE.Group;
  private ghosts: THREE.Mesh[] = [];
  private ghostMat!: THREE.MeshBasicMaterial;
  private free: Prop | null = null;
  private freeAt = 0;
  private phase: Phase = 'empty';
  private seat = newSeat();
  private time = 0;
  private spawnAnim = 1;
  // spin state
  private theta = 0;
  private omega = 0;
  private omega0 = 0;
  private spinA0 = new THREE.Vector3(); // root-local
  private spinN = new THREE.Vector3(); // root-local
  private spinDc = 0;
  private catchBlend = 1;
  // flick detection
  private flickChain = -1;
  private cMid = 0;
  private cMidBase = 0;
  private cIdxBase = 0;
  private cPrev = 0;
  private cRate = 0;
  private cPeakRate = 0;
  private cMax = 0;
  private pushStart = 0;
  private pushDc = 0;
  private pushT = 0;
  private vTip = 0;
  private vPeak = 0;
  private tipPrev = new THREE.Vector3();
  private tipPrevOk = false;
  /** flick detector armed once the fingers have been still for a moment */
  private armed = false;
  private stillFor = 0;
  private gapPrev = 0;
  // pivot kinematics (the thumb tip carries the pen; its acceleration is what shakes it loose)
  private pivPrev = new THREE.Vector3();
  private pivVel = new THREE.Vector3();
  private pivAcc = new THREE.Vector3();
  private pivOk = 0;
  pivAccMax = 0;
  private gapRate = 0;
  // sag (a slow, sad slide off the fingers)
  private sagT = 0;
  private sagAxis = new THREE.Vector3();
  private sagRate = 0;
  private sagPivot = new THREE.Vector3();
  private sagStart = new THREE.Matrix4();
  // score
  private attempts = 0;
  private combo = 0;
  private best = 0;
  private firstAt = -1;
  private lastCatchAt = -1;
  private lastDeg: number | null = null;
  private lastFail: Fail | null = null;
  private lastFailAt = -10;
  private maxRps = 0;
  private finishAt = -1;
  private no3At = -10;
  private rand = Math.random;

  workspace(hand: HandId): Workspace {
    const ws = defaultWorkspace();
    // the trick needs little travel; keep hand + pen inside a close shot
    ws.bounds.set(new THREE.Vector3(-0.1, 0.07, -0.06), new THREE.Vector3(0.06, 0.18, 0.07));
    ws.depth = 0.02;
    const claw = hand === 'pincer' || hand === 'soft';
    // anthro: palm down, fingers toward the viewer → the spin plane is nearly level.
    // claws: approach axis toward the viewer (jaws / silicone fingers horizontal).
    ws.neutral.setFromEuler(claw ? new THREE.Euler(0.12, 0, 0) : new THREE.Euler(1.72, 0, 0));
    ws.maxTilt = 0.9;
    return ws;
  }

  shot(): CameraShot {
    return { target: new THREE.Vector3(-0.045, 0.125, -0.03), distance: 0.6, yaw: -0.12, pitch: 0.8, fov: 30 };
  }

  setup(env: TaskEnv) {
    this.env = env;
    const { pw, group } = env;
    // desk mat: warm felt, 2.8 mm, soft radius
    const matW = 0.44, matD = 0.28;
    const shape = new THREE.Shape();
    const r = 0.012;
    shape.moveTo(-matW / 2 + r, -matD / 2);
    shape.lineTo(matW / 2 - r, -matD / 2);
    shape.quadraticCurveTo(matW / 2, -matD / 2, matW / 2, -matD / 2 + r);
    shape.lineTo(matW / 2, matD / 2 - r);
    shape.quadraticCurveTo(matW / 2, matD / 2, matW / 2 - r, matD / 2);
    shape.lineTo(-matW / 2 + r, matD / 2);
    shape.quadraticCurveTo(-matW / 2, matD / 2, -matW / 2, matD / 2 - r);
    shape.lineTo(-matW / 2, -matD / 2 + r);
    shape.quadraticCurveTo(-matW / 2, -matD / 2, -matW / 2 + r, -matD / 2);
    const matGeo = new THREE.ExtrudeGeometry(shape, { depth: MAT_TOP - 0.0008, bevelEnabled: true, bevelThickness: 0.0004, bevelSize: 0.0006, bevelSegments: 2, curveSegments: 10 });
    matGeo.rotateX(-Math.PI / 2);
    matGeo.translate(0, 0.0004, 0);
    const matMesh = new THREE.Mesh(matGeo, new THREE.MeshStandardMaterial({ color: '#BDB6AA', roughness: 0.97, metalness: 0 }));
    matMesh.receiveShadow = true;
    const matHolder = new THREE.Group();
    matHolder.add(matMesh);
    // a hairline stitch inset from the edge
    const stitch = new THREE.Mesh(
      new THREE.ShapeGeometry(this.roundedRing(matW - 0.016, matD - 0.016, 0.008, 0.0006)),
      new THREE.MeshBasicMaterial({ color: '#A39C90', transparent: true, opacity: 0.7, depthWrite: false }),
    );
    stitch.rotation.x = -Math.PI / 2;
    stitch.position.y = MAT_TOP + 0.0002;
    matHolder.add(stitch);
    const matPos = new THREE.Vector3(-0.03, 0, 0.04);
    const deskMat = new Prop(pw, {
      name: 'mat',
      mesh: matHolder,
      collider: RAP.ColliderDesc.cuboid(matW / 2, MAT_TOP / 2, matD / 2).setTranslation(0, MAT_TOP / 2, 0),
      shape: null,
      position: matPos,
      mass: 1,
      fixed: true,
      graspable: false,
      material: 'wood',
      friction: 0.75,
      restitution: 0.2,
    });
    void deskMat;
    group.add(matHolder);

    // pen
    this.penMesh = this.buildPen();
    group.add(this.penMesh);
    this.penMesh.visible = false;
    // motion-blur ghosts (a camera-shutter smear, only visible when it really whips around)
    this.ghostMat = new THREE.MeshBasicMaterial({ color: '#2B2C2E', transparent: true, opacity: 0, depthWrite: false });
    const gGeo = new THREE.CylinderGeometry(PEN_R, PEN_R, PEN_L - 0.004, 16, 1);
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Mesh(gGeo, this.ghostMat.clone());
      g.visible = false;
      g.renderOrder = 2;
      group.add(g);
      this.ghosts.push(g);
    }
    this.phase = 'empty';
    this.setReadyGrip();
  }

  private roundedRing(w: number, d: number, r: number, t: number) {
    const outer = new THREE.Shape();
    const rr = (s: THREE.Path, W: number, D: number, R: number) => {
      s.moveTo(-W / 2 + R, -D / 2);
      s.lineTo(W / 2 - R, -D / 2);
      s.quadraticCurveTo(W / 2, -D / 2, W / 2, -D / 2 + R);
      s.lineTo(W / 2, D / 2 - R);
      s.quadraticCurveTo(W / 2, D / 2, W / 2 - R, D / 2);
      s.lineTo(-W / 2 + R, D / 2);
      s.quadraticCurveTo(-W / 2, D / 2, -W / 2, D / 2 - R);
      s.lineTo(-W / 2, -D / 2 + R);
      s.quadraticCurveTo(-W / 2, -D / 2, -W / 2 + R, -D / 2);
    };
    rr(outer, w, d, r);
    const hole = new THREE.Path();
    rr(hole, w - t * 2, d - t * 2, r - t);
    outer.holes.push(hole);
    return outer;
  }

  private buildPen() {
    const g = new THREE.Group();
    const barrelMat = new THREE.MeshPhysicalMaterial({ color: '#2A2B2E', roughness: 0.62, metalness: 0, clearcoat: 0.18, clearcoatRoughness: 0.55 });
    const steel = mats.steel();
    const accent = new THREE.MeshStandardMaterial({ color: '#FF4F1A', roughness: 0.5, metalness: 0 });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    add(latheGeometry(penProfileTip(), 40), steel);
    add(latheGeometry(penProfileBarrel(), 48), barrelMat);
    add(latheGeometry(penProfileButton(), 32), steel);
    // the single accent: a 1.6 mm ring near the cap end
    const ring = add(new THREE.CylinderGeometry(PEN_R + 0.00012, PEN_R + 0.00012, 0.0016, 48, 1), accent);
    ring.position.y = 0.0455;
    // slim steel clip on the cap end
    const clip = new THREE.Group();
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.0032, 0.042, 0.0008), steel);
    strip.position.set(0, 0.034, PEN_R + 0.0011);
    strip.castShadow = true;
    clip.add(strip);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.0032, 0.004, 0.0016), steel);
    foot.position.set(0, 0.0545, PEN_R + 0.0005);
    clip.add(foot);
    const nib = new THREE.Mesh(new THREE.SphereGeometry(0.0013, 12, 8), steel);
    nib.scale.set(1.2, 1, 0.8);
    nib.position.set(0, 0.0135, PEN_R + 0.0012);
    clip.add(nib);
    g.add(clip);
    return g;
  }

  /* ─────────────────────────── seats ─────────────────────────── */

  private link(hand: RobotHand, name: string): Link | undefined {
    return hand.links.find((l) => l.name === name);
  }

  private linkCentre(l: Link, out: THREE.Vector3) {
    const s = l.spheres[Math.floor(l.spheres.length / 2)];
    return out.copy(s.c).applyMatrix4(l.node.matrixWorld);
  }

  /** compute the hand-specific seat from link / anchor world transforms */
  private computeSeat(hand: RobotHand, s: Seat) {
    const hp = this.env.hp;
    const rq = hp.rootQuat;
    s.why = null;
    if (hand.spec.id === 'pincer') {
      // between the jaw pads, pen standing upright
      const a = this.link(hand, 'jaw-a'), b = this.link(hand, 'jaw-b');
      if (!a || !b) return (s.valid = false);
      const pa = _v.set(0, 0, 0.045).applyMatrix4(a.node.matrixWorld);
      const pb = _w.set(0, 0, 0.045).applyMatrix4(b.node.matrixWorld);
      const gap = pa.distanceTo(pb);
      s.P.copy(pa).add(pb).multiplyScalar(0.5);
      s.a0.set(0, 1, 0).applyQuaternion(rq);
      s.n.set(0, 0, 1).applyQuaternion(rq);
      s.dc = 0;
      s.reach = gap;
      // the pen only fits while the jaws are a little wider than it is
      s.valid = gap < PEN_D + 0.014 && (this.phase !== 'empty' || gap > PEN_D + 0.0008);
      if (!s.valid) s.why = gap < PEN_D + 0.0008 ? 'shut' : 'gap';
      return s.valid;
    }
    if (hand.spec.id === 'soft') {
      // lying across the two lower silicone fingers
      const l1 = this.link(hand, 'soft1-3'), l2 = this.link(hand, 'soft2-3');
      if (!l1 || !l2) return (s.valid = false);
      const up = _u.set(0, 1, 0).applyQuaternion(rq);
      const r = l1.spheres[0].r;
      const c1 = this.linkCentre(l1, _v).addScaledVector(up, r + PEN_R - 0.0012);
      const c2 = this.linkCentre(l2, _w).addScaledVector(up, r + PEN_R - 0.0012);
      s.P.copy(c1).add(c2).multiplyScalar(0.5);
      s.a0.copy(c2).sub(c1).normalize();
      s.n.copy(up).addScaledVector(s.a0, -up.dot(s.a0)).normalize();
      s.dc = 0;
      s.reach = c1.distanceTo(c2);
      s.valid = true;
      return true;
    }
    // anthropomorphic: pivot at the thumb tip, pen resting under index + middle middle phalanges
    const tip0 = hand.anchors.get('tip0');
    const li = this.link(hand, 'index-1'), lm = this.link(hand, 'middle-1');
    if (!tip0 || !li || !lm) return (s.valid = false);
    const palmN = _u.set(0, 0, 1).applyQuaternion(rq);
    s.P.setFromMatrixPosition(tip0.matrixWorld).addScaledVector(palmN, PEN_R + 0.004);
    const pad = (l: Link, out: THREE.Vector3) => {
      this.linkCentre(l, out);
      const dir = _z.set(0, 0, 1).transformDirection(l.node.matrixWorld);
      return out.addScaledVector(dir, l.spheres[0].r + PEN_R);
    };
    const ci = pad(li, _v);
    const cm = pad(lm, _w);
    const C = ci.add(cm).multiplyScalar(0.5);
    s.reach = C.distanceTo(s.P);
    s.a0.copy(C).sub(s.P).normalize();
    s.n.copy(palmN).addScaledVector(s.a0, -palmN.dot(s.a0)).normalize();
    // +θ must move the long end toward the wrist (that is where a curling finger pushes it)
    const t0 = _x.crossVectors(s.n, s.a0);
    const wrist = _y.set(0, -1, 0).applyQuaternion(rq);
    if (t0.dot(wrist) < 0) s.n.negate();
    s.dc = clamp(s.reach + 0.012 - PEN_L / 2, -0.004, 0.05);
    if (s.reach > PEN_L / 2 + 0.05 - 0.004) {
      s.valid = false;
      s.why = 'open';
    } else {
      s.valid = true;
    }
    return s.valid;
  }

  /** pen pose for a given angle about a frame */
  private poseAt(P: THREE.Vector3, a0: THREE.Vector3, n: THREE.Vector3, dc: number, theta: number, pos: THREE.Vector3, quat: THREE.Quaternion) {
    const t0 = _x.crossVectors(n, a0);
    const a = _y.copy(a0).multiplyScalar(Math.cos(theta)).addScaledVector(t0, Math.sin(theta)).normalize();
    pos.copy(P).addScaledVector(a, dc);
    const z = _z.copy(n).addScaledVector(a, -n.dot(a)).normalize();
    const x = _u.crossVectors(a, z);
    _m.makeBasis(x, a, z);
    quat.setFromRotationMatrix(_m);
    return a;
  }

  /* ─────────────────────────── helpers ─────────────────────────── */

  private hand() {
    return this.env.getHand();
  }

  private isClaw() {
    const id = this.hand().spec.id;
    return id === 'pincer' || id === 'soft';
  }

  private setReadyGrip() {
    const inp = this.env.input;
    if (inp.mode !== 'mouse') return;
    inp.mouse.grip = READY_GRIP[this.hand().spec.id];
  }

  private chainClosure(hand: RobotHand, c: Chain) {
    let s = 0, w = 0;
    for (let k = 0; k < c.joints.length; k++) {
      const wk = c.weights[k];
      if (!wk) continue;
      const j = hand.joints[c.joints[k]];
      s += (wk * (j.q - j.min)) / (j.max - j.min || 1);
      w += wk;
    }
    return w ? s / w : 0;
  }

  private findChains(hand: RobotHand) {
    const id = hand.spec.id;
    if (id === 'soft') this.flickChain = hand.chains.findIndex((c) => c.name === 'finger2');
    else if (id === 'pincer') this.flickChain = 0;
    else this.flickChain = hand.chains.findIndex((c) => c.finger === 2);
  }

  /** world → root-local */
  private toLocal(p: THREE.Vector3, out: THREE.Vector3) {
    const hp = this.env.hp;
    _qi.copy(hp.rootQuat).invert();
    return out.copy(p).sub(hp.rootPos).applyQuaternion(_qi);
  }

  private flickTipLocal(hand: RobotHand, out: THREE.Vector3) {
    const id = hand.spec.id;
    if (id === 'soft') {
      const l = this.link(hand, 'soft2-5');
      if (!l) return null;
      return this.toLocal(this.linkCentre(l, _v), out);
    }
    if (id === 'pincer') return null;
    const a = hand.anchors.get('tip2');
    if (!a) return null;
    return this.toLocal(_v.setFromMatrixPosition(a.matrixWorld), out);
  }

  private indexClosure(hand: RobotHand) {
    const c = hand.chains.find((x) => x.finger === 1);
    return c ? this.chainClosure(hand, c) : 0;
  }

  /* ─────────────────────────── per step ─────────────────────────── */

  override fixedUpdate(h: number) {
    const hand = this.hand();
    const hp = this.env.hp;
    if (!hp.hand || hp.hand !== hand) return;
    if (this.flickChain < 0 || this.flickChain >= hand.chains.length) this.findChains(hand);
    this.computeSeat(hand, this.seat);
    // finger kinematics
    const chain = hand.chains[this.flickChain];
    const c = chain ? this.chainClosure(hand, chain) : 0;
    const rate = (c - this.cPrev) / h;
    this.cRate += (rate - this.cRate) * 0.45;
    this.cPrev = c;
    this.cMid = c;
    const tip = this.flickTipLocal(hand, _w);
    if (tip) {
      const v = this.tipPrevOk ? tip.distanceTo(this.tipPrev) / h : 0;
      this.vTip += (v - this.vTip) * 0.5;
      this.tipPrev.copy(tip);
      this.tipPrevOk = true;
    }
    // pivot acceleration (lightly filtered)
    if (this.pivOk >= 1) {
      const vx = (this.seat.P.x - this.pivPrev.x) / h, vy = (this.seat.P.y - this.pivPrev.y) / h, vz = (this.seat.P.z - this.pivPrev.z) / h;
      if (this.pivOk >= 2) {
        _v.set((vx - this.pivVel.x) / h, (vy - this.pivVel.y) / h, (vz - this.pivVel.z) / h);
        if (isFinite(_v.x + _v.y + _v.z)) this.pivAcc.lerp(_v, 0.3);
      }
      this.pivVel.set(vx, vy, vz);
    }
    this.pivPrev.copy(this.seat.P);
    this.pivOk = Math.min(2, this.pivOk + 1);
    this.pivAccMax = Math.max(this.pivAccMax, this.pivAcc.length());
    if (hand.spec.id === 'pincer') {
      const gr = (this.seat.reach - this.gapPrev) / h;
      this.gapRate += (gr - this.gapRate) * 0.5;
      this.gapPrev = this.seat.reach;
    }

    switch (this.phase) {
      case 'empty':
        this.stepEmpty();
        break;
      case 'seated':
        this.stepSeated(h);
        break;
      case 'push':
        this.stepPush(h);
        break;
      case 'spin':
        this.stepSpin(h);
        break;
      case 'sag':
        this.stepSag(h);
        break;
      case 'free':
        break;
    }
    this.placeGhosts();
  }

  private stepEmpty() {
    if (this.free || this.done) return;
    if (!this.seat.valid) {
      if (this.env.input.mode === 'mouse' && this.time - this.freeAt > CFG.respawn + 0.4) this.setReadyGrip();
      return;
    }
    this.phase = 'seated';
    this.theta = 0;
    this.catchBlend = 1;
    this.spawnAnim = 0;
    this.armed = false;
    this.stillFor = 0;
    this.penMesh.visible = true;
    this.cMidBase = this.cMid;
    this.cIdxBase = this.indexClosure(this.hand());
    this.placeSeated();
  }

  private placeSeated(theta = 0) {
    const s = this.seat;
    this.poseAt(s.P, s.a0, s.n, s.dc, theta, this.penMesh.position, this.penMesh.quaternion);
  }

  private stepSeated(h: number) {
    const hand = this.hand();
    const id = hand.spec.id;
    const s = this.seat;
    if (!s.valid) {
      // hand opened: the pen simply falls out
      this.dropFree(id === 'pincer' ? 'drop' : 'open', new THREE.Vector3(), 0);
      return;
    }
    // ease out of a catch
    if (this.catchBlend < 1) this.catchBlend = Math.min(1, this.catchBlend + h / 0.09);
    this.placeSeated(this.catchBlend < 1 ? (1 - this.catchBlend) * (1 - this.catchBlend) * 0.25 : 0);
    if (this.knockedByTable()) return;
    if (id === 'pincer') {
      // the "flick": jaws closing on a round pen. No force sensor, μ 0.35, 120 N.
      this.armed = true;
      if (s.reach < PEN_D - 0.0006) this.squirt();
      return;
    }
    // slow baseline so holding a pose isn't a flick; arm only once the fingers have settled
    this.cMidBase += (this.cMid - this.cMidBase) * Math.min(1, h * 2.5);
    this.cIdxBase += (this.indexClosure(hand) - this.cIdxBase) * Math.min(1, h * 2.5);
    this.stillFor = Math.abs(this.cRate) < 0.3 ? this.stillFor + h : 0;
    if (!this.armed) {
      if (this.stillFor > 0.22 && this.finishAt < 0) {
        this.armed = true;
        this.cMidBase = this.cMid;
      }
      return;
    }
    if (this.cRate > (id === 'soft' ? 0.18 : 0.8) && this.cMid - this.cMidBase > 0.025) {
      this.armed = false;
      this.phase = 'push';
      this.pushStart = this.cMidBase;
      this.pushDc = this.seat.dc;
      this.pushT = 0;
      this.vPeak = this.vTip;
      this.cPeakRate = this.cRate;
      this.cMax = this.cMid;
      this.attempts++;
      audio.contact('pen', 0.35);
    }
  }

  private stepPush(h: number) {
    const hand = this.hand();
    const s = this.seat;
    this.pushT += h;
    this.vPeak = Math.max(this.vPeak, this.vTip);
    this.cPeakRate = Math.max(this.cPeakRate, this.cRate);
    this.cMax = Math.max(this.cMax, this.cMid);
    const u = clamp((this.cMax - this.pushStart) / CFG.stroke, 0, 1);
    this.theta = CFG.pushAngle * u;
    if (!s.valid) {
      this.dropFree('open', new THREE.Vector3(), 0);
      return;
    }
    this.poseAt(s.P, s.a0, s.n, this.pushDc, this.theta, this.penMesh.position, this.penMesh.quaternion);
    const slowed = this.pushT > 0.03 && this.cRate < this.cPeakRate * 0.3;
    const reversed = this.cMid < this.cMax - 0.02;
    if (u >= 1 || slowed || reversed || this.pushT > 0.7) {
      // launch. Speed-limited by the fingertip, force-limited by the finger's rating.
      const chain = hand.chains[this.flickChain];
      const iom = this.iom(this.pushDc);
      const tau = CFG.forceShare * chain.maxForce * CFG.lever;
      const wForce = Math.sqrt((2 * tau * Math.max(0.02, this.theta)) / (PEN_MASS * iom));
      const wSpeed = this.vPeak / CFG.lever;
      const partial = Math.sqrt(Math.max(0.15, u));
      // where exactly the fingertip meets the barrel varies from flick to flick
      const luck = 0.88 + this.rand() * 0.22;
      const soft = hand.spec.id === 'soft' ? 0.55 : 1; // silicone soaks up the push
      this.omega0 = Math.min(wSpeed, wForce) * partial * luck * soft;
      this.omega = this.omega0;
      this.maxRps = Math.max(this.maxRps, this.omega0 / (2 * Math.PI));
      this.spinA0.copy(s.a0).applyQuaternion(_qi.copy(this.env.hp.rootQuat).invert());
      this.spinN.copy(s.n).applyQuaternion(_qi);
      this.spinDc = this.pushDc;
      this.phase = 'spin';
      if (this.omega0 > 10) audio.contact('pen', clamp(this.omega0 / 40, 0.3, 0.9));
    }
  }

  /** tilt of the current seat's spin plane from horizontal (rad) */
  private seatTilt() {
    return Math.acos(clamp(Math.abs(this.seat.n.dot(UP)), 0, 1));
  }

  private iom(dc: number) {
    const d = dc + COM_SHIFT;
    return (PEN_L * PEN_L) / 12 + d * d;
  }

  private spinFrame() {
    const hp = this.env.hp;
    const a0 = _u.copy(this.spinA0).applyQuaternion(hp.rootQuat);
    const n = _z.copy(this.spinN).applyQuaternion(hp.rootQuat);
    return { a0: a0.clone(), n: n.clone() };
  }

  private stepSpin(h: number) {
    const hand = this.hand();
    const s = this.seat;
    const id = hand.spec.id;
    const { a0, n } = this.spinFrame();
    const dCom = this.spinDc + COM_SHIFT;
    const iom = this.iom(this.spinDc);
    const t0 = _x.crossVectors(n, a0);
    const a = _y.copy(a0).multiplyScalar(Math.cos(this.theta)).addScaledVector(t0, Math.sin(this.theta));
    // torques per unit mass
    const r = _w.copy(a).multiplyScalar(dCom);
    const gEff = _v.copy(G).sub(this.pivAcc);
    const alphaG = _u.crossVectors(r, gEff).dot(n) / iom;
    const mu = hand.spec.friction * (id === 'soft' ? 2.4 : 1);
    const w = this.omega;
    const alphaF = mu * (CFG.fric0 + CFG.fric2 * w * w) + CFG.drag * w;
    this.omega += (alphaG - alphaF) * h;
    this.theta += this.omega * h;
    const deg = Math.round((this.theta * 180) / Math.PI);
    // disturbances
    if (this.pivAcc.length() > CFG.jerk) return this.flyOff('jerk', n, a0);
    if (Math.acos(clamp(Math.abs(n.dot(UP)), 0, 1)) > CFG.tilt) return this.flyOff('tilt', n, a0);
    this.poseAt(s.P, a0, n, this.spinDc, this.theta, this.penMesh.position, this.penMesh.quaternion);
    if (this.knockedByTable()) return;
    const full = Math.PI * 2;
    // arrival at the fingers
    if (this.theta >= full - 0.06) {
      this.lastDeg = 360;
      const why = this.catchFault();
      if (why) return this.flyOff(why, n, a0);
      return this.caught();
    }
    if (this.omega <= 0.25) {
      this.omega = 0;
      if (this.theta >= full - CFG.catchSlack && !this.catchFault()) {
        this.lastDeg = 360;
        return this.caught();
      }
      this.lastDeg = deg;
      return this.startSag(id === 'soft' ? 'soft' : 'under');
    }
  }

  /** why the fingers can't take the pen back (null = they can) */
  private catchFault(): Fail | null {
    const hand = this.hand();
    if (!this.seat.valid) return 'open';
    if (hand.spec.id === 'soft') return 'soft';
    if (this.cMid - this.pushStart > CFG.openTol || this.indexClosure(hand) - this.cIdxBase > CFG.openTol + 0.06) return 'finger';
    if (this.omega > CFG.catchMax) return 'over';
    return null;
  }

  private caught() {
    this.phase = 'seated';
    this.theta = 0;
    this.catchBlend = 0;
    this.armed = false;
    this.stillFor = 0;
    this.combo++;
    this.best = Math.max(this.best, this.combo);
    this.lastCatchAt = this.time;
    this.lastFail = null;
    this.cMidBase = this.cMid;
    audio.contact('pen', 0.75);
    if (this.firstAt < 0) {
      this.firstAt = this.elapsed;
      audio.success();
      this.env.toast('接住了。', 'good');
    } else {
      audio.ui('tick');
      this.env.toast(`连转 ×${this.combo}`, 'good');
    }
    this.shareable = this.result();
    if (this.combo >= 5) this.finishAt = this.time + 0.9;
  }

  private knockedByTable(why: Fail = 'table') {
    const p = this.penMesh.position;
    const a = _v.set(0, 1, 0).applyQuaternion(this.penMesh.quaternion);
    const low = p.y - Math.abs(a.y) * (PEN_L / 2) - PEN_R * Math.sqrt(Math.max(0, 1 - a.y * a.y));
    if (low < MAT_TOP + 0.0006) {
      this.lastDeg = this.phase === 'spin' ? Math.round((this.theta * 180) / Math.PI) : this.lastDeg;
      if (why === 'table') this.dropFree('table', new THREE.Vector3(0, 0.15, 0), 0);
      return true;
    }
    return false;
  }

  /** the pen leaves the spin with its current velocity (plus a bounce off whatever stopped it) */
  private flyOff(why: Fail, n: THREE.Vector3, a0: THREE.Vector3) {
    const t0 = _x.crossVectors(n, a0);
    const a = _y.copy(a0).multiplyScalar(Math.cos(this.theta)).addScaledVector(t0, Math.sin(this.theta));
    const tang = _u.crossVectors(n, a).multiplyScalar(this.omega * Math.max(0.02, Math.abs(this.spinDc + COM_SHIFT) + 0.02));
    const v = new THREE.Vector3().copy(tang);
    if (why === 'over' || why === 'finger') {
      // it hits the fingers: deflects away from the hand, a little up
      const away = _v.copy(this.penMesh.position).sub(this.env.hp.graspPoint(_w)).setY(0).normalize();
      v.multiplyScalar(0.55).addScaledVector(away, 0.25 + this.omega * 0.012).add(_w.set(0, 0.35 + this.omega * 0.01, 0));
    }
    if (this.lastDeg === null || this.phase === 'spin') this.lastDeg = Math.min(360, Math.round((this.theta * 180) / Math.PI));
    this.dropFree(why, v, this.omega, n);
  }

  /** a slow, sad slide off the support */
  private startSag(why: Fail) {
    this.phase = 'sag';
    this.sagT = 0;
    this.lastFail = why;
    this.lastFailAt = this.time;
    this.combo = 0;
    this.sagStart.compose(this.penMesh.position, this.penMesh.quaternion, _v.set(1, 1, 1));
    // tip over the edge of the support: about a horizontal axis perpendicular to the pen
    const a = _y.set(0, 1, 0).applyQuaternion(this.penMesh.quaternion);
    this.sagAxis.crossVectors(a, UP);
    if (this.sagAxis.lengthSq() < 1e-6) this.sagAxis.set(1, 0, 0);
    this.sagAxis.normalize();
    if (this.rand() < 0.5) this.sagAxis.negate();
    // pivot: a few cm from the centre, on the side that is no longer supported
    this.sagPivot.copy(this.penMesh.position).addScaledVector(a, (this.rand() < 0.5 ? -1 : 1) * 0.03);
    this.sagRate = 0;
    this.toastFail(why);
  }

  private stepSag(h: number) {
    this.sagT += h;
    // angular acceleration of a rod tipping about a point ~3 cm from its centre
    this.sagRate += h * 30;
    const ang = 0.5 * 30 * this.sagT * this.sagT;
    const q = _q.setFromAxisAngle(this.sagAxis, ang);
    const pos = _v.setFromMatrixPosition(this.sagStart).sub(this.sagPivot).applyQuaternion(q).add(this.sagPivot);
    // and slides down off the support
    const slide = 0.5 * 2.5 * this.sagT * this.sagT;
    pos.y -= slide;
    const q0 = _qi.setFromRotationMatrix(this.sagStart);
    this.penMesh.position.copy(pos);
    this.penMesh.quaternion.copy(q).multiply(q0);
    if (this.sagT > 0.3 || this.knockedByTable(this.lastFail ?? 'under')) {
      const rr = _w.copy(this.penMesh.position).sub(this.sagPivot);
      const v = new THREE.Vector3().crossVectors(this.sagAxis, rr).multiplyScalar(this.sagRate);
      v.y -= 2.5 * this.sagT;
      this.dropFree(this.lastFail ?? 'under', v, this.sagRate, this.sagAxis);
    }
  }

  /** PX-1: jaws close on a round pen with 120 N and μ 0.35 → it shoots out along its axis */
  private squirt() {
    const hp = this.env.hp;
    this.attempts++;
    this.lastDeg = null;
    const up = _v.set(0, 1, 0).applyQuaternion(hp.rootQuat);
    if (up.y < 0) up.negate();
    up.x *= 0.4;
    up.z *= 0.25;
    up.normalize();
    const closing = clamp(-this.gapRate, 0.02, 0.3); // m/s
    const speed = clamp(1.35 + closing * 3, 1.35, 1.9);
    const side = _w.set(1, 0, 0).applyQuaternion(hp.rootQuat).multiplyScalar((this.rand() < 0.5 ? -1 : 1) * (0.12 + this.rand() * 0.18));
    const v = new THREE.Vector3().copy(up).multiplyScalar(speed).add(side).add(_u.set(0, 0, -0.04 + this.rand() * 0.08));
    // place it a hair above the jaws so it isn't born inside them
    audio.squirt();
    this.env.stage.addShake(0.12);
    this.env.slowmo?.(0.35, 0.35);
    const axis = _x.set(1, 0, 0).applyQuaternion(hp.rootQuat);
    this.dropFree('squirt', v, 22 + this.rand() * 14, axis);
  }

  /** make the pen a free rigid body */
  private dropFree(why: Fail, vel: THREE.Vector3, spin: number, axis?: THREE.Vector3) {
    if (this.free) return;
    const hp = this.env.hp;
    const pos = this.penMesh.position.clone();
    const quat = this.penMesh.quaternion.clone();
    const cd = RAP.ColliderDesc.capsule(PEN_L / 2 - PEN_R, PEN_R).setCollisionGroups(GROUP_PEN_GHOST);
    const prop = new Prop(this.env.pw, {
      name: 'pen',
      mesh: this.penMesh,
      collider: cd,
      shape: null,
      position: pos,
      quaternion: quat,
      mass: PEN_MASS,
      graspable: false,
      material: 'pen',
      friction: 0.42,
      restitution: 0.34,
      linearDamping: 0.08,
      angularDamping: 0.35,
      contactForceThreshold: 1,
    });
    this.env.group.add(this.penMesh);
    const v = vel.clone().add(hp.rootVel);
    if (!isFinite(v.x + v.y + v.z)) v.set(0, 0, 0);
    v.clampLength(0, 4);
    prop.body.setLinvel(v, true);
    const w = (axis ? axis.clone() : new THREE.Vector3(1, 0, 0)).normalize().multiplyScalar(clamp(spin, -45, 45));
    w.x += (this.rand() - 0.5) * 4;
    w.z += (this.rand() - 0.5) * 4;
    if (isFinite(w.x + w.y + w.z)) prop.body.setAngvel(w, true);
    prop.onImpact = (speed) => {
      audio.impact('pen', speed);
      // once it's down, the clip stops it rolling away
      if (!prop.userData.landed) {
        prop.userData.landed = true;
        prop.body.setAngularDamping(2.2);
      }
    };
    prop.userData.born = this.time;
    this.free = prop;
    this.freeAt = this.time;
    this.phase = 'free';
    this.omega = 0;
    if (why !== 'squirt' && why !== 'drop' && why !== 'open') {
      if (this.lastFail !== why || this.time - this.lastFailAt > 0.05) this.toastFail(why);
    } else this.toastFail(why);
    this.lastFail = why;
    this.lastFailAt = this.time;
    // a dropped pen ends a combo; after the first success that ends the run
    if (this.firstAt >= 0 && this.finishAt < 0) this.finishAt = this.time + 1.3;
    this.combo = 0;
  }

  private toastFail(why: Fail) {
    if (this.phase === 'sag' && this.sagT > 0) return;
    const id = this.hand().spec.id;
    const t: Record<Fail, string> = {
      finger: '中指挡住了。',
      over: '太猛了。',
      under: '没转过去。',
      jerk: '手一抖，笔飞了。',
      tilt: '手太斜了。',
      table: '笔碰到了桌面。',
      open: '手一松，笔掉了。',
      squirt: '这是它理解的转笔。',
      soft: id === 'soft' ? '它尽力了。' : '没转过去。',
      drop: '夹爪松开了。',
    };
    this.env.toast(t[why], why === 'squirt' || why === 'soft' ? 'neutral' : 'bad');
  }

  override postStep(_h: number) {
    const p = this.free;
    if (!p) return;
    // grace period over: the hand can push the pen around on the mat again
    if (this.time - (p.userData.born as number) > 0.18 && !p.userData.solid) {
      p.userData.solid = true;
      for (const c of p.colliders) c.setCollisionGroups(GROUP_PROP);
    }
    const t = p.body.translation();
    if (t.y < -0.2 || Math.abs(t.x) > 0.7 || Math.abs(t.z) > 0.6) {
      p.body.setTranslation({ x: 0, y: -5, z: 0 }, false);
      p.body.sleep();
      this.freeAt = Math.min(this.freeAt, this.time - CFG.respawn + 0.3);
    }
  }

  private placeGhosts() {
    const show = this.phase === 'spin' && this.omega > 7;
    if (!show) {
      for (const g of this.ghosts) g.visible = false;
      return;
    }
    const s = this.seat;
    const { a0, n } = this.spinFrame();
    const k = smoothstep(7, 26, this.omega);
    const shutter = 1 / 55;
    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      const f = (i + 1) / this.ghosts.length;
      this.poseAt(s.P, a0, n, this.spinDc, this.theta - this.omega * shutter * f, g.position, g.quaternion);
      (g.material as THREE.MeshBasicMaterial).opacity = 0.2 * k * (1 - f * 0.8);
      g.visible = true;
    }
  }

  /* ─────────────────────────── per frame ─────────────────────────── */

  override update(dt: number) {
    super.update(dt);
    this.time += dt;
    if (this.spawnAnim < 1) {
      this.spawnAnim = Math.min(1, this.spawnAnim + dt * 4.5);
      const e = 1 - Math.pow(1 - this.spawnAnim, 3);
      this.penMesh.scale.setScalar(0.4 + 0.6 * e);
    }
    // PX-1 / SF-3: pressing 3 does nothing — say so
    const inp = this.env.input;
    const pressing3 = inp.mode === 'mouse' ? inp.mouse.fingers[2] > 0.5 : inp.pose.curl[2] - inp.pose.curl[1] > 0.45;
    if (pressing3 && this.isClaw()) this.no3At = this.time;
    const p = this.free;
    if (p) {
      const age = this.time - this.freeAt;
      if (age > CFG.respawn - 0.15) this.penMesh.scale.setScalar(Math.max(0.05, (CFG.respawn - age) / 0.15));
      if (age > CFG.respawn) {
        p.remove();
        this.free = null;
        this.env.group.add(this.penMesh);
        this.penMesh.visible = false;
        this.penMesh.scale.setScalar(1);
        this.phase = 'empty';
        this.tipPrevOk = false;
      }
    }
    if (this.finishAt > 0 && this.time > this.finishAt && !this.done) this.win();
    // idle after a success: wrap up
    if (this.firstAt >= 0 && this.finishAt < 0 && this.phase === 'seated' && this.time - this.lastCatchAt > 9) this.finishAt = this.time;
  }

  private win() {
    this.done = true;
    this.env.finish(this.result());
  }

  private result(): TaskResult {
    const hand = this.hand().spec;
    const best = Math.max(1, this.best);
    const n = Math.max(1, this.attempts);
    const t = Math.max(0, this.firstAt);
    const grade: [string, string] =
      best >= 5 ? ['后排传奇', 'BACK-ROW LEGEND'] : best >= 3 ? ['课间高手', 'RECESS PRO'] : best === 2 ? ['转笔少年', 'PEN SPINNER'] : n <= 3 ? ['天赋型', 'NATURAL'] : n <= 10 ? ['练出来了', 'PRACTICED'] : ['锲而不舍', 'PERSISTENT'];
    return {
      success: true,
      grade: grade[0],
      gradeEn: grade[1],
      headline: `${best} 圈`,
      headlineLabel: '最佳连转',
      stats: [
        ['尝试', `${n} 次`],
        ['首次接住', formatTime(t)],
        ['最快弹出', `${this.maxRps.toFixed(1)} 圈/秒`],
        ['机械手', `${hand.code} · ${hand.dof} DOF`],
      ],
      insight: '2023 年，NVIDIA 的 Eureka 项目让大语言模型编写奖励函数，在仿真中教会了 Shadow 机械手转笔。很多人只是在无聊的课上，自己就学会了。',
      shareLine: best >= 2 ? `我用 ${hand.code} 连续转笔 ${best} 圈，笔没掉。` : `我用 ${hand.code} 转笔成功了一圈，试了 ${n} 次。`,
      score: best * 300 + Math.max(0, 400 - n * 20) + Math.max(0, 300 - t * 3),
      record: `${best} 圈 / ${n} 次`,
    };
  }

  /* ─────────────────────────── HUD ─────────────────────────── */

  hud(): HudModel {
    const hand = this.hand();
    const id = hand.spec.id;
    const mouse = this.env.input.mode === 'mouse';
    let objective = this.meta.goal;
    let hint: string | null = null;
    const recent = this.time - this.lastFailAt < 4 ? this.lastFail : null;
    if (this.phase === 'spin' || this.phase === 'push') objective = '在转——中指松开，准备接住';
    else if (this.phase === 'free' || this.phase === 'sag') objective = '笔掉了。下一支马上来';
    else if (this.phase === 'empty') {
      objective = '下一支笔…';
      if (this.seat.why === 'open') hint = mouse ? '手张得太开，笔架不住——滚轮轻握一点。' : '手张得太开，笔架不住——稍微合拢一点。';
      if (this.seat.why === 'gap') hint = mouse ? '夹爪张得太开——滚轮合拢一点。' : '捏到笔的粗细，笔才放得进去。';
      if (this.seat.why === 'shut') hint = mouse ? '夹爪合死了，笔放不进去——右键松开一点。' : '夹爪合死了，笔放不进去——松开一点。';
    } else if (id === 'pincer') objective = mouse ? 'PX-1 没有中指。按左键“弹”一下试试' : 'PX-1 没有中指。捏一下试试';
    else if (id === 'soft') objective = mouse ? '没有单独的中指。按左键充气，弹一下试试' : '没有单独的中指。握拳充气，弹一下试试';
    else objective = mouse ? '按一下 3：中指把笔弹出去，绕拇指转一圈' : '弹一下中指，让笔绕拇指转一圈';
    if (this.firstAt >= 0 && !this.done && (this.phase === 'seated' || this.phase === 'push' || this.phase === 'spin')) objective = '接住了。继续转——掉了就结算';

    if (!hint) {
      if (this.time - this.no3At < 2.5 && id === 'pincer') hint = '按 3 没用：它没有中指。';
      else if (this.time - this.no3At < 2.5 && id === 'soft') hint = '按 3 没用：三根手指共用一条气路。';
      else if (recent) hint = this.failHint(recent, id, mouse);
      else if (this.phase === 'seated' && !this.isClaw() && this.seatTilt() > CFG.tilt) hint = '手掌朝下，笔才转得平。';
      else if (this.phase === 'seated' && this.attempts === 0) hint = this.idleHint(id, mouse);
    }
    const metrics = [
      { label: '尝试', value: String(this.attempts) },
      { label: '上一次', value: this.lastDeg === null ? (this.lastFail === 'squirt' ? '挤飞' : '—') : `${this.lastDeg}°`, alert: this.lastDeg !== null && this.lastDeg < 360 },
      { label: '最佳', value: `${this.best} 圈` },
    ];
    return {
      objective,
      metrics,
      progress: { value: Math.min(5, this.combo), max: 5, label: '连转' },
      hint,
      gauge: null,
    };
  }

  private idleHint(id: HandId, mouse: boolean): string | null {
    switch (id) {
      case 'tendon':
        return mouse ? '轻敲 3，别按住：笔转回来时，中指得让开。' : '只动中指，弹完立刻伸直。';
      case 'bionic':
        return '一个电机带动中指三个关节，指尖很慢。弹完立刻松开。';
      case 'soft':
        return '三根手指共用一条气路，没有哪根能单独动。';
      case 'pincer':
        return '它只会一件事：夹。';
    }
  }

  private failHint(why: Fail, id: HandId, mouse: boolean): string {
    switch (why) {
      case 'finger':
        return id === 'bionic' ? '中指收回太慢：连杆电机来回都要时间。弹完马上松开。' : mouse ? '中指还弯着，笔没处落。敲一下 3 就松开。' : '中指还弯着，笔没处落。弹完立刻伸直。';
      case 'over':
        return '转得太快，手指接不住。弹轻一点。';
      case 'under':
        return id === 'bionic' ? '电机太慢，笔转不到一圈。这只手需要一点运气。' : '劲不够，没转过去。弹得再干脆一点。';
      case 'jerk':
        return '笔在转的时候，手别动。';
      case 'tilt':
        return '手掌朝下，笔才转得平。';
      case 'table':
        return '离桌面太近了。';
      case 'open':
        return '手一张开，笔就没有支点了。';
      case 'squirt':
        return '圆杆、μ 0.35、120 N、没有力觉：夹不住，只能挤飞。';
      case 'soft':
        return '气压建立要 0.2 秒——笔等不了。软手指握得住笔，弹不动它。';
      case 'drop':
        return '夹爪一张开，笔就掉了。';
    }
  }

  override onHandChanged(hand: RobotHand) {
    this.findChains(hand);
    this.tipPrevOk = false;
    this.combo = 0;
    if (this.phase !== 'free') {
      this.phase = 'empty';
      this.penMesh.visible = false;
    }
    this.setReadyGrip();
  }

  reset() {
    if (this.free) {
      this.free.remove();
      this.free = null;
    }
    this.env.group.add(this.penMesh);
    this.penMesh.visible = false;
    this.penMesh.scale.setScalar(1);
    this.phase = 'empty';
    this.attempts = 0;
    this.combo = 0;
    this.best = 0;
    this.firstAt = -1;
    this.lastCatchAt = -1;
    this.lastDeg = null;
    this.lastFail = null;
    this.lastFailAt = -10;
    this.maxRps = 0;
    this.finishAt = -1;
    this.shareable = null;
    this.elapsed = 0;
    this.done = false;
    this.tipPrevOk = false;
    this.findChains(this.hand());
    this.setReadyGrip();
  }
}
