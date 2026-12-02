import { Object3D, Quaternion, Vector3, MathUtils } from 'three';

type Triple = [number, number, number];
export interface Joint {
  name: string;
  parent: string;
  child: string;
  type: 'revolute' | 'fixed';
  origin: { xyz: Triple; rpy: Triple };
  axis?: Triple;
  gltfAxis?: Triple;
  limit?: { lower: number; upper: number; effort: number; velocity: number };
  mimic?: { joint: string; multiplier: number; offset: number };
}
export interface ControlConfig {
  model: string;
  side: string;
  release: string;
  urdf: string;
  root: string;
  sourceTriangles: number;
  joints: Joint[];
  tips: Record<string, string>;
  presets: Record<string, Record<string, number>>;
  view: { center: Triple; direction: Triple; height: number };
}

/** Commands are joint-name → radians. Idle frames do not advance interpolation. */
export class HandController {
  readonly values: Record<string, number> = {};
  readonly targets: Record<string, number> = {};
  private readonly hinges: { joint: Joint; node: Object3D; rest: Quaternion; axis: Vector3 }[];
  private readonly rotation = new Quaternion();

  constructor(readonly model: Object3D, readonly config: ControlConfig) {
    this.hinges = config.joints.filter(j => j.type === 'revolute').map(joint => {
      const node = model.getObjectByName(joint.child);
      if (!node || !joint.gltfAxis || !joint.limit) throw Error('关节节点不完整 ' + joint.name);
      this.values[joint.name] = 0;
      if (!joint.mimic) this.targets[joint.name] = 0;
      return { joint, node, rest: node.quaternion.clone(), axis: new Vector3(...joint.gltfAxis).normalize() };
    });
  }

  setPose(pose: Record<string, number>) {
    const updates: Record<string, number> = {};
    for (const [name, value] of Object.entries(pose)) {
      const j = this.hinges.find(h => h.joint.name === name)?.joint;
      if (!j?.limit || j.mimic || !Number.isFinite(value)) throw Error('无效的主动关节指令 ' + name);
      updates[name] = MathUtils.clamp(value, j.limit.lower, j.limit.upper);
    }
    Object.assign(this.targets, updates);
  }

  /** Normalize a gesture channel against the authored half-grip pose for this hand. */
  setFingerCurl(finger: 'TH' | 'FF' | 'MF' | 'RF' | 'LF', amount: number) {
    if (!Object.hasOwn(this.config.tips, finger) || !Number.isFinite(amount)) throw Error('无效的手指通道');
    const weight = MathUtils.clamp(amount, 0, 1);
    const pose: Record<string, number> = {};
    for (const [name, target] of Object.entries(this.config.presets.curl)) {
      if (name.startsWith(finger)) {
        const neutral = this.config.presets.neutral[name];
        pose[name] = MathUtils.lerp(neutral, target, weight);
      }
    }
    this.setPose(pose);
  }

  update(seconds: number) {
    for (const { joint: j } of this.hinges) {
      if (j.mimic) continue;
      const q = this.values[j.name];
      const maxStep = j.limit!.velocity * Math.max(0, seconds);
      this.values[j.name] = q + MathUtils.clamp(this.targets[j.name] - q, -maxStep, maxStep);
    }
    for (const { joint: j, node, rest, axis } of this.hinges) {
      if (j.mimic) {
        const { joint, multiplier, offset } = j.mimic;
        this.values[j.name] = this.values[joint] * multiplier + offset;
      }
      node.quaternion.copy(rest).multiply(this.rotation.setFromAxisAngle(axis, this.values[j.name]));
    }
  }
}
