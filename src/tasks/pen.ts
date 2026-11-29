import * as THREE from 'three';
import { Task, type HudModel, type TaskEnv, type TaskMeta } from './Task';
import type { CameraShot } from '../render/stage';
import { defaultWorkspace, type Workspace } from '../input/controller';
import type { HandId } from '../hands/types';
import { formatTime } from '../core/math';

/** STUB — to be implemented. */
export class PenTask extends Task {
  readonly meta: TaskMeta = {
    id: 'pen',
    index: '03',
    title: '转笔',
    titleEn: 'PEN SPIN',
    verb: '让笔绕拇指转一圈',
    goal: '用中指弹出，让笔绕拇指转一圈，再接住它',
    human: '很多人在课堂上无师自通',
    robot: '2023 年，研究者借助大语言模型自动设计奖励函数，才在仿真中教会机械手转笔',
  };
  workspace(_hand: HandId): Workspace {
    return defaultWorkspace();
  }
  shot(): CameraShot {
    return { target: new THREE.Vector3(0, 0.06, 0), distance: 0.7, yaw: 0.3, pitch: 0.4, fov: 30 };
  }
  setup(env: TaskEnv) {
    this.env = env;
  }
  hud(): HudModel {
    return { objective: this.meta.goal, metrics: [{ label: '用时', value: formatTime(this.elapsed) }] };
  }
  reset() {
    this.elapsed = 0;
    this.done = false;
  }
}
