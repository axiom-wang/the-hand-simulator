// Extra robot hands for model-deck pages (pairs, left hands, twins), the wireframe
// simulation twin (线框孪生), the grid floor, and ghost ↔ robot alignment / mapping lines.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { Actor } from '../../engine';
import { StudioRig, FLEX2_WHITE } from '../../../xynova/studio-rig';
import { HandController, type ControlConfig } from '../../../xynova/controller';
import type { Ctx } from '../../pages';
import { GhostHand, loadGhostAsset, loadHumanClips, humanClipsNow, ghostAssetNow, type GhostOptions } from './ghost';
import { FLEX_HUMAN_SCALE, handFrame, HUMAN_OF, retargetModel, type RobotKinematics, type RetargetResult, type RobotModel } from './retarget';
import type { Side } from './human';

export type { RobotModel };

// ───────────────────────── pooled actors ─────────────────────────

const pool = new Map<string, Promise<Actor>>();
/** Actor → its side ('left' actors are mirrored). */
export const actorSide = new WeakMap<Actor, Side>();

/**
 * A pooled robot hand Actor, same look as the stage actors (Flex 2 white edition; Prima 1
 * studio look). Each (model, side, slot) is created once and reused across pages.
 *
 * Left hands are the exact mirror of the right asset: the official left URDFs are mirror
 * images of the right ones with the same joint names, limits and sign conventions, so the
 * studio clips (`actor.play(['grasp_power'])` …), `rig.control.setPose(...)` and
 * retarget() results apply unchanged and produce the mirrored motion. The mirror is a
 * group with scale.x = -1 between `holder` and the rig, so a left hand placed with yaw θ
 * is the mirror image (about the holder's YZ plane) of a right hand placed with yaw −θ.
 *
 * The actor starts hidden. Typical use inside a page (or use `useHands`, which does all this):
 *   const a = await getHand('prima1', 'left');
 *   c.add(a.holder);                       // removed again on page exit
 *   a.place({ pos: [-.15, 0, 0] }, 0);     // makes it visible (dur > 0 slides it in)
 *   a.play([], 'idle_breath');             // or a.frozen = true and drive rig.control yourself
 *   c.every(dt => tickHand(a, dt));        // stage.update() only ticks the 3 stage actors
 *   c.exit(() => resetHand(a));
 */
export function getHand(model: RobotModel, side: Side = 'right', slot = 0): Promise<Actor> {
  const key = `${model}:${side}:${slot}`;
  let p = pool.get(key);
  if (!p) {
    p = StudioRig.load(model, model === 'flex2' ? FLEX2_WHITE : undefined).then(rig => {
      const a = new Actor(model, rig);
      a.holder.name = `holder_${model}_${side}_${slot}`;
      if (side === 'left') {
        const mirror = new T.Group(); mirror.name = 'mirror'; mirror.scale.x = -1;
        mirror.add(rig.mount, rig.overlay);
        a.holder.add(mirror);
      }
      actorSide.set(a, side);
      resetHand(a);
      loadedHands.set(key, a);
      return a;
    });
    pool.set(key, p);
  }
  return p;
}
const loadedHands = new Map<string, Actor>();
/** The pooled actor if it is already loaded (else undefined). */
export const getHandNow = (model: RobotModel, side: Side = 'right', slot = 0) => loadedHands.get(`${model}:${side}:${slot}`);

/**
 * Run `fn` with loaded values: synchronously (inside enter) when everything is cached already,
 * otherwise when the loads finish, and never after the page was left. Synchronous setup matters:
 * deck.go()/peek step a page right after enter, before any promise resolves.
 */
export function whenLoaded<V>(c: Ctx, now: (V | undefined | null)[], load: () => Promise<V[]>, fn: (v: V[]) => void) {
  if (now.every(v => v)) { fn(now as V[]); return; }
  let alive = true;
  c.exit(() => { alive = false; });
  void load().then(v => { if (alive) fn(v); });
}

