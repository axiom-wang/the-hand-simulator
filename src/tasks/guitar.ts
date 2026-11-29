import * as THREE from 'three';
import { Task, type HudModel, type TaskEnv, type TaskMeta } from './Task';
import type { CameraShot } from '../render/stage';
import { defaultWorkspace, type Workspace } from '../input/controller';
import type { HandId } from '../hands/types';
import { formatTime } from '../core/math';

/** STUB — to be implemented. */
export class GuitarTask extends Task {
  readonly meta: TaskMeta = {
    id: 'guitar',
    index: '05',
    title: '吉他',
    titleEn: 'GUITAR',
    verb: '弹一段吉他',
    goal: '跟着节拍扫弦，弹完一段',
    human: '扫弦的时机误差以毫秒计，你却不用想',
    robot: '力度、时机、接触——每一项都是一个控制问题',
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
