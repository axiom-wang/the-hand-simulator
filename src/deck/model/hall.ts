// Shared by P9–P12 (owned by the page agent for P9–P12): model-deck props (Blender GLBs in
// public/xynova/model/props), the instanced data-collection hall (workstations + low-cost
// stand-in hands that copy a real reference hand every frame), and small canvas-text panels
// (task card, scoreboard). Geometry/materials are module-level and shared; per-enter objects
// (InstancedMesh buffers, canvas textures) are disposed with `c.exit`.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Actor } from '../engine';
import type { Ctx } from '../pages';

// ───────────────────────── props ─────────────────────────

export type PropName = 'workstation' | 'task_props' | 'dual_arm' | 'gripper' | 'mannequin_hand';
const loader = new GLTFLoader();
const props = new Map<PropName, Promise<T.Group>>();
const propsNow = new Map<PropName, T.Group>();
/** Load a prop GLB once (cached). The returned scene is the shared source: clone it before adding. */
export function loadProp(name: PropName) {
  let p = props.get(name);
  if (!p) {
    p = loader.loadAsync(`./xynova/model/props/${name}.glb`).then(g => {
      g.scene.traverse(o => { if (o instanceof T.Mesh) { o.castShadow = true; o.receiveShadow = true; } });
      g.scene.updateMatrixWorld(true);
      propsNow.set(name, g.scene); return g.scene;
    });
    props.set(name, p);
  }
  return p;
}
export const propNow = (name: PropName) => propsNow.get(name);
export function preloadProps(names: PropName[]) { return Promise.all(names.map(loadProp)); }

/** Station-local hand mount (workstation.glb `hand_mount`): wrist base of a hand on the puck. */
export const HAND_MOUNT = new T.Vector3(-.08, .768, .02);
export const TABLE_TOP = .75;

// ───────────────────────── layout ─────────────────────────

export interface Slot { i: number; col: number; row: number; pos: T.Vector3; rank: number }
/**
 * A grid of stations: columns along +X, rows going back along −Z, station 0 at `origin` (front-left,
 * nearest the camera). `rank` orders stations by distance from station 0 (for reveal waves).
 */
export function gridSlots(cols: number, rows: number, dx: number, dz: number, origin = new T.Vector3(), rowGap: number[] = []) {
  const slots: Slot[] = [];
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
    let z = -r * dz; for (let q = 0; q < r && q < rowGap.length; q++) z -= rowGap[q];
    slots.push({ i: slots.length, col: k, row: r, pos: new T.Vector3(k * dx, 0, z).add(origin), rank: 0 });
  }
  [...slots].sort((a, b) => a.pos.distanceToSquared(origin) - b.pos.distanceToSquared(origin)).forEach((s, n) => { s.rank = n; });
  return slots;
}

const _m = new T.Matrix4(), _s = new T.Vector3(), _q = new T.Quaternion();
/** T(pos) · S(k): a station's placement with a reveal scale about its floor origin. */
export function stationMatrix(pos: T.Vector3, k: number, out = new T.Matrix4()) {
  const s = Math.max(k, 1e-4);
  return out.makeScale(s, s, s).setPosition(pos);
}

// ───────────────────────── continuous camera path ─────────────────────────

export interface CamKey { t: number; target: [number, number, number]; az: number; el: number; dist: number; shift: number }
/**
 * A smooth camera move through keys (time-parameterised Catmull-Rom per channel, distance in log
 * space so a long pull-back feels even). Zero velocity at the first and last key.
 */
