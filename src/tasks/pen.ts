import * as THREE from 'three';
import { Task, type HudModel, type TaskEnv, type TaskMeta } from './Task';
import type { CameraShot } from '../render/stage';
import { defaultWorkspace, type Workspace } from '../input/controller';
import type { HandId } from '../hands/types';
import { formatTime } from '../core/math';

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
  workspace(hand: HandId): Workspace {
    const ws = defaultWorkspace();
    ws.bounds.set(new THREE.Vector3(-0.16, 0.05, -0.08), new THREE.Vector3(0.16, 0.2, 0.1));
    const claw = hand === 'pincer' || hand === 'soft';
    ws.neutral.setFromEuler(new THREE.Euler(claw ? 1.57 : 1.75, 0, 0));
    return ws;
  }
  shot(): CameraShot {
    return { target: new THREE.Vector3(0, 0.08, 0.04), distance: 0.6, yaw: 0.3, pitch: 0.7, fov: 30 };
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
