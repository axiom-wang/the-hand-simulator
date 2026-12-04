import { fingerReach } from '../hands/xynova';
import { HAND_SPECS } from '../hands/specs';
import * as THREE from 'three';
import { Task, type HudModel, type TaskEnv, type TaskMeta } from './Task';
import type { CameraShot } from '../render/stage';
import { defaultWorkspace, type Workspace } from '../input/controller';
import type { HandId } from '../hands/types';
import type { RobotHand } from '../hands/RobotHand';
import { audio } from '../audio/audio';
import { clamp, clamp01 } from '../core/math';
import { SdfBody } from '../core/sdf';
import { buildGuitar, CHORDS, chordHz, Curl, dotPosition, HOLE_Z, TOP_Y, Z_NUT, type Chord, type Guitar, type StringTone } from './guitar/model';
import { BeatTrack, type Judge, type Target } from './guitar/track';

/* ── music ── */
const BPM = 82;
const BEAT = 60 / BPM;
const COUNT_IN = 4;
/** eight bars; one chord per bar except bar 7 (C | D); D = downstroke on that eighth, U = upstroke */
const SONG: { chords: string[]; pattern: string }[] = [
  { chords: ['G'], pattern: 'D.D.D.D.' },
  { chords: ['Em'], pattern: 'D.D.D.D.' },
  { chords: ['C'], pattern: 'D.DUD.DU' },
  { chords: ['D'], pattern: 'D.DUD.DU' },
  { chords: ['G'], pattern: 'D.DU.UDU' },
  { chords: ['Em'], pattern: 'D.DU.UDU' },
  { chords: ['C', 'D'], pattern: 'D.DUD.DU' },
  { chords: ['G'], pattern: 'D.......' },
];
const LAST_CLICK = (SONG.length - 1) * 4; // the metronome stops on the final chord
/** the invisible left hand changes chord slightly before the bar line, like a real player */
const CHORD_LEAD = 0.14;

/* ── judgement ── */
const PERFECT = 0.065;
const GOOD = 0.145;
const PASS = 0.6;
const GOOD_W = 0.6;

/* ── string contact ── */
const STRUM_WIN = 0.12; // ≥ 3 strings within this window = a strum
const SAME_GESTURE = 0.26; // a second same-direction strum this soon is the same gesture
const HYST = 0.0008;
const TOUCH_TOL = 0.0012;
const RETRIGGER = 0.045;
/** string deflection (m) at which a hard, unsensed jaw snaps the string */
const D_SNAP = 0.009;
/** transverse stiffness of a ~70 N string pressed near the sound hole (N/m) */
const K_STRING = 600;
/** a careless sweep costs one string, not six: time to read the hint and lift */
const SNAP_COOLDOWN = 0.9;

const chordAtBeat = (b: number): Chord => {
  if (!(b >= 0)) return CHORDS[SONG[0].chords[0]];
  const bar = Math.min(SONG.length - 1, Math.floor(b / 4));
  const s = SONG[bar];
  const k = Math.min(s.chords.length - 1, Math.floor((b - bar * 4) / (4 / s.chords.length)));
  return CHORDS[s.chords[k]];
};

type Phase = 'idle' | 'countin' | 'play' | 'outro' | 'done';

