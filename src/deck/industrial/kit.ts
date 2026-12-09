// Procedural stand-ins for the industrial deck. Everything here is neutral and
// generic (no product, brand or industry part). When the modelled assets listed
// in 01_产品/工业客户介绍PPT_3D资产需求.md arrive, they replace these by name.
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ORANGE } from '../engine';
import { asset } from './assets';

// ── materials ──
const std = (color: number, roughness = .6, metalness = .05) => new T.MeshStandardMaterial({ color, roughness, metalness });
export const MAT = {
  white: std(0xeeede9, .55),
  paper: std(0xf6f5f2, .7),
  light: std(0xd9d7d2, .6),
  wood: std(0xcdb89a, .7),
  steel: std(0xb9bab7, .38, .55),
  graphite: std(0x3a3c40, .45, .3),
  belt: std(0x8e8d89, .8),
  slat: std(0xa8a7a2, .7),
};
export const WORK_MATS = [MAT.light, MAT.wood, MAT.white];

export function shadows<O extends T.Object3D>(o: O, cast = true, receive = true) {
  o.traverse(m => { if (m instanceof T.Mesh) { m.castShadow = cast; m.receiveShadow = receive; } });
  return o;
}
export function box(w: number, h: number, d: number, mat: T.Material, r = 0) {
  const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d);
  return new T.Mesh(g, mat);
}

// ── workpieces: neutral shapes, centred on their bounding box ──
// Envelope follows the block Synca already grasps in reach_grasp_place (32 × 30 × 40 mm, x × y × z in the hand frame).
export type Work = 'block' | 'cylinder' | 'lbracket' | 'box' | 'ring' | 'pouch';
export const WORK_LABEL: Record<Work, string> = { block: '方块', cylinder: '圆柱', lbracket: 'L 形件', box: '小盒', ring: '环形件', pouch: '软袋' };
/**
 * A workpiece in the "hand frame" of Synca's reach_grasp_place (height along +z,
 * centred on its bounding box). Uses the modelled wp_* from workpieces.glb when it
 * loaded (its own colour), else a procedural stand-in in `mat`.
 */
