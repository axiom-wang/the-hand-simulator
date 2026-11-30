import * as THREE from 'three';
import type { RobotHand } from '../../hands/RobotHand';
import type { HandId, HumanPose } from '../../hands/types';
import { clamp, clamp01, lerp } from '../../core/math';
import { STICK, stickRadius } from './props';

/**
 * A rig describes how one robot hand holds the pair of chopsticks.
 *  - `commanded()` reads the hand's *actual* joints (after actuator lag / coupling) and returns
 *    the tip opening (m) they ask for; values below the contact gap mean "squeeze".
 *  - `pose(g)` places both sticks (world space) for a visible opening g.
 *  - `squeeze(gHold, gDyn)` turns over-closure into tip force (N) with the hand's own stiffness.
 *  - `dress()` moves visible finger joints so they rest on the sticks instead of passing through.
 */
export interface Seg {
  back: THREE.Vector3;
  tip: THREE.Vector3;
}
export interface SticksPose {
  A: Seg;
  B: Seg;
}
export const newPose = (): SticksPose => ({ A: { back: new THREE.Vector3(), tip: new THREE.Vector3() }, B: { back: new THREE.Vector3(), tip: new THREE.Vector3() } });

export interface RigTuning {
  /** grip-relevant behaviour */
  fMax: number;
  /** minimum squeeze for a stable two-point hold on a rounded, slippery kernel (N) */
  fSeat: number;
  /** extra squeeze needed per m/s² of tip acceleration (sticks ring, kernel rolls) */
  cAcc: number;
  /** relative tip mode (loose sticks): natural frequency Hz, damping, gain */
  wob: { f: number; zeta: number; gain: number };
  /** common-mode sway of the whole pair about the mount (loose sticks) */
  sway: { f: number; zeta: number; gain: number; max: number } | null;
  /** extra misalignment of the two tips (rad) — e.g. slack in a linkage */
  slop: number;
  /** linkage backlash on the commanded opening (m) */
  backlash: number;
}

