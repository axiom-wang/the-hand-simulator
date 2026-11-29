import * as THREE from 'three';
import { Task, type HudModel, type TaskEnv, type TaskMeta } from './Task';
import type { CameraShot } from '../render/stage';
import { defaultWorkspace, type Workspace } from '../input/controller';
import type { HandId } from '../hands/types';
import { formatTime } from '../core/math';

/** STUB — to be implemented. */
export class OrangeTask extends Task {
  readonly meta: TaskMeta = {
    id: 'orange',
    index: '04',
    title: '橘子',
    titleEn: 'ORANGE',
    verb: '剥开一只橘子',
    goal: '用指尖刺破果皮，把橘子皮一瓣一瓣剥开',
    human: '指甲刺破果皮，指腹感受撕裂的方向',
    robot: '机械手没有指甲',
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
