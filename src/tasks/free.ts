import * as THREE from 'three';
import { Task, type HudModel, type TaskEnv, type TaskMeta, type TaskResult } from './Task';
import { RAP, Prop } from '../physics/world';
import type { CameraShot } from '../render/stage';
import { defaultWorkspace, type Workspace } from '../input/controller';
import type { HandId, HumanPose } from '../hands/types';
import type { RobotHand } from '../hands/RobotHand';
import { audio } from '../audio/audio';
import { clamp01 } from '../core/math';
import { mats } from './kit';

/** A hand sign, defined on the human pose (detect) and on robot finger closure (evaluate). */
interface Gesture {
  id: string;
  name: string;
  en: string;
  /** desired per-finger state thumb..pinky: 'x' extended, 'c' curled, '-' don't care */
  pattern: string;
  /** thumb–index tips must touch */
  pinch?: boolean;
  /** fingers spread apart sideways (needs abduction joints) */
  spread?: boolean;
  /** what the robot is missing when it fails */
  why: Partial<Record<HandId, string>>;
}

const GESTURES: Gesture[] = [
  { id: 'v', name: '比个耶', en: 'PEACE', pattern: 'cxxcc', why: { soft: '三根手指共用一条气路，要弯一起弯', pincer: '它只有两片夹爪' } },
  { id: 'up', name: '点赞', en: 'THUMBS UP', pattern: 'xcccc', why: { soft: '它没有拇指', pincer: '它没有拇指' } },
  { id: 'rock', name: '摇滚', en: 'ROCK', pattern: 'cxccx', why: { soft: '没有小指，也没有食指', pincer: '只有张开和闭合两种状态' } },
  { id: 'ok', name: 'OK', en: 'OK', pattern: '--xxx', pinch: true, why: { soft: '它的手指只能一起弯', pincer: '倒是能捏，可没有另外三根手指' } },
  { id: 'point', name: '指一下', en: 'POINT', pattern: '-xccc', why: { soft: '它的手指只能一起弯', pincer: '没有可以伸出来的手指' } },
  { id: 'spread', name: '五指张开', en: 'SPREAD', pattern: 'xxxxx', spread: true, why: { soft: '硅胶手指不会侧摆', pincer: '它只有两片夹爪' } },
];

/** curled/extended state of each finger from a human pose */
function humanStates(p: HumanPose) {
  return [0, 1, 2, 3, 4].map((f) => (f === 0 ? p.curl[0] : p.curl[f]));
}

function matchHuman(g: Gesture, p: HumanPose) {
  const s = humanStates(p);
  for (let f = 0; f < 5; f++) {
    const c = g.pattern[f];
    if (c === 'x' && s[f] > (f === 0 ? 0.45 : 0.38)) return false;
    if (c === 'c' && s[f] < (f === 0 ? 0.42 : 0.55)) return false;
  }
  if (g.pinch && p.pinchDist > 0.035) return false;
  if (g.spread && p.abd[1] - p.abd[4] < 0.3) return false;
  return true;
}

/** robot finger closure 0..1 for finger index (anthro only) */
function robotClosure(hand: RobotHand, finger: number) {
  const chain = hand.chains.find((c) => c.finger === finger);
  if (!chain) return null;
  let s = 0, n = 0;
  chain.joints.forEach((ji, k) => {
    const w = chain.weights[k];
    if (!w) return;
    const j = hand.joints[ji];
    s += (j.q - j.min) / (j.max - j.min || 1);
    n++;
  });
  return n ? s / n : 0;
}

function matchRobot(g: Gesture, hand: RobotHand): boolean {
  if (hand.spec.form === 'claw') return false;
  for (let f = 0; f < 5; f++) {
    const c = g.pattern[f];
    const v = robotClosure(hand, f);
    if (v === null) return false;
    if (c === 'x' && v > (f === 0 ? 0.42 : 0.3)) return false;
    if (c === 'c' && v < (f === 0 ? 0.3 : 0.5)) return false;
  }
  if (g.spread) {
    const abd = (finger: number) => {
      const chain = hand.chains.find((c) => c.finger === finger);
      const idx = chain?.joints.find((_, k) => chain.weights[k] === 0 && hand.joints[chain.joints[k]].name !== 'LF5');
      return idx === undefined ? null : hand.joints[idx].q;
    };
    const a = abd(1), b = abd(4);
    if (a === null || b === null || Math.abs(a - b) < 0.3) return false;
  }
  if (g.pinch) {
    hand.root.updateMatrixWorld(true);
    const a = hand.anchors.get('tip0'), b = hand.anchors.get('tip1');
    if (!a || !b) return false;
    const pa = new THREE.Vector3().setFromMatrixPosition(a.matrixWorld);
    const pb = new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
    if (pa.distanceTo(pb) > 0.028) return false;
  }
  return true;
}

