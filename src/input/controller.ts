import * as THREE from 'three';
import { CameraTracker } from './camera';
import { MouseDriver } from './mouse';
import { palmRotation } from './landmarks';
import { createHumanPose, type HumanPose } from '../hands/types';
import { clamp, invLerp, lerp } from '../core/math';

export type InputMode = 'camera' | 'mouse';

export interface Workspace {
  /** bounds for the steered grasp point */
  bounds: THREE.Box3;
  /** default z of the pointer plane (mouse) / depth centre (camera) */
  depth: number;
  /** robot neutral orientation when the player's palm faces the camera */
  neutral: THREE.Quaternion;
  /** how much of the player's wrist rotation is transferred (0..1) */
  rotGain: number;
  /** max deviation from neutral (radians) */
  maxTilt: number;
}

export function defaultWorkspace(): Workspace {
  return {
    bounds: new THREE.Box3(new THREE.Vector3(-0.28, 0.02, -0.12), new THREE.Vector3(0.28, 0.32, 0.16)),
    depth: 0.0,
    neutral: new THREE.Quaternion().setFromEuler(new THREE.Euler(1.15, 0, 0)),
    rotGain: 0.8,
    maxTilt: 1.15,
  };
}

const _q = new THREE.Quaternion();
const _id = new THREE.Quaternion();
const _ray = new THREE.Raycaster();
const _plane = new THREE.Plane();
const _v = new THREE.Vector3();

/**
 * Unifies camera tracking and mouse fallback into: a HumanPose (fingers),
 * a world-space target point for the hand and a target orientation.
 */
export class InputController {
  mode: InputMode = 'mouse';
  readonly camera = new CameraTracker();
  readonly mouse: MouseDriver;
  readonly pose: HumanPose = createHumanPose();
  readonly targetPoint = new THREE.Vector3(0, 0.15, 0);
  readonly targetQuat = new THREE.Quaternion();
  ws: Workspace = defaultWorkspace();
  chirality: 1 | -1 = -1;
  present = false;
  /** palm scale at calibration */
  private scale0 = 0;
  private scaleSamples: number[] = [];
  /** debug/test hook: force the target point */
  override: THREE.Vector3 | null = null;
  /** seconds the camera hand has been continuously visible */
  visibleFor = 0;

  constructor(canvas: HTMLElement, private cam: THREE.PerspectiveCamera) {
    this.mouse = new MouseDriver(canvas);
  }

  setMode(m: InputMode) {
    this.mode = m;
    this.mouse.active = m === 'mouse';
    if (m === 'mouse') this.mouse.reset();
  }

  setWorkspace(ws: Workspace) {
    this.ws = ws;
  }

  recalibrate() {
    this.scale0 = 0;
    this.scaleSamples = [];
  }

  update(dt: number) {
    if (this.mode === 'camera') this.updateCamera(dt);
    else this.updateMouse(dt);
    if (this.override) this.targetPoint.copy(this.override);
  }

  private updateCamera(dt: number) {
    const cam = this.camera;
    const m = cam.measurement;
    this.present = cam.present && !!m;
    if (!this.present || !m) {
      this.visibleFor = 0;
      return;
    }
    this.visibleFor += dt;
    // pose
    const p = this.pose;
    p.flex.set(m.pose.flex);
    p.abd.set(m.pose.abd);
    p.curl.set(m.pose.curl);
    p.thumbOpp = m.pose.thumbOpp;
    p.pinchDist = m.pose.pinchDist;
    p.grip = m.pose.grip;
    this.chirality = m.chirality;
    // depth calibration: median palm size over the first ~0.7s of visibility
    if (!this.scale0) {
      this.scaleSamples.push(m.scale);
      if (this.scaleSamples.length > 18) {
        const s = [...this.scaleSamples].sort((a, b) => a - b);
        this.scale0 = s[Math.floor(s.length / 2)];
      }
    }
    const b = this.ws.bounds;
    const x = lerp(b.min.x, b.max.x, invLerp(0.16, 0.84, m.cx));
    const y = lerp(b.min.y, b.max.y, invLerp(0.86, 0.2, m.cy));
    let z = this.ws.depth;
    if (this.scale0) {
      const rel = clamp(m.scale / this.scale0 - 1, -0.55, 0.55);
      z = this.ws.depth + rel * (b.max.z - b.min.z) * 1.1;
    }
    this.targetPoint.set(x, y, z).clamp(b.min, b.max);
    // orientation: neutral ⊗ (scaled palm rotation)
    palmRotation(m, _q);
    _q.copy(_id).slerp(_q, this.ws.rotGain);
    const ang = 2 * Math.acos(clamp(Math.abs(_q.w), 0, 1));
    if (ang > this.ws.maxTilt) _q.copy(_id).slerp(_q, this.ws.maxTilt / ang);
    this.targetQuat.copy(this.ws.neutral).multiply(_q);
  }

  private updateMouse(dt: number) {
    const ms = this.mouse;
    ms.update(dt);
    this.present = true;
    this.visibleFor += dt;
    const g = ms.grip;
    const p = this.pose;
    for (let f = 0; f < 5; f++) {
      const c = clamp(g + ms.fingers[f], 0, 1);
      p.curl[f] = c;
      p.flex[f * 3] = c * 1.3;
      p.flex[f * 3 + 1] = c * 1.45;
      p.flex[f * 3 + 2] = c * 1.0;
      p.abd[f] = 0.04 * (1 - c) * (f - 2);
    }
    p.flex[0] = -0.1 + g * 0.8;
    p.flex[1] = Math.min(1, ms.fingers[0] + g) * 0.8;
    p.flex[2] = Math.min(1, ms.fingers[0] + g) * 0.9;
    p.thumbOpp = 0.12 + 0.8 * Math.min(1, g * 1.4);
    p.pinchDist = lerp(0.105, 0.012, Math.min(1, g + ms.fingers[1] * 0.3));
    p.grip = g;
    const w = ms.pinch;
    if (w > 0) {
      const c = Math.max(p.curl[1], 0.55 * w);
      p.curl[1] = c;
      p.flex[3] = c * 1.3;
      p.flex[4] = c * 1.45;
      p.flex[5] = c * 1.0;
      p.thumbOpp = lerp(p.thumbOpp, 1.0, w);
      p.flex[0] = lerp(p.flex[0], 0.5, w);
      p.flex[1] = lerp(p.flex[1], 0.55, w);
      p.flex[2] = lerp(p.flex[2], 0.5, w);
      p.pinchDist = lerp(p.pinchDist, 0.012, w);
    }
    // pointer ray → plane facing the camera through z = depth
    const b = this.ws.bounds;
    const depth = this.ws.depth + ms.depth * (b.max.z - b.min.z) * 0.5;
    _ray.setFromCamera(ms.ndc, this.cam);
    const n = _v.set(0, 0, 1);
    _plane.setFromNormalAndCoplanarPoint(n, new THREE.Vector3(0, 0, depth));
    const hit = _ray.ray.intersectPlane(_plane, new THREE.Vector3());
    if (hit) this.targetPoint.copy(hit).clamp(b.min, b.max);
    const e = new THREE.Euler(ms.pitch * 0.8, ms.yaw * 0.9, ms.roll, 'XYZ');
    this.targetQuat.copy(this.ws.neutral).multiply(_q.setFromEuler(e));
  }
}