/** Side of an actor (stage actors are right hands). */
export const sideOf = (a: Actor): Side => actorSide.get(a) ?? 'right';

/** Per-frame update of a pooled actor (same as Stage.update does for the stage actors). */
export function tickHand(a: Actor, dt: number) {
  a.update(dt); a.animate(dt); a.rig.animate(performance.now() / 1000, dt);
}
/** Put a pooled actor back to a neutral, hidden state (call from c.exit). */
export function resetHand(a: Actor) {
  a.holder.removeFromParent();
  a.spin = 0; a.frozen = false; a.set({}); a.showHand(true);
  a.play([], a.model === 'synca' ? null : 'idle_breath');
  a.place(null, 0);
  a.holder.visible = false;
  a.holder.position.set(0, 0, 0); a.holder.quaternion.identity(); a.holder.scale.setScalar(1);
}

export interface HandSpec { model: RobotModel; side?: Side; slot?: number }
/**
 * Get pooled hands for this page: adds their holders via c.add, ticks them every frame and
 * resets them on exit. `ready` runs once they are loaded (skipped if the page was left first).
 * The actors start hidden: call `a.place(...)` in `ready`.
 */
export function useHands(c: Ctx, specs: HandSpec[], ready: (actors: Actor[]) => void) {
  const args = specs.map(s => [s.model, s.side ?? 'right', s.slot ?? 0] as const);
  whenLoaded(c, args.map(a => getHandNow(...a)), () => Promise.all(args.map(a => getHand(...a))), actors => {
    for (const a of actors) {
      resetHand(a);
      c.add(a.holder);
      c.every(dt => tickHand(a, dt));
      c.exit(() => resetHand(a));
    }
    ready(actors);
  });
}

/**
 * Ghost hands for this page (created per enter, disposed on exit; assets are cached). Holders are
 * added via c.add at the origin. Tick them yourself (`g.update(dt)` or `g.setPose(...)`).
 */
export function useGhosts(c: Ctx, specs: ({ side?: Side } & GhostOptions)[], ready: (ghosts: GhostHand[]) => void) {
  whenLoaded<true>(c, [humanClipsNow() && ghostAssetNow('left') && ghostAssetNow('right') ? true : undefined],
    () => Promise.all([loadGhostAsset('left'), loadGhostAsset('right'), loadHumanClips()]).then(() => [true]), () => {
      const ghosts = specs.map(s => GhostHand.createNow(s.side ?? 'right', s)!);
      for (const g of ghosts) { c.add(g.holder); c.exit(() => g.dispose()); }
      ready(ghosts);
    });
}

/** Pooled wireframe twins for this page: holders added via c.add (at the origin), reset on exit. */
export function useTwins(c: Ctx, specs: HandSpec[], ready: (twins: Twin[]) => void) {
  const args = specs.map(s => [s.model, s.side ?? 'right', s.slot ?? 0] as const);
  whenLoaded(c, args.map(a => loadedTwins.get(a.join(':'))), () => Promise.all(args.map(a => makeTwin(...a))), twins => {
    for (const t of twins) {
      t.holder.position.set(0, 0, 0); t.holder.quaternion.identity(); t.holder.scale.setScalar(1); t.opacity = 1; t.xray = false;
      c.add(t.holder);
    }
    ready(twins);
  });
}

// ───────────────────────── robot geometry helpers ─────────────────────────

const node = (a: Actor, name: string) => {
  const n = a.rig.root.getObjectByName(name);
  if (!n) throw Error('缺少连杆 ' + name);
  return n;
};
/** Wrist link of the hand (origin = wrist joint). */
const WRIST_LINK: Record<RobotModel, string> = { prima1: 'base_link', flex2: 'WR2_Link' };

