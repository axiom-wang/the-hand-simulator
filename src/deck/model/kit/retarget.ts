// Human → robot retargeting (人手 → Prima 1 / Flex 2). Fingers map joint to joint inside
// the URDF limits (Flex 2's passive DIP joints follow their PIP by the URDF mimic rule);
// the thumb, whose kinematics differ most from a human thumb, is solved by a small IK on
// the robot's URDF so the robot thumb tip goes where the (scaled) human thumb tip goes,
// snapping onto the robot fingertip when the human pinches.
import * as T from 'three';
import type { ControlConfig, Joint } from '../../../xynova/controller';
import { HandKinematics, jointIndex, type HandJoint, type HumanPose } from './human';

export type RobotModel = 'prima1' | 'flex2';
type Side = 'left' | 'right';

/** Pure URDF forward kinematics from a controller config (URDF frames, metres). */
export class RobotKinematics {
  readonly byChild = new Map<string, Joint>();
  readonly limits: Record<string, [number, number]> = {};
  readonly config: ControlConfig;
  constructor(config: ControlConfig) {
    this.config = config;
    for (const j of config.joints) {
      this.byChild.set(j.child, j);
      if (j.limit) this.limits[j.name] = [j.limit.lower, j.limit.upper];
    }
  }
  private origin = new Map<Joint, T.Matrix4>();
  private jointOrigin(j: Joint) {
    let m = this.origin.get(j);
    if (!m) {
      m = new T.Matrix4().makeRotationFromEuler(new T.Euler(j.origin.rpy[0], j.origin.rpy[1], j.origin.rpy[2], 'ZYX'));
      m.setPosition(j.origin.xyz[0], j.origin.xyz[1], j.origin.xyz[2]);
      this.origin.set(j, m);
    }
    return m;
  }
  private rot = new T.Matrix4(); private axis = new T.Vector3();
  /** Transform of `link` relative to `base` for joint values q (missing = 0; mimic joints follow). */
  fk(link: string, q: Record<string, number>, base: string, out = new T.Matrix4()) {
    const chain: Joint[] = [];
    for (let l = link; l !== base;) {
      const j = this.byChild.get(l);
      if (!j) throw Error(`连杆 ${link} 不在 ${base} 之下`);
      chain.push(j); l = j.parent;
    }
    out.identity();
    for (let i = chain.length - 1; i >= 0; i--) {
      const j = chain[i];
      out.multiply(this.jointOrigin(j));
      if (j.type === 'revolute') {
        const v = j.mimic ? (q[j.mimic.joint] ?? 0) * j.mimic.multiplier + j.mimic.offset : q[j.name] ?? 0;
        if (v) out.multiply(this.rot.makeRotationAxis(this.axis.set(...j.axis!).normalize(), v));
      }
    }
    return out;
  }
  pos(link: string, q: Record<string, number>, base: string, out = new T.Vector3()) { return out.setFromMatrixPosition(this.fk(link, q, base)); }
}

/** Per robot joint: which human joint it corresponds to (for mapping lines). */
const PRIMA_MAP: Record<string, HandJoint> = {
  TH5: 'thumb-metacarpal', TH4: 'thumb-metacarpal', TH3: 'thumb-phalanx-proximal', TH2: 'thumb-phalanx-proximal', TH1: 'thumb-phalanx-distal',
  LF5: 'pinky-finger-metacarpal',
};
const FLEX_MAP: Record<string, HandJoint> = {
  WR1: 'wrist', WR2: 'wrist', TH4: 'thumb-metacarpal', TH3: 'thumb-metacarpal', TH2: 'thumb-phalanx-proximal', TH1: 'thumb-phalanx-distal',
  LF5: 'pinky-finger-metacarpal',
};
const FINGER = { FF: ['ix', 'index'], MF: ['md', 'middle'], RF: ['rg', 'ring'], LF: ['pk', 'pinky'] } as const;
for (const [r, [, h]] of Object.entries(FINGER)) {
  Object.assign(PRIMA_MAP, { [r + '4']: `${h}-finger-phalanx-proximal`, [r + '3']: `${h}-finger-phalanx-proximal`, [r + '2']: `${h}-finger-phalanx-intermediate`, [r + '1']: `${h}-finger-phalanx-distal` });
  Object.assign(FLEX_MAP, { [r + '4']: `${h}-finger-phalanx-proximal`, [r + '3']: `${h}-finger-phalanx-proximal`, [r + '2']: `${h}-finger-phalanx-intermediate`, [r + '1']: `${h}-finger-phalanx-distal` });
}
export const HUMAN_OF: Record<RobotModel, Record<string, HandJoint>> = { prima1: PRIMA_MAP, flex2: FLEX_MAP };

