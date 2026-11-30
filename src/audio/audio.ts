/**
 * audio.ts — procedural sound for 《给你一只机械手》The Hand Simulator.
 *
 * No samples: everything is synthesised at runtime with the Web Audio API.
 * Brief: precise, tactile, dry, high-quality — industrial-design restraint, never "arcade".
 *
 * Signal flow
 *   voices → bus (sfx | ui | servo | music | guitar) ──┬──────────────→ master (level × mute)
 *                                                      └→ send → room ─┘   → sub-HPF → compressor → destination
 *                                                                                         └→ MediaStreamDestination (lazy)
 *   guitar voices → body convolver (synthetic guitar-body IR) → guitar bus
 *
 * Expensive material (Karplus–Strong strings, modal impact banks, crackle/fibre beds, egg/orange/
 * tool-changer one-shots) is rendered offline in plain JS into AudioBuffers and cached. At runtime
 * most sounds cost one AudioBufferSourceNode plus one or two filter/gain nodes, and every one-shot
 * disconnects its whole sub-graph on `ended`. Continuous loops (servo, peel) are torn down when idle.
 */
import type { HandId } from '../hands/types';
import type { PropMaterial } from '../physics/world';

export type Tone = 'normal' | 'muted' | 'metal';
type UiKind = 'tick' | 'hover' | 'select' | 'confirm' | 'back' | 'swap' | 'shutter';

/** master level before the compressor (its auto make-up gain adds ~+5 dB back) */
const MASTER = 0.6;
/** hard cap on concurrently alive one-shot voices */
const MAX_VOICES = 80;
const TAU = Math.PI * 2;

