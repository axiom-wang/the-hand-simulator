// Human hand model for the 人手虚影 (ghost hand): pose channels, forward kinematics
// over the 25 WebXR hand joints, and the clip format / player.
// Pure math on top of three (no DOM, no loaders), so tools can run it in node too.
import * as T from 'three';

export type Side = 'left' | 'right';

/** The 25 WebXR hand joints, in WebXR order. */
export const HAND_JOINTS = [
  'wrist',
  'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip',
  'index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip',
  'middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip',
  'ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip',
  'pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip',
] as const;
export type HandJoint = typeof HAND_JOINTS[number];
/** Parent joint index per joint (wrist = -1). Finger metacarpals hang off the wrist. */
export const JOINT_PARENT: readonly number[] = HAND_JOINTS.map((n, i) => i === 0 ? -1 : n.endsWith('metacarpal') ? 0 : i - 1);
export const jointIndex = (name: HandJoint) => HAND_JOINTS.indexOf(name);

/**
 * Pose channels, all radians except tx/ty/tz (metres). Missing channel = 0.
 * 0 everywhere = the asset's rest pose: an open, relaxed-flat hand.
 *
 * Thumb:  th_opp  opposition swing at the CMC (thumb swings from beside the index to in front of the palm, pad turning toward the fingers)
 *         th_abd  radial abduction at the CMC, in the palm plane (+ = away from the index)
 *         th_mcp, th_ip  flexion (+ = toward the palm)
 * Fingers (ix index, md middle, rg ring, pk pinky):
 *         *_mcp, *_pip, *_dip  flexion (+ = toward the palm)
 *         *_abd  abduction at the MCP (+ = toward the thumb side, for both hands)
 * Palm:   arch    palm cupping: ring and little-finger metacarpals fold toward the palm (0 … 0.6)
 * Wrist:  wr_flex (+ = palmar flexion), wr_dev (+ = radial deviation), wr_rot (+ = pronation),
 *         tx, ty, tz  wrist translation in the hand frame of the holder (metres).
 * Mirror rule: one pose means the same anatomical posture on a left and a right hand.
 */
export const CHANNELS = [
  'th_opp', 'th_abd', 'th_mcp', 'th_ip',
  'ix_abd', 'ix_mcp', 'ix_pip', 'ix_dip',
  'md_abd', 'md_mcp', 'md_pip', 'md_dip',
  'rg_abd', 'rg_mcp', 'rg_pip', 'rg_dip',
  'pk_abd', 'pk_mcp', 'pk_pip', 'pk_dip',
  'arch', 'wr_flex', 'wr_dev', 'wr_rot', 'tx', 'ty', 'tz',
] as const;
export type Channel = typeof CHANNELS[number];
export type HumanPose = Partial<Record<Channel, number>>;
export const FINGERS = ['ix', 'md', 'rg', 'pk'] as const;
export type Finger = typeof FINGERS[number];

/** Anatomical range per channel; poses are clamped to it. */
export const RANGE: Record<Channel, [number, number]> = {
  th_opp: [-.6, 1.7], th_abd: [-.6, .9], th_mcp: [-.3, 1.2], th_ip: [-.35, 1.5],
  ix_abd: [-.45, .45], ix_mcp: [-.45, 1.65], ix_pip: [-.1, 1.95], ix_dip: [-.2, 1.45],
  md_abd: [-.45, .45], md_mcp: [-.45, 1.65], md_pip: [-.1, 1.95], md_dip: [-.2, 1.45],
  rg_abd: [-.45, .45], rg_mcp: [-.45, 1.65], rg_pip: [-.1, 1.95], rg_dip: [-.2, 1.45],
  pk_abd: [-.5, .45], pk_mcp: [-.45, 1.65], pk_pip: [-.1, 1.95], pk_dip: [-.2, 1.45],
  arch: [0, .6], wr_flex: [-1.2, 1.3], wr_dev: [-.45, .6], wr_rot: [-2.7, 2.7], tx: [-2, 2], ty: [-2, 2], tz: [-2, 2],
};
export const clampPose = (p: HumanPose): HumanPose => {
  const o: HumanPose = {};
  for (const [k, v] of Object.entries(p) as [Channel, number][]) if (RANGE[k]) o[k] = T.MathUtils.clamp(v, RANGE[k][0], RANGE[k][1]);
  return o;
};
/** Linear blend of two poses (missing channels count as 0). */
export function mixPose(a: HumanPose, b: HumanPose, w: number, out: HumanPose = {}): HumanPose {
  for (const c of CHANNELS) { const x = a[c] ?? 0, y = b[c] ?? 0; if (x || y) out[c] = x + (y - x) * w; else delete out[c]; }
  return out;
}

