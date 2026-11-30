import * as THREE from 'three';
import { Stage } from '../render/stage';
import { getMaterials } from '../render/materials';
import { PhysicsWorld } from '../physics/world';
import { HandPhysics } from '../physics/handPhysics';
import { InputController } from '../input/controller';
import { RobotHand } from '../hands/RobotHand';
import { HAND_SPECS } from '../hands/specs';
import type { HandId, HumanPose } from '../hands/types';
import { createHumanPose } from '../hands/types';
import type { Task, TaskEnv, TaskResult } from '../tasks/Task';
import { Cable } from '../render/cable';
import { audio } from '../audio/audio';
import { clamp, damp } from '../core/math';

export type GameMode = 'showcase' | 'task';

/**
 * Simulation runtime: owns the stage, physics, input, the active robot hand and task.
 * UI lives elsewhere and talks to the game through the public API and callbacks.
 */
export class Game {
  readonly stage: Stage;
  readonly pw: PhysicsWorld;
  readonly hp: HandPhysics;
  readonly input: InputController;
  readonly taskGroup = new THREE.Group();
  hand: RobotHand;
  handId: HandId = 'bionic';
  task: Task | null = null;
  mode: GameMode = 'showcase';
  paused = false;
  private hands = new Map<HandId, RobotHand>();
  private acc = 0;
  private last = performance.now();
  private cable: Cable;
  /** tool-change animation: 0 = docked, >0 = lifting old, <0 = lowering new */
  private swap = { t: 1, from: null as RobotHand | null, pending: null as HandId | null, lift: 0 };
  /** showcase state */
  showcase = { yaw: 0.0, spin: 0.25, y: 0.16, x: 0.06, z: 0, pose: createHumanPose(), auto: true, scale: 1 };
  private time = 0;
  servoSpeed = 0;
  onResult?: (r: TaskResult) => void;
  onToast?: (text: string, tone: 'neutral' | 'bad' | 'good') => void;
  onFrame?: (dt: number) => void;
  onAfterRender?: () => void;
  /** frame-rate independent slow-mo factor for dramatic moments */
  timeScale = 1;
  private slowmoLeft = 0;
  private slowmoScale = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas);
    this.pw = new PhysicsWorld();
    this.hp = new HandPhysics(this.pw);
    this.input = new InputController(canvas, this.stage.camera);
    this.stage.scene.add(this.taskGroup);
    const mats = getMaterials();
    this.cable = new Cable(new THREE.MeshStandardMaterial({ color: '#2b2c2f', roughness: 0.62, metalness: 0.05 }), 0.0052);
    this.stage.scene.add(this.cable.mesh);
    this.hand = this.getHand('bionic');
    this.stage.scene.add(this.hand.root);
    void mats;
    this.hp.onTouch = (prop, f) => {
      if (prop) audio.contact(prop.material, clamp(f / 6, 0.15, 1));
    };
    requestAnimationFrame(this.frame);
  }

  getHand(id: HandId) {
    let h = this.hands.get(id);
    if (!h) {
      h = new RobotHand(HAND_SPECS[id], getMaterials());
      this.hands.set(id, h);
    }
    return h;
  }

  /** Swap the active hand. In task mode this plays a tool-change animation. */
  setHand(id: HandId, animate = true) {
    if (id === this.handId && !this.swap.pending) return;
    if (!animate) {
      this.hand.root.removeFromParent();
      this.handId = id;
      this.hand = this.getHand(id);
      this.stage.scene.add(this.hand.root);
      if (this.mode === 'task') {
        this.applyWorkspace();
        this.hp.setHand(this.hand);
        this.hp.teleport(this.input.targetPoint, this.input.targetQuat);
        this.task?.onHandChanged(this.hand);
      }
      return;
    }
    audio.toolChange();
    this.swap.pending = id;
    this.swap.t = 0;
    this.swap.from = this.hand;
  }

  private applyWorkspace() {
    if (!this.task) return;
    this.input.setWorkspace(this.task.workspace(this.handId));
    this.hp.bounds.copy(this.input.ws.bounds);
  }

  startTask(task: Task) {
    this.stopTask();
    this.task = task;
    this.mode = 'task';
    this.paused = false;
    this.applyWorkspace();
    const shot = task.shot();
    this.stage.setShot(shot);
    this.stage.drift = 0;
    this.stage.focusShadow(new THREE.Vector3(shot.target.x, 0, shot.target.z), 0.42);
    const env: TaskEnv = {
      stage: this.stage,
      pw: this.pw,
      hp: this.hp,
      input: this.input,
      group: this.taskGroup,
      getHand: () => this.hand,
      toast: (t, tone = 'neutral') => this.onToast?.(t, tone),
      finish: (r) => this.onResult?.(r),
      slowmo: (sec, scale) => {
        this.slowmoLeft = sec;
        this.slowmoScale = scale;
      },
    };
    task.setup(env);
    // start the hand above the workspace centre
    const b = this.input.ws.bounds;
    const start = new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y * 0.75, this.input.ws.depth);
    this.input.targetPoint.copy(start);
    this.input.targetQuat.copy(this.input.ws.neutral);
    this.hand.root.scale.setScalar(1);
    this.hp.setHand(this.hand);
    this.hp.teleport(start.clone().add(new THREE.Vector3(0, 0.25, 0)), this.input.ws.neutral);
    for (let j = 0; j < this.hand.joints.length; j++) this.hand.setJoint(j, this.hand.qTarget[j]);
  }

  stopTask() {
    if (!this.task) return;
    this.task.teardown();
    this.task = null;
    this.hp.setHand(null);
    this.mode = 'showcase';
    audio.servoStop();
  }

  restartTask() {
    if (!this.task) return;
    for (const p of this.pw.props) if (p.held) this.hp.release(p, 'open');
    this.task.reset();
  }

  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    let dt = Math.min(0.05, (now - this.last) / 1000);
    if (!(dt >= 0)) dt = 1 / 60; // guard against odd timestamps (NaN / clock jumps)
    if (!isFinite(this.time)) this.time = 0;
    this.last = now;
    if (document.hidden) return;
    this.time += dt;
    if (this.slowmoLeft > 0) {
      this.slowmoLeft -= dt;
      const k = Math.min(1, this.slowmoLeft / 0.25); // ease back to real time
      this.timeScale = this.slowmoScale + (1 - this.slowmoScale) * (1 - k);
    } else this.timeScale = 1;
    dt *= this.timeScale;
    this.input.update(dt);
    if (this.mode === 'task') this.updateTask(dt);
    else this.updateShowcase(dt);
    this.updateCable(dt);
    for (const fn of this.hand.onVisualUpdate) fn(dt, this.hand);
    this.onFrame?.(dt);
    this.stage.update(dt);
    this.stage.render(dt);
    this.onAfterRender?.();
  };

  private updateTask(dt: number) {
    const hand = this.hand;
    const inp = this.input;
    // tool change animation
    const sw = this.swap;
    if (sw.pending || sw.t < 1) {
      sw.t = Math.min(1, sw.t + dt * 1.6);
      if (sw.pending && sw.t >= 0.5) {
        // swap at the top of the lift
        const id = sw.pending;
        sw.pending = null;
        this.hand.root.removeFromParent();
        this.handId = id;
        this.hand = this.getHand(id);
        this.stage.scene.add(this.hand.root);
        this.applyWorkspace();
        this.hp.setHand(this.hand);
        this.hp.teleport(inp.targetPoint.clone().add(new THREE.Vector3(0, 0.3, 0)), inp.targetQuat);
        this.task?.onHandChanged(this.hand);
      }
    }
    const lift = sw.t < 0.5 ? Math.pow(sw.t / 0.5, 2) * 0.32 : sw.t < 1 ? 0 : 0;
    if (!this.paused) {
      const overridden = this.task?.overridePose?.(inp.pose) ?? false;
      if (inp.present || inp.mode === 'mouse' || overridden) {
        hand.retarget(inp.pose);
        const chir = hand.spec.form === 'claw' ? 1 : inp.chirality;
        if (chir !== hand.chirality) hand.setChirality(chir);
      }
      this.hp.targetPoint.copy(inp.targetPoint);
      this.hp.targetPoint.y += lift;
      this.hp.targetQuat.copy(inp.targetQuat);
      this.hp.bounds.max.y = this.input.ws.bounds.max.y + lift;
      this.acc += dt;
      let steps = 0;
      let speed = 0;
      while (this.acc >= this.pw.h && steps < 5) {
        speed = this.hand.stepActuators(this.pw.h);
        this.hp.step(this.pw.h);
        this.task?.fixedUpdate(this.pw.h);
        this.pw.step();
        this.task?.postStep(this.pw.h);
        this.acc -= this.pw.h;
        steps++;
      }
      if (steps === 5) this.acc = 0;
      this.servoSpeed = damp(this.servoSpeed, speed, 20, dt);
      this.task?.update(dt);
      const load = clamp(this.hand.totalForce() / Math.max(1, this.hand.spec.gripN), 0, 1);
      audio.servo(this.handId, this.servoSpeed, load);
    }
  }

  private updateShowcase(dt: number) {
    const hand = this.hand;
    const s = this.showcase;
    s.yaw += dt * s.spin;
    // idle choreography: count on the fingers, then relax — reads as "alive" at a glance
    const p = s.pose;
    if (s.auto) {
      const t = this.time;
      const SEQ = ['xxxxx', 'cxccc', 'cxxcc', 'cxxxc', 'cxxxx', 'xxxxx', 'xcccc', 'ccccc'];
      const slot = ((Math.floor(t / 1.9) % SEQ.length) + SEQ.length) % SEQ.length || 0;
      const pat = SEQ[slot] ?? SEQ[0];
      const breathe = 0.04 * Math.sin(t * 1.3);
      for (let f = 0; f < 5; f++) {
        const c = pat[f] === 'c';
        const k = clamp((c ? 0.88 : 0.06) + breathe + 0.03 * Math.sin(t * 1.1 + f), 0, 1);
        p.curl[f] = k;
        p.flex[f * 3] = f === 0 ? (c ? 0.6 : -0.1) : k * 1.3;
        p.flex[f * 3 + 1] = k * 1.45;
        p.flex[f * 3 + 2] = k * 0.95;
        p.abd[f] = slot === 5 ? [0, 0.28, 0.08, -0.12, -0.28][f] : 0.03 * Math.sin(t * 0.8 + f);
      }
      p.thumbOpp = pat[0] === 'c' ? 0.7 : 0.15;
      p.pinchDist = 0.09;
      p.grip = hand.spec.form === 'claw' ? 0.5 - 0.5 * Math.cos(t * 0.9) : (p.curl[1] + p.curl[2] + p.curl[3] + p.curl[4]) / 4;
      if (hand.spec.form === 'claw') p.pinchDist = 0.1 - p.grip * 0.075;
    }
    hand.retarget(p);
    hand.stepActuators(dt);
    for (let j = 0; j < hand.joints.length; j++) hand.setJoint(j, hand.qTarget[j]);
    const claw = hand.spec.form === 'claw';
    hand.root.position.set(s.x, s.y + Math.sin(this.time * 0.8) * 0.004, s.z);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(claw ? -0.25 : 0.12, s.yaw, claw ? 0 : -0.1, 'YXZ'));
    if (claw) q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)));
    hand.root.quaternion.copy(q);
    hand.root.scale.setScalar(s.scale);
    if (claw) hand.root.position.y = s.y + 0.06;
    audio.servo(this.handId, 0, 0);
  }

  private updateCable(dt: number) {
    const anchor = this.hand.anchors.get('cable');
    if (!anchor) return;
    this.hand.root.updateMatrixWorld(true);
    const start = new THREE.Vector3().setFromMatrixPosition(anchor.matrixWorld);
    const dir = new THREE.Vector3();
    // leave the wrist backwards along the mount axis
    const claw = this.hand.spec.form === 'claw';
    dir.set(0, claw ? 0 : -1, claw ? -1 : 0).transformDirection(this.hand.root.matrixWorld);
    // wrists pointing down drop the cable to the table and away; otherwise it rises behind
    const far = dir.y < -0.45 ? new THREE.Vector3(start.x * 0.6 + 0.1, -0.01, start.z - 1.4) : start.clone().add(new THREE.Vector3(0.05, 1.1, -1.3));
    if (this.mode === 'showcase') far.set(start.x, start.y - 1.2, start.z - 0.2);
    this.cable.update(start, dir, far, dt);
  }

  /** synthetic pose control for showcase screens */
  setShowcasePose(fn: (p: HumanPose) => void) {
    this.showcase.auto = false;
    fn(this.showcase.pose);
  }
}