export abstract class Rig {
  abstract readonly id: HandId;
  abstract readonly tune: RigTuning;
  /** fully open / fully closed visible opening (m) */
  abstract readonly gMax: number;
  readonly gMin = 0;
  /** true if both sticks move (gripper), false if A is fixed in the hand */
  abstract readonly symmetric: boolean;
  /** finger force per unit tip force (for the HUD / servo load) */
  lever = 0.35;
  constructor(public hand: RobotHand) {}
  abstract commanded(): number;
  abstract pose(g: number, out: SticksPose): void;
  /** tip force for a held kernel blocking the sticks at gHold while the hand asks for gDyn */
  abstract squeeze(gHold: number, gDyn: number): number;
  /** frame a held kernel rides in (independent of g) */
  abstract carrier(out: THREE.Matrix4): void;
  /** point the loose pair sways about (world) */
  abstract mount(out: THREE.Vector3): THREE.Vector3;
  dress(_gVis: number, _pose: SticksPose): void {}
  /** report the reaction force back to the fingers (HUD, servo load) */
  feel(_f: number): void {}
  overridePose(_pose: HumanPose): boolean {
    return false;
  }
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();

function chainClosure(hand: RobotHand, ci: number) {
  const c = hand.chains[ci];
  let s = 0, n = 0;
  for (let k = 0; k < c.joints.length; k++) {
    const w = c.weights[k];
    if (!w) continue;
    const j = hand.joints[c.joints[k]];
    s += w * ((j.q - j.min) / (j.max - j.min || 1));
    n += w;
  }
  return n ? s / n : 0;
}

/** carrier frame: origin o, y axis = −stick direction (up the sticks), x = opening direction */
function frame(out: THREE.Matrix4, o: THREE.Vector3, stickDir: THREE.Vector3, open: THREE.Vector3) {
  _y.copy(stickDir).multiplyScalar(-1).normalize();
  _x.copy(open).addScaledVector(_y, -open.dot(_y)).normalize();
  _z.crossVectors(_x, _y).normalize();
  out.makeBasis(_x, _y, _z).setPosition(o);
}

/* ───────────────────────────── anthropomorphic hands ───────────────────────────── */

interface AnthroCfg {
  /** a point on stick A where it sits in the thumb web (hand frame, m) */
  web: [number, number, number];
  /** stick A direction (hand frame) */
  aDir: [number, number, number];
  /** distance web → tip of A */
  aFront: number;
  /** pivot of stick B (pinched by the thumb tip) */
  pivot: [number, number, number];
  gMax: number;
  /** tool-grip posture fed to the hand: thumb, ring & pinky */
  thumbOpp: number;
  thumbCurl: number;
  thumbFlex: [number, number, number];
  tuck: number;
  /** player's index/middle curl 0..1 is mapped into this robot curl range */
  curlLo: number;
  curlHi: number;
  /** middle finger rides slightly deeper than the index */
  midExtra: number;
  tune: RigTuning;
}

const ANTHRO: Record<'bionic' | 'tendon', AnthroCfg> = {
  bionic: {
    web: [0.047, 0.09, 0.014],
    aDir: [-0.05, 0.5, 0.86],
    aFront: 0.172,
    pivot: [0.045, 0.108, 0.034],
    gMax: 0.046,
    thumbOpp: 0.52,
    thumbCurl: 0.36,
    thumbFlex: [0.19, 0.29, 0.33],
    tuck: 0.74,
    curlLo: 0.18,
    curlHi: 0.56,
    midExtra: 0.03,
    tune: { fMax: 99, fSeat: 0.12, cAcc: 0.02, wob: { f: 14, zeta: 0.4, gain: 0 }, sway: null, slop: 0.05, backlash: 0.0012 },
  },
  tendon: {
    web: [0.047, 0.09, 0.014],
    aDir: [-0.05, 0.5, 0.86],
    aFront: 0.172,
    pivot: [0.045, 0.108, 0.034],
    gMax: 0.046,
    thumbOpp: 0.52,
    thumbCurl: 0.36,
    thumbFlex: [0.19, 0.29, 0.33],
    tuck: 0.74,
    curlLo: 0.18,
    curlHi: 0.58,
    midExtra: 0.03,
    tune: { fMax: 99, fSeat: 0.12, cAcc: 0.02, wob: { f: 16, zeta: 0.4, gain: 0 }, sway: null, slop: 0.0, backlash: 0 },
  },
};

/** dev hook: lets the test tools tweak the anthro rig live */
export const ANTHRO_CFG = ANTHRO;

export class AnthroRig extends Rig {
  readonly id: HandId;
  readonly symmetric = false;
  readonly cfg: AnthroCfg;
  get tune() {
    return this.cfg.tune;
  }
  get gMax() {
    return this.cfg.gMax;
  }
  // hand-frame geometry (recomputed from cfg each step so tools can tweak it)
  private W = new THREE.Vector3();
  private aDir = new THREE.Vector3();
  private P = new THREE.Vector3();
  private k = new THREE.Vector3();
  private d0 = new THREE.Vector3();
  private e2 = new THREE.Vector3();
  private aTip = new THREE.Vector3();
  private LPB = 0.17;
  private idx: { chain: number; joints: number[]; link: number };
  private mid: { chain: number; joints: number[] };
  private tOpen: number[] = [];
  /** last dressing parameter for index/middle (1 = actual pose reaches the stick) */
  private t = 1;
  private bl = NaN;
  private padRho = 0.06;
  constructor(hand: RobotHand) {
    super(hand);
    this.id = hand.spec.id;
    this.cfg = ANTHRO[this.id === 'tendon' ? 'tendon' : 'bionic'];
    const ci = hand.chains.findIndex((c) => c.name === 'index');
    const cm = hand.chains.findIndex((c) => c.name === 'middle');
    const flexJ = (ch: number) => hand.chains[ch].joints.filter((_, k) => hand.chains[ch].weights[k] > 0);
    this.idx = { chain: ci, joints: flexJ(ci), link: hand.links.findIndex((l) => l.name === 'index-2') };
    this.mid = { chain: cm, joints: flexJ(cm) };
    this.tOpen = [...this.idx.joints, ...this.mid.joints].map((j) => Math.max(0, hand.joints[j].min));
    this.geometry();
  }

  /** derive the stick layout from the config (hand frame) */
  private geometry() {
    const c = this.cfg;
    this.W.set(...c.web);
    this.aDir.set(...c.aDir).normalize();
    this.P.set(...c.pivot);
    this.aTip.copy(this.W).addScaledVector(this.aDir, c.aFront);
    const toP = _v.copy(this.P).sub(this.W);
    this.k.crossVectors(this.aDir, toP).normalize();
    // in-plane normal of A pointing toward the pivot side (where B lives)
    const n = _w.crossVectors(this.k, this.aDir).normalize();
    if (n.dot(toP) < 0) {
      n.negate();
      this.k.negate();
    }
    const tip0 = _v.copy(this.aTip).addScaledVector(n, STICK.rTip * 2 + 0.0002);
    this.d0.copy(tip0).sub(this.P);
    this.LPB = this.d0.length();
    this.d0.normalize();
    // rotation that opens B away from A
    this.e2.crossVectors(this.k, this.d0).normalize();
    if (this.e2.dot(n) < 0) this.e2.negate();
  }