const sideSign = (s: Side) => s === 'right' ? 1 : -1;

/**
 * Wrist transform of a pose in the hand frame (see HandKinematics): rotation about the
 * wrist joint (pronation outermost, then flexion, then deviation) plus tx/ty/tz.
 */
export function wristTransform(pose: HumanPose, side: Side, pos = new T.Vector3(), quat = new T.Quaternion()) {
  const s = sideSign(side);
  const qr = new T.Quaternion().setFromAxisAngle(Y, s * (pose.wr_rot ?? 0));
  const qf = new T.Quaternion().setFromAxisAngle(X, pose.wr_flex ?? 0);
  const qd = new T.Quaternion().setFromAxisAngle(Z, -s * (pose.wr_dev ?? 0));
  quat.copy(qr).multiply(qf).multiply(qd);
  pos.set(pose.tx ?? 0, pose.ty ?? 0, pose.tz ?? 0);
  return { pos, quat };
}
const X = new T.Vector3(1, 0, 0), Y = new T.Vector3(0, 1, 0), Z = new T.Vector3(0, 0, 1);

/** Rest transform of one joint in the asset's armature space. */
export interface BindJoint { pos: T.Vector3; quat: T.Quaternion }

type Rot = { axis: T.Vector3; ch: Channel; k: number };
/** How far in front of the little-finger knuckle the opposition axis aims (metres). */
const OPP_REACH = .045;

/**
 * Forward kinematics of the WebXR hand.
 *
 * HAND FRAME (used everywhere in the kit): origin at the wrist joint; +Y from the wrist to
 * the middle-finger knuckle (MCP); +Z out of the palm (palmar normal); +X = Y × Z, which
 * is the thumb side on a right hand and the little-finger side on a left hand.
 */
export class HandKinematics {
  /** Hand frame expressed in armature space. */
  readonly frame = new T.Matrix4();
  /** Rest matrices in the hand frame, per joint. */
  readonly rest: T.Matrix4[];
  /** Length wrist → middle MCP in metres (hand scale reference). */
  readonly palmLength: number;
  readonly side: Side;
  private local: T.Matrix4[];
  private rots: Rot[][];
  private tmp = new T.Matrix4(); private q = new T.Quaternion();