/**
 * World-space hand frame of a robot actor (same convention as the ghost's holder: origin at the
 * wrist, +Y to the middle knuckle, +Z out of the palm). Orthonormal, det +1 on both sides; any
 * actor scale is removed from the axes (position kept). Robot palm vs human palm length:
 * Prima 1 ≈ 1.0; Flex 2 ≈ 1.37 because its wrist joint sits far behind the palm (overlayGhost
 * and retarget therefore scale Flex 2 by reach, FLEX_HUMAN_SCALE ≈ 1.13, anchored at the middle knuckle).
 */
export function robotHandFrame(a: Actor, out = new T.Matrix4()) {
  const m = a.model as RobotModel;
  a.holder.updateWorldMatrix(true, true);
  const M = retargetModel(m);
  if (!M) {
    // fallback before preloadModelKit(): from live knuckle positions (the little-finger knuckle rides on the arch joint)
    const w = (n: string) => node(a, n).getWorldPosition(new T.Vector3());
    return handFrame(w(WRIST_LINK[m]), w('FF4_Link'), w('MF4_Link'), w('LF4_Link'), sideOf(a), out);
  }
  // Exactly the frame retarget() uses: URDF palm-link frame → this GLB's palm node → world.
  const palm = node(a, WRIST_LINK[m]);
  out.multiplyMatrices(palm.matrixWorld, urdfToNode(a, M.kin)).multiply(M.frame);
  if (out.determinant() < 0) { // mirrored (left) actor: flip X so the frame is a proper rotation (X = Y×Z)
    const e = out.elements; e[0] = -e[0]; e[1] = -e[1]; e[2] = -e[2];
  }
  // remove any scale from the axes (keep position)
  const x = new T.Vector3(), y = new T.Vector3(), z = new T.Vector3(), p = new T.Vector3().setFromMatrixPosition(out);
  out.extractBasis(x, y, z);
  return out.makeBasis(x.normalize(), y.normalize(), z.normalize()).setPosition(p);
}
const urdfNodeCache = new Map<RobotModel, T.Matrix4>();
/** Rotation from URDF palm-link coordinates to the GLB palm node's local frame (fixed per model). */
function urdfToNode(a: Actor, kin: RobotKinematics) {
  const m = a.model as RobotModel;
  let C = urdfNodeCache.get(m);
  if (!C) {
    const palm = node(a, WRIST_LINK[m]);
    palm.updateWorldMatrix(true, true);
    const inv = palm.matrixWorld.clone().invert();
    const local = (n: string) => node(a, n).getWorldPosition(new T.Vector3()).applyMatrix4(inv);
    const basis = (p0: T.Vector3, p1: T.Vector3, p2: T.Vector3) => {
      const u = p1.clone().sub(p0).normalize(), v0 = p2.clone().sub(p0);
      const w = u.clone().cross(v0).normalize(), v = w.clone().cross(u);
      return new T.Matrix4().makeBasis(u, v, w).setPosition(p0);
    };
    const pts = ['FF4_Link', 'MF4_Link', 'RF4_Link'];
    const G = basis(...pts.map(local) as [T.Vector3, T.Vector3, T.Vector3]);
    const U = basis(...pts.map(n => kin.pos(n, {}, WRIST_LINK[m])) as [T.Vector3, T.Vector3, T.Vector3]);
    C = G.multiply(U.invert());
    urdfNodeCache.set(m, C);
  }
  return C;
}

/**
 * World position of a robot joint for drawing: the point on the joint axis nearest to the
 * next joint along the chain (so joints whose URDF origin sits off the body, like Prima 1 TH4,
 * still get a point on the finger).
 */