/** synthetic human pose for a gesture (mouse players / "let it try") */
export function gesturePose(g: Gesture, p: HumanPose) {
  for (let f = 0; f < 5; f++) {
    const c = g.pattern[f];
    const k = c === 'x' ? 0.02 : c === 'c' ? 0.95 : 0.4;
    p.curl[f] = k;
    p.flex[f * 3] = f === 0 ? (c === 'c' ? 0.7 : -0.1) : k * 1.35;
    p.flex[f * 3 + 1] = k * 1.5;
    p.flex[f * 3 + 2] = k * 1.0;
    p.abd[f] = 0;
  }
  p.thumbOpp = g.pinch ? 1 : g.pattern[0] === 'x' ? 0.05 : 0.75;
  if (g.pinch) {
    p.flex[0] = 0.5;
    p.flex[1] = 0.55;
    p.flex[2] = 0.5;
    p.flex[3] = 0.75;
    p.flex[4] = 0.9;
    p.flex[5] = 0.6;
    p.curl[1] = 0.5;
  }
  if (g.spread) {
    p.abd[1] = 0.3;
    p.abd[2] = 0.08;
    p.abd[3] = -0.12;
    p.abd[4] = -0.3;
  }
  p.pinchDist = g.pinch ? 0.01 : 0.09;
  p.grip = (p.curl[1] + p.curl[2] + p.curl[3] + p.curl[4]) / 4;
}

export class FreeTask extends Task {
  readonly meta: TaskMeta = {
    id: 'free',
    index: '00',
    title: '镜子',
    titleEn: 'MIRROR',
    verb: '对着它比个手势',
    goal: '比个手势，看它能不能学会',
    human: '你随手就能比出几十种手势',
    robot: '手势需要每根手指独立、精准地动起来',
  };
  private target = 0;
  private holdHuman = 0;
  private results = new Map<string, 'ok' | 'fail'>();
  private evalT = 0;
  private lastLine = '';
  /** a mouse/“let it try” request */
  private tryGesture: Gesture | null = null;
  private tryT = 0;

  workspace(_hand: HandId): Workspace {
    const ws = defaultWorkspace();
    ws.bounds.set(new THREE.Vector3(-0.16, 0.06, -0.06), new THREE.Vector3(0.16, 0.3, 0.12));
    ws.depth = 0.02;
    ws.neutral.identity();
    ws.rotGain = 0.9;
    ws.maxTilt = 1.3;
    return ws;
  }

  shot(): CameraShot {
    return { target: new THREE.Vector3(0, 0.15, 0), distance: 0.78, yaw: 0, pitch: 0.16, fov: 30 };
  }

  setup(env: TaskEnv) {
    this.env = env;
    const { pw, group } = env;
    // a few toys on the table
    const wood = mats.wood();
    const toys: { geo: THREE.BufferGeometry; cd: ReturnType<typeof RAP.ColliderDesc.cuboid>; shape: any; pos: THREE.Vector3; mass: number; mat: THREE.Material; material: 'wood' | 'plastic' }[] = [
      { geo: new THREE.BoxGeometry(0.04, 0.04, 0.04), cd: RAP.ColliderDesc.cuboid(0.02, 0.02, 0.02), shape: { kind: 'box', hx: 0.02, hy: 0.02, hz: 0.02, round: 0.002 }, pos: new THREE.Vector3(-0.13, 0.02, -0.04), mass: 0.03, mat: wood, material: 'wood' },
      { geo: new THREE.BoxGeometry(0.03, 0.03, 0.03), cd: RAP.ColliderDesc.cuboid(0.015, 0.015, 0.015), shape: { kind: 'box', hx: 0.015, hy: 0.015, hz: 0.015, round: 0.002 }, pos: new THREE.Vector3(-0.13, 0.055, -0.04), mass: 0.015, mat: new THREE.MeshStandardMaterial({ color: '#2b2c2e', roughness: 0.6 }), material: 'wood' },
      { geo: new THREE.SphereGeometry(0.022, 40, 24), cd: RAP.ColliderDesc.ball(0.022), shape: { kind: 'sphere', r: 0.022 }, pos: new THREE.Vector3(0.13, 0.022, -0.02), mass: 0.02, mat: new THREE.MeshPhysicalMaterial({ color: '#FF4F1A', roughness: 0.35, clearcoat: 0.6 }), material: 'plastic' },
    ];
    for (const t of toys) {
      const m = new THREE.Mesh(t.geo, t.mat);
      m.castShadow = m.receiveShadow = true;
      const holder = new THREE.Group();
      holder.add(m);
      group.add(holder);
      const p = new Prop(pw, { name: 'toy', mesh: holder, collider: t.cd, shape: t.shape, position: t.pos, mass: t.mass, material: t.material, friction: 0.7, restitution: t.material === 'plastic' ? 0.45 : 0.1 });
      p.onImpact = (s) => audio.impact(t.material, s);
    }
  }