  constructor(bind: BindJoint[], side: Side) {
    this.side = side;
    const s = sideSign(side);
    const P = (n: HandJoint) => bind[jointIndex(n)].pos;
    const wrist = P('wrist');
    const yAxis = P('middle-finger-phalanx-proximal').clone().sub(wrist).normalize();
    const radial = P('index-finger-phalanx-proximal').clone().sub(P('pinky-finger-phalanx-proximal'));
    const zAxis = radial.clone().cross(yAxis).multiplyScalar(s).normalize();
    const xAxis = yAxis.clone().cross(zAxis).normalize();
    zAxis.crossVectors(xAxis, yAxis).normalize();
    this.frame.makeBasis(xAxis, yAxis, zAxis).setPosition(wrist);
    this.palmLength = P('middle-finger-phalanx-proximal').distanceTo(wrist);
    const inv = this.frame.clone().invert();
    this.rest = bind.map(b => inv.clone().multiply(new T.Matrix4().compose(b.pos, b.quat, new T.Vector3(1, 1, 1))));
    this.local = this.rest.map((m, i) => JOINT_PARENT[i] < 0 ? m.clone() : this.rest[JOINT_PARENT[i]].clone().invert().multiply(m));

    // Axes are defined in the hand frame at rest, then stored in each joint's local frame.
    const pos = (i: number) => new T.Vector3().setFromMatrixPosition(this.rest[i]);
    const dir = (i: number) => pos(i + 1).sub(pos(i)).normalize();
    const palmar = new T.Vector3(0, 0, 1), rad = new T.Vector3(s, 0, 0);
    const toLocal = (i: number, a: T.Vector3) => a.clone().normalize().applyQuaternion(new T.Quaternion().setFromRotationMatrix(this.rest[i]).invert());
    const cross = (a: T.Vector3, b: T.Vector3) => a.clone().cross(b);
    this.rots = HAND_JOINTS.map(() => []);
    const J = jointIndex;
    // Fingers: abduction (outer) then flexion, per joint.
    for (const [f, name] of [['ix', 'index'], ['md', 'middle'], ['rg', 'ring'], ['pk', 'pinky']] as const) {
      const mcp = J(`${name}-finger-phalanx-proximal` as HandJoint);
      for (const [k, ch] of [[0, 'mcp'], [1, 'pip'], [2, 'dip']] as const) {
        const i = mcp + k, d = dir(i);
        if (k === 0) this.rots[i].push({ axis: toLocal(i, cross(d, rad)), ch: `${f}_abd` as Channel, k: 1 });
        this.rots[i].push({ axis: toLocal(i, cross(d, palmar)), ch: `${f}_${ch}` as Channel, k: 1 });
      }
    }
    // Palm arch: little and ring metacarpals fold toward the palm; the little ray also rolls toward the thumb.
    const pm = J('pinky-finger-metacarpal'), rm = J('ring-finger-metacarpal');
    this.rots[pm].push({ axis: toLocal(pm, cross(dir(pm), rad)), ch: 'arch', k: .3 }, { axis: toLocal(pm, cross(dir(pm), palmar)), ch: 'arch', k: .6 });
    this.rots[rm].push({ axis: toLocal(rm, cross(dir(rm), palmar)), ch: 'arch', k: .3 });
    // Thumb CMC: opposition swing about an axis along the hand (radial → palmar), then radial abduction.
    const tm = J('thumb-metacarpal');
    // The opposition axis is oblique: it carries the thumb tip from rest toward a point in front of the
    // little-finger knuckle (swing to the palm side + flexion across the palm in one rotation).
    const cmc = pos(tm), tipRest = pos(J('thumb-tip')).sub(cmc);
    const toward = pos(J('pinky-finger-phalanx-proximal')).addScaledVector(palmar, OPP_REACH).sub(cmc);
    this.rots[tm].push({ axis: toLocal(tm, cross(tipRest, toward)), ch: 'th_opp', k: 1 },
      { axis: toLocal(tm, cross(dir(tm), rad)), ch: 'th_abd', k: 1 });
    // Thumb MCP / IP flexion: toward the thumb's own pad side (WebXR joint frames: +Y is the nail side).
    for (const [i, ch] of [[tm + 1, 'th_mcp'], [tm + 2, 'th_ip']] as const) {
      const pad = new T.Vector3(0, -1, 0).applyQuaternion(new T.Quaternion().setFromRotationMatrix(this.rest[i]));
      this.rots[i].push({ axis: toLocal(i, cross(dir(i), pad)), ch, k: 1 });
    }
  }

  /**
   * Joint matrices in the hand frame for a pose (wrist channels not included: they move the
   * whole hand, see wristTransform). `out` receives 25 matrices.
   */
  solve(pose: HumanPose, out: T.Matrix4[] = HAND_JOINTS.map(() => new T.Matrix4())) {
    for (let i = 0; i < HAND_JOINTS.length; i++) {
      const p = JOINT_PARENT[i];
      const m = out[i];
      if (p < 0) m.copy(this.local[i]); else m.multiplyMatrices(out[p], this.local[i]);
      for (const r of this.rots[i]) {
        const a = T.MathUtils.clamp(pose[r.ch] ?? 0, RANGE[r.ch][0], RANGE[r.ch][1]) * r.k;
        if (a) m.multiply(this.tmp.makeRotationFromQuaternion(this.q.setFromAxisAngle(r.axis, a)));
      }
    }
    return out;
  }
  /** Joint positions (hand frame) for a pose, wrist channels included. */
  positions(pose: HumanPose, withWrist = true) {
    const ms = this.solve(pose);
    const w = withWrist ? wristTransform(pose, this.side) : null;
    return ms.map(m => {
      const v = new T.Vector3().setFromMatrixPosition(m);
      return w ? v.applyQuaternion(w.quat).add(w.pos) : v;
    });
  }
}