export function workpiece(kind: Work, mat = MAT.light): T.Object3D {
  const glb = asset('workpieces', 'wp_' + kind);
  if (glb) {
    const g = new T.Group();
    // workpieces.glb: origin at the bottom centre, height along +y. Flat parts (ring) stay flat.
    if (kind !== 'ring') glb.rotation.x = Math.PI / 2;
    glb.updateMatrixWorld(true);
    const c = new T.Box3().setFromObject(glb).getCenter(new T.Vector3());
    glb.position.sub(c);
    g.add(glb);
    return g;
  }
  let g: T.BufferGeometry;
  switch (kind) {
    case 'block': g = new RoundedBoxGeometry(.032, .03, .04, 2, .003); break;
    case 'cylinder': g = new T.CylinderGeometry(.015, .015, .04, 40).rotateX(Math.PI / 2); break;
    case 'box': g = new RoundedBoxGeometry(.03, .03, .024, 2, .002); break;
    case 'ring': g = new T.TorusGeometry(.012, .0045, 18, 48).rotateX(Math.PI / 2); break;
    case 'pouch': g = new RoundedBoxGeometry(.03, .022, .038, 4, .0095); break;
    case 'lbracket': {
      const s = new T.Shape();
      s.moveTo(-.016, -.015); s.lineTo(.016, -.015); s.lineTo(.016, -.010); s.lineTo(-.011, -.010); s.lineTo(-.011, .015); s.lineTo(-.016, .015); s.closePath();
      g = new T.ExtrudeGeometry(s, { depth: .036, bevelEnabled: true, bevelSize: .0007, bevelThickness: .0007, bevelSegments: 1 }).translate(0, 0, -.018);
      break;
    }
  }
  const m = new T.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

// ── jaws for the generic parallel gripper: one pair per workpiece ──
export function jawPair(kind: Work): T.Group {
  const g = new T.Group();
  const mat = MAT.graphite;
  for (const side of [-1, 1]) {
    const f = new T.Group();
    const stem = box(.008, .05, .026, mat); stem.position.y = -.025; f.add(stem);
    let tip: T.Mesh;
    switch (kind) {
      case 'cylinder': {
        // V notch: two short plates angled inwards
        tip = box(.006, .022, .02, mat);
        const tip2 = tip.clone();
        tip.position.set(-side * .004, -.06, -.008); tip.rotation.y = side * .6;
        tip2.position.set(-side * .004, -.06, .008); tip2.rotation.y = -side * .6;
        f.add(tip2);
        break;
      }
      case 'lbracket': tip = box(.012, .02, .028, mat); tip.position.set(-side * .002, -.058, 0); break;
      case 'ring': tip = new T.Mesh(new T.CylinderGeometry(.003, .003, .026, 12), mat); tip.position.set(-side * .006, -.062, 0); break;
      case 'pouch': tip = box(.01, .024, .034, MAT.light, .004); tip.position.set(-side * .002, -.06, 0); break;
      default: tip = box(.004, .024, .03, mat); tip.position.set(-side * .002, -.06, 0);
    }
    f.add(tip);
    f.userData.side = side;
    g.add(f);
  }
  return shadows(g);
}
/** Open the jaw pair to a half-gap (metres between finger centre and gripper axis). */
export function setJaw(pair: T.Object3D, half: number) {
  for (const f of pair.children) f.position.x = (f.userData.side as number) * half;
}

// ── conveyor ──
export interface Conveyor { group: T.Group; setAdvance(a: number): void }
/** A belt along +z from z0 to z1 (local), top surface at y = top. */
export function conveyor(z0: number, z1: number, top: number, width = .14): Conveyor {
  const group = new T.Group();
  const len = z1 - z0, mid = (z0 + z1) / 2;
  const frame = box(width + .03, .045, len, MAT.white, .006); frame.position.set(0, top - .03, mid); group.add(frame);
  const belt = box(width, .006, len, MAT.belt); belt.position.set(0, top - .003, mid); group.add(belt);
  for (const z of [z0 + .05, z1 - .05]) for (const x of [-1, 1]) {
    const leg = box(.02, top - .05, .02, MAT.steel); leg.position.set(x * (width / 2 + .005), (top - .05) / 2, z); group.add(leg);
  }
  // Moving slats show the belt travel.
  const pitch = .045, n = Math.ceil(len / pitch);
  const slats = new T.InstancedMesh(new T.BoxGeometry(width - .006, .0012, .006), MAT.slat, n);
  group.add(slats);
  const m = new T.Matrix4();
  const setAdvance = (a: number) => {
    const off = ((a % pitch) + pitch) % pitch;
    for (let i = 0; i < n; i++) { m.makeTranslation(0, top + .0006, z0 + off + i * pitch); slats.setMatrixAt(i, m); }
    slats.instanceMatrix.needsUpdate = true;
  };
  setAdvance(0);
  shadows(group); slats.castShadow = false;
  return { group, setAdvance };
}

// ── open bin (tote) ──
export function tote(w = .2, h = .07, d = .15, mat: T.Material = MAT.light) {
  const g = new T.Group(), t = .004;
  const floor = box(w, t, d, mat); floor.position.y = t / 2; g.add(floor);
  for (const [x, z, ww, dd] of [[0, d / 2, w, t], [0, -d / 2, w, t], [w / 2, 0, t, d], [-w / 2, 0, t, d]] as const) {
    const wall = box(ww, h, dd, mat); wall.position.set(x, h / 2, z); g.add(wall);
  }
  return shadows(g);
}
/** A plinth from the floor up to `top`. */
export function plinth(w: number, d: number, top: number, mat: T.Material = MAT.white) {
  const p = box(w, top, d, mat, .006); p.position.y = top / 2; return shadows(p);
}

// ── ghost (translucent copy of a rig in its current pose) ──
export function ghostMaterial(color = 0xffffff, opacity = .42) {
  return new T.MeshStandardMaterial({ color, roughness: .5, metalness: 0, transparent: true, opacity, depthWrite: false });
}
export function ghostOf(root: T.Object3D, mat: T.Material) {
  const c = root.clone(true);
  c.traverse(o => {
    if (o instanceof T.Mesh) {
      const keep = o.visible && !o.name.startsWith('marker_') && !o.name.startsWith('abstract_') && !o.name.startsWith('illustrative_');
      o.visible = keep; o.material = mat; o.castShadow = false; o.receiveShadow = false;
    }
    if (o instanceof T.LineSegments) o.visible = false;
  });
  return c;
}

// ── wireframe treatment for "not yet" scenes ──
export const WIRE = new T.LineBasicMaterial({ color: 0x8f8e89, transparent: true, opacity: .85 });
/** Replace every mesh under `o` with its edge lines (keeps transforms). */
export function wireframe(o: T.Object3D, angle = 25) {
  const meshes: T.Mesh[] = [];
  o.traverse(m => { if (m instanceof T.Mesh) meshes.push(m); });
  for (const m of meshes) {
    const lines = new T.LineSegments(new T.EdgesGeometry(m.geometry, angle), WIRE);
    lines.position.copy(m.position); lines.quaternion.copy(m.quaternion); lines.scale.copy(m.scale);
    lines.name = m.name;
    m.parent!.add(lines); m.removeFromParent();
  }
  return o;
}

// ── small helpers ──
export function glowRing(r: number, color = 0xffffff, opacity = .9) {
  const m = new T.Mesh(new T.TorusGeometry(r, .0035, 10, 96).rotateX(Math.PI / 2), new T.MeshBasicMaterial({ color, transparent: true, opacity }));
  return m;
}
export const orangeGlow = (opacity = .35) => new T.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity, depthWrite: false });
export const lerp = T.MathUtils.lerp;
export const clamp01 = (x: number) => T.MathUtils.clamp(x, 0, 1);
export const sstep = (x: number, a: number, b: number) => T.MathUtils.smoothstep(x, a, b);
