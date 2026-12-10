// One continuous 3D stage for the customer deck. Pages never swap scenes: they
// move the camera, re-place the three right hands, pick clips and display modes.
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { StudioRig, sample, FLEX2_WHITE, type Appearance } from '../xynova/studio-rig';
import { isArmLink } from '../xynova/cover';

export type Model = 'flex2' | 'prima1' | 'synca';
export const MODELS: Model[] = ['flex2', 'prima1', 'synca'];
export const W = 1920, H = 1080;
/** Force / touch / contact — the brand orange (src/brand/tokens.ts). */
import { ORANGE } from '../brand/tokens';
export { ORANGE };
type V3 = [number, number, number];
type Pose = Record<string, number>;

export const ease = (t: number) => { t = T.MathUtils.clamp(t, 0, 1); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
export const smooth = (t: number, a: number, b: number) => T.MathUtils.smoothstep(t, a, b);

/** Camera in orbit terms around a target. az/el in radians, shift = px the subject sits right of centre. */
export interface Cam { target: V3; az: number; el: number; dist: number; fov?: number; shift?: number }

export interface Place { pos: V3; yaw?: number; scale?: number }
export interface Look {
  glass?: boolean; cores?: boolean; heat?: boolean; data?: boolean;
  sensors?: 'none' | 'camera' | 'tof' | 'both';
  /** Number of joint markers lit, in URDF order; true = all. */
  joints?: boolean | number;
}

/** Deck look per model: Flex 2, and the Flex 2 hand on Synca's arm, are shown as the product (white edition, own shell, no studio garment); Prima 1 and Synca's arm keep the studio look. */
const APPEARANCE: Partial<Record<Model, Appearance>> = { flex2: FLEX2_WHITE, synca: FLEX2_WHITE };

const HAND_YAW = -Math.PI * .48;
const OFFSTAGE: Record<Model, V3> = { flex2: [-1.6, 0, -.6], prima1: [1.5, 0, -.6], synca: [2.2, 0, -1] };

function applyPose(rig: StudioRig, pose: Pose) {
  rig.control.setPose(pose);
  Object.assign(rig.control.values, rig.control.targets);
  rig.control.update(0);
}

export class Actor {
  readonly holder = new T.Group();
  readonly disc: T.Mesh;
  private from = { pos: new T.Vector3(), quat: new T.Quaternion(), scale: 1 };
  private to = { pos: new T.Vector3(), quat: new T.Quaternion(), scale: 1 };
  private tw = 1; private twDur = 1.4; private hideAtEnd = false;
  /** Free-running yaw added on top of the placement (turntable). */
  spin = 0;
  // clip state
  private queue: { name: string; rate: number }[] = [];
  clip = ''; t = 0; rate = 1; idle: { name: string; rate: number } | null = null;
  private blendFrom: Pose | null = null; private blendT = 1; private blendDur = .7;
  /** Stop sampling clips (a page drives the pose itself). */
  frozen = false;
  private mountTarget = new T.Quaternion(); private mountY = .004; private mountSnap = true;
  private look: Required<Look> = { glass: false, cores: false, heat: false, data: false, sensors: 'none', joints: false };
  private tint: { mat: T.MeshStandardMaterial; base: T.Color }[] = [];
  readonly tactile: T.Mesh[] = [];
  readonly markers: T.Mesh[] = [];
  private guides: Record<string, T.Object3D> = {};
  private dataAmount = 0;
  readonly handMeshes: T.Mesh[] = [];
  readonly onClipEnd: ((name: string) => void)[] = [];

  constructor(readonly model: Model, readonly rig: StudioRig) {
    this.holder.name = 'holder_' + model;
    this.holder.add(rig.mount, rig.overlay);
    this.disc = new T.Mesh(new T.CylinderGeometry(model === 'synca' ? .2 : .15, model === 'synca' ? .21 : .16, .012, 96),
      new T.MeshStandardMaterial({ color: 0xe4e4e4, roughness: .7 }));
    this.disc.position.y = -.004; this.disc.receiveShadow = true; this.disc.visible = false;
    this.holder.add(this.disc);
    rig.mount.position.y = .004;
    const tactileNames = new Set(Object.entries(rig.data.nodes ?? {}).filter(([, n]) => n.kind === 'tactile').map(([k]) => k));
    const order = rig.control.config.joints.filter(j => j.type === 'revolute').map(j => j.name);
    rig.root.traverse(o => {
      if (o.name.startsWith('illustrative_') && o instanceof T.LineSegments) {
        this.guides[o.name.slice(13)] = o;
        o.scale.setScalar(2.2); // drawing size only: the guides are labelled 示意
        (o.material as T.LineBasicMaterial).opacity = .9;
      }
      if (!(o instanceof T.Mesh)) return;
      if (tactileNames.has(o.name)) { this.tactile.push(o); return; }
      if (o.name.startsWith('marker_')) { this.markers.push(o); return; }
      if (o.name.startsWith('abstract_') || o.name.startsWith('illustrative_')) return;
      const mat = o.material as T.MeshStandardMaterial;
      if (mat?.color && !this.tint.some(t => t.mat === mat)) this.tint.push({ mat, base: mat.color.clone() });
      if (model === 'synca' && !isArmLink(o.parent?.name ?? '')) this.handMeshes.push(o);
    });
    this.markers.sort((a, b) => order.indexOf(a.userData.joint) - order.indexOf(b.userData.joint));
    this.setMountAdjust('', 0, true);
    this.holder.visible = false;
  }

  get visible() { return this.holder.visible; }

  /** Tween to a placement. `null` sends the actor offstage and hides it. */
  place(p: Place | null, dur = 1.4) {
    const wasHidden = !this.holder.visible;
    this.from.pos.copy(this.holder.position); this.from.quat.copy(this.holder.quaternion); this.from.scale = this.holder.scale.x;
    if (p) {
      this.to.pos.set(...p.pos); this.to.quat.setFromAxisAngle(new T.Vector3(0, 1, 0), p.yaw ?? 0); this.to.scale = p.scale ?? 1;
      if (wasHidden) {
        // enter from the side
        this.from.pos.copy(this.to.pos).add(new T.Vector3(...OFFSTAGE[this.model]));
        this.from.quat.copy(this.to.quat); this.from.scale = this.to.scale;
        this.holder.position.copy(this.from.pos);
      }
      this.holder.visible = true; this.hideAtEnd = false;
    } else {
      if (wasHidden) return;
      this.to.pos.copy(this.holder.position).add(new T.Vector3(...OFFSTAGE[this.model]));
      this.to.quat.copy(this.holder.quaternion); this.to.scale = this.from.scale;
      this.hideAtEnd = true;
    }
    this.tw = dur <= 0 ? 1 : 0; this.twDur = Math.max(dur, .001);
    if (dur <= 0) this.applyTransform(1);
  }
  /** Direct world transform tween (used by the Synca assembly). */
  flyTo(pos: T.Vector3, quat: T.Quaternion, dur: number) {
    this.from.pos.copy(this.holder.position); this.from.quat.copy(this.holder.quaternion); this.from.scale = this.holder.scale.x;
    this.to.pos.copy(pos); this.to.quat.copy(quat); this.to.scale = 1;
    this.tw = 0; this.twDur = dur; this.hideAtEnd = false; this.holder.visible = true;
  }
  get moving() { return this.tw < 1; }
  private applyTransform(w: number) {
    const k = ease(w);
    this.holder.position.lerpVectors(this.from.pos, this.to.pos, k);
    this.holder.quaternion.slerpQuaternions(this.from.quat, this.to.quat, k);
    if (this.spin) this.holder.quaternion.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), this.spin));
    this.holder.scale.setScalar(T.MathUtils.lerp(this.from.scale, this.to.scale, k));
    if (w >= 1 && this.hideAtEnd) { this.holder.visible = false; this.hideAtEnd = false; }
  }

  /** Play clips in order; afterwards fall back to `idle` (looping) unless null. */
  play(names: (string | { name: string; rate?: number })[], idle: string | { name: string; rate?: number } | null = this.model === 'synca' ? null : 'idle_breath') {
    this.queue = names.map(n => typeof n === 'string' ? { name: n, rate: 1 } : { name: n.name, rate: n.rate ?? 1 });
    this.idle = idle === null ? null : typeof idle === 'string' ? { name: idle, rate: 1 } : { name: idle.name, rate: idle.rate ?? 1 };
    this.next();
  }
  /** Hold a single clip time (no advance). */
  hold(name: string, t: number) { this.start({ name, rate: 0 }); this.t = t; }
  private next() {
    const n = this.queue.shift() ?? this.idle;
    if (!n) { this.rate = 0; return; }
    this.start(n);
  }
  private start(n: { name: string; rate: number }) {
    const snap: Pose = { ...this.rig.control.targets };
    this.clip = n.name; this.rate = n.rate; this.t = 0;
    this.rig.choose(n.name);
    this.setMountAdjust(n.name, 0, false);
    this.blendFrom = snap; this.blendT = 0;
    this.applyLook();
  }
  clipDuration(name = this.clip) { return this.rig.data.clips[name]?.keys.at(-1)!.t ?? 0; }

  private setMountAdjust(clip: string, t: number, snap: boolean) {
    const hand = this.model !== 'synca';
    const e = new T.Euler(0, hand ? HAND_YAW : 0, 0, 'XYZ');
    let y = .004;
    if (this.model === 'flex2' && clip === 'grasp_palm_up') e.x = -.77 * smooth(t, 0, 1.35);
    if (this.model === 'prima1' && clip === 'lift_heavy') {
      e.set(0, HAND_YAW, Math.PI, 'ZYX');
      y = .198 + .046 * smooth(t, 1.2, 2.4);
    }
    const q = new T.Quaternion().setFromEuler(e);
    if (snap || q.angleTo(this.rig.mount.quaternion) > Math.PI / 2) this.mountSnap = true;
    this.mountTarget.copy(q); this.mountY = y;
  }

  update(dt: number) {
    if (this.tw < 1) { this.tw = Math.min(1, this.tw + dt / this.twDur); this.applyTransform(this.tw); }
    else if (this.spin) this.applyTransform(1);
    if (!this.clip || this.frozen) return;
    const end = this.clipDuration();
    this.t += dt * this.rate;
    if (this.t >= end && this.rate > 0) {
      const name = this.clip;
      if (this.queue.length) { this.t = end; this.onClipEnd.forEach(f => f(name)); this.next(); }
      else if (this.rig.data.clips[this.clip].loop) this.t %= end;
      else if (this.idle && this.idle.name !== this.clip) { this.t = end; this.onClipEnd.forEach(f => f(name)); this.next(); }
      else this.t = end;
    }
    this.rig.play(this.t);
    if (this.blendFrom && this.blendT < 1) {
      this.blendT = Math.min(1, this.blendT + dt / this.blendDur);
      const target = sample(this.rig.data.clips[this.clip], this.t), w = ease(this.blendT), pose: Pose = {};
      for (const k of Object.keys(target)) pose[k] = this.blendFrom[k] === undefined ? target[k] : T.MathUtils.lerp(this.blendFrom[k], target[k], w);
      applyPose(this.rig, pose);
    }
    this.setMountAdjust(this.clip, this.t, false);
    const m = this.rig.mount;
    if (this.mountSnap) { m.quaternion.copy(this.mountTarget); m.position.y = this.mountY; this.mountSnap = false; }
    else { const k = 1 - Math.exp(-10 * dt); m.quaternion.slerp(this.mountTarget, k); m.position.y = T.MathUtils.lerp(m.position.y, this.mountY, k); }
  }

  /** Copy a pose from another actor's joints (Flex 2 ↔ Synca hand use R_ prefix). */
  copyHandPose(from: Actor) {
    const pre = this.model === 'synca' ? 'R_' : '', fromPre = from.model === 'synca' ? 'R_' : '';
    const pose: Pose = {};
    for (const [k, v] of Object.entries(from.rig.control.targets)) {
      if (!k.startsWith(fromPre)) continue;
      const name = pre + k.slice(fromPre.length);
      if (name in this.rig.control.targets && !/joint\d/.test(name)) pose[name] = v;
    }
    applyPose(this.rig, { ...this.rig.control.targets, ...pose });
  }

  set(look: Look) { this.look = { glass: false, cores: false, heat: false, data: false, sensors: 'none', joints: false, ...look }; this.applyLook(); }
  patch(look: Look) { Object.assign(this.look, look); this.applyLook(); }
  get state() { return this.look; }
  private applyLook() {
    const l = this.look;
    this.rig.display(l.glass, l.cores, l.heat, false);
    const s = l.sensors;
    if (this.guides.camera) this.guides.camera.visible = s === 'camera' || s === 'both';
    if (this.guides.ToF) this.guides.ToF.visible = s === 'tof' || s === 'both';
    const n = l.joints === true ? this.markers.length : l.joints === false ? 0 : l.joints;
    this.markers.forEach((m, i) => m.visible = i < n);
  }
  showHand(on: boolean) { for (const m of this.handMeshes) m.visible = on; }

  /** Per-frame material work: data-layer tint. */
  animate(dt: number) {
    const target = this.look.data ? 1 : 0;
    if (Math.abs(this.dataAmount - target) > .001) {
      this.dataAmount = T.MathUtils.damp(this.dataAmount, target, 5, dt);
      const grey = new T.Color(0xd2d2d2);
      for (const { mat, base } of this.tint) mat.color.copy(base).lerp(grey, this.dataAmount);
    }
  }
}