export function camAt(keys: CamKey[], t: number) {
  const ch = (k: CamKey) => [k.target[0], k.target[1], k.target[2], k.az, k.el, Math.log(k.dist), k.shift];
  if (t <= keys[0].t) return toCam(ch(keys[0]));
  if (t >= keys[keys.length - 1].t) return toCam(ch(keys[keys.length - 1]));
  let i = 0; while (keys[i + 1].t < t) i++;
  const k0 = keys[i], k1 = keys[i + 1], h = k1.t - k0.t, s = (t - k0.t) / h;
  const v0 = ch(k0), v1 = ch(k1);
  const tan = (j: number) => {
    if (j <= 0 || j >= keys.length - 1) return v0.map(() => 0);
    const a = ch(keys[j - 1]), b = ch(keys[j + 1]), dt = keys[j + 1].t - keys[j - 1].t;
    return a.map((x, n) => (b[n] - x) / dt);
  };
  const m0 = tan(i), m1 = tan(i + 1);
  const h00 = 2 * s ** 3 - 3 * s ** 2 + 1, h10 = s ** 3 - 2 * s ** 2 + s, h01 = -2 * s ** 3 + 3 * s ** 2, h11 = s ** 3 - s ** 2;
  return toCam(v0.map((x, n) => h00 * x + h10 * h * m0[n] + h01 * v1[n] + h11 * h * m1[n]));
}
function toCam(v: number[]) {
  return { target: [v[0], v[1], v[2]] as [number, number, number], az: v[3], el: v[4], dist: Math.exp(v[5]), shift: v[6] };
}
/**
 * Drive the stage camera along `keys` between keys[0].t and the last key's t (page time). Stops
 * for good as soon as the presenter drags the camera. The listener is removed on exit.
 */
export function driveCamera(c: Ctx, keys: CamKey[], active: () => boolean = () => true) {
  wideCamera(c);
  let user = false;
  const onStart = () => { user = true; };
  c.stage.controls.addEventListener('start', onStart);
  c.exit(() => c.stage.controls.removeEventListener('start', onStart));
  const end = keys[keys.length - 1].t;
  let done = false;
  c.every(() => {
    if (user || done || !active() || c.t < keys[0].t) return;
    c.look(camAt(keys, c.t), 0);
    if (c.t >= end) done = true;
  });
  return { stop() { done = true; } };
}

/**
 * Hall-scale shots: lift the orbit controls' max distance (6 m) and push the near plane out with the
 * camera distance (the stage's 2 mm near plane z-fights at 10 m), far plane 20 → 60 m. Pages that
 * hide the stage shadow floor (under a hall floor) get it back on exit. Restored on exit; once per page.
 */
export function wideCamera(c: Ctx) {
  const st = c.stage, cam = st.camera;
  if ((st as unknown as { __wide?: boolean }).__wide) return;
  (st as unknown as { __wide?: boolean }).__wide = true;
  const maxD = st.controls.maxDistance, far = cam.far;
  st.controls.maxDistance = 30; cam.far = 60; cam.updateProjectionMatrix();
  c.every(() => {
    const d = cam.position.distanceTo(st.controls.target);
    const near = T.MathUtils.clamp(d * .004, .002, .06);
    if (Math.abs(near - cam.near) > 1e-4) { cam.near = near; cam.updateProjectionMatrix(); }
  });
  c.exit(() => {
    (st as unknown as { __wide?: boolean }).__wide = false;
    st.controls.maxDistance = maxD; cam.near = .002; cam.far = far; cam.updateProjectionMatrix(); st.floor.visible = true;
  });
}

// ───────────────────────── instanced workstations ─────────────────────────

/** `count` workstation.glb copies, one InstancedMesh per material (4 draw calls). */
export class Stations {
  readonly object = new T.Group();
  private parts: { mesh: T.InstancedMesh; local: T.Matrix4 }[] = [];
  constructor(src: T.Object3D, readonly count: number) {
    this.object.name = 'stations';
    src.updateMatrixWorld(true);
    src.traverse(o => {
      if (!(o instanceof T.Mesh)) return;
      const mesh = new T.InstancedMesh(o.geometry, o.material, count);
      mesh.castShadow = false; mesh.receiveShadow = true; mesh.frustumCulled = false;
      this.parts.push({ mesh, local: o.matrixWorld.clone() });
      this.object.add(mesh);
    });
    for (let i = 0; i < count; i++) this.set(i, null);
  }
  /** Placement of station i (null hides it). */
  set(i: number, m: T.Matrix4 | null) {
    for (const p of this.parts) {
      if (!m) _m.makeScale(0, 0, 0); else _m.multiplyMatrices(m, p.local);
      p.mesh.setMatrixAt(i, _m);
    }
  }
  commit() { for (const p of this.parts) p.mesh.instanceMatrix.needsUpdate = true; }
  dispose() { for (const p of this.parts) p.mesh.dispose(); }
}

// ───────────────────────── stand-in hands ─────────────────────────