const PALM: Record<RobotModel, string> = { prima1: 'base_link', flex2: 'WR2_Link' };
const THUMB: Record<RobotModel, string[]> = { prima1: ['TH5', 'TH4', 'TH3', 'TH2', 'TH1'], flex2: ['TH4', 'TH3', 'TH2', 'TH1'] };
const TIPS = ['FF1_tip', 'MF1_tip', 'RF1_tip', 'LF1_tip'] as const;
const HUMAN_TIPS: HandJoint[] = ['index-finger-tip', 'middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip'];

export interface JointFollow {
  /** Robot joint name (URDF). */
  joint: string;
  /** Corresponding human joint (WebXR name). */
  human: HandJoint;
  /** Passive (mimic) joint: not commanded, follows its driver. */
  passive: boolean;
  /** Value the human pose asked for (radians, robot convention). */
  desired: number;
  /** Value the robot actually takes (after limits / couplings / IK). */
  value: number;
  /** How well this joint follows the human: 1 = fully, 0 = cannot follow. */
  follow: number;
}
export interface RetargetResult {
  /** Active-joint targets for `actor.rig.control.setPose(targets)` (all within limits). */
  targets: Record<string, number>;
  /** Every revolute robot joint (active and passive), with its human joint and follow value. */
  joints: JointFollow[];
  /** Robot-thumb-tip distance to its goal after the IK (metres, robot scale). */
  thumbError: number;
  /** Wrist motion the robot hand could not take itself (radians; the arm would): apply it to the hand's parent if needed. */
  wristResidual: { flex: number; dev: number; rot: number };
}

interface Model {
  kin: RobotKinematics; frame: T.Matrix4; scale: number;
  /** Thumb base (first thumb joint's link, URDF palm-link coords), human CMC (hand frame), robot/human thumb length ratio. */
  thumbBase: T.Vector3; humanCmc: T.Vector3; thumbScale: number;
}
/**
 * Where the robot thumb tip aims. 'palm': the human thumb tip scaled with the whole hand.
 * 'base': the human thumb vector (CMC → tip) re-rooted at the robot thumb base and scaled by
 * thumb length — for Flex 2, whose thumb sits further back than a human's and cannot reach the
 * palm-mapped goal (≈ 26 mm short). Pinches still snap onto the robot fingertips.
 */
const THUMB_ANCHOR: Record<RobotModel, 'palm' | 'base'> = { prima1: 'palm', flex2: 'base' };
const models: Partial<Record<RobotModel, Model>> = {};
let human: HandKinematics | undefined;

/** Register what retarget() needs. kit's preloadModelKit() does this for you. */
export function initRetarget(model: RobotModel, config: ControlConfig, humanKin: HandKinematics) {
  human ??= humanKin;
  if (models[model]) return;
  const kin = new RobotKinematics(config), palm = PALM[model];
  const p = (l: string) => kin.pos(l, {}, palm);
  const wrist = new T.Vector3(), mid = p('MF4_Link'), idx = p('FF4_Link'), pky = p('LF4_Link');
  const frame = handFrame(wrist, idx, mid, pky, 'right');
  // Prima 1: palm length matches. Flex 2: its wrist joint sits far behind the palm, so scale by
  // fingertip reach and anchor at the middle knuckle (same rule as overlayGhost).
  const scale = model === 'flex2' ? FLEX_HUMAN_SCALE : mid.length() / human.palmLength;
  frame.multiply(new T.Matrix4().makeTranslation(0, mid.length() - human.palmLength * scale, 0));
  // thumb base (first thumb joint) and length, robot and human, for the base-anchored thumb goal
  const baseLink = config.joints.find(j => j.name === THUMB[model][0])!.child;
  const thumbBase = p(baseLink);
  const hRest = (n: HandJoint) => new T.Vector3().setFromMatrixPosition(human!.rest[jointIndex(n)]);
  const humanCmc = hRest('thumb-metacarpal');
  const thumbScale = p('TH1_tip').distanceTo(thumbBase) / hRest('thumb-tip').distanceTo(humanCmc);
  models[model] = { kin, frame, scale, thumbBase, humanCmc, thumbScale };
}
/** Flex 2 ↔ human size ratio: wrist → middle fingertip 0.200 m (Flex 2 URDF zero pose) / 0.177 m (generic hand). */
export const FLEX_HUMAN_SCALE = .2 / .177;
export const retargetReady = (model: RobotModel) => !!models[model] && !!human;
/** Debug access: URDF kinematics, robot hand frame (URDF palm-link coords) and human→robot scale. */
export const retargetModel = (model: RobotModel) => models[model];