export function robotJointWorld(a: Actor, joint: string, target = new T.Vector3()) {
  const cfg = a.rig.control.config;
  const j = cfg.joints.find(x => x.name === joint);
  if (!j) throw Error('未知关节 ' + joint);
  const link = node(a, j.child);
  link.updateWorldMatrix(true, false);
  const o = link.getWorldPosition(target);
  const nextJ = cfg.joints.find(x => x.parent === j.child && x.type === 'revolute') ?? cfg.joints.find(x => x.parent === j.child);
  if (!nextJ || !j.gltfAxis) return o;
  const next = node(a, nextJ.child).getWorldPosition(new T.Vector3());
  const axis = new T.Vector3(...j.gltfAxis).transformDirection(link.matrixWorld);
  return o.addScaledVector(axis, next.sub(o).dot(axis));
}

// ───────────────────────── ghost ↔ robot overlay ─────────────────────────

/**
 * Place a ghost hand ON a robot actor (the P5 "overlay" shot): the ghost's palm frame (after its
 * own wrist channels) coincides with the robot's hand frame, wrist on wrist, palm on palm.
 * `scale`: 'auto' (default) matches palm length for Prima 1; for Flex 2 it matches the
 * knuckle row instead (anchor at the middle knuckle, scaled by fingertip reach) because its wrist
 * joint sits far behind the palm. Call every frame while the robot moves; assumes the ghost holder's
 * parent has an identity transform (stage.fx / scene), otherwise its parent transform is removed.
 */
export function overlayGhost(g: GhostHand, a: Actor, opts: { scale?: number | 'auto' } = {}) {
  if (g.side !== sideOf(a)) console.warn('overlayGhost: 人手与机器手左右不一致');
  const F = robotHandFrame(a);
  const human = g.kin.palmLength;
  const robotPalm = node(a, 'MF4_Link').getWorldPosition(new T.Vector3()).distanceTo(new T.Vector3().setFromMatrixPosition(F));
  const flex = a.model === 'flex2';
  const s = typeof opts.scale === 'number' ? opts.scale : flex ? robotPalm / FLEX_PALM * FLEX_HUMAN_SCALE : robotPalm / human;
  const handM = F.clone();
  // Flex 2: put the ghost's middle knuckle on the robot's (shift the frame origin along +Y)
  if (flex) handM.multiply(new T.Matrix4().makeTranslation(0, robotPalm - human * s, 0));
  // holder = handFrame * inverse(wrist channels), so the ghost's palm (not its forearm) is aligned
  const wristM = new T.Matrix4().compose(g.wrist.position, g.wrist.quaternion, new T.Vector3(1, 1, 1));
  const S = new T.Matrix4().makeScale(s, s, s);
  const M = handM.multiply(S).multiply(wristM.invert());
  const parent = g.holder.parent;
  if (parent) { parent.updateWorldMatrix(true, false); M.premultiply(parent.matrixWorld.clone().invert()); }
  M.decompose(g.holder.position, g.holder.quaternion, g.holder.scale);
  return s;
}
/** Flex 2 wrist (WR2) → middle knuckle in the URDF zero pose, metres (divides out actor scale). */
const FLEX_PALM = .1265;

/**
 * Near-black mapping lines between corresponding robot and human joints (P5 / P8).
 * `update(ghost, actor, res, count?)`: draws one line per robot joint with follow ≥ minFollow,
 * at most `count` of them (in URDF order: reveal them progressively by raising count).
 * Wrist joints are skipped. Add `lines.object` via c.add.
 */