type Box = { link: string; mesh: string; grow?: [number, number, number]; glow?: boolean; fit?: string };
interface StandSpec { chains: string[][]; radius: number; thumbRadius: number; boxes: Box[]; color: number; roughness: number; metalness: number }
const fingers = (m: 'flex2' | 'prima1') => ['FF', 'MF', 'RF', 'LF'].map(f =>
  (m === 'flex2' ? ['4', '3', '2', '1'] : ['4', '3', '2', '1']).map(n => `${f}${n}_Link`).concat(`${f}1_tip`));
const SPEC: Record<'flex2' | 'prima1', StandSpec> = {
  flex2: {
    chains: [...fingers('flex2'), ['TH4_Link', 'TH3_Link', 'TH2_Link', 'TH1_Link', 'TH1_tip']],
    radius: .0085, thumbRadius: .0098,
    boxes: [
      { link: 'WR2_Link', mesh: 'visual__WR2_Link__0' },
      { link: 'base_link', mesh: 'visual__base_link__0' },
      // the forearm power zone: a band on the forearm surface (soft emissive = "working", not heat)
      { link: 'base_link', mesh: 'abstract_power_zone', glow: true, fit: 'visual__base_link__0', grow: [1.04, 1, 1.04] },
    ],
    color: 0xe9e8e4, roughness: .62, metalness: 0,
  },
  prima1: {
    chains: [...fingers('prima1'), ['TH5_Link', 'TH4_Link', 'TH3_Link', 'TH2_Link', 'TH1_Link', 'TH1_tip']],
    radius: .0085, thumbRadius: .0095,
    boxes: [
      { link: 'base_link', mesh: 'satin_base_link' },
      { link: 'LF5_Link', mesh: 'satin_LF5_Link' },
    ],
    color: 0x48484b, roughness: .5, metalness: .3,
  },
};
const capsuleGeo = new T.CapsuleGeometry(.5, 1, 3, 8);
const boxGeo = new RoundedBoxGeometry(1, 1, 1, 2, .2);
const standMats = new Map<string, T.MeshStandardMaterial>();
// Neutral warm white ("working"); orange is reserved for force / touch.
const glowMat = new T.MeshBasicMaterial({ color: 0xfff3e4 });
function standMat(spec: StandSpec) {
  const key = spec.color.toString(16);
  let m = standMats.get(key);
  if (!m) { m = new T.MeshStandardMaterial({ color: spec.color, roughness: spec.roughness, metalness: spec.metalness }); standMats.set(key, m); }
  return m;
}

/**
 * Low-cost copies of a real hand (Flex 2 or Prima 1, left or right): capsules along each finger
 * chain + rounded boxes for palm/forearm (+ a soft emissive forearm band on Flex 2), instanced
 * over many stations. Every frame `update()` reads the reference actor's link transforms, so the
 * stand-ins move exactly in sync with it. 3 draw calls for any number of hands.
 *
 * `local` = where the hand's holder sits relative to a station origin (e.g. T(HAND_MOUNT)).
 */