  /** request the robot to attempt a gesture (mouse mode / "让它试试") */
  attempt(i: number) {
    this.target = i;
    this.tryGesture = GESTURES[i];
    this.tryT = 0;
    audio.ui('select');
  }

  override actions() {
    return GESTURES.map((g, i) => ({ label: g.name, key: i === this.target ? 'G' : undefined, run: () => this.attempt(i) }));
  }

  get gestures() {
    return GESTURES;
  }
  get current() {
    return this.target;
  }

  override overridePose(pose: HumanPose) {
    if (!this.tryGesture) return false;
    // drive the hand with the gesture template, as if the player made it
    gesturePose(this.tryGesture, pose);
    return true;
  }

  override update(dt: number) {
    super.update(dt);
    const g = GESTURES[this.target];
    const hand = this.env.getHand();
    const human = this.env.input.pose;
    const camera = this.env.input.mode === 'camera' && this.env.input.present;
    const humanOk = this.tryGesture ? true : camera && matchHuman(g, human);
    if (this.tryGesture) this.tryT += dt;
    this.holdHuman = humanOk ? this.holdHuman + dt : 0;
    // give the actuators time to get there, then judge
    if (this.holdHuman > 0.9) {
      this.evalT += dt;
      if (this.evalT > 0.2) {
        const ok = matchRobot(g, hand);
        this.resolve(g, hand, ok);
      }
    } else this.evalT = 0;
    if (this.tryGesture && this.tryT > 2.6) this.tryGesture = null;
  }

  private resolve(g: Gesture, hand: RobotHand, ok: boolean) {
    this.holdHuman = 0;
    this.evalT = 0;
    this.tryGesture = null;
    const key = `${g.id}`;
    this.results.set(key, ok ? 'ok' : 'fail');
    const spec = hand.spec;
    if (ok) {
      audio.success();
      this.env.toast(`${spec.code} 学会了：${g.name}`, 'good');
      this.lastLine = `我比了个「${g.name}」，${spec.code} 也比了一个。`;
    } else {
      audio.fail();
      const why = g.why[spec.id] ?? '它的手指没能摆到位';
      this.env.toast(`${spec.code} 做不到 — ${why}`, 'bad');
      this.lastLine = `我比了个「${g.name}」，${spec.code} 比了个……别的。`;
    }
    this.shareable = this.makeShare(g, ok, spec.code, spec.dof);
    // advance to the next gesture
    this.target = (this.target + 1) % GESTURES.length;
  }

  private makeShare(g: Gesture, ok: boolean, code: string, dof: number): TaskResult {
    return {
      success: ok,
      grade: ok ? g.name : `${g.name}？`,
      gradeEn: g.en,
      headline: `${dof} DOF`,
      headlineLabel: code,
      stats: [],
      insight: ok ? '你随手比出的手势，需要每根手指独立而精准地运动。它做到了这一次。' : '你随手比出的手势，需要每根手指独立而精准地运动。少一个自由度，就少一种表达。',
      shareLine: this.lastLine,
      score: 0,
      record: '',
    };
  }

  hud(): HudModel {
    const g = GESTURES[this.target];
    const camera = this.env.input.mode === 'camera';
    const hand = this.env.getHand();
    const progress = this.holdHuman > 0 ? `保持住… ${'●'.repeat(Math.min(3, Math.ceil(this.holdHuman / 0.3)))}` : null;
    return {
      objective: camera ? `对着它比个「${g.name}」` : `让 ${hand.spec.code} 试试「${g.name}」`,
      metrics: GESTURES.map((x) => {
        const r = this.results.get(x.id);
        return { label: x.name, value: r === 'ok' ? '●' : r === 'fail' ? '×' : '○', alert: r === 'fail' };
      }),
      hint: progress ?? (camera ? '它会尽力模仿你的每根手指' : '按 G 让它试试下一个手势；也可以随便玩桌上的东西'),
    };
  }

  reset() {
    this.results.clear();
    this.target = 0;
    this.elapsed = 0;
    this.done = false;
    this.shareable = null;
  }

  /** human-readable closure snapshot (for debugging) */
  debug() {
    const hand = this.env.getHand();
    return [0, 1, 2, 3, 4].map((f) => clamp01(robotClosure(hand, f) ?? -1).toFixed(2)).join(' ');
  }
}
