// Helpers shared by P6 and P7: driving the Flex 2 actor by hand (frozen clips,
// free holder orientation) and placing the hand from where a part must be.
import * as T from 'three';
import type { Ctx } from '../pages';
import type { Actor } from '../engine';

/** Same mount yaw engine.ts gives the hands (engine's HAND_YAW). */
export const HAND_YAW = -Math.PI * .48;
export interface RigInternals { props: Map<string, T.Object3D>; prop?: T.Object3D; stands: T.Group; clipName: string }
export const inner = (a: Actor) => a.rig as unknown as RigInternals;

/** Stop clip sampling and put the mount back to the plain hand yaw (no palm-up tilt). Undone on exit. */
export function freeze(c: Ctx, a: Actor) {
  a.frozen = true;
  a.rig.mount.quaternion.setFromEuler(new T.Euler(0, HAND_YAW, 0));
  a.rig.mount.position.y = .004;
  c.exit(() => { a.frozen = false; });
}

/** Pose the rig at a clip time (frozen actor). */
export function poseAt(a: Actor, clip: string, t: number) {
  if (inner(a).clipName !== clip) a.rig.choose(clip);
  a.rig.play(t);
}

/**
 * The hand frame in holder coordinates (wrist joints at zero, which holds for every
 * grasp clip): WR2_Link matrix, finger direction F and palm normal N.
 */
export function handFrame(a: Actor, wr2 = 'WR2_Link') {
  a.holder.updateMatrixWorld(true);
  const link = a.rig.root.getObjectByName(wr2)!;
  const m = a.holder.matrixWorld.clone().invert().multiply(link.matrixWorld);
  const F = new T.Vector3().setFromMatrixColumn(m, 0).normalize();
  const N = new T.Vector3().setFromMatrixColumn(m, 1).negate().normalize();
  return { wr2: m, F, N };
}

/** Holder rotation that turns the hand's finger direction F into `fingers` and its palm normal N into `palm` (world). */
export function orient(F: T.Vector3, N: T.Vector3, fingers: T.Vector3, palm: T.Vector3) {
  const basis = (a: T.Vector3, b: T.Vector3) => {
    const x = a.clone().normalize();
    const y = b.clone().addScaledVector(x, -b.dot(x)).normalize();
    return new T.Matrix4().makeBasis(x, y, x.clone().cross(y));
  };
  const r = basis(fingers, palm).multiply(basis(F, N).transpose());
  return new T.Quaternion().setFromRotationMatrix(r);
}

/** World positions of a subsample of the hand's vertices (props, markers, overlays excluded), current matrices. */
export function handVerts(a: Actor, step = 6) {
  const list = handMeshes(a, step), out: T.Vector3[] = [];
  return () => {
    out.length = 0;
    for (const { m, idx } of list) { const p = m.geometry.attributes.position; for (const i of idx) out.push(new T.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld)); }
    return out;
  };
}
/** Lowest world y of the hand (current matrices). */
export function handPoints(a: Actor, step = 6) {
  const list = handMeshes(a, step);
  const v = new T.Vector3();
  return () => {
    let lo = Infinity;
    for (const { m, idx } of list) {
      const p = m.geometry.attributes.position, e = m.matrixWorld.elements;
      for (const i of idx) { v.fromBufferAttribute(p, i); const y = e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13]; if (y < lo) lo = y; }
    }
    return lo;
  };
}
function handMeshes(a: Actor, step: number) {
  const list: { m: T.Mesh; idx: number[] }[] = [];
  const props = new Set(inner(a).props.values());
  const inProp = (o: T.Object3D) => { let p: T.Object3D | null = o; while (p) { if (props.has(p)) return true; p = p.parent; } return false; };
  a.rig.root.traverse(o => {
    if (!(o instanceof T.Mesh) || !o.visible || /^(marker_|abstract_|illustrative_|touch_)/.test(o.name) || inProp(o)) return;
    if ((o.material as T.Material).type === 'MeshBasicMaterial') return; // page overlays hung on hand links
    const n = o.geometry.attributes.position.count, idx: number[] = [];
    for (let i = 0; i < n; i += step) idx.push(i);
    list.push({ m: o, idx });
  });
  return list;
}

/** Local transform from a placement-like record. */
export const local = (tr: readonly number[], rot: readonly number[]) =>
  new T.Matrix4().compose(new T.Vector3(tr[0], tr[1], tr[2]), new T.Quaternion(rot[0], rot[1], rot[2], rot[3]), new T.Vector3(1, 1, 1));

/** Put `obj` (child of some parent) at a world matrix. */
export function setWorld(obj: T.Object3D, world: T.Matrix4) {
  obj.parent!.updateMatrixWorld(true);
  const l = obj.parent!.matrixWorld.clone().invert().multiply(world);
  l.decompose(obj.position, obj.quaternion, obj.scale);
}

/** Smoothstep shorthand. */
export const ss = (x: number, a: number, b: number) => T.MathUtils.smoothstep(x, a, b);