export class StandIns {
  readonly object = new T.Group();
  readonly caps: T.InstancedMesh;
  readonly boxes: T.InstancedMesh;
  readonly glow: T.InstancedMesh | null;
  private chains: T.Object3D[][] = [];
  private boxParts: { link: T.Object3D; local: T.Matrix4; glow: boolean }[] = [];
  private placements: (T.Matrix4 | null)[];
  private nCaps = 0; private nBoxes = 0; private nGlow = 0;
  private spec: StandSpec;
  constructor(readonly ref: Actor, readonly count: number, readonly local: T.Matrix4) {
    const spec = this.spec = SPEC[ref.model as 'flex2' | 'prima1'];
    const root = ref.rig.root;
    const find = (n: string) => root.getObjectByName(n);
    for (const ch of spec.chains) {
      const nodes = ch.map(find).filter((o): o is T.Object3D => !!o);
      this.chains.push(nodes);
      this.nCaps += nodes.length - 1;
    }
    ref.holder.updateWorldMatrix(true, true);
    for (const b of spec.boxes) {
      const link = find(b.link), mesh = find(b.mesh) as T.Mesh | undefined;
      if (!link || !mesh?.geometry) continue;
      const rel = link.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
      mesh.geometry.computeBoundingBox();
      const bb = mesh.geometry.boundingBox!.clone().applyMatrix4(rel);
      if (b.fit) { // stretch across the fitted mesh's X/Z extent (band on the surface)
        const f = find(b.fit) as T.Mesh; f.geometry.computeBoundingBox();
        const fb = f.geometry.boundingBox!.clone().applyMatrix4(link.matrixWorld.clone().invert().multiply(f.matrixWorld));
        bb.min.x = fb.min.x; bb.max.x = fb.max.x; bb.min.z = fb.min.z; bb.max.z = fb.max.z;
      }
      const size = bb.getSize(new T.Vector3()), c = bb.getCenter(new T.Vector3());
      if (b.grow) size.multiply(new T.Vector3(...b.grow));
      this.boxParts.push({ link, local: new T.Matrix4().compose(c, new T.Quaternion(), size), glow: !!b.glow });
      if (b.glow) this.nGlow++; else this.nBoxes++;
    }
    const mat = standMat(spec);
    this.caps = new T.InstancedMesh(capsuleGeo, mat, Math.max(1, this.nCaps * count));
    this.boxes = new T.InstancedMesh(boxGeo, mat, Math.max(1, this.nBoxes * count));
    this.glow = this.nGlow ? new T.InstancedMesh(boxGeo, glowMat, this.nGlow * count) : null;
    for (const m of [this.caps, this.boxes, this.glow]) if (m) { m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false; this.object.add(m); }
    this.object.name = 'standIns_' + ref.model;
    this.placements = new Array(count).fill(null);
  }
  /** Station placement for stand-in i (e.g. stationMatrix(pos, k)); null hides it. */
  place(i: number, m: T.Matrix4 | null) { this.placements[i] = m; }
  get instances() { return this.nCaps * this.count + this.nBoxes * this.count + this.nGlow * this.count; }
  /** Copy the reference hand's current pose into every visible stand-in. Call every frame after the ref is posed. */
  update() {
    const ref = this.ref;
    ref.holder.updateWorldMatrix(true, true);
    const inv = ref.holder.matrixWorld.clone().invert();
    // parts in holder space
    const caps: T.Matrix4[] = [], boxes: T.Matrix4[] = [], glows: T.Matrix4[] = [];
    const a = new T.Vector3(), b = new T.Vector3(), d = new T.Vector3(), up = new T.Vector3(0, 1, 0);
    const holderScale = new T.Vector3().setFromMatrixScale(ref.holder.matrixWorld).x || 1;
    for (const [ci, ch] of this.chains.entries()) {
      const r = (ci === this.chains.length - 1 ? this.spec.thumbRadius : this.spec.radius);
      for (let k = 0; k + 1 < ch.length; k++) {
        a.setFromMatrixPosition(ch[k].matrixWorld).applyMatrix4(inv);
        b.setFromMatrixPosition(ch[k + 1].matrixWorld).applyMatrix4(inv);
        d.subVectors(b, a); const len = d.length();
        if (len < .004) { caps.push(new T.Matrix4().makeScale(0, 0, 0)); continue; }
        _q.setFromUnitVectors(up, d.divideScalar(len));
        // capsule: unit radius .5, cylinder length 1 → total 2; scale so caps end ~r beyond the joints
        _s.set(2 * r, (len + r) / 2, 2 * r).divideScalar(holderScale);
        caps.push(new T.Matrix4().compose(a.clone().add(b).multiplyScalar(.5), _q, _s));
      }
    }
    for (const p of this.boxParts) {
      const m = inv.clone().multiply(p.link.matrixWorld).multiply(p.local);
      if (m.determinant() < 0) m.multiply(new T.Matrix4().makeScale(-1, 1, 1)); // mirrored (left) hands
      (p.glow ? glows : boxes).push(m);
    }
    let ic = 0, ib = 0, ig = 0;
    for (let i = 0; i < this.count; i++) {
      const P = this.placements[i];
      const base = P ? _m.multiplyMatrices(P, this.local) : null;
      const write = (mesh: T.InstancedMesh, parts: T.Matrix4[], idx: number) => {
        for (const part of parts) mesh.setMatrixAt(idx++, base ? _w.multiplyMatrices(base, part) : ZERO);
        return idx;
      };
      ic = write(this.caps, caps, ic); ib = write(this.boxes, boxes, ib);
      if (this.glow) ig = write(this.glow, glows, ig);
    }
    this.caps.instanceMatrix.needsUpdate = this.boxes.instanceMatrix.needsUpdate = true;
    if (this.glow) this.glow.instanceMatrix.needsUpdate = true;
  }
  dispose() { this.caps.dispose(); this.boxes.dispose(); this.glow?.dispose(); }
}
const ZERO = new T.Matrix4().makeScale(0, 0, 0);
const _w = new T.Matrix4();