  /** B direction (hand frame) for opening angle phi */
  private bDir(phi: number, out: THREE.Vector3) {
    return out.copy(this.d0).multiplyScalar(Math.cos(phi)).addScaledVector(this.e2, Math.sin(phi));
  }

  /** opening angle at which B would rest on the index pad in its current (actual) pose */
  private padPhi(): number {
    const hand = this.hand;
    const link = hand.links[this.idx.link];
    hand.mirror.updateWorldMatrix(true, false);
    link.node.updateWorldMatrix(true, false);
    _m.copy(hand.mirror.matrixWorld).invert();
    const c = _v.copy(link.collider.b).applyMatrix4(link.node.matrixWorld).applyMatrix4(_m);
    c.sub(this.P);
    const cu = c.dot(this.d0), cv = c.dot(this.e2);
    const rho = Math.hypot(cu, cv);
    this.padRho = clamp(rho, 0.02, 0.15);
    const s = (STICK.L - this.LPB + cu) / STICK.L;
    const R = link.collider.r + stickRadius(s);
    if (rho < R + 1e-4) return Math.atan2(cv, cu);
    return Math.atan2(cv, cu) - Math.asin(R / rho);
  }

  commanded() {
    this.geometry();
    const g = this.padPhi() * this.LPB;
    const bl = this.tune.backlash;
    if (!bl) return g;
    if (!isFinite(this.bl)) this.bl = g;
    if (g > this.bl + bl) this.bl = g - bl;
    else if (g < this.bl - bl) this.bl = g + bl;
    return this.bl;
  }

  pose(g: number, out: SticksPose) {
    const M = this.hand.mirror.matrixWorld;
    out.A.tip.copy(this.aTip).applyMatrix4(M);
    out.A.back.copy(this.aTip).addScaledVector(this.aDir, -STICK.L).applyMatrix4(M);
    const d = this.bDir(g / this.LPB, _v);
    out.B.tip.copy(this.P).addScaledVector(d, this.LPB);
    out.B.back.copy(out.B.tip).addScaledVector(d, -STICK.L);
    out.B.tip.applyMatrix4(M);
    out.B.back.applyMatrix4(M);
    this.lever = clamp(this.padRho / this.LPB, 0.15, 0.7);
  }

  carrier(out: THREE.Matrix4) {
    const M = this.hand.mirror.matrixWorld;
    const o = _v.copy(this.aTip).applyMatrix4(M);
    const dir = _w.copy(this.aTip).add(this.aDir).applyMatrix4(M).sub(o);
    const open = _x.copy(this.aTip).add(this.e2).applyMatrix4(M).sub(o);
    frame(out, o.clone(), dir.clone(), open.clone());
  }

  mount(out: THREE.Vector3) {
    return out.copy(this.P).applyMatrix4(this.hand.mirror.matrixWorld);
  }

  /** set index/middle on the path from "open" to their actual pose, at fraction t */
  private setFingers(t: number, q: number[]) {
    const hand = this.hand;
    const js = [...this.idx.joints, ...this.mid.joints];
    for (let i = 0; i < js.length; i++) {
      const extra = i >= this.idx.joints.length ? this.cfg.midExtra * (hand.joints[js[i]].max - hand.joints[js[i]].min) * 0.3 : 0;
      hand.setJoint(js[i], lerp(this.tOpen[i], q[i], t) + extra * t);
    }
  }

  dress(gVis: number, _pose: SticksPose) {
    const hand = this.hand;
    const js = [...this.idx.joints, ...this.mid.joints];
    const q = js.map((j) => hand.joints[j].q);
    const phiVis = gVis / this.LPB;
    // does the actual finger already sit beyond (more closed than) the visible stick?
    const phiAct = this.padPhi();
    if (phiAct >= phiVis - 1e-4) {
      this.t = 1;
      this.setFingers(1, q);
      return;
    }
    let lo = 0, hi = 1;
    for (let it = 0; it < 12; it++) {
      const mid = (lo + hi) / 2;
      this.setFingers(mid, q);
      if (this.padPhi() > phiVis) lo = mid;
      else hi = mid;
    }
    this.t = lo;
    this.setFingers(lo, q);
    hand.mirror.updateMatrixWorld(true);
    // remember the actual closures for the force model
    this.qAct = q;
  }
  private qAct: number[] = [];