export class MappingLines {
  readonly object: LineSegments2;
  readonly material: LineMaterial;
  minFollow = .5;
  private n = 0;
  constructor(max = 32, opts: { width?: number; color?: number; onTop?: boolean } = {}) {
    const geo = new LineSegmentsGeometry();
    geo.setPositions(new Float32Array(max * 6));
    this.material = new LineMaterial({ color: opts.color ?? 0x1a1a1a, linewidth: opts.width ?? 1.2, transparent: true, depthWrite: false, depthTest: !opts.onTop });
    this.object = new LineSegments2(geo, this.material);
    this.object.frustumCulled = false; this.object.renderOrder = 9;
    this.n = max;
  }
  /** Returns the number of lines drawn. */
  update(g: GhostHand, a: Actor, res: RetargetResult, count = Infinity) {
    const attr = (this.object.geometry as LineSegmentsGeometry).attributes.instanceStart as T.InterleavedBufferAttribute;
    const arr = attr.data.array as Float32Array;
    arr.fill(0);
    const seen = new Set<string>();
    const pa = new T.Vector3(), pb = new T.Vector3();
    let k = 0;
    for (const j of res.joints) {
      if (k >= this.n || k >= count) break;
      if (/^WR/.test(j.joint) || j.follow < this.minFollow) continue;
      // one line per robot joint point (abduction and flexion joints at a knuckle share a point)
      robotJointWorld(a, j.joint, pa);
      const key = pa.toArray().map(v => v.toFixed(3)).join();
      if (seen.has(key)) continue; seen.add(key);
      g.joint(j.human, pb);
      arr.set([pa.x, pa.y, pa.z, pb.x, pb.y, pb.z], k * 6); k++;
    }
    attr.data.needsUpdate = true;
    (this.object.geometry as LineSegmentsGeometry).instanceCount = k;
    return k;
  }
  dispose() { this.object.geometry.dispose(); this.material.dispose(); }
}
/** The human joint each robot joint corresponds to. */
export const humanJointOf = (model: RobotModel, joint: string) => HUMAN_OF[model][joint];

// ───────────────────────── 线框孪生 (wireframe twin) ─────────────────────────

const gltf = new GLTFLoader();
const twinAssets = new Map<RobotModel, Promise<{ scene: T.Object3D; config: ControlConfig; edges: Map<T.BufferGeometry, T.BufferGeometry> }>>();
function loadTwinAsset(model: RobotModel) {
  let p = twinAssets.get(model);
  if (!p) {
    const base = './xynova/' + model + '/' + model + '-right';
    p = Promise.all([gltf.loadAsync(base + '.glb'), fetch(base + '.json').then(r => r.json() as Promise<ControlConfig>)])
      .then(([g, config]) => ({ scene: g.scene, config, edges: new Map() }));
    twinAssets.set(model, p);
  }
  return p;
}
const TWIN_GREY = 0x8a8a88;
/** Crease angle for the twin's feature edges: 12° keeps the knuckle and shell outlines (~17k segments per hand). */
const TWIN_EDGE_DEG = 12;
const twinLine = new T.LineBasicMaterial({ color: TWIN_GREY, transparent: true, opacity: .9 });
const twinFill = new T.MeshBasicMaterial({ colorWrite: false });

/**
 * Wireframe look-alike of a robot hand: grey (#8A8A88) feature edges of the asset's own link
 * meshes (URDF geometry, no garment), no shading, no shadow. Hidden edges are culled by an
 * invisible depth fill (set `twin.xray = true` to show them).
 *
 *   const twin = await makeTwin('prima1', 'right');
 *   c.add(twin.holder); twin.holder.position.set(-.3, 0, 0);
 *   c.every(() => twin.copy(c.a.prima1));   // same pose (and mount) as the solid hand
 * or twin.setPose({...}) to drive it directly. `twin.opacity` fades the lines.
 * Twins are pooled per (model, side, slot) like getHand.
 */