interface Crossing {
  t: number;
  i: number;
  dir: 1 | -1;
  contact: boolean;
  depth: number;
  speed: number;
  s: number;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export class GuitarTask extends Task {
  readonly meta: TaskMeta = {
    id: 'guitar',
    index: '05',
    title: '吉他',
    titleEn: 'GUITAR',
    verb: '弹一段吉他',
    goal: '跟着节拍扫弦，弹完 8 小节',
    human: '扫弦时，力度和时机你同时在控制，却从来不用想',
    robot: '多深算碰到、多重算太重、早几十毫秒算错——每一项都是控制问题',
  };

  private g!: Guitar;
  private track!: BeatTrack;
  private sdf!: SdfBody;
  private targets: Target[] = [];
  private curls: Curl[] = [];
  private settling: Curl[] = [];

  private clock = 0;
  private phase: Phase = 'idle';
  private songStart = Infinity;
  private nextClick = -COUNT_IN;
  private outroAt = 0;

  // contact bookkeeping
  private idxHand: RobotHand | null = null;
  private nSph = 0;
  private prev = new Float32Array(0);
  private side = new Int8Array(0);
  private primed = false;
  private lastPluck = new Float64Array(6).fill(-9);
  private press = new Float32Array(6);
  private pressS = new Float32Array(6);
  private pressHold = new Float32Array(6);
  private ringHz = new Float32Array(6);
  private damped = [false, false, false, false, false, false];
  private group: { t0: number; dir: number; times: Map<number, number> } | null = null;
  private lastStrum = { t: -9, dir: 0 };
  private lastSnap = -9;
  private lastAir = -9;
  private airCount = 0;
  private lastContact = -9;
  private lastKnock = -9;
  private wasPressing = false;

  // stats
  private perfect = 0;
  private good = 0;
  private miss = 0;
  private errSum = 0;
  private broken = 0;
  private plucks = 0;
  private strums = 0;

  // hud
  private feedback = '';
  private feedbackAt = -9;
  private snapAt = -9;
  private gaugeValue = 0;

  workspace(hand: HandId): Workspace {
    const ws = defaultWorkspace();
    const claw = hand === 'pincer' || hand === 'soft';
    if (claw) {
      // approach axis straight down, jaws / finger triad lined up along the strings
      ws.neutral.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 1), V(-1, 0, 0), V(0, -1, 0)));
      ws.neutral.premultiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -0.12));
      // grasp point → lowest point of the gripper (measured): PX-1 25 mm, SF-3 41 mm
      const reach = hand === 'pincer' ? 0.025 : 0.041;
      ws.bounds.set(V(-0.16, TOP_Y + reach - 0.009, -0.045), V(0.16, TOP_Y + reach + 0.12, 0.085));
    } else {
      // fingers point down at the strings with the fingers lined up along them, so every finger
      // crosses a string at the same moment; palm toward the treble side
      ws.neutral.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 1), V(0, -1, 0), V(1, 0, 0)));
      ws.neutral.premultiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), 0.1));
      const reach = fingerReach(hand, HAND_SPECS[hand].graspCenter);
      ws.bounds.set(V(-0.12, TOP_Y + reach - 0.012, -0.045), V(0.2, TOP_Y + reach + 0.12, 0.085));
    }
    ws.depth = 0.02;
    ws.rotGain = 0.45;
    ws.maxTilt = 0.55;
    return ws;
  }

  shot(): CameraShot {
    return { target: V(0.07, 0.05, -0.11), distance: 1.42, yaw: 0.3, pitch: 0.82, fov: 28 };
  }

  setup(env: TaskEnv) {
    this.env = env;
    const aniso = Math.min(8, env.stage.renderer.capabilities.getMaxAnisotropy());
    this.g = buildGuitar(aniso);
    env.group.add(this.g.group);
    this.sdf = new SdfBody(this.g.shape);
    this.sdf.setTransform(V(0, 0, 0), new THREE.Quaternion());
    env.hp.statics.push(this.sdf);
    // a wider shadow frustum: the guitar is a metre long
    env.stage.focusShadow(V(0, 0, -0.12), 0.58);
    this.buildTargets();
    const ticks: number[] = [];
    for (let b = -COUNT_IN; b <= SONG.length * 4; b++) ticks.push(b);
    const bars = SONG.map((_, i) => i * 4).concat([-COUNT_IN, SONG.length * 4]);
    const labels: { beat: number; text: string }[] = [];
    SONG.forEach((s, bi) => s.chords.forEach((c, k) => labels.push({ beat: bi * 4 + (k * 4) / s.chords.length, text: c })));
    this.track = new BeatTrack(0.218, HOLE_Z, 0.062, { ticks, bars, labels, targets: this.targets });
    env.group.add(this.track.group);
    this.applyChord(CHORDS.G, null, 0);
  }

  private buildTargets() {
    this.targets = [];
    SONG.forEach((s, bi) => {
      for (let k = 0; k < 8; k++) {
        const c = s.pattern[k];
        if (c === 'D' || c === 'U') this.targets.push({ beat: bi * 4 + k / 2, dir: c === 'D' ? 1 : -1, judge: null, err: 0, at: 0 });
      }
    });
  }

  override onHandChanged(_hand: RobotHand) {
    this.idxHand = null;
  }

  /* ───────────────────────────── per physics step ───────────────────────────── */

  override fixedUpdate(h: number) {
    this.clock += h;
    this.song();
    this.scan(h);
  }

  private songBeat() {
    return (this.clock - this.songStart) / BEAT;
  }

  private song() {
    if (this.phase !== 'countin' && this.phase !== 'play' && this.phase !== 'outro') return;
    const st = this.clock - this.songStart;
    const b = st / BEAT;
    while (this.nextClick <= LAST_CLICK && b >= this.nextClick) {
      audio.metronome(this.nextClick % 4 === 0);
      this.track.beat();
      this.nextClick++;
    }
    if (this.phase === 'countin' && b >= 0) this.phase = 'play';
    // a strum is judged when its group closes (≤ STRUM_WIN later), so wait that long before a miss
    for (const t of this.targets) if (!t.judge && st > t.beat * BEAT + GOOD + STRUM_WIN + 0.02) this.judge(t, 'miss', 0);
    if (this.phase === 'play' && this.targets.every((t) => t.judge)) {
      this.phase = 'outro';
      this.outroAt = this.clock;
    }
    if (this.phase === 'outro' && this.clock - this.outroAt > 1.7) this.finishSong();
  }

  /** Sweep every hand collision sphere against the six strings. */
  private scan(h: number) {
    const hand = this.env.getHand();
    if (this.idxHand !== hand) this.index(hand);
    const strings = this.g.strings;
    const t0 = this.clock - h;
    const crossings: Crossing[] = [];
    this.press.fill(0);
    const prev = this.prev;
    const side = this.side;
    let k = 0;
    for (const link of hand.links) {
      for (let si = 0; si < link.spheres.length; si++, k++) {
        const c = link.world[si];
        const r = link.spheres[si].r;
        const px = prev[k * 3];
        const pz = prev[k * 3 + 2];
        for (let i = 0; i < 6; i++) {
          const s = strings[i];
          const sx = s.xAt(c.z);
          const dx = c.x - sx;
          const o = k * 6 + i;
          const old = side[o];
          if (!this.primed || old === 0) {
            side[o] = dx >= 0 ? 1 : -1;
            continue;
          }
          if (s.broken) continue;
          const inSpan = c.z < s.S.z - 0.005 && c.z > Z_NUT + 0.01;
          const sy = s.yAt(c.z);
          // pressing: string pushed below the sphere (Minkowski sum of sphere and string)
          const rr = r + s.r;
          if (inSpan && Math.abs(dx) < rr) {
            const d = sy - (c.y - Math.sqrt(rr * rr - dx * dx));
            if (d > this.press[i]) {
              this.press[i] = d;
              this.pressS[i] = s.sAt(c.z);
            }
          }
          let nw = old;
          if (dx > HYST) nw = 1;
          else if (dx < -HYST) nw = -1;
          if (nw === old) continue;
          side[o] = nw;
          if (!inSpan) continue;
          const ox = px - s.xAt(pz);
          const f = ox !== dx ? clamp01(ox / (ox - dx)) : 1;
          const depth = sy + s.r - (c.y - r);
          crossings.push({ t: t0 + f * h, i, dir: nw > 0 ? 1 : -1, contact: depth > -TOUCH_TOL, depth, speed: Math.abs(c.x - px) / h, s: s.sAt(c.z) });
        }
        prev[k * 3] = c.x;
        prev[k * 3 + 1] = c.y;
        prev[k * 3 + 2] = c.z;
      }
    }
    this.primed = true;
    crossings.sort((a, b) => a.t - b.t);
    for (const x of crossings) this.onCrossing(x, hand);
    if (this.group && this.clock - this.group.t0 > STRUM_WIN) this.closeGroup();

    // pressing with a hard, unsensed jaw: a sustained deep press also snaps the string
    const pincer = hand.spec.id === 'pincer';
    for (let i = 0; i < 6; i++) {
      this.pressHold[i] = this.press[i] > 0.0005 ? this.pressHold[i] + h : 0;
      if (pincer && this.press[i] > D_SNAP && this.pressHold[i] > 0.09) this.snap(i, this.pressS[i]);
    }
    // contact force estimate on the strings, plus anything shoving into the top
    let f = 0;
    for (let i = 0; i < 6; i++) if (!strings[i].broken) f += K_STRING * Math.max(0, this.press[i]);
    const hp = this.env.hp;
    f += hp.pressForce;
    this.gaugeValue = f;
    // knocking the guitar top
    const pressing = hp.pressForce > 0.5;
    if (pressing && !this.wasPressing && this.clock - this.lastKnock > 0.15) {
      const vy = -hp.rootVel.y;
      if (vy > 0.08) audio.impact(pincer ? 'metal' : 'wood', clamp(vy * 1.6, 0.15, 1.2));
      this.lastKnock = this.clock;
    }
    this.wasPressing = pressing;
  }

  private index(hand: RobotHand) {
    this.idxHand = hand;
    this.nSph = hand.links.reduce((s, l) => s + l.spheres.length, 0);
    this.prev = new Float32Array(this.nSph * 3);
    this.side = new Int8Array(this.nSph * 6);
    this.primed = false;
    this.group = null;
  }

  private voice(): { tone: StringTone; gain: number } {
    const id = this.env.getHand().spec.id;
    if (id === 'pincer') return { tone: 'metal', gain: 1 };
    if (id === 'soft') return { tone: 'muted', gain: 0.36 };
    return { tone: 'normal', gain: 0.92 };
  }

  private chordNow(t = this.clock): Chord {
    // after the song the last chord stays fretted, whatever happened
    if (this.phase === 'done' || this.phase === 'outro') return CHORDS[SONG[SONG.length - 1].chords[0]];
    return chordAtBeat((t - this.songStart + CHORD_LEAD) / BEAT);
  }

  private onCrossing(x: Crossing, hand: RobotHand) {
    const s = this.g.strings[x.i];
    if (s.broken) return;
    if (!x.contact) {
      if (x.depth > -0.03) {
        this.airCount = this.clock - this.lastAir < 0.5 ? this.airCount + 1 : 1;
        this.lastAir = this.clock;
      }
      return;
    }
    this.lastContact = this.clock;
    // a rigid metal jaw driven deep into the string drags it past its breaking strain
    if (hand.spec.id === 'pincer' && x.depth > D_SNAP) {
      if (this.snap(x.i, x.s)) return;
    }
    if (x.t - this.lastPluck[x.i] > RETRIGGER) {
      this.lastPluck[x.i] = x.t;
      const chord = this.chordNow(x.t);
      const hz = chordHz(chord, x.i);
      if (hz > 0) {
        const { tone, gain } = this.voice();
        let v = clamp(0.16 + x.speed / 0.75, 0.12, 1) * gain;
        if (tone !== 'muted') v *= 0.85 + 0.15 * clamp01(x.depth / 0.005);
        audio.pluck(hz, v, tone);
        this.ringHz[x.i] = hz;
        this.damped[x.i] = false;
        s.excite(v, tone);
        this.plucks++;
      }
    }
    this.strumDetect(x);
  }

  /**
   * Crossings in one direction within STRUM_WIN form a group; a group touching ≥ 3 strings is a
   * strum, timed at the mean of its string crossings (a centred sweep lands on the beat).
   */
  private strumDetect(x: Crossing) {
    const g = this.group;
    if (g && g.dir === x.dir && x.t - g.t0 <= STRUM_WIN) {
      if (!g.times.has(x.i)) g.times.set(x.i, x.t);
      return;
    }
    this.closeGroup();
    this.group = { t0: x.t, dir: x.dir, times: new Map([[x.i, x.t]]) };
  }

  private closeGroup() {
    const g = this.group;
    this.group = null;
    if (!g) return;
    const alive = this.g.strings.filter((s) => !s.broken).length;
    if (!alive || g.times.size < Math.min(3, alive)) return;
    let t = 0;
    for (const v of g.times.values()) t += v;
    t /= g.times.size;
    if (this.lastStrum.dir === g.dir && t - this.lastStrum.t < SAME_GESTURE) return;
    this.lastStrum = { t, dir: g.dir };
    this.onStrum(t, g.dir as 1 | -1);
  }

  private onStrum(t: number, dir: 1 | -1) {
    this.strums++;
    if (this.phase === 'idle') {
      // the first strum starts a one-bar count-in
      this.phase = 'countin';
      this.songStart = t + 0.55 + COUNT_IN * BEAT;
      this.nextClick = -COUNT_IN;
      return;
    }
    if (this.phase !== 'countin' && this.phase !== 'play') return;
    const st = t - this.songStart;
    let best: Target | null = null;
    let bd = Infinity;
    for (const tg of this.targets) {
      if (tg.judge) continue;
      const d = Math.abs(st - tg.beat * BEAT);
      if (d < bd) {
        bd = d;
        best = tg;
      }
    }
    if (!best || bd > GOOD) return;
    const err = st - best.beat * BEAT;
    this.judge(best, bd <= PERFECT && dir === best.dir ? 'perfect' : 'good', err, dir !== best.dir);
  }

  private judge(t: Target, j: Judge, err: number, wrongDir = false) {
    t.judge = j;
    t.err = err;
    t.at = this.elapsed;
    if (j === 'perfect') this.perfect++;
    else if (j === 'good') this.good++;
    else this.miss++;
    if (j !== 'miss') this.errSum += Math.abs(err);
    this.track.flash(j);
    const ms = Math.round(Math.abs(err) * 1000);
    this.feedback =
      j === 'perfect' ? '完美 PERFECT' : j === 'good' ? (wrongDir && ms <= PERFECT * 1000 ? '好 GOOD · 方向反了' : `好 GOOD · ${err > 0 ? '晚' : '早'} ${ms} ms`) : '错过 MISS';
    this.feedbackAt = this.elapsed;
  }

  /** returns true if the string snapped */
  private snap(i: number, sAt: number) {
    const s = this.g.strings[i];
    if (s.broken || this.clock - this.lastSnap < SNAP_COOLDOWN) return false;
    this.lastSnap = this.clock;
    s.setBroken(true);
    for (const e of s.ends) if (e !== s.ends[0]) e.visible = false;
    this.broken++;
    audio.stringSnap();
    this.env.stage.addShake(0.35);
    const alive = this.g.strings.filter((q) => !q.broken).length;
    this.env.toast(this.broken === 1 ? '崩。' : alive ? `又断一根。还剩 ${alive} 根。` : '一根都不剩了。', 'bad');
    this.snapAt = this.elapsed;
    // recoil: the bridge end curls up toward the bass/treble edge, the long end coils by the nut
    const sp = clamp(sAt, 0.05, 0.6);
    const lat = V(i < 3 ? -1 : 1, 0, 0);
    const bendA = lat.clone().multiplyScalar(0.8).add(V(0, 0.6, 0)).normalize();
    const bendB = lat.clone().multiplyScalar(-0.5).add(V(0, 0.85, 0)).normalize();
    const mat = s.mesh.material as THREE.Material;
    const a = new Curl(s.S.clone(), s.dir.clone(), bendA, s.len * sp, s.r, mat, 1.6);
    const b = new Curl(s.N.clone(), s.dir.clone().negate(), bendB, s.len * (1 - sp), s.r, mat, 2.4);
    for (const c of [a, b]) {
      this.env.group.add(c.mesh);
      this.curls.push(c);
      this.settling.push(c);
    }
    if (alive === 0 && (this.phase === 'countin' || this.phase === 'play')) {
      for (const t of this.targets) if (!t.judge) this.judge(t, 'miss', 0);
      this.phase = 'outro';
      this.outroAt = this.clock;
    }
    return true;
  }

  /* ───────────────────────────── per frame ───────────────────────────── */

  override update(dt: number) {
    super.update(dt);
    const g = this.g;
    // invisible fretting hand
    const now = this.chordNow();
    const b = this.songBeat();
    const next = this.phase === 'countin' || this.phase === 'play' ? chordAtBeat(Math.floor(b + CHORD_LEAD / BEAT) + 1 + 0.01) : null;
    this.applyChord(now, next && next !== now && b > -1.2 ? next : null, dt);
    // strings
    for (let i = 0; i < 6; i++) {
      const s = g.strings[i];
      s.pressD = Math.min(0.012, Math.max(0, this.press[i]));
      s.pressS = this.pressS[i];
      const resting = this.pressHold[i] > 0.06;
      s.update(dt, resting);
      // a finger resting on a ringing string silences it
      if (resting && !this.damped[i] && this.ringHz[i] > 0) {
        audio.damp(this.ringHz[i]);
        this.damped[i] = true;
      }
    }
    this.settling = this.settling.filter((c) => c.update(dt));
    this.track.update(dt, this.phase === 'idle' ? -COUNT_IN - 0.35 : b);
  }

  private applyChord(c: Chord, next: Chord | null, _dt: number) {
    const g = this.g;
    const p = new THREE.Vector3();
    for (let i = 0; i < 6; i++) {
      const f = c.frets[i];
      g.strings[i].setFret(f);
      const dot = g.dots[i];
      dot.visible = f > 0 && !g.strings[i].broken;
      if (dot.visible) dot.position.copy(dotPosition(i, f, p));
      g.crosses[i].visible = f < 0;
      const gh = g.ghosts[i];
      const nf = next ? next.frets[i] : 0;
      gh.visible = !!next && nf > 0 && nf !== f;
      if (gh.visible) gh.position.copy(dotPosition(i, nf, p)).add(V(0, -0.0001, 0));
    }
  }

  /* ───────────────────────────── result ───────────────────────────── */

  private accuracy() {
    const n = this.targets.length;
    return n ? (this.perfect + GOOD_W * this.good) / n : 0;
  }

  private finishSong() {
    if (this.done) return;
    this.phase = 'done';
    this.done = true;
    const acc = this.accuracy();
    const pct = Math.round(acc * 100);
    const success = acc >= PASS;
    const hand = this.env.getHand().spec;
    const hits = this.perfect + this.good;
    const avgMs = hits ? Math.round((this.errSum / hits) * 1000) : 0;
    if (success) audio.success();
    else audio.fail();
    let grade: [string, string];
    if (!success) grade = this.broken >= 4 ? ['拆琴师', 'GUITAR WRECKER'] : this.broken ? ['断弦之夜', 'BROKEN STRINGS'] : ['节拍之外', 'OFF THE BEAT'];
    else if (hand.id === 'soft') grade = ['闷音鼓手', 'MUTED DRUMMER'];
    else if (this.broken) grade = ['断弦者', 'STRING BREAKER'];
    else if (hand.id === 'pincer') grade = ['金属拨片', 'STEEL PICK'];
    else grade = acc >= 0.9 ? ['乐手', 'MUSICIAN'] : acc >= 0.75 ? ['街头艺人', 'BUSKER'] : ['篝火吉他手', 'CAMPFIRE STRUMMER'];
    const tone = hand.id === 'soft' ? '闷的' : hand.id === 'pincer' ? '金属的' : '清亮的';
    let share: string;
    if (!success) share = this.broken ? `我用 ${hand.code} 弹吉他，弹断了 ${this.broken} 根弦，准确率 ${pct}%。` : `我用 ${hand.code} 弹吉他，准确率 ${pct}%。节拍器对我很失望。`;
    else if (hand.id === 'soft') share = `我用 ${hand.code} 弹完了 8 小节吉他，准确率 ${pct}%——听起来像在拍纸箱。`;
    else share = this.broken ? `我用 ${hand.code} 弹完了 8 小节吉他，准确率 ${pct}%，代价是 ${this.broken} 根弦。` : `我用 ${hand.code} 弹完了 8 小节吉他，准确率 ${pct}%，${this.perfect} 下踩在点上。`;
    this.env.finish({
      success,
      grade: grade[0],
      gradeEn: grade[1],
      headline: `${pct}%`,
      headlineLabel: '准确率',
      stats: [
        ['完美', `${this.perfect} / ${this.targets.length}`],
        ['平均偏差', hits ? `${avgMs} ms` : '—'],
        ['断弦', `${this.broken} 根`],
        ['机械手', `${hand.code} · ${tone}音色`],
      ],
      insight: '扫一下弦，指尖要同时管住两件事：碰得多深、什么时候碰。机器要把它们拆成两个控制问题，再一起解；你从来不用想。',
      shareLine: share,
      score: Math.max(1, Math.round(acc * 1000 + this.perfect * 4 - this.broken * 60)),
      record: this.broken ? `${pct}% / 断${this.broken}` : `${pct}%`,
    });
  }

  /* ───────────────────────────── HUD ───────────────────────────── */

  hud(): HudModel {
    const hand = this.env.getHand();
    const id = hand.spec.id;
    const b = this.songBeat();
    const judged = this.perfect + this.good + this.miss;
    let objective = '在音孔上方左右扫一下弦，开始';
    if (this.phase === 'countin') objective = b < -COUNT_IN ? '预备——' : `预备—— ${Math.min(4, Math.floor(b) + COUNT_IN + 1)}`;
    else if (this.phase === 'play') objective = `第 ${Math.min(SONG.length, Math.floor(b / 4) + 1)} / ${SONG.length} 小节——跟着节拍扫弦`;
    else if (this.phase === 'outro') objective = '让最后一个和弦响完。';
    else if (this.phase === 'done') objective = '完成。可以继续随便弹。';

    let hint: string | null = null;
    const since = this.elapsed - this.feedbackAt;
    if (since < 0.7 && this.feedback) hint = this.feedback;
    else if (id === 'pincer' && this.elapsed - this.snapAt < 3) hint = '钳口压得太深。它没有力传感器，不知道自己多用力。';
    else if (this.clock - this.lastAir < 1.0 && this.airCount >= 3 && this.clock - this.lastContact > 0.5) hint = '再低一点——没碰到弦';
    else if (this.phase === 'idle' || this.phase === 'countin')
      hint =
        id === 'pincer'
          ? 'PX-1 没有力传感器：钳口压得太深，弦会断。'
          : id === 'soft'
            ? '硅胶手指会把弦的振动吸掉。'
            : '让指尖刚好扫过琴弦：→ 下扫，← 上扫';
    else if (this.phase === 'play' && id === 'soft' && b < 8) hint = '硅胶吸收了振动：只剩闷响。';

    const chord = this.chordNow();
    const metrics = [
      { label: '和弦', value: chord.name },
      { label: '准确率', value: judged ? `${Math.round(((this.perfect + GOOD_W * this.good) / judged) * 100)}%` : '—' },
      { label: '完美', value: String(this.perfect) },
    ];
    if (id === 'pincer' || this.broken) metrics.push({ label: '断弦', value: String(this.broken), alert: this.broken > 0 } as (typeof metrics)[number]);
    const bar = this.phase === 'idle' ? 0 : this.phase === 'countin' ? 0 : clamp(Math.floor(b / 4), 0, SONG.length);
    return {
      objective,
      metrics,
      progress: { value: this.phase === 'done' || this.phase === 'outro' ? SONG.length : bar, max: SONG.length, label: '小节' },
      gauge: {
        value: this.gaugeValue,
        max: 10,
        unit: 'N',
        zones: [
          { from: 0.2, to: 3, kind: 'hold' },
          { from: 3, to: K_STRING * D_SNAP, kind: 'warn' },
          { from: K_STRING * D_SNAP, to: 10, kind: 'break' },
        ],
        sensing: hand.spec.sensing,
        label: '压弦力',
      },
      hint,
    };
  }

  /* ───────────────────────────── reset / teardown ───────────────────────────── */

  reset() {
    for (const c of this.curls) c.dispose();
    this.curls = [];
    this.settling = [];
    for (const s of this.g.strings) {
      s.setBroken(false);
      for (const e of s.ends) e.visible = true;
    }
    for (const t of this.targets) {
      t.judge = null;
      t.err = 0;
    }
    this.phase = 'idle';
    this.songStart = Infinity;
    this.nextClick = -COUNT_IN;
    this.perfect = this.good = this.miss = 0;
    this.errSum = 0;
    this.broken = 0;
    this.plucks = this.strums = 0;
    this.group = null;
    this.lastStrum = { t: -9, dir: 0 };
    this.lastSnap = -9;
    this.lastPluck.fill(-9);
    this.pressHold.fill(0);
    this.primed = false;
    this.feedback = '';
    this.feedbackAt = this.snapAt = -9;
    this.elapsed = 0;
    this.done = false;
  }

  override teardown() {
    for (const c of this.curls) c.dispose();
    this.curls = [];
    this.track?.dispose();
    this.g?.dispose();
    super.teardown();
  }
}
