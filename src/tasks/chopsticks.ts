import * as THREE from 'three';
import { Task, type HudModel, type TaskEnv, type TaskMeta } from './Task';
import type { CameraShot } from '../render/stage';
import { defaultWorkspace, type Workspace } from '../input/controller';
import type { HandId } from '../hands/types';
import { formatTime } from '../core/math';

/** STUB — to be implemented. */
export class ChopsticksTask extends Task {
  readonly meta: TaskMeta = {
    id: 'chopsticks',
    index: '02',
    title: '筷子',
    titleEn: 'CHOPSTICKS',
    verb: '用筷子夹花生',
    goal: '用筷子把 5 颗花生从碟子夹进碗里',
    human: '多数孩子几岁时就学会了用筷子夹起一颗花生',
    robot: '使用工具，意味着隔着另一根“手指”去感受世界',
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