// ───────────────────────── clips ─────────────────────────

export interface ClipKey { t: number; p: HumanPose }
export interface HumanClip {
  /** Seconds. */
  duration: number;
  loop?: boolean;
  /** Channels shared by every key; a key's own values override them. */
  base?: HumanPose;
  keys: ClipKey[];
  source?: string; note?: string;
}
export interface HumanClipFile { version: number; source: string; clips: Record<string, HumanClip> }

/** A clip pre-processed for sampling: monotone cubic (PCHIP) per channel, so no overshoot. */
export class CompiledClip {
  readonly channels: Channel[];
  private times: number[];
  private values: number[][]; // [channel][key]
  private slopes: number[][];
  readonly name: string; readonly clip: HumanClip;
  constructor(name: string, clip: HumanClip) {
    this.name = name; this.clip = clip;
    const keys = [...clip.keys].sort((a, b) => a.t - b.t);
    const set = new Set<Channel>(Object.keys(clip.base ?? {}) as Channel[]);
    for (const k of keys) for (const c of Object.keys(k.p) as Channel[]) set.add(c);
    this.channels = CHANNELS.filter(c => set.has(c));
    this.times = keys.map(k => k.t);
    this.values = this.channels.map(c => keys.map(k => k.p[c] ?? clip.base?.[c] ?? 0));
    this.slopes = this.values.map(v => pchip(this.times, v, !!clip.loop, clip.duration));
  }
  get duration() { return this.clip.duration; }
  sample(time: number, out: HumanPose = {}) {
    const n = this.times.length, D = this.clip.duration;
    let t = this.clip.loop ? ((time % D) + D) % D : T.MathUtils.clamp(time, 0, D);
    for (const c of CHANNELS) delete out[c];
    if (n === 1 || t <= this.times[0] && !this.clip.loop) { this.channels.forEach((c, i) => out[c] = this.values[i][0]); return out; }
    // segment (wraps for loops: last key → first key + D)
    let i = this.times.findIndex((x, k) => k < n - 1 && t >= x && t < this.times[k + 1]);
    let t0: number, t1: number, a: number, b: number;
    if (i < 0) {
      if (!this.clip.loop || t >= this.times[n - 1]) { // after last key
        if (!this.clip.loop) { this.channels.forEach((c, k) => out[c] = this.values[k][n - 1]); return out; }
        i = n - 1; t0 = this.times[n - 1]; t1 = this.times[0] + D;
      } else { i = n - 1; t0 = this.times[n - 1] - D; t1 = this.times[0]; }
      a = n - 1; b = 0;
    } else { t0 = this.times[i]; t1 = this.times[i + 1]; a = i; b = i + 1; }
    const h = t1 - t0, u = h > 0 ? (t - t0) / h : 0;
    const h00 = (1 + 2 * u) * (1 - u) * (1 - u), h10 = u * (1 - u) * (1 - u), h01 = u * u * (3 - 2 * u), h11 = u * u * (u - 1);
    this.channels.forEach((c, k) => {
      const v = this.values[k], m = this.slopes[k];
      out[c] = h00 * v[a] + h10 * h * m[a] + h01 * v[b] + h11 * h * m[b];
    });
    return out;
  }
}

/** Fritsch–Carlson monotone slopes. Non-looping clips start and end at rest (zero slope). */
function pchip(t: number[], v: number[], loop: boolean, period: number) {
  const n = t.length, m = new Array(n).fill(0);
  if (n < 2) return m;
  const seg = (k: number): [number, number] => {
    // segment k → k+1, wrapping for loops (k = n-1 → 0)
    if (k < n - 1) return [t[k + 1] - t[k], (v[k + 1] - v[k]) / Math.max(1e-6, t[k + 1] - t[k])];
    const h = t[0] + period - t[n - 1];
    return [h, h > 1e-6 ? (v[0] - v[n - 1]) / h : 0];
  };
  for (let k = 0; k < n; k++) {
    if (!loop && (k === 0 || k === n - 1)) continue;
    const [h0, d0] = seg(k === 0 ? n - 1 : k - 1), [h1, d1] = seg(k);
    if (d0 * d1 <= 0) continue;
    const w1 = 2 * h1 + h0, w2 = h1 + 2 * h0;
    m[k] = (w1 + w2) / (w1 / d0 + w2 / d1);
  }
  return m;
}

