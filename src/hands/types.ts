import type * as THREE from 'three';

export type HandId = 'pincer' | 'soft' | 'prima1' | 'flex2';
export const HAND_ORDER: HandId[] = ['pincer', 'soft', 'prima1', 'flex2'];

/** Chirality-agnostic description of the player's hand, produced by camera or mouse input. */
export interface HumanPose {
  /** per finger 0=thumb..4=pinky: flexion at the three joints (radians, + = toward palm) */
  flex: Float32Array; // 15 = 5 fingers * 3 joints
  /** per finger abduction at MCP (radians, + = toward thumb side) */
  abd: Float32Array; // 5
  /** thumb opposition 0 (flat beside palm) .. 1 (in front of palm) */
  thumbOpp: number;
  /** 0 open .. 1 fully curled, per finger */
  curl: Float32Array; // 5
  /** thumb-tip to index-tip distance in metres */
  pinchDist: number;
  /** 0..1 overall closure (mean of finger curls) */
  grip: number;
}

export function createHumanPose(): HumanPose {
  return {
    flex: new Float32Array(15),
    abd: new Float32Array(5),
    thumbOpp: 0.3,
    curl: new Float32Array(5),
    pinchDist: 0.09,
    grip: 0,
  };
}

export type JointKind = 'revolute' | 'prismatic';

export interface Joint {
  name: string;
  node: THREE.Object3D;
  kind: JointKind;
  axis: THREE.Vector3;
  min: number;
  max: number;
  q: number;
  baseQuat: THREE.Quaternion;
  basePos: THREE.Vector3;
}

export type ColliderSpec =
  | { type: 'capsule'; a: THREE.Vector3; b: THREE.Vector3; r: number }
  | { type: 'box'; center: THREE.Vector3; half: THREE.Vector3 };

export interface Link {
  name: string;
  node: THREE.Object3D;
  collider: ColliderSpec;
  /** chain index this link belongs to, or -1 for palm/static links */
  chain: number;
  /** depth inside the chain: link moves with chain joints [0..depth] */
  depth: number;
  /** spheres (node-local) used by the SDF contact queries */
  spheres: { c: THREE.Vector3; r: number }[];
  tip: boolean;
  /** world-space cached sphere centres (updated by solver) */
  world: THREE.Vector3[];
  /** whether the link counts as a palm-side support for power grasps */
  palm: boolean;
}

export type ChainMode = 'coupled' | 'sequential';

export interface Chain {
  /** Proximal URDF node, independent of control ordering. */
  root: THREE.Object3D;
  name: string;
  /** joints that the compliance solver moves (proximal → distal) */
  joints: number[];
  /** weight of each joint toward closure (0 for joints that do not close, e.g. abduction) */
  weights: number[];
  links: number[];
  mode: ChainMode;
  /** underactuated: blocked proximal joints pass their excess travel to distal joints */
  adaptive: boolean;
  /** N per unit of normalised closure deficit */
  stiffness: number;
  maxForce: number;
  /** solver output */
  force: number;
  deficit: number;
  /** displayed (sensor) value */
  sensed: number;
  /** index of the finger in human terms (0 thumb..4 pinky), or -1 */
  finger: number;
}

export interface ActuatorMap {
  joint: number;
  /** joint target = min + (max-min) * clamp(offset + ratio * actuatorPos) */
  ratio: number;
  offset: number;
}

export type ActuatorDynamics =
  | { type: 'rate'; speed: number } // normalised units / s
  | { type: 'lag'; tau: number; speed: number } // first order (pneumatics)
  | { type: 'spring'; freq: number; zeta: number; speed: number }; // second order

export interface Actuator {
  name: string;
  cmd: number;
  pos: number;
  vel: number;
  maps: ActuatorMap[];
  dyn: ActuatorDynamics;
}

export type Sensing = 'none' | 'pressure' | 'current' | 'tactile';

export interface HandSpec {
  id: HandId;
  code: string;
  name: string;
  nameEn: string;
  kind: string;
  kindEn: string;
  dof: number;
  actuatorCount: number;
  drive: string;
  driveEn: string;
  gripN: number;
  responseMs: number;
  sensing: Sensing;
  sensingLabel: string;
  friction: number;
  quote: string;
  quoteEn: string;
  /** 'claw' grippers approach along +Z with no thumb; 'anthro' hands are human-like */
  form: 'claw' | 'anthro';
  /** point (hand-local) that the player steers; usually the centre of a grasp */
  graspCenter: [number, number, number];
  /** arm/hand stiffness when pressing down onto something (N/m) and the force cap (N) */
  pressStiffness: number;
  pressMax: number;
  build: (b: import('./RobotHand').HandBuilder) => void;
  retarget: (pose: HumanPose, act: Actuator[]) => void;
}

export interface Materials {
  shell: THREE.Material;
  shellDark: THREE.Material;
  metal: THREE.Material;
  metalDark: THREE.Material;
  rubber: THREE.Material;
  accent: THREE.Material;
  silicone: THREE.Material;
  siliconeInner: THREE.Material;
  pin: THREE.Material;
  sensor: THREE.Material;
  softTouch: THREE.Material;
  glass: THREE.Material;
  led: THREE.MeshStandardMaterial;
}