const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const rnd = (a = 0, b = 1): number => a + Math.random() * (b - a);
const fin = (x: number, d = 0): number => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Offline DSP helpers (plain JS, used only while rendering cached buffers)
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** RBJ biquad, transposed direct form II. */
class Bq {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private z1 = 0;
  private z2 = 0;
  constructor(private readonly sr: number) {}
  set(type: 'lp' | 'hp' | 'bp', f: number, q: number): this {
    const w = (TAU * clamp(f, 10, this.sr * 0.45)) / this.sr;
    const cs = Math.cos(w);
    const al = Math.sin(w) / (2 * q);
    const a0 = 1 + al;
    let b0: number, b1: number, b2: number;
    if (type === 'lp') {
      b0 = (1 - cs) / 2;
      b1 = 1 - cs;
      b2 = b0;
    } else if (type === 'hp') {
      b0 = (1 + cs) / 2;
      b1 = -(1 + cs);
      b2 = b0;
    } else {
      b0 = al; // constant 0 dB peak band-pass
      b1 = 0;
      b2 = -al;
    }
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = (-2 * cs) / a0;
    this.a2 = (1 - al) / a0;
    return this;
  }
  run(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

/** Peak-normalise in place. */
function norm(d: Float32Array, peak: number): void {
  let m = 0;
  for (let i = 0; i < d.length; i++) {
    const a = Math.abs(d[i]);
    if (a > m) m = a;
  }
  if (m > 1e-9) {
    const k = peak / m;
    for (let i = 0; i < d.length; i++) d[i] *= k;
  }
}

/** Raised-cosine fade over the last n samples (guarantees click-free ends). */
function fadeTail(d: Float32Array, n: number): void {
  const L = d.length;
  const m = Math.min(n, L);
  for (let i = 0; i < m; i++) d[L - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / m);
}

function dcBlock(d: Float32Array, sr: number, fc: number): void {
  const R = Math.exp((-TAU * fc) / sr);
  let x1 = 0;
  let y1 = 0;
  for (let i = 0; i < d.length; i++) {
    const x = d[i];
    const y = x - x1 + R * y1;
    x1 = x;
    y1 = y;
    d[i] = y;
  }
}

/**
 * Add an exponentially decaying sinusoid (one resonant mode) at t0.
 * Pitch glides exponentially from f0 to f1 with time constant gt; optional soft attack.
 */
function ring(
  d: Float32Array, sr: number, t0: number, f0: number, tau: number, amp: number,
  att = 0, f1 = f0, gt = 0.01,
): void {
  if (Math.max(f0, f1) > sr * 0.47) return;
  const i0 = Math.max(0, Math.floor(t0 * sr));
  const n = Math.min(d.length - i0, Math.ceil(tau * sr * 7) + Math.ceil(att * sr * 3));
  const k = Math.exp(-1 / (tau * sr));
  const ka = att > 0 ? Math.exp(-1 / (att * sr)) : 0;
  const kg = Math.exp(-1 / (gt * sr));
  const w = TAU / sr;
  let e = amp;
  let a = 1;
  let ph = 0;
  let df = f0 - f1;
  for (let i = 0; i < n; i++) {
    ph += w * (f1 + df);
    df *= kg;
    a *= ka;
    d[i0 + i] += e * (1 - a) * Math.sin(ph);
    e *= k;
  }
}

/** Add an exponentially decaying, optionally high/low-passed noise burst at t0. */
function burst(d: Float32Array, sr: number, t0: number, tau: number, amp: number, hp: number, lp: number): void {
  const i0 = Math.max(0, Math.floor(t0 * sr));
  const n = Math.min(d.length - i0, Math.ceil(tau * sr * 7) + 4);
  if (n <= 0) return;
  const h = hp > 0 ? new Bq(sr).set('hp', hp, 0.707) : null;
  const l = lp > 0 ? new Bq(sr).set('lp', lp, 0.707) : null;
  const k = Math.exp(-1 / (tau * sr));
  let e = amp;
  for (let i = 0; i < n; i++) {
    let x = (Math.random() * 2 - 1) * e;
    if (h) x = h.run(x);
    if (l) x = l.run(x);
    d[i0 + i] += x;
    e *= k;
  }
}

/** Poisson-process interval (s) for a given event rate (1/s). */
const poisson = (rate: number): number => -Math.log(1 - Math.random()) / rate;

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Materials — modal impact synthesis
// ─────────────────────────────────────────────────────────────────────────────────────────────

interface Modal {
  len: number;
  /** resonant modes: [Hz, amplitude decay τ (s), amplitude] */
  modes: [number, number, number][];
  /** mode attack (s) — soft bodies don't ring instantly */
  att: number;
  /** contact noise: decay τ, level, high-pass, low-pass */
  nTau: number;
  nAmp: number;
  nHp: number;
  nLp: number;
  /** initial pitch overshoot ratio (soft bodies stiffen as they compress) */
  glide: number;
  /** per-variant frequency spread */
  jit: number;
  /** micro-bounces baked into the hit: [delay s, relative level] */
  bounce: [number, number][];
  /** loudness trim */
  gain: number;
}

const MAT: Record<PropMaterial, Modal> = {
  // eggshell: thin and hollow — a low cavity mode under two short shell modes, crisp papery click
  shell: {
    len: 0.09, modes: [[640, 0.012, 0.35], [1180, 0.01, 0.7], [2750, 0.006, 0.5], [4900, 0.003, 0.3]],
    att: 0.0002, nTau: 0.0012, nAmp: 0.5, nHp: 2000, nLp: 9000, glide: 0, jit: 0.06, bounce: [], gain: 0.7,
  },
  // ceramic: stiff, low-loss — sparse inharmonic modes; a near-unison pair beats for a living ring
  ceramic: {
    len: 0.7,
    modes: [[1320, 0.06, 0.3], [2380, 0.22, 0.8], [2384, 0.2, 0.4], [3950, 0.14, 0.55], [6170, 0.08, 0.4], [8450, 0.045, 0.25]],
    att: 0.0001, nTau: 0.0008, nAmp: 0.5, nHp: 3000, nLp: 16000, glide: 0, jit: 0.02, bounce: [], gain: 0.6,
  },
  // wood: heavily damped low modes — a dull knock
  wood: {
    len: 0.16, modes: [[410, 0.028, 1], [960, 0.016, 0.55], [1720, 0.009, 0.35], [2650, 0.005, 0.25]],
    att: 0.0004, nTau: 0.002, nAmp: 0.45, nHp: 300, nLp: 3000, glide: 0.02, jit: 0.05, bounce: [], gain: 0.85,
  },
  // peanut: tiny, dry, high, almost no ring; a hint of a second tap
  peanut: {
    len: 0.04, modes: [[2900, 0.004, 0.5], [4700, 0.0025, 0.4], [1600, 0.003, 0.2]],
    att: 0.0001, nTau: 0.0008, nAmp: 0.8, nHp: 2500, nLp: 11000, glide: 0, jit: 0.12, bounce: [[0.011, 0.25]], gain: 0.5,
  },
  // pen: hard plastic barrel — bright clack with baked-in micro-bounces (cartridge rattle)
  pen: {
    len: 0.11, modes: [[1850, 0.02, 0.7], [3350, 0.016, 0.6], [5600, 0.01, 0.4], [7900, 0.006, 0.25]],
    att: 0.0001, nTau: 0.001, nAmp: 0.7, nHp: 1800, nLp: 14000, glide: 0, jit: 0.07,
    bounce: [[0.012, 0.4], [0.026, 0.18], [0.037, 0.08]], gain: 0.65,
  },
  // orange: soft heavy fruit — low thump with a little pitch sag, slow attack, no click
  orange: {
    len: 0.14, modes: [[135, 0.035, 1], [290, 0.022, 0.45], [620, 0.01, 0.15]],
    att: 0.003, nTau: 0.006, nAmp: 0.35, nHp: 80, nLp: 900, glide: 0.25, jit: 0.08, bounce: [], gain: 1.0,
  },
  // generic plastic: short, clicky, mid-high modes
  plastic: {
    len: 0.07, modes: [[1250, 0.01, 0.35], [2600, 0.011, 0.7], [4300, 0.007, 0.5], [6800, 0.004, 0.25]],
    att: 0.0001, nTau: 0.0009, nAmp: 0.75, nHp: 1500, nLp: 12000, glide: 0, jit: 0.06, bounce: [[0.009, 0.2]], gain: 0.6,
  },
  // metal: a clean ping — long-ringing inharmonic modes, very short contact noise
  metal: {
    len: 1.0, modes: [[1890, 0.22, 0.3], [3150, 0.45, 1], [5480, 0.3, 0.5], [8120, 0.17, 0.3], [10900, 0.09, 0.15]],
    att: 0.0001, nTau: 0.0006, nAmp: 0.35, nHp: 4000, nLp: 16000, glide: 0, jit: 0.03, bounce: [], gain: 0.5,
  },
  // peel: soft papery tap — mostly band-limited noise, barely any resonance
  peel: {
    len: 0.06, modes: [[560, 0.008, 0.25], [1500, 0.005, 0.2]],
    att: 0.001, nTau: 0.006, nAmp: 0.8, nHp: 700, nLp: 4000, glide: 0, jit: 0.1, bounce: [], gain: 0.55,
  },
};

function renderModal(m: Modal, sr: number) {
  const d = new Float32Array(Math.ceil(m.len * sr));
  const hits: [number, number][] = [[0, 1]];
  for (const [bt, ba] of m.bounce) hits.push([bt * rnd(0.8, 1.25), ba * rnd(0.7, 1.2)]);
  const modes = m.modes.map(([f, tau, a]): [number, number, number] => [
    f * (1 + m.jit * rnd(-1, 1)), tau * rnd(0.85, 1.15), a * rnd(0.7, 1.3),
  ]);
  hits.forEach(([t0, ha], h) => {
    for (const [f, tau, a] of modes) {
      // bounces strike a different spot: modes re-weighted and slightly shifted
      const fh = h === 0 ? f : f * (1 + m.jit * rnd(-0.5, 0.5));
      ring(d, sr, t0, fh * (1 + m.glide), tau * (h ? 0.8 : 1), a * ha * (h ? rnd(0.5, 1.3) : 1), m.att, fh, 0.012);
    }
    burst(d, sr, t0, m.nTau, m.nAmp * ha, m.nHp, m.nLp);
  });
  fadeTail(d, Math.floor(Math.min(0.02, m.len * 0.2) * sr));
  norm(d, 0.9);
  return d;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Texture beds and one-shot renders
// ─────────────────────────────────────────────────────────────────────────────────────────────

/** Eggshell micro-fractures: sparse, heavy-tailed clicks ringing at 2.5–9 kHz. Sliced at runtime. */
function renderCrackle(sr: number) {
  const len = 1.6;
  const d = new Float32Array(Math.floor(len * sr));
  for (let t = 0.002; t < len - 0.005; t += poisson(110)) {
    const a = Math.pow(Math.random(), 2.5);
    ring(d, sr, t, rnd(2500, 9000), rnd(0.00015, 0.0007), a);
    if (Math.random() < 0.3) burst(d, sr, t, 0.0003, a * 0.6, 3000, 0);
  }
  norm(d, 0.95);
  return d;
}

/**
 * Orange-peel tearing bed (seamless loop): dense fibre snaps, a bursty band-passed rustle of pith
 * separating, and occasional wet cell pops with rising pitch.
 */
function renderFiber(sr: number) {
  const len = 3.06;
  const X = Math.floor(0.06 * sr);
  const d = new Float32Array(Math.floor(len * sr));
  for (let t = 0; t < len; t += poisson(380)) {
    ring(d, sr, t, rnd(1400, 6500), rnd(0.0002, 0.0009), Math.pow(Math.random(), 3) * 0.9);
  }
  const bp = new Bq(sr).set('bp', 2300, 0.7);
  const step = Math.max(1, Math.floor(0.008 * sr));
  let env = 0;
  let tgt = 0;
  for (let i = 0; i < d.length; i++) {
    if (i % step === 0) tgt = Math.pow(Math.random(), 2);
    env += (tgt - env) * 0.004;
    d[i] += bp.run(Math.random() * 2 - 1) * env * 0.9;
  }
  for (let t = 0; t < len; t += poisson(14)) {
    const f = rnd(900, 1900);
    ring(d, sr, t, f, rnd(0.0015, 0.003), rnd(0.08, 0.25), 0.0003, f * 1.5, 0.004);
  }
  // crossfade the tail into the head so the loop point is inaudible
  for (let i = 0; i < X; i++) {
    const a = i / X;
    d[i] = d[i] * a + d[d.length - X + i] * (1 - a);
  }
  const out = d.slice(0, d.length - X);
  norm(out, 0.9);
  return out;
}

/** Tendon creak: stick–slip impulse train (rate wobbling 25–85 Hz) through two wooden resonances. */
function renderCreak(sr: number) {
  const len = 0.5;
  const n = Math.floor(len * sr);
  const exc = new Float32Array(n);
  for (let t = 0.01; t < len - 0.01; t += 1 / (55 + 30 * Math.sin(TAU * 2.5 * t) + rnd(-10, 10))) {
    const a = Math.pow(Math.sin((Math.PI * t) / len), 1.5) * rnd(0.6, 1);
    const i = Math.floor(t * sr);
    exc[i] += a;
    exc[i + 1] -= a * 0.6;
  }
  const d = new Float32Array(n);
  const r1 = new Bq(sr).set('bp', 720, 9);
  const r2 = new Bq(sr).set('bp', 1650, 7);
  const hp = new Bq(sr).set('hp', 300, 0.7);
  for (let i = 0; i < n; i++) {
    const x = exc[i];
    d[i] = hp.run(r1.run(x) + r2.run(x) * 0.6);
  }
  fadeTail(d, Math.floor(0.02 * sr));
  norm(d, 0.9);
  return d;
}

/**
 * Egg breaking: a front-loaded cluster of shell fractures + crumble noise, a soft membrane thump,
 * then the wet splat (noise through a band-pass collapsing 1.8 kHz → 320 Hz) and a few sticky bubbles.
 */
function renderSplat(sr: number) {
  const len = 0.65;
  const d = new Float32Array(Math.floor(len * sr));
  for (let k = 0; k < 34; k++) {
    const t = 0.065 * Math.pow(Math.random(), 1.8);
    ring(d, sr, t, rnd(1400, 7800), rnd(0.0004, 0.0022), rnd(0.25, 1) * (1 - t / 0.08) * 0.5);
  }
  burst(d, sr, 0, 0.012, 0.35, 1500, 12000);
  ring(d, sr, 0.006, 140, 0.045, 0.55, 0.002, 72, 0.02);
  const bp = new Bq(sr);
  const lp = new Bq(sr).set('lp', 3200, 0.7);
  const i0 = Math.floor(0.008 * sr);
  for (let i = i0; i < d.length; i++) {
    const t = (i - i0) / sr;
    if (((i - i0) & 15) === 0) bp.set('bp', 320 + 1500 * Math.exp(-t / 0.06), 1.3);
    const env = (1 - Math.exp(-t / 0.004)) * (0.85 * Math.exp(-t / 0.085) + 0.15 * Math.exp(-t / 0.26));
    d[i] += lp.run(bp.run(Math.random() * 2 - 1)) * env * 2.6;
  }
  for (let k = 0; k < 7; k++) {
    const f = rnd(520, 1400);
    ring(d, sr, rnd(0.04, 0.42), f, rnd(0.003, 0.007), rnd(0.05, 0.16), 0.0008, f * rnd(1.4, 1.9), 0.008);
  }
  fadeTail(d, Math.floor(0.05 * sr));
  norm(d, 0.9);
  return d;
}

/**
 * Orange squashed: low sagging squash thump; a "wah" squelch (narrow band-pass 520→1450→430 Hz with
 * irregular flutter = pulp cells collapsing); a bloom of fine spray hiss; droplets landing.
 */
function renderJuice(sr: number) {
  const len = 0.75;
  const d = new Float32Array(Math.floor(len * sr));
  ring(d, sr, 0, 115, 0.06, 0.45, 0.004, 58, 0.03);
  const bp = new Bq(sr);
  const lp = new Bq(sr).set('lp', 4200, 0.7);
  const flStep = Math.max(1, Math.floor(sr / 35));
  let fl = 1;
  let flT = 1;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr;
    if ((i & 15) === 0) {
      bp.set('bp', t < 0.06 ? lerp(520, 1450, t / 0.06) : 430 + 1020 * Math.exp(-(t - 0.06) / 0.09), 3.2);
    }
    if (i % flStep === 0) flT = rnd(0.35, 1.25);
    fl += (flT - fl) * 0.01;
    const env = (1 - Math.exp(-t / 0.012)) * (0.8 * Math.exp(-t / 0.13) + 0.2 * Math.exp(-t / 0.35));
    d[i] += lp.run(bp.run(Math.random() * 2 - 1)) * env * fl * 4.5;
  }
  const hp = new Bq(sr).set('hp', 3500, 0.7);
  for (let i = Math.floor(0.03 * sr); i < d.length; i++) {
    const t = i / sr - 0.03;
    d[i] += hp.run(Math.random() * 2 - 1) * (1 - Math.exp(-t / 0.015)) * Math.exp(-t / 0.12) * 0.22;
  }
  for (let k = 0; k < 12; k++) {
    const f = rnd(900, 2600);
    ring(d, sr, rnd(0.06, 0.6), f, rnd(0.003, 0.006), rnd(0.04, 0.13), 0.0005, f * rnd(1.5, 1.9), 0.005);
  }
  fadeTail(d, Math.floor(0.05 * sr));
  norm(d, 0.9);
  return d;
}

/**
 * Tool changer, one gesture in four parts:
 *   0 ms latch tick → 25 ms clunk (plate seats: heavy low mode + steel ring) →
 *   90–430 ms locking-ring servo whirr (accelerate / decelerate, gear grit) → 440 ms lock clack →
 *   470 ms+ pneumatic hiss tail (exhaust band sweeping down, two-stage pressure decay).
 */
function renderToolChange(sr: number) {
  const len = 1.15;
  const d = new Float32Array(Math.floor(len * sr));
  ring(d, sr, 0, 3400, 0.0015, 0.25);
  burst(d, sr, 0, 0.0008, 0.3, 2500, 12000);
  const tc = 0.025;
  ring(d, sr, tc, 95, 0.07, 0.9, 0.0015, 62, 0.015);
  ring(d, sr, tc, 185, 0.04, 0.45, 0.0005);
  ring(d, sr, tc, 410, 0.03, 0.35);
  ring(d, sr, tc, 1230, 0.018, 0.25);
  ring(d, sr, tc, 2870, 0.07, 0.12);
  ring(d, sr, tc, 4410, 0.045, 0.07);
  burst(d, sr, tc, 0.003, 0.5, 100, 2500);
  const t1 = 0.09;
  const t2 = 0.43;
  const wb = new Bq(sr).set('bp', 1300, 1.1);
  let ph = 0;
  for (let i = Math.floor(t1 * sr); i < Math.floor(t2 * sr); i++) {
    const u = (i / sr - t1) / (t2 - t1);
    const s = Math.sin(Math.PI * u);
    ph += (TAU * (260 + 700 * Math.pow(s, 0.7))) / sr;
    let x = 0;
    for (let k = 1; k <= 6; k++) x += Math.sin(k * ph) / k;
    x += (Math.random() * 2 - 1) * 0.3 * (0.5 + 0.5 * Math.sin(ph * 0.5));
    d[i] += wb.run(x) * Math.pow(s, 0.6) * 0.32;
  }
  const tl = 0.44;
  ring(d, sr, tl, 920, 0.02, 0.35);
  ring(d, sr, tl, 2240, 0.03, 0.25);
  ring(d, sr, tl, 3720, 0.04, 0.12);
  ring(d, sr, tl, 140, 0.03, 0.3, 0.001, 100, 0.01);
  burst(d, sr, tl, 0.0015, 0.45, 1500, 12000);
  const th = 0.47;
  const hb = new Bq(sr);
  const hh = new Bq(sr).set('hp', 900, 0.7);
  for (let i = Math.floor(th * sr); i < d.length; i++) {
    const t = i / sr - th;
    if ((i & 15) === 0) hb.set('bp', 2300 + 2900 * Math.exp(-t / 0.25), 0.8);
    const env = (1 - Math.exp(-t / 0.006)) * (0.75 * Math.exp(-t / 0.16) + 0.25 * Math.exp(-t / 0.4));
    d[i] += hh.run(hb.run(Math.random() * 2 - 1)) * env * 0.75;
  }
  fadeTail(d, Math.floor(0.08 * sr));
  norm(d, 0.9);
  return d;
}

/**
 * String snap: broadband tension-release crack, a "zing" of bright inharmonic partials diving in
 * pitch as the broken ends whip, a body knock, and the loose end rattling on the frets.
 */
function renderSnap(sr: number) {
  const len = 0.9;
  const d = new Float32Array(Math.floor(len * sr));
  d[0] += 0.9;
  d[1] -= 0.6;
  burst(d, sr, 0, 0.004, 0.8, 1800, 16000);
  const f0 = rnd(1050, 1250);
  for (let k = 1; k <= 7; k++) {
    const f = f0 * k * (1 + 0.0009 * k * k);
    ring(d, sr, 0.001, f, 0.12 / Math.sqrt(k), 0.5 / k, 0.0003, f * 0.32, 0.045);
  }
  ring(d, sr, 0.002, 130, 0.06, 0.5, 0.001, 98, 0.02);
  [0.045, 0.072, 0.098, 0.135, 0.18, 0.24].forEach((t, i) => {
    const a = 0.35 * Math.pow(0.72, i);
    const tt = t + rnd(-0.004, 0.004);
    ring(d, sr, tt, rnd(2200, 3800), 0.002, a);
    ring(d, sr, tt, rnd(600, 900), 0.006, a * 0.4);
    burst(d, sr, tt, 0.0008, a * 0.8, 2000, 12000);
  });
  fadeTail(d, Math.floor(0.08 * sr));
  norm(d, 0.9);
  return d;
}

/**
 * Small bright room, ~0.6 s (one channel; called twice for decorrelated stereo):
 * early reflections as tiny bursts at 2.5–26 ms, then a diffuse tail (T60 ≈ 0.55 s) whose high
 * end is damped progressively. Energy-normalised so the send gain equals the wet/dry RMS ratio.
 */
function renderRoom(sr: number) {
  const len = 0.6;
  const n = Math.floor(len * sr);
  const d = new Float32Array(n);
  for (let k = 0; k < 8; k++) {
    const t = rnd(0.0025, 0.026);
    burst(d, sr, t, 0.0004, rnd(0.4, 0.9) * (1 - t / 0.035), 0, 9000);
  }
  const pre = 0.005;
  let y = 0;
  for (let i = Math.floor(pre * sr); i < n; i++) {
    const t = i / sr;
    const a = Math.exp((-TAU * lerp(13000, 4000, t / len)) / sr);
    y = (Math.random() * 2 - 1) * (1 - a) + a * y;
    d[i] += y * (1 - Math.exp(-(t - pre) / 0.008)) * Math.exp((-6.91 * t) / 0.55) * 0.25;
  }
  fadeTail(d, Math.floor(0.03 * sr));
  let e = 0;
  for (let i = 0; i < n; i++) e += d[i] * d[i];
  const k = 1 / Math.sqrt(e || 1);
  for (let i = 0; i < n; i++) d[i] *= k;
  return d;
}

/**
 * Acoustic guitar body IR (commuted-synthesis style; LTI so it can sit after the string):
 * unit direct radiation + the main low modes (A0 air ≈ 98 Hz, top plate ≈ 196 Hz, …) and a dense
 * cloud of short high "wood" modes, softened by a gentle 7 kHz roll-off. Mode amplitude is set from
 * its target peak gain G: A = 2G / (τ·sr).
 */
function renderBody(sr: number) {
  const d = new Float32Array(Math.floor(0.42 * sr));
  d[0] = 1;
  const modes: [number, number, number][] = [
    [98, 0.07, 1.5], [196, 0.05, 1.9], [228, 0.035, 0.9], [382, 0.03, 0.9], [508, 0.022, 0.8],
    [655, 0.018, 0.55], [872, 0.014, 0.5], [1085, 0.012, 0.45], [1440, 0.009, 0.4], [2050, 0.007, 0.3],
    [2930, 0.005, 0.22],
  ];
  const sign = (): number => (Math.random() < 0.5 ? -1 : 1);
  for (const [f, tau, G] of modes) ring(d, sr, 0, f, tau, ((2 * G) / (tau * sr)) * sign());
  for (let k = 0; k < 28; k++) {
    const tau = rnd(0.002, 0.006);
    ring(d, sr, 0, rnd(1200, 5600), tau, ((2 * rnd(0.04, 0.12)) / (tau * sr)) * sign());
  }
  const a = Math.exp((-TAU * 7000) / sr);
  let y = 0;
  for (let i = 0; i < d.length; i++) {
    y = d[i] * (1 - a) + a * y;
    d[i] = y;
  }
  fadeTail(d, Math.floor(0.05 * sr));
  return d;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Karplus–Strong string (extended: symmetric 3-tap loss filter, allpass fine tuning,
// shaped excitation with pluck position, two polarisations)
// ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * One string polarisation, accumulated into `out`.
 * Loop delay = L (line) + 1 (linear-phase FIR [b, 1-2b, b]) + frac (first-order allpass) = sr/f.
 * ρ sets the fundamental's T60; b sets how much faster the upper harmonics die.
 * Excitation: derivative of a triangular pluck at position β (a zero-mean pulse ⇒ harmonics
 * ∝ sin(kπβ)/k), plus a little noise, softened by a circular one-pole (finger pad / pick hardness).
 */
function ksLoop(
  out: Float32Array, sr: number, f: number, t60: number, b: number,
  beta: number, fc: number, nz: number, w: number,
): void {
  const D = sr / f;
  const L = Math.max(4, Math.floor(D - 1.1));
  const frac = clamp(D - 1 - L, 0.05, 2);
  const C = (1 - frac) / (1 + frac);
  const rho = Math.pow(10, -3 / (t60 * f));
  const buf = new Float32Array(L);
  const p = Math.max(1, Math.round(beta * L));
  for (let i = 0; i < L; i++) buf[i] = (i < p ? 1 - beta : -beta) + nz * (Math.random() * 2 - 1);
  const a = Math.exp((-TAU * fc) / sr);
  for (let pass = 0; pass < 2; pass++) {
    let y = 0;
    for (let k = 0; k < 2 * L; k++) {
      const i = k % L;
      y = buf[i] + a * (y - buf[i]);
      if (k >= L) buf[i] = y;
    }
  }
  let mean = 0;
  for (let i = 0; i < L; i++) mean += buf[i];
  mean /= L;
  let pk = 1e-9;
  for (let i = 0; i < L; i++) {
    buf[i] -= mean;
    pk = Math.max(pk, Math.abs(buf[i]));
  }
  const g = w / pk;
  for (let i = 0; i < L; i++) buf[i] *= g;
  const g0 = 1 - 2 * b;
  let x1 = 0;
  let x2 = 0;
  let apx = 0;
  let apy = 0;
  let idx = 0;
  for (let n = 0; n < out.length; n++) {
    const x0 = buf[idx];
    out[n] += x0;
    const lf = rho * (b * (x0 + x2) + g0 * x1);
    x2 = x1;
    x1 = x0;
    const ap = C * (lf - apy) + apx;
    apx = lf;
    apy = ap;
    buf[idx] = ap;
    if (++idx === L) idx = 0;
  }
}

function renderString(sr: number, f: number, tone: Tone, v: number) {
  const oct = Math.log2(f / 82.41);
  const muted = tone === 'muted';
  const metal = tone === 'metal';
  let t60: number, b: number, beta: number, fc: number, nz: number, dur: number;
  if (muted) {
    // soft silicone resting on the string: heavy, dark damping → a dull, short, pitched thud
    t60 = clamp(0.24 - 0.03 * oct, 0.08, 0.26);
    b = 0.25;
    beta = 0.2;
    fc = 450 + 900 * v;
    nz = 0.03;
    dur = t60 + 0.08;
  } else if (metal) {
    // hard aluminium jaw: struck near the bridge, no pad softening, scrape noise, brighter loop
    t60 = clamp(5.8 * Math.pow(82.41 / f, 0.6), 0.7, 6.5);
    b = clamp(0.1 - 0.015 * oct, 0.04, 0.12);
    beta = 0.1;
    fc = 4500 + 9000 * v;
    nz = 0.16;
    dur = Math.min(t60, 3.8);
  } else {
    // finger: rounded pulse (pad width grows softer at low velocity), plucked ~1/6 from the bridge
    t60 = clamp(5.2 * Math.pow(82.41 / f, 0.6), 0.6, 6);
    b = clamp(0.17 - 0.025 * oct, 0.07, 0.2);
    beta = 0.16;
    fc = 900 + 5200 * Math.pow(v, 1.5);
    nz = 0.06;
    dur = Math.min(t60, 3.6);
  }
  const out = new Float32Array(Math.ceil(dur * sr));
  if (muted) {
    ksLoop(out, sr, f, t60, b, beta, fc, nz, 1);
  } else {
    // two polarisations: strong/faster + weak/slower and slightly detuned → gentle beating and the
    // characteristic two-stage decay of a real string
    ksLoop(out, sr, f, t60 * 0.8, b, beta, fc, nz, 0.72);
    ksLoop(out, sr, f + 0.25 + f * 0.0004, t60 * 1.3, b * 0.85, beta * 1.07, fc, nz, 0.28);
  }
  if (metal) burst(out, sr, 0, 0.0005, 0.35, 3000, 15000); // pick-like tick of the jaw
  else if (muted) burst(out, sr, 0, 0.008, 2.5, 50, 450); // pad thud
  else burst(out, sr, 0, 0.0015, 0.08, 600, 5000); // finger flesh
  dcBlock(out, sr, 25);
  if (!metal) {
    const n = Math.floor((muted ? 0.001 : 0.0005) * sr);
    for (let i = 0; i < n; i++) out[i] *= i / n;
  }
  fadeTail(out, Math.floor(Math.min(0.25, dur * 0.15) * sr));
  norm(out, 0.8);
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Engine
// ─────────────────────────────────────────────────────────────────────────────────────────────

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  comp: DynamicsCompressorNode;
  sfx: GainNode;
  ui: GainNode;
  servo: GainNode;
  music: GainNode;
  /** guitar voices go here (→ body convolver → guitar bus) */
  gtrIn: GainNode;
  /** shared 2 s white noise */
  noise: AudioBuffer;
  /** warm 3-partial wave for soft thuds */
  warm: PeriodicWave;
}

interface Loop {
  out: GainNode;
  srcs: AudioScheduledSourceNode[];
  nodes: AudioNode[];
  /** performance.now() of the last non-silent update (janitor tears down idle loops) */
  last: number;
  /** last gain target (chooses attack vs release time constant) */
  target: number;
  /** ctx time of the previous update */
  tPrev: number;
}

interface ServoLoop extends Loop {
  hand: HandId;
  max: number;
  tune: (sn: number, ld: number, t: number) => void;
  moving: boolean;
}

interface PeelLoop extends Loop {
  fiber: AudioBufferSourceNode;
  bp: BiquadFilterNode;
  wet: GainNode;
  jit: number;
}

interface GtrVoice {
  src: AudioBufferSourceNode;
  gn: GainNode;
  q: number;
  freq: number;
  dead: boolean;
}

interface PlayOpts {
  rate?: number;
  lp?: number;
  hp?: number;
  offset?: number;
  /** play a slice of this many seconds (with 2 ms / 6 ms edge fades) */
  dur?: number;
  /** choke the ring after the transient with this time constant (finger damping) */
  damp?: number;
}

export class AudioEngine {
  private g: Graph | null = null;
  private _ready = false;
  private _muted = false;
  private unlocking: Promise<void> | null = null;
  private rec: MediaStreamAudioDestinationNode | null = null;
  private voices = 0;
  private cache = new Map<string, AudioBuffer[]>();
  private strings = new Map<string, AudioBuffer>();
  private gtr: GtrVoice[] = [];
  private lastHit = new Map<string, number>();
  private crackNext = 0;
  private servoV: ServoLoop | null = null;
  private peelV: PeelLoop | null = null;
  private janitor: ReturnType<typeof setInterval> | null = null;
  private warmed = false;

  /** true after unlock() succeeded */
  get ready(): boolean {
    return this._ready;
  }

  get muted(): boolean {
    return this._muted;
  }
  set muted(m: boolean) {
    this.setMuted(m);
  }

  // ── lifecycle ──────────────────────────────────────────────────────────────────────────────

  /** Create/resume the AudioContext. Call from a user gesture; idempotent; never rejects. */
  unlock(): Promise<void> {
    if (this._ready && this.g && this.g.ctx.state === 'running') return Promise.resolve();
    if (this.unlocking) return this.unlocking;
    this.unlocking = this.doUnlock().finally(() => {
      this.unlocking = null;
    });
    return this.unlocking;
  }

  /** Smooth 60 ms fade; loops are released while muted and new one-shots are skipped. */
  setMuted(m: boolean): void {
    try {
      this._muted = !!m;
      const g = this.g;
      if (!g) return;
      const t = g.ctx.currentTime;
      g.master.gain.cancelScheduledValues(t);
      g.master.gain.setTargetAtTime(this._muted ? 0 : MASTER, t, 0.06);
      if (this._muted) {
        this.servoStop();
        this.killPeel();
      }
    } catch {
      /* never throw */
    }
  }

  /** MediaStream of the master output (post-compressor) for MediaRecorder; null before unlock. */
  stream(): MediaStream | null {
    try {
      const g = this.g;
      if (!g) return null;
      if (!this.rec) {
        this.rec = g.ctx.createMediaStreamDestination();
        g.comp.connect(this.rec);
      }
      return this.rec.stream;
    } catch {
      return null;
    }
  }

  // ── continuous: servo ──────────────────────────────────────────────────────────────────────

  /**
   * Actuator loop for the active hand. Call every frame. Level follows speed (≈30 ms attack /
   * ≈150 ms release); pitch rises with speed and slightly with load. An audio-side watchdog fades
   * the loop if calls stop arriving; a janitor frees the nodes after 1.5 s of silence.
   */
  servo(hand: HandId, speed: number, load: number): void {
    try {
      const g = this.live();
      if (!g) {
        this.servoStop();
        return;
      }
      let v = this.servoV;
      if (v && v.hand !== hand) {
        this.killLoop(v);
        v = this.servoV = null;
      }
      const s = clamp(fin(speed), 0, 4);
      const ld = clamp(fin(load), 0, 1);
      if (!v) {
        if (s < 0.02) return; // don't build a loop just to idle
        v = this.servoV = this.makeServo(g, hand);
        this.ensureJanitor();
      }
      const t = g.ctx.currentTime;
      const dt = clamp(t - v.tPrev, 0, 0.1);
      v.tPrev = t;
      const sn = Math.min(s, 3) / 1.5;
      const lvl = s < 0.015 ? 0 : Math.pow(Math.min(1, s / 1.2), 0.75) * (0.85 + 0.3 * ld);
      this.drive(v, lvl * v.max, t, 0.01, 0.05);
      v.tune(sn, ld, t);

      if (hand === 'soft') {
        // solenoid valve opening: tiny metallic "tk" when flow starts (hysteresis 0.04 / 0.12)
        if (!v.moving && s > 0.12) {
          v.moving = true;
          if (this.gate('valve', 150)) {
            this.click(g, g.servo, t + 0.002, 2900, 2.2, 0.0025, 0.22);
            this.blip(g, g.servo, t + 0.002, 1150, 1150, 0.006, 0.02);
          }
        } else if (v.moving && s < 0.04) {
          v.moving = false;
        }
      } else if (hand === 'tendon' && ld > 0.5 && s > 0.03) {
        // very faint, occasional tendon creak under load (Poisson, ≥350 ms apart)
        const rate = (ld - 0.5) * 2 * (0.25 + Math.min(s, 1)) * 0.9;
        if (Math.random() < rate * dt && this.gate('creak', 350)) {
          const buf = this.lazy(g, 'creak', 2, renderCreak);
          const dur = rnd(0.12, 0.3);
          this.play(g, buf, g.servo, t + 0.003, rnd(0.015, 0.035) * (0.5 + ld), {
            rate: rnd(0.75, 1.3), offset: rnd(0, Math.max(0, buf.duration - dur * 1.3)), dur,
          });
        }
      }
    } catch {
      /* never throw */
    }
  }

  servoStop(): void {
    try {
      if (this.servoV) {
        this.killLoop(this.servoV);
        this.servoV = null;
      }
    } catch {
      /* never throw */
    }
  }

  // ── contacts & impacts ─────────────────────────────────────────────────────────────────────

  /**
   * Finger touches an object: the material's modal hit, heavily low-passed (soft pad) and choked
   * after the transient — a fingertip damps what it touches.
   */
  contact(material: PropMaterial, strength: number): void {
    try {
      const g = this.live();
      if (!g) return;
      const s = clamp(fin(strength), 0, 1);
      if (s < 0.02) return;
      const m: PropMaterial = MAT[material] ? material : 'plastic';
      if (!this.gate('c' + m, 20)) return;
      const amp = MAT[m].gain * (0.025 + 0.12 * Math.pow(s, 0.8));
      this.play(g, this.bank(g, m), g.sfx, g.ctx.currentTime + 0.002, amp, {
        rate: rnd(0.96, 1.02), lp: 700 + 4800 * s, damp: 0.02 + 0.03 * s,
      });
    } catch {
      /* never throw */
    }
  }

  /**
   * Object hits table/object: modal bank (3 variants per material), louder and brighter with speed
   * (low-pass 3 → 15 kHz). Rate-limited to one hit per material per 25 ms.
   */
  impact(material: PropMaterial, speed: number): void {
    try {
      const g = this.live();
      if (!g) return;
      const v = clamp(fin(speed), 0, 4);
      if (v < 0.04) return;
      const m: PropMaterial = MAT[material] ? material : 'plastic';
      if (!this.gate('i' + m, 25)) return;
      const x = clamp((v - 0.03) / 1.6, 0, 1);
      const amp = MAT[m].gain * 0.55 * Math.pow(x, 0.75);
      const lp = 1500 + 14000 * Math.pow(clamp(v / 2, 0, 1), 0.6);
      this.play(g, this.bank(g, m), g.sfx, g.ctx.currentTime + 0.002, amp, { rate: rnd(0.97, 1.03), lp });
    } catch {
      /* never throw */
    }
  }

  // ── egg ────────────────────────────────────────────────────────────────────────────────────

  /**
   * Eggshell stress: short slices of the micro-fracture bed. Higher level → denser (140 → 28 ms
   * between bursts), longer, louder; near failure an octave-down "flex" layer joins in.
   */
  crack(level: number): void {
    try {
      const g = this.live();
      if (!g) return;
      const L = clamp(fin(level), 0, 1);
      if (L < 0.01) return;
      const n = now();
      if (n < this.crackNext) return;
      this.crackNext = n + lerp(140, 28, L) * rnd(0.6, 1.4);
      const buf = this.lazy(g, 'crackle', 1, renderCrackle);
      const t = g.ctx.currentTime + 0.002;
      const dur = 0.025 + 0.06 * L * rnd(0.6, 1.2);
      this.play(g, buf, g.sfx, t, 0.05 + 0.32 * Math.pow(L, 1.5), {
        rate: rnd(0.85, 1.2), offset: rnd(0, buf.duration - 0.2), dur, hp: 1200,
      });
      if (L > 0.65 && Math.random() < 0.35) {
        this.play(g, buf, g.sfx, t + rnd(0.004, 0.015), 0.08 * L, {
          rate: rnd(0.45, 0.6), offset: rnd(0, buf.duration - 0.2), dur: dur * 1.2,
        });
      }
    } catch {
      /* never throw */
    }
  }

  /** Egg breaks: pre-rendered crunch + membrane thump + wet splat + sticky bubbles (3 variants). */
  splat(): void {
    try {
      const g = this.live();
      if (!g || !this.gate('splat', 60)) return;
      this.play(g, this.lazy(g, 'splat', 3, renderSplat), g.sfx, g.ctx.currentTime + 0.002, 0.6, {
        rate: rnd(0.94, 1.05),
      });
    } catch {
      /* never throw */
    }
  }

  // ── grip slip ──────────────────────────────────────────────────────────────────────────────

  /**
   * Object squirts out of the grip: a release tick, a small upward "pip" (1.5 → 2.3 kHz, 35 ms —
   * deliberately understated), and an air zip (band-passed noise sweeping 1.8 → 6.5 kHz).
   */
  squirt(): void {
    try {
      const g = this.live();
      if (!g || !this.gate('squirt', 40)) return;
      const t = g.ctx.currentTime + 0.002;
      this.click(g, g.sfx, t, 3800, 1.4, 0.0015, 0.25);
      this.blip(g, g.sfx, t, 1500, 2300, 0.018, 0.09, 'sine', 0.002, 0.035);
      this.swish(g, g.sfx, t + 0.004, 0.15, 1800, 6500, 0.32, 2.4, 0.25);
    } catch {
      /* never throw */
    }
  }

  // ── orange ─────────────────────────────────────────────────────────────────────────────────

  /**
   * Continuous peel tearing. Fibre bed loop (rate and band-pass centre rise with intensity) plus a
   * low wet hiss layer; level wanders on a smoothed random walk so tearing feels irregular, and
   * sporadic louder fibre snaps are sprinkled on top. intensity 0 releases (janitor frees it).
   */
  peel(intensity: number): void {
    try {
      const x = clamp(fin(intensity), 0, 1);
      const g = this.live();
      if (!g) {
        this.killPeel();
        return;
      }
      let v = this.peelV;
      if (!v) {
        if (x < 0.01) return;
        v = this.peelV = this.makePeel(g);
        this.ensureJanitor();
      }
      const t = g.ctx.currentTime;
      const dt = clamp(t - v.tPrev, 0, 0.1);
      v.tPrev = t;
      v.jit += (rnd(0.35, 1.45) - v.jit) * Math.min(1, dt * 18);
      this.drive(v, x < 0.01 ? 0 : Math.pow(x, 0.8) * 0.22 * v.jit, t, 0.012, 0.05);
      if (x < 0.01) return;
      v.fiber.playbackRate.setTargetAtTime(0.8 + 0.6 * x, t, 0.05);
      v.bp.frequency.setTargetAtTime(2000 + 2600 * x, t, 0.05);
      v.wet.gain.setTargetAtTime((0.2 + 0.35 * x) * rnd(0.6, 1.2), t, 0.04);
      if (x > 0.05 && Math.random() < x * dt * 14 && this.gate('peelsnap', 30)) {
        const buf = this.lazy(g, 'crackle', 1, renderCrackle);
        this.play(g, buf, g.sfx, t + 0.002, 0.05 + 0.14 * x, {
          rate: rnd(0.55, 0.85), offset: rnd(0, buf.duration - 0.1), dur: rnd(0.012, 0.03), hp: 900,
        });
      }
    } catch {
      /* never throw */
    }
  }

  /**
   * A peel piece tears free: the fibre bed played fast through a rising band-pass (1.5 → 4.2 kHz)
   * with a 3–4 stage stutter envelope (tearing in jerks), ending in a sharp snap; a low-passed
   * noise underlay gives the pith some flesh.
   */
  rip(): void {
    try {
      const g = this.live();
      if (!g || this.voices >= MAX_VOICES || !this.gate('rip', 50)) return;
      const c = g.ctx;
      const t = c.currentTime + 0.003;
      const buf = this.lazy(g, 'fiber', 1, renderFiber);
      const s = c.createBufferSource();
      s.buffer = buf;
      s.playbackRate.value = rnd(1.4, 1.8);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 0.8;
      bp.frequency.setValueAtTime(1500, t);
      bp.frequency.exponentialRampToValueAtTime(4200, t + 0.17);
      const e = c.createGain();
      const p = e.gain;
      p.setValueAtTime(0, t);
      let tt = t;
      const stages = 3 + (Math.random() < 0.5 ? 1 : 0);
      for (let k = 0; k < stages; k++) {
        const pk = (0.35 + 0.15 * k) * 0.6;
        p.linearRampToValueAtTime(pk, tt + 0.006);
        tt += rnd(0.03, 0.05);
        p.linearRampToValueAtTime(pk * 0.4, tt);
      }
      p.linearRampToValueAtTime(0.55, tt + 0.004);
      p.setTargetAtTime(0, tt + 0.006, 0.012);
      const end = tt + 0.1;
      s.connect(bp);
      bp.connect(e);
      e.connect(g.sfx);
      const n = c.createBufferSource();
      n.buffer = g.noise;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 700;
      lp.Q.value = 0.6;
      const w = c.createGain();
      w.gain.setValueAtTime(0, t);
      w.gain.linearRampToValueAtTime(0.14, t + 0.02);
      w.gain.linearRampToValueAtTime(0, end - 0.02);
      n.connect(lp);
      lp.connect(w);
      w.connect(g.sfx);
      s.start(t, rnd(0, buf.duration - 0.6));
      n.start(t, rnd(0, 1.5));
      n.stop(end);
      s.stop(end);
      this.done([s, bp, e, n, lp, w], s);
    } catch {
      /* never throw */
    }
  }

  /** Orange squashed: pre-rendered squash thump + wah squelch + spray + droplets (2 variants). */
  juice(): void {
    try {
      const g = this.live();
      if (!g || !this.gate('juice', 60)) return;
      this.play(g, this.lazy(g, 'juice', 2, renderJuice), g.sfx, g.ctx.currentTime + 0.002, 0.55, {
        rate: rnd(0.95, 1.05),
      });
    } catch {
      /* never throw */
    }
  }

  // ── guitar ─────────────────────────────────────────────────────────────────────────────────

  /**
   * Plucked string (extended Karplus–Strong, see ksLoop) through a synthetic guitar-body convolver.
   * Buffers are cached by quarter-tone × tone × velocity bucket (LRU, 36 entries); playbackRate
   * corrects to the exact pitch (≤ ±25 cents) and adds ±1.4 cent humanisation plus a short
   * tension-modulation pitch settle on hard plucks. Re-plucking the same pitch chokes the old note;
   * up to 16 voices ring at once.
   */
  pluck(freq: number, velocity: number, tone: Tone): void {
    try {
      const g = this.live();
      if (!g) return;
      const f = fin(freq);
      if (!(f > 20 && f < 5000)) return;
      const v = clamp(fin(velocity, 0.5), 0, 1);
      const tn: Tone = tone === 'muted' || tone === 'metal' ? tone : 'normal';
      const { buf, rate, q } = this.stringBuf(g, f, tn, v);
      const c = g.ctx;
      const t = c.currentTime + 0.002;
      for (const o of this.gtr) if (o.q === q) this.choke(o, t, 0.012);
      const alive = this.gtr.filter((o) => !o.dead);
      if (alive.length >= 16) this.choke(alive[0], t, 0.03);
      const src = c.createBufferSource();
      src.buffer = buf;
      const r = rate * (1 + rnd(-0.0008, 0.0008));
      const bend = tn === 'metal' ? 0.006 * v : tn === 'normal' ? 0.003 * v : 0;
      src.playbackRate.setValueAtTime(r * (1 + bend), t);
      if (bend > 0) src.playbackRate.setTargetAtTime(r, t + 0.004, 0.07);
      const gn = c.createGain();
      gn.gain.value = (0.06 + 0.34 * Math.pow(v, 1.2)) * (tn === 'muted' ? 1.2 : 1);
      src.connect(gn);
      gn.connect(g.gtrIn);
      const voice: GtrVoice = { src, gn, q, freq: f, dead: false };
      this.gtr.push(voice);
      src.onended = () => {
        const i = this.gtr.indexOf(voice);
        if (i >= 0) this.gtr.splice(i, 1);
        try {
          src.disconnect();
          gn.disconnect();
        } catch {
          /* already */
        }
      };
      src.start(t);
    } catch {
      /* never throw */
    }
  }

  /** A fingertip resting on a string: choke any ringing voice at (about) this pitch. */
  damp(freq: number): void {
    try {
      const g = this.live();
      if (!g) return;
      const f = fin(freq);
      const t = g.ctx.currentTime + 0.002;
      for (const o of this.gtr) if (!o.dead && Math.abs(o.freq / f - 1) < 0.03) this.choke(o, t, 0.05);
    } catch {
      /* never throw */
    }
  }

  /** String snaps: crack + diving "zing" + body knock + fret rattle, through the guitar body. */
  stringSnap(): void {
    try {
      const g = this.live();
      if (!g || !this.gate('snap', 80)) return;
      this.play(g, this.lazy(g, 'snap', 2, renderSnap), g.gtrIn, g.ctx.currentTime + 0.002, 0.5, {
        rate: rnd(0.96, 1.04),
      });
    } catch {
      /* never throw */
    }
  }

  /**
   * Metronome: a precise, dry "tock" — 1.5 kHz sine (accent 2.1 kHz, louder) dropping 3 % in 6 ms
   * with a 12 ms decay, topped by a 1.5 ms high band-passed noise edge.
   */
  metronome(accent: boolean): void {
    try {
      const g = this.live();
      if (!g) return;
      const t = g.ctx.currentTime + 0.002;
      const f = accent ? 2100 : 1500;
      this.blip(g, g.ui, t, f, f * 0.97, 0.012, accent ? 0.22 : 0.14, 'sine', 0.0005, 0.006);
      this.click(g, g.ui, t, 5000, 0.8, 0.0015, accent ? 0.5 : 0.32);
    } catch {
      /* never throw */
    }
  }

  // ── UI & cues ──────────────────────────────────────────────────────────────────────────────

  ui(kind: UiKind): void {
    try {
      const g = this.live();
      if (!g || !this.gate('u' + kind, kind === 'hover' ? 35 : 20)) return;
      const t = g.ctx.currentTime + 0.002;
      const d = g.ui;
      switch (kind) {
        case 'tick': // fine rotary-encoder detent: 1 ms bright click + 3.4 kHz ping
          this.click(g, d, t, 5200, 1.6, 0.0009, 0.35);
          this.blip(g, d, t, 3400, 3400, 0.004, 0.025);
          break;
        case 'hover': // barely-there air tick
          this.click(g, d, t, 7200, 2.2, 0.0006, 0.14);
          this.blip(g, d, t, 4800, 4800, 0.0025, 0.01);
          break;
        case 'select': // tactile switch: press with a small body thunk, softer release 32 ms later
          this.click(g, d, t, 3600, 1.3, 0.0012, 0.45);
          this.blip(g, d, t, 1900, 1750, 0.008, 0.05);
          this.click(g, d, t + 0.032, 4300, 1.5, 0.0008, 0.2);
          break;
        case 'confirm': // firm press, then a short warm E6 with a faint octave — positive, restrained
          this.click(g, d, t, 3400, 1.2, 0.0014, 0.5);
          this.blip(g, d, t, 1600, 1500, 0.008, 0.06);
          this.blip(g, d, t + 0.035, 1318.5, 1318.5, 0.07, 0.06, 'sine', 0.003);
          this.blip(g, d, t + 0.035, 2637, 2637, 0.03, 0.012, 'sine', 0.003);
          break;
        case 'back': // lower, softer click with a small downward step
          this.click(g, d, t, 2600, 1.2, 0.0012, 0.38);
          this.blip(g, d, t, 1250, 880, 0.02, 0.045, 'sine', 0.001, 0.03);
          break;
        case 'swap': // ratchet: three quick, slightly falling detents over a faint slide swish
          for (let i = 0; i < 3; i++) {
            this.click(g, d, t + i * 0.026, 4200 - 400 * i, 1.5, 0.0009, 0.3 - 0.04 * i);
            this.blip(g, d, t + i * 0.026, 2600 - 200 * i, 2600 - 200 * i, 0.003, 0.015);
          }
          this.swish(g, d, t, 0.09, 900, 2600, 0.1, 1.2, 0.5);
          break;
        case 'shutter': // focal-plane shutter: "ka" (release, low thunk) … "chk" (2nd curtain + spring)
          this.click(g, d, t, 2400, 1, 0.002, 0.55);
          this.blip(g, d, t, 320, 220, 0.02, 0.12, 'sine', 0.001, 0.025);
          this.click(g, d, t + 0.065, 3300, 1.3, 0.0015, 0.45);
          this.blip(g, d, t + 0.065, 600, 450, 0.012, 0.06);
          this.blip(g, d, t + 0.065, 4100, 4100, 0.02, 0.012);
          break;
        default:
          break;
      }
    } catch {
      /* never throw */
    }
  }

  /**
   * Task complete: two FM notes, E5 → A5 (rising fourth, 110 ms apart). Carrier:modulator 1:1 with
   * a decaying index — a soft woody attack relaxing into a pure sine. ≈0.6 s, warm, minimal.
   */
  success(): void {
    try {
      const g = this.live();
      if (!g || !this.gate('success', 250)) return;
      const t = g.ctx.currentTime + 0.01;
      this.fm(g, g.music, t, 659.26, 0.13, 0.2);
      this.fm(g, g.music, t + 0.11, 880, 0.12, 0.26);
    } catch {
      /* never throw */
    }
  }

  /**
   * Gentle fail: two soft low thuds (felt on a closed box) 170 ms apart — warm 3-partial wave with
   * a 6 ms attack and a slight pitch settle, plus a low noise puff. Second is lower and quieter.
   */
  fail(): void {
    try {
      const g = this.live();
      if (!g || !this.gate('fail', 250)) return;
      const t = g.ctx.currentTime + 0.01;
      this.blip(g, g.music, t, 150, 100, 0.05, 0.32, g.warm, 0.006, 0.06);
      this.click(g, g.music, t, 380, 0.8, 0.012, 0.3, 0.004);
      this.blip(g, g.music, t + 0.17, 128, 84, 0.06, 0.26, g.warm, 0.006, 0.07);
      this.click(g, g.music, t + 0.17, 320, 0.8, 0.012, 0.25, 0.004);
    } catch {
      /* never throw */
    }
  }

  /** Tool changer: latch → clunk → servo whirr → lock → pneumatic hiss (see renderToolChange). */
  toolChange(): void {
    try {
      const g = this.live();
      if (!g || !this.gate('tool', 200)) return;
      this.play(g, this.lazy(g, 'tool', 1, renderToolChange), g.sfx, g.ctx.currentTime + 0.002, 0.42);
    } catch {
      /* never throw */
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // private
  // ─────────────────────────────────────────────────────────────────────────────────────────────

  private async doUnlock(): Promise<void> {
    try {
      if (!this.g) this.g = this.build();
      const g = this.g;
      if (!g) return;
      const c = g.ctx;
      // iOS: a 1-sample silent buffer started inside the gesture fully unlocks output
      const s = c.createBufferSource();
      s.buffer = c.createBuffer(1, 1, c.sampleRate);
      s.connect(c.destination);
      s.onended = () => s.disconnect();
      s.start(0);
      if (c.state !== 'running') {
        await Promise.race([c.resume(), new Promise<void>((r) => setTimeout(r, 1200))]);
      }
      if (c.state === 'running') {
        this._ready = true;
        this.warmup();
      }
    } catch {
      /* stay not-ready */
    }
  }

  private build(): Graph | null {
    if (typeof window === 'undefined') return null;
    const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const AC = W.AudioContext ?? W.webkitAudioContext;
    if (!AC) return null;
    let ctx: AudioContext;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
    } catch {
      ctx = new AC();
    }
    const sr = ctx.sampleRate;

    // master → sub-sonic HPF → gentle compressor → out
    const master = ctx.createGain();
    master.gain.value = this._muted ? 0 : MASTER;
    const sub = ctx.createBiquadFilter();
    sub.type = 'highpass';
    sub.frequency.value = 24;
    sub.Q.value = 0.6;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 3;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    master.connect(sub);
    sub.connect(comp);
    comp.connect(ctx.destination);

    // room send: HPF 220 Hz (keeps the low end dry) → stereo convolver → master
    const roomIn = ctx.createGain();
    const roomHp = ctx.createBiquadFilter();
    roomHp.type = 'highpass';
    roomHp.frequency.value = 220;
    roomHp.Q.value = 0.6;
    const room = ctx.createConvolver();
    room.normalize = false;
    const irL = renderRoom(sr);
    const irR = renderRoom(sr);
    const ir = ctx.createBuffer(2, irL.length, sr);
    ir.getChannelData(0).set(irL);
    ir.getChannelData(1).set(irR.subarray(0, irL.length));
    room.buffer = ir;
    roomIn.connect(roomHp);
    roomHp.connect(room);
    room.connect(master);

    const bus = (level: number, send: number): GainNode => {
      const b = ctx.createGain();
      b.gain.value = level;
      b.connect(master);
      const s = ctx.createGain();
      s.gain.value = send;
      b.connect(s);
      s.connect(roomIn);
      return b;
    };

    // guitar: voices → body convolver → guitar bus (more room than the sfx)
    const gtr = bus(1, 0.26);
    const body = ctx.createConvolver();
    body.normalize = false;
    body.buffer = this.toBuf(ctx, renderBody(sr));
    const gtrIn = ctx.createGain();
    gtrIn.connect(body);
    body.connect(gtr);

    const noise = ctx.createBuffer(1, sr * 2, sr);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    ctx.onstatechange = () => {
      if (ctx.state === 'running') this._ready = true;
    };

    return {
      ctx, master, comp, gtrIn, noise,
      sfx: bus(1, 0.14),
      ui: bus(0.8, 0.05),
      servo: bus(1, 0.07),
      music: bus(0.9, 0.2),
      warm: ctx.createPeriodicWave([0, 0, 0, 0], [0, 1, 0.45, 0.15]),
    };
  }

  /** Graph if sound may be produced right now (unlocked, running, not muted). */
  private live(): Graph | null {
    const g = this.g;
    if (!g || this._muted || g.ctx.state !== 'running') return null;
    return g;
  }

  /** Rate gate: true at most once per `ms` for a key. */
  private gate(key: string, ms: number): boolean {
    const n = now();
    const l = this.lastHit.get(key);
    if (l !== undefined && n - l < ms) return false;
    this.lastHit.set(key, n);
    return true;
  }

  private toBuf(ctx: BaseAudioContext, data: Float32Array): AudioBuffer {
    const b = ctx.createBuffer(1, Math.max(1, data.length), ctx.sampleRate);
    b.getChannelData(0).set(data);
    return b;
  }

  /** Lazily rendered, cached buffer family; returns a random variant. */
  private lazy(g: Graph, key: string, variants: number, render: (sr: number) => Float32Array): AudioBuffer {
    let list = this.cache.get(key);
    if (!list) {
      list = [];
      for (let i = 0; i < variants; i++) list.push(this.toBuf(g.ctx, render(g.ctx.sampleRate)));
      this.cache.set(key, list);
    }
    return list[Math.floor(Math.random() * list.length)];
  }

  private bank(g: Graph, m: PropMaterial): AudioBuffer {
    return this.lazy(g, 'm:' + m, 3, (sr) => renderModal(MAT[m], sr));
  }

  /** KS buffer for a pitch: quarter-tone bucket + playbackRate correction. LRU-cached. */
  private stringBuf(g: Graph, f: number, tone: Tone, v: number): { buf: AudioBuffer; rate: number; q: number } {
    const q = Math.round(48 * Math.log2(f / 440));
    const fb = 440 * Math.pow(2, q / 48);
    const vb = Math.min(3, Math.floor(v * 4));
    const key = `${q}|${tone}|${vb}`;
    let buf = this.strings.get(key);
    if (buf) {
      this.strings.delete(key);
      this.strings.set(key, buf);
    } else {
      buf = this.toBuf(g.ctx, renderString(g.ctx.sampleRate, fb, tone, (vb + 0.5) / 4));
      this.strings.set(key, buf);
      if (this.strings.size > 36) {
        const oldest = this.strings.keys().next().value;
        if (oldest !== undefined) this.strings.delete(oldest);
      }
    }
    return { buf, rate: f / fb, q };
  }

  private choke(v: GtrVoice, t: number, tau: number): void {
    if (v.dead) return;
    v.dead = true;
    try {
      v.gn.gain.cancelScheduledValues(t);
      v.gn.gain.setTargetAtTime(0, t, tau);
      v.src.stop(t + tau * 8);
    } catch {
      /* already stopped */
    }
  }

  /** Pre-render caches in idle slices after unlock, so first use never hitches. */
  private warmup(): void {
    const g = this.g;
    if (!g || this.warmed) return;
    this.warmed = true;
    const jobs: (() => void)[] = [
      () => this.lazy(g, 'crackle', 1, renderCrackle),
      () => this.lazy(g, 'fiber', 1, renderFiber),
      () => this.lazy(g, 'creak', 2, renderCreak),
    ];
    for (const m of Object.keys(MAT) as PropMaterial[]) jobs.push(() => this.bank(g, m));
    jobs.push(
      () => this.lazy(g, 'splat', 3, renderSplat),
      () => this.lazy(g, 'juice', 2, renderJuice),
      () => this.lazy(g, 'tool', 1, renderToolChange),
      () => this.lazy(g, 'snap', 2, renderSnap),
    );
    // standard-tuning open strings, normal tone, mid velocity
    for (const f of [82.41, 110, 146.83, 196, 246.94, 329.63]) jobs.push(() => this.stringBuf(g, f, 'normal', 0.6));
    const step = (): void => {
      const job = jobs.shift();
      if (!job) return;
      try {
        job();
      } catch {
        /* skip */
      }
      setTimeout(step, 24);
    };
    setTimeout(step, 60);
  }

  // ── one-shot building blocks (each disconnects itself on `ended`) ─────────────────────────────

  private done(nodes: AudioNode[], last: AudioScheduledSourceNode): void {
    this.voices++;
    last.onended = () => {
      this.voices--;
      for (const n of nodes) {
        try {
          n.disconnect();
        } catch {
          /* already */
        }
      }
    };
  }

  /** Play a cached buffer: source → [low-pass] → [high-pass] → gain → dest. */
  private play(g: Graph, buf: AudioBuffer, dest: AudioNode, t: number, amp: number, o: PlayOpts = {}): void {
    if (this.voices >= MAX_VOICES || !(amp > 1e-4)) return;
    const c = g.ctx;
    const s = c.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = o.rate ?? 1;
    const e = c.createGain();
    const nodes: AudioNode[] = [s, e];
    let head: AudioNode = s;
    const filt = (type: BiquadFilterType, f: number): void => {
      const b = c.createBiquadFilter();
      b.type = type;
      b.frequency.value = Math.min(f, c.sampleRate * 0.45);
      b.Q.value = 0.6;
      head.connect(b);
      head = b;
      nodes.push(b);
    };
    if (o.lp) filt('lowpass', o.lp);
    if (o.hp) filt('highpass', o.hp);
    head.connect(e);
    e.connect(dest);
    const off = clamp(o.offset ?? 0, 0, Math.max(0, buf.duration - 0.01));
    const p = e.gain;
    if (o.dur) {
      const d = Math.max(0.012, o.dur);
      p.setValueAtTime(0, t);
      p.linearRampToValueAtTime(amp, t + 0.002);
      p.setValueAtTime(amp, t + d - 0.006);
      p.linearRampToValueAtTime(0, t + d);
      s.start(t, off);
      s.stop(t + d + 0.005);
    } else if (o.damp) {
      p.setValueAtTime(amp, t);
      p.setTargetAtTime(0, t + 0.012, o.damp);
      s.start(t, off);
      s.stop(t + 0.012 + o.damp * 7);
    } else {
      p.value = amp;
      s.start(t, off);
    }
    this.done(nodes, s);
  }

  /** Band-passed noise transient — the mechanical "edge" of a click. tau = decay time constant. */
  private click(g: Graph, dest: AudioNode, t: number, f: number, q: number, tau: number, amp: number, att = 0): void {
    if (this.voices >= MAX_VOICES) return;
    const c = g.ctx;
    const s = c.createBufferSource();
    s.buffer = g.noise;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(f, c.sampleRate * 0.45);
    bp.Q.value = q;
    const e = c.createGain();
    const p = e.gain;
    if (att > 0) {
      p.setValueAtTime(0, t);
      p.linearRampToValueAtTime(amp, t + att);
    } else {
      p.setValueAtTime(amp, t);
    }
    p.setTargetAtTime(0, t + att, tau);
    s.connect(bp);
    bp.connect(e);
    e.connect(dest);
    s.start(t, rnd(0, 1.5));
    s.stop(t + att + tau * 8 + 0.005);
    this.done([s, bp, e], s);
  }

  /** Short tone with an exponential pitch glide f0 → f1 over `gl` and exponential decay `tau`. */
  private blip(
    g: Graph, dest: AudioNode, t: number, f0: number, f1: number, tau: number, amp: number,
    type: OscillatorType | PeriodicWave = 'sine', att = 0.0008, gl = tau,
  ): void {
    if (this.voices >= MAX_VOICES) return;
    const c = g.ctx;
    const o = c.createOscillator();
    if (typeof type === "string") o.type = type as OscillatorType;
    else o.setPeriodicWave(type);
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + gl);
    const e = c.createGain();
    const p = e.gain;
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(amp, t + att);
    p.setTargetAtTime(0, t + att, tau);
    o.connect(e);
    e.connect(dest);
    o.start(t);
    o.stop(t + att + tau * 8 + 0.005);
    this.done([o, e], o);
  }

  /** Noise through a band-pass sweeping f0 → f1; triangular envelope peaking at `peak`·dur. */
  private swish(
    g: Graph, dest: AudioNode, t: number, dur: number, f0: number, f1: number, amp: number, q: number, peak: number,
  ): void {
    if (this.voices >= MAX_VOICES) return;
    const c = g.ctx;
    const s = c.createBufferSource();
    s.buffer = g.noise;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const e = c.createGain();
    const p = e.gain;
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(amp, t + dur * peak);
    p.linearRampToValueAtTime(0, t + dur);
    s.connect(bp);
    bp.connect(e);
    e.connect(dest);
    s.start(t, rnd(0, 1.5));
    s.stop(t + dur + 0.02);
    this.done([s, bp, e], s);
  }

  /** 2-operator FM note (1:1, decaying index) for the success chime. */
  private fm(g: Graph, dest: AudioNode, t: number, f: number, amp: number, decay: number): void {
    if (this.voices >= MAX_VOICES) return;
    const c = g.ctx;
    const car = c.createOscillator();
    const mod = c.createOscillator();
    const mg = c.createGain();
    const e = c.createGain();
    car.frequency.value = f;
    mod.frequency.value = f;
    mg.gain.setValueAtTime(f * 1.1, t);
    mg.gain.setTargetAtTime(f * 0.03, t, 0.06);
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(amp, t + 0.004);
    e.gain.setTargetAtTime(0, t + 0.004, decay);
    mod.connect(mg);
    mg.connect(car.frequency);
    car.connect(e);
    e.connect(dest);
    const end = t + 0.004 + decay * 7;
    car.start(t);
    mod.start(t);
    car.stop(end);
    mod.stop(end);
    this.done([car, mod, mg, e], car);
  }

  // ── loops ────────────────────────────────────────────────────────────────────────────────────

  /**
   * Set a loop's level: asymmetric smoothing (attack/release time constants) plus an audio-side
   * watchdog that fades to silence 250 ms after the last update.
   */
  private drive(v: Loop, target: number, t: number, att: number, rel: number): void {
    const p = v.out.gain;
    p.cancelScheduledValues(t);
    p.setTargetAtTime(target, t, target > v.target ? att : rel);
    p.setTargetAtTime(0, t + 0.25, 0.06);
    v.target = target;
    if (target > 1e-4) v.last = now();
  }

  private killLoop(v: Loop): void {
    const g = this.g;
    if (!g) return;
    const t = g.ctx.currentTime;
    try {
      v.out.gain.cancelScheduledValues(t);
      v.out.gain.setTargetAtTime(0, t, 0.03);
    } catch {
      /* ignore */
    }
    const cleanup = (): void => {
      for (const n of v.nodes) {
        try {
          n.disconnect();
        } catch {
          /* already */
        }
      }
    };
    const first = v.srcs[0];
    for (const s of v.srcs) {
      try {
        s.stop(t + 0.25);
      } catch {
        /* already */
      }
    }
    if (first) first.onended = cleanup;
    else cleanup();
  }

  private killPeel(): void {
    if (this.peelV) {
      this.killLoop(this.peelV);
      this.peelV = null;
    }
  }

  private ensureJanitor(): void {
    if (this.janitor !== null) return;
    this.janitor = setInterval(() => this.sweepLoops(), 500);
  }

  /** Free loops that have been silent for 1.5 s; stop itself when nothing is left. */
  private sweepLoops(): void {
    try {
      const n = now();
      if (this.servoV && n - this.servoV.last > 1500) {
        this.killLoop(this.servoV);
        this.servoV = null;
      }
      if (this.peelV && n - this.peelV.last > 1500) this.killPeel();
      if (!this.servoV && !this.peelV && this.janitor !== null) {
        clearInterval(this.janitor);
        this.janitor = null;
      }
    } catch {
      /* never throw */
    }
  }

  private makeServo(g: Graph, hand: HandId): ServoLoop {
    const c = g.ctx;
    const t0 = c.currentTime;
    const out = c.createGain();
    out.gain.value = 0;
    out.connect(g.servo);
    const nodes: AudioNode[] = [out];
    const srcs: AudioScheduledSourceNode[] = [];
    const noiseSrcs: AudioBufferSourceNode[] = [];
    const osc = (type: OscillatorType, f: number): OscillatorNode => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      srcs.push(o);
      nodes.push(o);
      return o;
    };
    const noise = (): AudioBufferSourceNode => {
      const s = c.createBufferSource();
      s.buffer = g.noise;
      s.loop = true;
      srcs.push(s);
      noiseSrcs.push(s);
      nodes.push(s);
      return s;
    };
    const filt = (type: BiquadFilterType, f: number, q: number): BiquadFilterNode => {
      const b = c.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      nodes.push(b);
      return b;
    };
    const gain = (v: number): GainNode => {
      const x = c.createGain();
      x.gain.value = v;
      nodes.push(x);
      return x;
    };
    const chain = (...ns: AudioNode[]): void => {
      for (let i = 0; i < ns.length - 1; i++) ns[i].connect(ns[i + 1]);
    };
    const k = (p: AudioParam, v: number, t: number): void => {
      p.setTargetAtTime(v, t, 0.03);
    };
    let max: number;
    let tune: (sn: number, ld: number, t: number) => void;
    switch (hand) {
      case 'pincer': {
        // Industrial servo + lead screw: clean stepper whine (triangle + slightly sharp 2nd
        // harmonic → slow beating), lead-screw grit (band-passed noise chopped at the step rate by
        // a square LFO), and that same square, high-passed, as a faint gritty buzz. Highest pitch.
        const a = osc('triangle', 900);
        const b = osc('sine', 1800);
        const lfo = osc('square', 150);
        const n = noise();
        const nb = filt('bandpass', 3000, 1.4);
        const chop = gain(0.5);
        const lfoAmt = gain(0.5);
        chain(a, gain(0.55), out);
        chain(b, gain(0.16), out);
        chain(n, nb, chop, gain(0.6), out);
        chain(lfo, lfoAmt);
        lfoAmt.connect(chop.gain);
        chain(lfo, filt('highpass', 2500, 0.7), gain(0.05), out);
        max = 0.035;
        tune = (sn, ld, t) => {
          const f = 620 + 820 * sn + 180 * ld;
          k(a.frequency, f, t);
          k(b.frequency, f * 2.003, t);
          k(lfo.frequency, f / 6, t);
          k(nb.frequency, 2600 + 1200 * sn, t);
        };
        break;
      }
      case 'soft': {
        // Pneumatic: no motor tone — air through an orifice. Band-passed hiss whose centre and Q
        // rise with flow, a high sizzle layer, and a low tube rumble. (Valve tick: see servo()).
        const n = noise();
        const bp = filt('bandpass', 1500, 0.9);
        const hs = filt('highpass', 5500, 0.7);
        const lp = filt('lowpass', 380, 0.7);
        chain(n, bp, out);
        chain(n, hs, gain(0.22), out);
        chain(n, lp, gain(0.45), out);
        max = 0.06;
        tune = (sn, ld, t) => {
          k(bp.frequency, 1300 + 2400 * sn + 400 * ld, t);
          k(bp.Q, 0.9 + 0.4 * sn, t);
          k(hs.frequency, 5000 + 1500 * sn, t);
        };
        break;
      }
      case 'bionic': {
        // Micro brushed DC motors + linkages: sawtooth commutation buzz through two narrow formants
        // (≈1.25 k / 2.7 kHz → nasal) over a little low body, plus brush noise amplitude-modulated
        // by the rotation itself. Mid pitch.
        const m = osc('sawtooth', 300);
        const f1 = filt('bandpass', 1250, 4);
        const f2 = filt('bandpass', 2700, 5);
        chain(m, f1, gain(1.6), out);
        chain(m, f2, gain(0.7), out);
        chain(m, filt('lowpass', 520, 0.7), gain(0.25), out);
        const n = noise();
        const chop = gain(0.5);
        const amt = gain(0.5);
        chain(n, filt('bandpass', 5200, 1.2), chop, gain(0.35), out);
        chain(m, amt);
        amt.connect(chop.gain);
        max = 0.045;
        tune = (sn, ld, t) => {
          k(m.frequency, 190 + 480 * sn + 90 * ld, t);
          k(f1.frequency, 1150 + 250 * sn, t);
          k(f2.frequency, 2500 + 400 * sn, t);
        };
        break;
      }
      default: {
        // Tendon (many motors + tendons): smooth, low, refined whirr — two slightly detuned sines
        // (several motors → slow beating), a soft 2nd-harmonic triangle, gently low-passed, and a
        // low-passed slide of air/tendon. (Occasional creak under load: see servo()).
        const a = osc('sine', 120);
        const b = osc('sine', 121.4);
        const h = osc('triangle', 240);
        const lp = filt('lowpass', 900, 0.5);
        chain(a, gain(0.5), lp);
        chain(b, gain(0.4), lp);
        chain(h, gain(0.16), lp);
        lp.connect(out);
        const nl = filt('lowpass', 650, 0.6);
        chain(noise(), nl, gain(0.35), out);
        max = 0.05;
        tune = (sn, ld, t) => {
          const f = 95 + 210 * sn + 40 * ld;
          k(a.frequency, f, t);
          k(b.frequency, f * 1.012, t);
          k(h.frequency, f * 2.005, t);
          k(lp.frequency, 700 + 500 * sn, t);
          k(nl.frequency, 500 + 300 * sn, t);
        };
        break;
      }
    }
    for (const s of srcs) {
      if (noiseSrcs.includes(s as AudioBufferSourceNode)) s.start(t0);
      else s.start(t0);
    }
    for (const s of noiseSrcs) s.loopStart = 0;
    return { hand, out, srcs, nodes, last: now(), target: 0, tPrev: t0, max, tune, moving: false };
  }

  private makePeel(g: Graph): PeelLoop {
    const c = g.ctx;
    const t = c.currentTime;
    const buf = this.lazy(g, 'fiber', 1, renderFiber);
    const out = c.createGain();
    out.gain.value = 0;
    out.connect(g.sfx);
    // fibre bed (looped) → band-pass
    const fiber = c.createBufferSource();
    fiber.buffer = buf;
    fiber.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600;
    bp.Q.value = 0.7;
    fiber.connect(bp);
    bp.connect(out);
    // wet layer: low band-passed hiss — pith and juice under the skin
    const n = c.createBufferSource();
    n.buffer = g.noise;
    n.loop = true;
    const wb = c.createBiquadFilter();
    wb.type = 'bandpass';
    wb.frequency.value = 1050;
    wb.Q.value = 1.1;
    const wet = c.createGain();
    wet.gain.value = 0.3;
    n.connect(wb);
    wb.connect(wet);
    wet.connect(out);
    fiber.start(t, rnd(0, buf.duration * 0.9));
    n.start(t, rnd(0, 1.9));
    return { out, srcs: [fiber, n], nodes: [out, fiber, bp, n, wb, wet], last: now(), target: 0, tPrev: t, fiber, bp, wet, jit: 1 };
  }
}

export const audio = new AudioEngine();