/**
 * Plays human clips: queue, loop/hold, cross-fade. Call update(dt) once per frame and
 * read `pose` (or the return value).
 */
export class ClipPlayer {
  readonly pose: HumanPose = {};
  clip = ''; t = 0; rate = 1;
  /** Clip to fall back to (looping) after the queue; null = hold the last frame. */
  idle: string | null = 'relaxed';
  /** Called with the clip name each time a non-looping clip reaches its end. */
  readonly onEnd: ((name: string) => void)[] = [];
  private queue: { name: string; rate: number }[] = [];
  private from: HumanPose | null = null; private blendT = 1; private blendDur = .5;
  private compiled = new Map<string, CompiledClip>();
  private scratch: HumanPose = {};
  readonly clips: Record<string, HumanClip>;
  constructor(clips: Record<string, HumanClip>) {
    this.clips = clips;
    for (const [k, c] of Object.entries(clips)) this.compiled.set(k, new CompiledClip(k, c));
  }
  has(name: string) { return this.compiled.has(name); }
  duration(name = this.clip) { return this.compiled.get(name)?.duration ?? 0; }
  /**
   * Play clips in order, then fall back to `idle` (default: keep the current idle; pass null to hold
   * the last frame). `blend` = cross-fade seconds from the current pose.
   */
  play(names: string | (string | { name: string; rate?: number })[], opts: { idle?: string | null; blend?: number; rate?: number } = {}) {
    const list = typeof names === 'string' ? [names] : names;
    this.queue = list.map(n => typeof n === 'string' ? { name: n, rate: opts.rate ?? 1 } : { name: n.name, rate: n.rate ?? opts.rate ?? 1 });
    for (const q of this.queue) if (!this.compiled.has(q.name)) throw Error('未知的人手动作片段 ' + q.name);
    if (opts.idle !== undefined) this.idle = opts.idle;
    this.blendDur = opts.blend ?? .5;
    this.next();
  }
  /** Freeze at a clip time (rate 0). */
  hold(name: string, t: number, blend = 0) { this.queue = []; this.start({ name, rate: 0 }, blend); this.t = t; this.update(0); }
  /** Stop clip playback and hold an explicit pose (e.g. live webcam). */
  set(pose: HumanPose) { this.queue = []; this.clip = ''; this.from = null; for (const c of CHANNELS) delete this.pose[c]; Object.assign(this.pose, pose); }
  private next() {
    const n = this.queue.shift() ?? (this.idle ? { name: this.idle, rate: 1 } : null);
    if (!n) { this.rate = 0; return; }
    this.start(n, this.blendDur);
  }
  private start(n: { name: string; rate: number }, blend: number) {
    this.from = { ...this.pose }; this.blendT = blend > 0 && this.clip ? 0 : 1; this.blendDur = Math.max(blend, 1e-3);
    this.clip = n.name; this.rate = n.rate; this.t = 0;
  }
  update(dt: number): HumanPose {
    const c = this.compiled.get(this.clip);
    if (!c) return this.pose;
    this.t += dt * this.rate;
    if (this.t >= c.duration && this.rate > 0 && !c.clip.loop) {
      const name = this.clip;
      this.t = c.duration;
      if (this.queue.length || (this.idle && this.idle !== name)) { this.onEnd.forEach(f => f(name)); c.sample(this.t, this.pose); this.next(); return this.update(0); }
      if (this.rate > 0) { this.rate = 0; this.onEnd.forEach(f => f(name)); }
    }
    const target = c.sample(this.t, this.scratch);
    if (this.from && this.blendT < 1) {
      this.blendT = Math.min(1, this.blendT + dt / this.blendDur);
      const w = this.blendT * this.blendT * (3 - 2 * this.blendT);
      mixPose(this.from, target, w, this.pose);
    } else { for (const k of CHANNELS) delete this.pose[k]; Object.assign(this.pose, target); }
    return this.pose;
  }
}