// ───────────────────────── hall floor ─────────────────────────

const floorMat = new T.MeshStandardMaterial({ color: 0xe3e2de, roughness: .9, metalness: 0 });
const laneMat = new T.LineBasicMaterial({ color: 0xb9b8b3, transparent: true, opacity: .7 });
/** Light-grey hall platform (w × d metres, min corner at x0/z0) with thin lane lines between rows. */
export function hallFloor(x0: number, z0: number, w: number, d: number, lanesZ: number[] = []) {
  const g = new T.Group(); g.name = 'hallFloor';
  const slab = new T.Mesh(new T.BoxGeometry(w, .012, d), floorMat);
  slab.position.set(x0 + w / 2, .001 - .006, z0 + d / 2); slab.receiveShadow = true;
  g.add(slab);
  if (lanesZ.length) {
    const pts: number[] = [];
    for (const z of lanesZ) pts.push(x0 + .25, .008, z, x0 + w - .25, .008, z);
    const lanes = new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(pts, 3)), laneMat);
    g.add(lanes);
  }
  g.userData.dispose = () => { slab.geometry.dispose(); g.children[1] && (g.children[1] as T.LineSegments).geometry.dispose(); };
  return g;
}

// ───────────────────────── canvas text panels ─────────────────────────

export const CN = '"HarmonyOS Sans SC","Source Han Sans SC","Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif';
export const MONO = '"IBM Plex Mono",ui-monospace,monospace';
export const NUM = '"IBM Plex Sans","Helvetica Neue",Arial,sans-serif';
export type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
/**
 * A flat panel (w × h metres) showing a canvas drawing; `redraw(draw)` repaints it.
 * Unlit (toneMapped off) so white stays white. Texture/material/geometry disposed on c.exit.
 */
export function canvasPanel(c: Ctx, w: number, h: number, draw: Draw, pxPerM = 1600) {
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * pxPerM); cv.height = Math.round(h * pxPerM);
  const g = cv.getContext('2d')!;
  const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
  const mat = new T.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, side: T.DoubleSide, depthWrite: false });
  const geo = new T.PlaneGeometry(w, h);
  const mesh = new T.Mesh(geo, mat);
  mesh.renderOrder = 6;
  const redraw = (d: Draw) => { g.clearRect(0, 0, cv.width, cv.height); d(g, cv.width, cv.height); tex.needsUpdate = true; };
  redraw(draw);
  c.exit(() => { tex.dispose(); mat.dispose(); geo.dispose(); });
  return { mesh, redraw, material: mat };
}
export function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/** The "您的基准" scoreboard (P10, P12): two columns, a big "?" in each. Nothing is ever scored. */
export function drawScoreboard(left: string, right: string): Draw {
  return (g, w, h) => {
    const u = h / 100;
    g.fillStyle = 'rgba(255,255,255,.94)'; roundRect(g, 0, 0, w, h, 3 * u); g.fill();
    g.strokeStyle = '#111'; g.lineWidth = .6 * u; roundRect(g, .3 * u, .3 * u, w - .6 * u, h - .6 * u, 3 * u); g.stroke();
    g.fillStyle = '#111'; g.fillRect(0, 0, w, 15 * u);
    g.fillStyle = '#fff'; g.font = `600 ${8 * u}px ${CN}`; g.textBaseline = 'middle'; g.textAlign = 'center';
    g.fillText('您的基准', w / 2, 7.8 * u);
    g.strokeStyle = '#cfcdc7'; g.lineWidth = .5 * u; g.beginPath(); g.moveTo(w / 2, 22 * u); g.lineTo(w / 2, 92 * u); g.stroke();
    for (const [k, label] of [left, right].entries()) {
      const x = w * (k ? .75 : .25);
      g.fillStyle = '#55544f'; g.font = `500 ${7 * u}px ${CN}`; g.fillText(label, x, 26 * u);
      g.fillStyle = '#111'; g.font = `300 ${52 * u}px ${NUM}`; g.fillText('?', x, 64 * u);
    }
  };
}

/** Dispose helper for groups of page-created meshes with their own geometry. */
export function disposeTree(o: T.Object3D) {
  o.traverse(x => { if (x instanceof T.Mesh || x instanceof T.LineSegments) x.geometry.dispose(); });
}