export class Stage {
  readonly renderer: T.WebGLRenderer;
  readonly scene = new T.Scene();
  readonly camera = new T.PerspectiveCamera(32, W / H, .002, 20);
  readonly controls: OrbitControls;
  actors = {} as Record<Model, Actor>;
  private cam = { target: new T.Vector3(.0, .2, 0), az: 0, el: .1, dist: 1, fov: 32, shift: 260 };
  private camFrom = { ...this.cam, target: new T.Vector3() };
  private camTo = { ...this.cam, target: new T.Vector3() };
  private camT = 1; private camDur = 1.6;
  private userMoved = false;
  readonly floor: T.Mesh;
  readonly key: T.DirectionalLight;
  /** Extra objects updated each frame by pages. */
  readonly fx = new T.Group();

  constructor(readonly canvas: HTMLCanvasElement) {
    const r = this.renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap;
    r.toneMapping = T.ACESFilmicToneMapping;
    r.setSize(W, H, false);
    const pmrem = new T.PMREMGenerator(r), room = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(room, .025).texture; room.dispose(); pmrem.dispose();
    this.scene.environmentIntensity = .64;
    const key = this.key = new T.DirectionalLight(0xfffcfa, 1.55);
    key.position.set(-2.1, 3.6, .85); key.shadow.radius = 2.8; key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -1.8, right: 1.8, top: 1.5, bottom: -1.5, near: .05, far: 7 }); key.shadow.normalBias = .0008;
    const rim = new T.DirectionalLight(0xffffff, 2.15); rim.position.set(-1.4, 1.8, -2.1);
    const rim2 = new T.DirectionalLight(0xffffff, 1.1); rim2.position.set(1.9, 1.2, -1.8);
    this.scene.add(key, rim, rim2, new T.HemisphereLight(0xffffff, 0xdcdcdc, .46));
    this.floor = new T.Mesh(new T.PlaneGeometry(200, 200), new T.ShadowMaterial({ opacity: .12 }));
    this.floor.receiveShadow = true; this.floor.rotation.x = -Math.PI / 2; this.scene.add(this.floor, this.fx);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true; this.controls.maxPolarAngle = Math.PI * .495; this.controls.enablePan = false;
    this.controls.minDistance = .08; this.controls.maxDistance = 6;
    this.controls.addEventListener('start', () => { this.userMoved = true; this.camT = 1; });
  }

  setPixelRatio(scale: number) { this.renderer.setPixelRatio(Math.min(scale * devicePixelRatio, 2)); this.renderer.setSize(W, H, false); }

  async load(progress: (done: number) => void) {
    let done = 0;
    const rigs = await Promise.all(MODELS.map(m => StudioRig.load(m, APPEARANCE[m]).then(r => { progress(++done); return r; })));
    MODELS.forEach((m, i) => { const a = new Actor(m, rigs[i]); this.actors[m] = a; this.scene.add(a.holder); });
  }

  /** Move the camera. Returns the duration so callers can time text. */
  look(c: Cam, dur = 1.6) {
    this.syncFromCamera();
    Object.assign(this.camFrom, { ...this.cam, target: this.cam.target.clone() });
    Object.assign(this.camTo, { az: c.az, el: c.el, dist: c.dist, fov: c.fov ?? 32, shift: c.shift ?? 260, target: new T.Vector3(...c.target) });
    // shortest azimuth path
    const d = this.camTo.az - this.camFrom.az;
    this.camTo.az = this.camFrom.az + Math.atan2(Math.sin(d), Math.cos(d));
    this.camT = dur <= 0 ? 1 : 0; this.camDur = Math.max(.001, dur);
    if (dur <= 0) this.applyCam(1);
    this.userMoved = false;
    return dur;
  }
  get cameraSettled() { return this.camT >= 1; }
  /** After a user drag, read the actual camera back into orbit terms. */
  private syncFromCamera() {
    if (!this.userMoved) return;
    const off = this.camera.position.clone().sub(this.controls.target);
    const s = new T.Spherical().setFromVector3(off);
    this.cam.target.copy(this.controls.target); this.cam.dist = s.radius; this.cam.el = Math.PI / 2 - s.phi; this.cam.az = s.theta;
  }
  private applyCam(w: number) {
    const k = ease(w), a = this.camFrom, b = this.camTo, c = this.cam;
    c.target.lerpVectors(a.target, b.target, k);
    for (const key of ['az', 'el', 'dist', 'fov', 'shift'] as const) c[key] = T.MathUtils.lerp(a[key], b[key], k);
    const eye = new T.Vector3(Math.sin(c.az) * Math.cos(c.el), Math.sin(c.el), Math.cos(c.az) * Math.cos(c.el)).multiplyScalar(c.dist).add(c.target);
    this.camera.position.copy(eye); this.controls.target.copy(c.target);
    this.camera.fov = c.fov;
    this.camera.setViewOffset(W, H, -c.shift, 0, W, H);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(c.target);
  }

  update(dt: number) {
    if (this.camT < 1) { this.camT = Math.min(1, this.camT + dt / this.camDur); this.applyCam(this.camT); this.controls.enabled = this.camT >= 1; }
    else this.controls.enabled = true;
    for (const a of Object.values(this.actors)) { a.update(dt); a.animate(dt); a.rig.animate(performance.now() / 1000, dt); }
    if (this.camT >= 1) this.controls.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** Project a world point to deck pixels (1920×1080). */
  project(p: T.Vector3) {
    const v = p.clone().project(this.camera);
    return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H, behind: v.z > 1 };
  }
}