  squeeze(gHold: number, gDyn: number) {
    if (gDyn >= gHold) return 0;
    const hand = this.hand;
    // series-elastic fingers: unresolved closure × the finger's own stiffness, through the stick lever
    const deficit = (1 - this.t);
    let f = 0;
    for (const ch of [this.idx.chain, this.mid.chain]) {
      const chain = hand.chains[ch];
      const c = this.closureFromActual(ch);
      f += Math.min(chain.maxForce, chain.stiffness * deficit * c);
    }
    return f * this.lever;
  }

  private closureFromActual(ch: number) {
    // closure of the actual (undressed) pose of this chain
    const hand = this.hand;
    const chain = hand.chains[ch];
    const js = [...this.idx.joints, ...this.mid.joints];
    let s = 0, n = 0;
    for (let k = 0; k < chain.joints.length; k++) {
      const w = chain.weights[k];
      if (!w) continue;
      const ji = chain.joints[k];
      const j = hand.joints[ji];
      const at = js.indexOf(ji);
      const q = at >= 0 && this.qAct.length ? this.qAct[at] : j.q;
      s += w * ((q - j.min) / (j.max - j.min || 1));
      n += w;
    }
    return n ? s / n : 0;
  }

  feel(f: number) {
    const hand = this.hand;
    const per = this.lever > 0 ? f / this.lever / 2 : 0;
    for (const ch of [this.idx.chain, this.mid.chain]) {
      const c = hand.chains[ch];
      c.force = Math.min(c.maxForce, per);
      c.sensed = c.force;
    }
  }