export class Twin {
  readonly holder = new T.Group();
  readonly mount = new T.Group();
  readonly control: HandController;
  private fills: T.Mesh[] = [];
  private lines: T.LineSegments[] = [];
  private material: T.LineBasicMaterial;
  constructor(readonly model: RobotModel, readonly side: Side, scene: T.Object3D, config: ControlConfig, edges: Map<T.BufferGeometry, T.BufferGeometry>) {
    const root = scene.clone(true);
    this.material = twinLine.clone();
    const meshes: T.Mesh[] = [];
    root.traverse(o => { if (o instanceof T.Mesh) meshes.push(o); });
    for (const m of meshes) {
      let e = edges.get(m.geometry);
      if (!e) { e = new T.EdgesGeometry(m.geometry, TWIN_EDGE_DEG); edges.set(m.geometry, e); }
      const l = new T.LineSegments(e, this.material);
      l.position.copy(m.position); l.quaternion.copy(m.quaternion); l.scale.copy(m.scale);
      m.parent!.add(l); this.lines.push(l);
      m.material = twinFill; m.castShadow = m.receiveShadow = false; m.renderOrder = -1;
      this.fills.push(m);
    }
    this.control = new HandController(root, config);
    this.mount.add(root);
    this.mount.rotation.y = -Math.PI * .48; this.mount.position.y = .004; // same as Actor's HAND_YAW mount
    if (side === 'left') { const mirror = new T.Group(); mirror.scale.x = -1; mirror.add(this.mount); this.holder.add(mirror); }
    else this.holder.add(this.mount);
    this.holder.name = `twin_${model}_${side}`;
  }
  get opacity() { return this.material.opacity; }
  set opacity(v: number) { this.material.opacity = v; this.holder.visible = v > .001; }
  /** Show hidden edges too (no depth fill). */
  set xray(on: boolean) { for (const f of this.fills) f.visible = !on; }
  /** Apply joint values (active joints; passive ones follow). */
  setPose(pose: Record<string, number>) {
    this.control.setPose(pose);
    Object.assign(this.control.values, this.control.targets);
    this.control.update(0);
  }
  /** Copy the current joint values and mount tilt of a robot actor of the same model. */
  copy(a: Actor) {
    Object.assign(this.control.values, a.rig.control.values);
    this.control.update(0);
    this.mount.quaternion.copy(a.rig.mount.quaternion); this.mount.position.copy(a.rig.mount.position);
  }
}
const twins = new Map<string, Promise<Twin>>();
const loadedTwins = new Map<string, Twin>();
export function makeTwin(model: RobotModel, side: Side = 'right', slot = 0): Promise<Twin> {
  const key = `${model}:${side}:${slot}`;
  let p = twins.get(key);
  if (!p) { p = loadTwinAsset(model).then(({ scene, config, edges }) => { const t = new Twin(model, side, scene, config, edges); loadedTwins.set(key, t); return t; }); twins.set(key, p); }
  return p;
}

/**
 * Light-grey grid floor patch (size × size metres, centred, on y = 0): 1 cm minor / 5 cm major
 * lines that fade out toward the edge. No shadows, depth write off. Add it via c.add.
 */
export function gridFloor(size = .6, opts: { minor?: number; major?: number; color?: number; opacity?: number } = {}) {
  const mat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, extensions: {} as never,
    uniforms: {
      uMinor: { value: opts.minor ?? .01 }, uMajor: { value: opts.major ?? .05 },
      uColor: { value: new T.Color(opts.color ?? 0xa9a9a5) }, uOpacity: { value: opts.opacity ?? 1 }, uHalf: { value: size / 2 },
    },
    vertexShader: `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `uniform float uMinor, uMajor, uOpacity, uHalf; uniform vec3 uColor; varying vec2 vP;
      float grid(float s, float w){ vec2 g = abs(fract(vP / s - .5) - .5) / fwidth(vP / s); return 1. - min(min(g.x, g.y) / w, 1.); }
      void main(){
        float a = max(grid(uMinor, 1.) * .35, grid(uMajor, 1.4) * .8);
        float r = length(vP) / uHalf; a *= 1. - smoothstep(.55, 1., r);
        gl_FragColor = vec4(uColor, a * uOpacity);
        if (gl_FragColor.a < .003) discard;
      }`,
  });
  const mesh = new T.Mesh(new T.PlaneGeometry(size, size), mat);
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = .0005; mesh.renderOrder = 1; mesh.name = 'gridFloor';
  return mesh;
}