/**
 * Hand frame from four points (wrist, index / middle / little-finger knuckles): origin at the
 * wrist, +Y to the middle knuckle, +Z out of the palm, +X = Y×Z. Same convention as the ghost.
 */
export function handFrame(wrist: T.Vector3, indexMcp: T.Vector3, middleMcp: T.Vector3, pinkyMcp: T.Vector3, side: Side, out = new T.Matrix4()) {
  const y = middleMcp.clone().sub(wrist).normalize();
  const z = indexMcp.clone().sub(pinkyMcp).cross(y).multiplyScalar(side === 'right' ? 1 : -1).normalize();
  const x = y.clone().cross(z).normalize();
  z.crossVectors(x, y);
  return out.makeBasis(x, y, z).setPosition(wrist);
}

const ss = (a: number, b: number, x: number) => T.MathUtils.smoothstep(x, a, b);
const rot3 = new T.Matrix3();

/**
 * Map a human pose onto a robot hand. The result is side-independent (left robot hands in the
 * kit are exact mirrors of the right asset, with the same joint names and sign conventions), so
 * `side` only documents intent. Wrist channels map to Flex 2's WR1/WR2 when `wrist` is true
 * (default true); Prima 1 has no wrist joints.
 */
export function retarget(pose: HumanPose, model: RobotModel, side: Side = 'right', opts: { wrist?: boolean; pinchSnap?: boolean } = {}): RetargetResult {
  void side;
  const M = models[model];
  if (!M || !human) throw Error('retarget 未初始化：先 await preloadModelKit()');
  const { kin } = M, L = kin.limits, map = HUMAN_OF[model];
  const desired: Record<string, number> = {};
  const g = (c: keyof HumanPose) => pose[c] ?? 0;
  for (const [r, [h]] of Object.entries(FINGER)) {
    const mcp = g(`${h}_mcp` as keyof HumanPose), pip = g(`${h}_pip` as keyof HumanPose), dip = g(`${h}_dip` as keyof HumanPose), abd = g(`${h}_abd` as keyof HumanPose);
    if (model === 'prima1') Object.assign(desired, { [r + '4']: mcp, [r + '3']: abd, [r + '2']: pip, [r + '1']: dip });
    else Object.assign(desired, { [r + '4']: abd, [r + '3']: mcp, [r + '2']: (pip + dip) / 2, [r + '1']: (pip + dip) / 2 });
  }
  desired.LF5 = g('arch') * .9;
  const useWrist = opts.wrist ?? true;
  if (model === 'flex2') { desired.WR1 = useWrist ? -g('wr_flex') : 0; desired.WR2 = useWrist ? g('wr_dev') : 0; }
  // thumb: analytic first guess, then IK on the tip
  if (model === 'prima1') Object.assign(desired, { TH5: g('th_opp') * .95, TH4: g('th_abd') * .6, TH3: g('th_mcp') + .25 * g('th_opp'), TH2: 0, TH1: g('th_ip') });
  else Object.assign(desired, { TH4: g('th_opp') * .95, TH3: .3 * Math.max(0, g('th_opp')) - .4 * Math.min(0, g('th_abd')), TH2: g('th_mcp') + .2 * g('th_opp'), TH1: g('th_ip') });

  const q: Record<string, number> = {};
  const clampJ = (n: string, v: number) => L[n] ? T.MathUtils.clamp(v, L[n][0], L[n][1]) : v;
  for (const [n, v] of Object.entries(desired)) q[n] = clampJ(n, v);

  // human thumb tip / finger tips in the human hand frame → robot palm-link frame
  const hj = human.solve(pose);
  const hp = (n: HandJoint) => new T.Vector3().setFromMatrixPosition(hj[jointIndex(n)]);
  const toRobot = (v: T.Vector3) => v.multiplyScalar(M.scale).applyMatrix4(M.frame);
  const palm = PALM[model];
  let goal = THUMB_ANCHOR[model] === 'palm' ? toRobot(hp('thumb-tip'))
    : hp('thumb-tip').sub(M.humanCmc).multiplyScalar(M.thumbScale).applyMatrix3(rot3.setFromMatrix4(M.frame)).add(M.thumbBase);
  if (opts.pinchSnap ?? true) {
    const ht = hp('thumb-tip'); let wsum = 0; const snap = new T.Vector3();
    HUMAN_TIPS.forEach((n, i) => {
      const d = ht.distanceTo(hp(n)) / human!.palmLength;
      const w = 1 - ss(.1, .2, d); // full snap below ~9 mm, none above ~18 mm (human scale)
      if (w > 0) { snap.addScaledVector(kin.pos(TIPS[i], q, palm), w); wsum += w; }
    });
    if (wsum > 0) goal = goal.lerp(snap.multiplyScalar(1 / wsum), Math.min(1, wsum));
  }
  const thumb = THUMB[model], q0 = thumb.map(n => q[n]);
  const tipErr = () => kin.pos('TH1_tip', q, palm).distanceTo(goal);
  // damped least squares, numeric Jacobian
  const lambda = .02, reg = .0004, eps = 1e-3;
  for (let it = 0; it < 10; it++) {
    const p0 = kin.pos('TH1_tip', q, palm), e = goal.clone().sub(p0);
    if (e.length() < 5e-4) break;
    const Jc: T.Vector3[] = thumb.map(n => { const v = q[n]; q[n] = v + eps; const p = kin.pos('TH1_tip', q, palm); q[n] = v; return p.sub(p0).multiplyScalar(1 / eps); });
    // solve (JᵀJ + λ²I + reg) dq = Jᵀe − reg (q − q0) with a small gradient-descent-free Cholesky (n ≤ 5)
    const n = thumb.length, A = Array.from({ length: n }, () => new Array(n).fill(0)), b = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) A[i][j] = Jc[i].dot(Jc[j]) + (i === j ? lambda * lambda * .01 + reg : 0);
      b[i] = Jc[i].dot(e) - reg * (q[thumb[i]] - q0[i]);
    }
    const dq = solveSym(A, b);
    thumb.forEach((nm, i) => { q[nm] = clampJ(nm, q[nm] + T.MathUtils.clamp(dq[i], -.4, .4)); });
  }
  const thumbError = tipErr();
  const thumbFollow = 1 - ss(.006, .03, thumbError);

  const targets: Record<string, number> = {};
  const joints: JointFollow[] = [];
  for (const j of kin.config.joints) {
    if (j.type !== 'revolute') continue;
    const n = j.name, passive = !!j.mimic;
    const value = passive ? q[j.mimic!.joint] * j.mimic!.multiplier + j.mimic!.offset : q[n] ?? 0;
    if (!passive) targets[n] = value;
    let follow: number, want = desired[n] ?? 0;
    if (thumb.includes(n)) follow = thumbFollow;
    else if (model === 'flex2' && /^[FMRL]F[12]$/.test(n)) {
      // PIP and DIP are coupled 1:1 and commanded at their mean: each is compared with its own
      // human joint, softly (a curled fist still reads as a fist), so the coupling shows.
      const h = FINGER[n.slice(0, 2) as keyof typeof FINGER][0];
      want = g(`${h}_${n[2] === '2' ? 'pip' : 'dip'}` as keyof HumanPose);
      follow = 1 - ss(.15, .8, Math.abs(want - value));
    } else follow = 1 - ss(.05, .4, Math.abs(want - value));
    if (model === 'flex2' && /^WR/.test(n) && !useWrist) follow = 0;
    joints.push({ joint: n, human: map[n], passive, desired: want, value, follow });
  }
  const wristResidual = model === 'prima1' || !useWrist
    ? { flex: g('wr_flex'), dev: g('wr_dev'), rot: g('wr_rot') }
    : { flex: g('wr_flex') + targets.WR1, dev: g('wr_dev') - targets.WR2, rot: g('wr_rot') };
  return { targets, joints, thumbError, wristResidual };
}

function solveSym(A: number[][], b: number[]) {
  const n = b.length, Lm = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = A[i][j];
    for (let k = 0; k < j; k++) s -= Lm[i][k] * Lm[j][k];
    Lm[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / Lm[j][j];
  }
  const y = new Array(n).fill(0), x = new Array(n).fill(0);
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= Lm[i][k] * y[k]; y[i] = s / Lm[i][i]; }
  for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= Lm[k][i] * x[k]; x[i] = s / Lm[i][i]; }
  return x;
}