  /** tool grip: thumb pinches the sticks, ring & pinky tuck away, index & middle work the upper stick */
  overridePose(p: HumanPose) {
    const c = this.cfg;
    const remap = (v: number) => lerp(c.curlLo, c.curlHi, clamp01(v));
    p.thumbOpp = c.thumbOpp;
    p.curl[0] = c.thumbCurl;
    p.flex[0] = c.thumbFlex[0];
    p.flex[1] = c.thumbFlex[1];
    p.flex[2] = c.thumbFlex[2];
    for (const f of [1, 2]) {
      const raw = p.curl[f];
      const cc = remap(raw);
      // keep a little of the player's own joint-by-joint shape (TX-20 copies every joint)
      const dev = [p.flex[f * 3] - raw * 1.3, p.flex[f * 3 + 1] - raw * 1.45, p.flex[f * 3 + 2] - raw * 1.0];
      p.curl[f] = cc;
      p.flex[f * 3] = cc * 1.3 + dev[0] * 0.25;
      p.flex[f * 3 + 1] = cc * 1.45 + dev[1] * 0.25;
      p.flex[f * 3 + 2] = cc * 1.0 + dev[2] * 0.25;
      p.abd[f] = f === 1 ? 0.02 : 0.0;
    }
    for (const f of [3, 4]) {
      p.curl[f] = c.tuck;
      p.flex[f * 3] = c.tuck * 1.3;
      p.flex[f * 3 + 1] = c.tuck * 1.45;
      p.flex[f * 3 + 2] = c.tuck * 1.0;
      p.abd[f] = -0.05;
    }
    p.pinchDist = 0.1; // no pinch assist while holding a tool
    return false;
  }
}

/* ───────────────────────────── PX-1 · parallel gripper ───────────────────────────── */

export class PincerRig extends Rig {
  readonly id: HandId = 'pincer';
  readonly symmetric = true;
  readonly gMax = 0.046;
  readonly tune: RigTuning = { fMax: 45, fSeat: 0.12, cAcc: 0.02, wob: { f: 30, zeta: 0.3, gain: 0 }, sway: null, slop: 0, backlash: 0 };
  /** N per metre of over-closure at the tips: two stiff lead-screw jaws, sticks taped tight */
  readonly k = 2600;
  private jaw: number;
  constructor(hand: RobotHand) {
    super(hand);
    this.jaw = hand.joints.findIndex((j) => j.name === 'jaw-a');
    this.lever = 1;
  }
  /** inner jaw faces sit at x = ±(0.046 − q) */
  commanded() {
    const q = this.hand.joints[this.jaw]?.q ?? 0;
    return 2 * (0.046 - q);
  }
  pose(g: number, out: SticksPose) {
    const M = this.hand.mirror.matrixWorld;
    const z0 = 0.05;
    for (const side of [1, -1]) {
      const seg = side > 0 ? out.B : out.A;
      // inner surface flush with the jaw face, lying on the plate's top edge
      const rb = stickRadius(0), rt = stickRadius(1);
      seg.back.set(side * (g / 2 + rb), 0.0122 + rb, z0).applyMatrix4(M);
      seg.tip.set(side * (g / 2 + rt), 0.0122 + rb, z0 + STICK.L).applyMatrix4(M);
    }
  }
  squeeze(gHold: number, gDyn: number) {
    return Math.min(this.tune.fMax, Math.max(0, gHold - gDyn) * this.k);
  }
  carrier(out: THREE.Matrix4) {
    const M = this.hand.mirror.matrixWorld;
    const o = _v.set(0, 0.0122 + stickRadius(0), 0.05 + STICK.L).applyMatrix4(M).clone();
    const dir = _w.set(0, 0, 1).transformDirection(M).clone();
    const open = _x.set(1, 0, 0).transformDirection(M).clone();
    frame(out, o, dir, open);
  }
  mount(out: THREE.Vector3) {
    return out.set(0, 0.012, 0.08).applyMatrix4(this.hand.mirror.matrixWorld);
  }
  feel(f: number) {
    for (const c of this.hand.chains) {
      c.force = Math.min(c.maxForce, f);
      c.sensed = 0;
    }
  }
  /** a usable jaw range for chopsticks: the player's grip spans ~44 mm → 5 mm instead of 90 → 5 */
  overridePose(p: HumanPose) {
    const close = 1 - clamp01((p.pinchDist - 0.022) / (0.1 - 0.022));
    const g = Math.max(close, p.grip * 0.98);
    p.grip = (0.52 + 0.48 * clamp01(g)) / 0.98;
    p.pinchDist = 0.2;
    return false;
  }
}

/* ───────────────────────────── SF-3 · soft gripper ───────────────────────────── */

export class SoftRig extends Rig {
  readonly id: HandId = 'soft';
  readonly symmetric = true;
  readonly gMax = 0.044;
  readonly tune: RigTuning = { fMax: 0.42, fSeat: 0.12, cAcc: 0.026, wob: { f: 3.4, zeta: 0.16, gain: 1 }, sway: { f: 2.6, zeta: 0.14, gain: 1, max: 0.16 }, slop: 0.04, backlash: 0 };
  /** soft silicone squeezing loose sticks: weak and spongy */
  readonly k = 12;
  readonly cOpen = 0.16;
  readonly cClose = 0.6;
  /** butt pivot (in the puck) and the tip plane */
  readonly butt = new THREE.Vector3(0.0055, 0.0085, 0.018);
  constructor(hand: RobotHand) {
    super(hand);
    this.lever = 0.3;
  }
  commanded() {
    let c = 0;
    for (let i = 0; i < this.hand.chains.length; i++) c += chainClosure(this.hand, i);
    c /= Math.max(1, this.hand.chains.length);
    return (this.gMax * (this.cClose - c)) / (this.cClose - this.cOpen);
  }
  pose(g: number, out: SticksPose) {
    const M = this.hand.mirror.matrixWorld;
    for (const side of [1, -1]) {
      const seg = side > 0 ? out.B : out.A;
      const b = _v.set(side * this.butt.x, this.butt.y, this.butt.z);
      const tipAim = _w.set(side * (g / 2 + STICK.rTip), 0.0052, this.butt.z + STICK.L);
      const d = tipAim.sub(b).normalize();
      seg.back.copy(b).applyMatrix4(M);
      seg.tip.copy(b).addScaledVector(d, STICK.L).applyMatrix4(M);
    }
  }
  squeeze(gHold: number, gDyn: number) {
    return Math.min(this.tune.fMax, Math.max(0, gHold - gDyn) * this.k);
  }
  carrier(out: THREE.Matrix4) {
    const M = this.hand.mirror.matrixWorld;
    const o = _v.set(0, 0.0052, this.butt.z + STICK.L).applyMatrix4(M).clone();
    const dir = _w.set(0, 0, 1).transformDirection(M).clone();
    const open = _x.set(1, 0, 0).transformDirection(M).clone();
    frame(out, o, dir, open);
  }
  mount(out: THREE.Vector3) {
    return out.set(0, this.butt.y, this.butt.z).applyMatrix4(this.hand.mirror.matrixWorld);
  }
  feel(f: number) {
    for (const c of this.hand.chains) {
      c.force = Math.min(c.maxForce, f / this.lever / 3);
      c.sensed = c.force;
    }
  }
}

export function makeRig(hand: RobotHand): Rig {
  if (hand.spec.id === 'pincer') return new PincerRig(hand);
  if (hand.spec.id === 'soft') return new SoftRig(hand);
  return new AnthroRig(hand);
}
