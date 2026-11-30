import * as THREE from 'three';
import type { Stage, CameraShot } from '../render/stage';
import type { PhysicsWorld } from '../physics/world';
import type { HandPhysics } from '../physics/handPhysics';
import type { RobotHand } from '../hands/RobotHand';
import type { InputController, Workspace } from '../input/controller';
import type { HandId, Sensing } from '../hands/types';

export type TaskId = 'egg' | 'chopsticks' | 'pen' | 'orange' | 'guitar' | 'free';

export interface GaugeModel {
  /** true force/pressure value used for the bar (N or kPa) */
  value: number;
  max: number;
  unit: string;
  /** zones in the same unit */
  zones: { from: number; to: number; kind: 'hold' | 'warn' | 'break' }[];
  sensing: Sensing;
  label: string;
}

export interface Metric {
  label: string;
  value: string;
  alert?: boolean;
}

export interface HudModel {
  objective: string;
  metrics: Metric[];
  gauge?: GaugeModel | null;
  progress?: { value: number; max: number; label?: string } | null;
  /** short contextual hint (e.g. "张开手指，松开它") */
  hint?: string | null;
}

export interface TaskResult {
  success: boolean;
  /** e.g. "温柔的机器" */
  grade: string;
  gradeEn: string;
  headline: string;
  headlineLabel: string;
  stats: [string, string][];
  /** one line making the human/robot contrast tangible */
  insight: string;
  /** sentence for the share poster, first person */
  shareLine: string;
  /** numeric score for local records (higher = better) */
  score: number;
  /** record summary for the capability matrix, e.g. "00:14" or "3 次" */
  record: string;
}

export interface TaskEnv {
  stage: Stage;
  pw: PhysicsWorld;
  hp: HandPhysics;
  input: InputController;
  group: THREE.Group;
  getHand(): RobotHand;
  /** a moment worth a camera nudge / flash in the HUD */
  toast(text: string, tone?: 'neutral' | 'bad' | 'good'): void;
  finish(result: TaskResult): void;
  /** brief slow motion for dramatic moments (real-time seconds, time scale) */
  slowmo?(seconds: number, scale: number): void;
}

export interface TaskMeta {
  id: TaskId;
  index: string;
  title: string;
  titleEn: string;
  verb: string;
  goal: string;
  /** "人类 3 岁就会" style comparison shown on the task card */
  human: string;
  /** one-line robotics reality */
  robot: string;
}

export abstract class Task {
  abstract readonly meta: TaskMeta;
  protected env!: TaskEnv;
  elapsed = 0;
  done = false;
  /** a mid-task moment the player can turn into a poster (e.g. a gesture) */
  shareable: TaskResult | null = null;
  /** optionally replace the player's pose before it drives the hand (return true if replaced) */
  overridePose?(pose: import('../hands/types').HumanPose): boolean;
  /** optional quick actions shown as chips in the HUD */
  actions?(): { label: string; key?: string; run: () => void }[];

  abstract workspace(hand: HandId): Workspace;
  abstract shot(): CameraShot;
  /** create scene objects */
  abstract setup(env: TaskEnv): void;
  /** called when the hand is swapped mid-task */
  onHandChanged(_hand: RobotHand): void {}
  /** per physics step, before world.step */
  fixedUpdate(_h: number): void {}
  /** per physics step, after world.step */
  postStep(_h: number): void {}
  /** per frame */
  update(dt: number): void {
    if (!this.done) this.elapsed += dt;
  }
  abstract hud(): HudModel;
  /** reset to initial state (retry) */
  abstract reset(): void;
  teardown(): void {
    this.env.pw.clear();
    this.env.hp.statics = [];
    this.env.group.clear();
  }
}
