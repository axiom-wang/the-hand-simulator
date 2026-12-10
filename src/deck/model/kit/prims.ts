// Small shared primitives for model-deck pages: the 五关 gate badge, the folded data block,
// near-black thin lines, and the orange glow dot (force / contact only).
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { ORANGE } from '../../engine';
import type { Ctx } from '../../pages';

import { INK } from '../../../brand/tokens';
export { INK };
export const GATES = ['动作空间', '仿真迁移', '触觉', '数据采集', '长期稳定'] as const;

/** HTML of the gate badge (for a page's html()). n = 1…5 is the current gate. */
export function gateBadgeHtml(n: number) {
  return `<div class="gates" data-gate="${n}">${GATES.map((g, i) =>
    `<span class="${i + 1 < n ? 'done' : i + 1 === n ? 'now' : ''}"><i></i>${g}</span>`).join('')}</div>`;
}
/**
 * Top-right five-dot gate indicator (P5–P9): dots 1…n-1 solid, dot n highlighted (current),
 * the rest hollow. Appended to the page layer (cleared with the page). Call
 * `gateDone(el)` when the page's message has landed to fill the current dot.
 */
export function gateBadge(c: Ctx, n: number) {
  const wrap = document.createElement('div');
  wrap.innerHTML = gateBadgeHtml(n);
  const el = wrap.firstElementChild as HTMLElement;
  c.layer.append(el);
  requestAnimationFrame(() => el.classList.add('in'));
  return el;
}
/** Fill the current dot of a gate badge (animated). */
export function gateDone(el: HTMLElement) { el.querySelector('.now')?.classList.add('lit'); }

/** Material for near-black thin lines; width in screen pixels (Line2 / LineSegments2). */
export function lineMaterial(opts: { width?: number; color?: number; opacity?: number; onTop?: boolean; dashed?: boolean } = {}) {
  return new LineMaterial({ color: opts.color ?? INK, linewidth: opts.width ?? 1.2, transparent: true, opacity: opts.opacity ?? 1,
    depthWrite: false, depthTest: !opts.onTop, dashed: opts.dashed ?? false });
}
/** A polyline through points (world units), e.g. a trajectory. Update with setLinePoints. */
export function polyline(points: T.Vector3[] | Float32Array, mat = lineMaterial()) {
  const g = new LineGeometry();
  const line = new Line2(g, mat);
  setLinePoints(line, points);
  line.frustumCulled = false; line.renderOrder = 9;
  return line;
}
export function setLinePoints(line: Line2, points: T.Vector3[] | Float32Array) {
  const arr = points instanceof Float32Array ? points : new Float32Array(points.flatMap(p => [p.x, p.y, p.z]));
  (line.geometry as LineGeometry).setPositions(arr);
  line.computeLineDistances();
}
/** Independent segments [a0,b0,a1,b1,…] (e.g. mapping lines); fixed capacity, update with setSegments. */
export function segments(max: number, mat = lineMaterial()) {
  const g = new LineSegmentsGeometry();
  g.setPositions(new Float32Array(max * 6));
  const s = new LineSegments2(g, mat);
  s.frustumCulled = false; s.renderOrder = 9;
  (g as LineSegmentsGeometry).instanceCount = 0;
  return s;
}
/** Write segment endpoints (pairs of points) into a `segments()` object without reallocating. */
export function setSegments(s: LineSegments2, pairs: T.Vector3[]) {
  const g = s.geometry as LineSegmentsGeometry;
  const attr = g.attributes.instanceStart as T.InterleavedBufferAttribute;
  const arr = attr.data.array as Float32Array, cap = arr.length / 6;
  const n = Math.min(cap, pairs.length >> 1);
  for (let i = 0; i < n * 2; i++) { arr[i * 3] = pairs[i].x; arr[i * 3 + 1] = pairs[i].y; arr[i * 3 + 2] = pairs[i].z; }
  attr.data.needsUpdate = true; g.instanceCount = n;
}

/** Orange glow dot (contact / force only). Starts scaled to ~0; animate `scale`. Same as the general deck's. */
export function glowDot(radius = .006) {
  const g = new T.Group();
  const core = new T.Mesh(new T.SphereGeometry(radius, 24, 16), new T.MeshBasicMaterial({ color: ORANGE, transparent: true, depthTest: false }));
  const halo = new T.Mesh(new T.SphereGeometry(radius * 2.6, 24, 16), new T.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: .22, depthWrite: false, depthTest: false }));
  core.renderOrder = halo.renderOrder = 12;
  g.add(halo, core); g.scale.setScalar(.0001);
  return g;
}

// ── data block (数据块) ──
let blockGeo: { shell: T.BufferGeometry; slices: T.BufferGeometry; edges: T.BufferGeometry } | undefined;
function blockGeometry() {
  if (blockGeo) return blockGeo;
  const shell = new RoundedBoxGeometry(1, .62, .78, 3, .09);
  // faint stacked slice outlines inside (the folded frames), along x
  const pts: number[] = [];
  const n = 9, hy = .25, hz = .33;
  for (let i = 0; i < n; i++) {
    const x = -.4 + .8 * i / (n - 1);
    const c: [number, number][] = [[-hy, -hz], [hy, -hz], [hy, hz], [-hy, hz]];
    for (let k = 0; k < 4; k++) { const a = c[k], b = c[(k + 1) % 4]; pts.push(x, a[0], a[1], x, b[0], b[1]); }
  }
  const slices = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(pts, 3));
  const edges = new T.EdgesGeometry(new T.BoxGeometry(.98, .6, .76));
  return blockGeo = { shell, slices, edges };
}
/**
 * The folded data block (P3, P8, P12): a small rounded translucent block (default 3.6 cm long,
 * slices stacked along its local X = the time axis) with faint slice outlines inside.
 * Group children: [shell, slices]. `block.userData.setOpacity(k)` fades it (0…1).
 * Geometry is shared; materials are per block (dispose not needed for a handful; for many
 * blocks prefer instancing the shared geometry).
 */
export function dataBlock(size = .036) {
  const geo = blockGeometry();
  const shellMat = new T.MeshStandardMaterial({ color: 0xf7f7f7, roughness: .35, metalness: 0, transparent: true, opacity: .62, depthWrite: false, emissive: 0xffffff, emissiveIntensity: .08 });
  const sliceMat = new T.LineBasicMaterial({ color: 0x2a2a2a, transparent: true, opacity: .22, depthWrite: false });
  const shell = new T.Mesh(geo.shell, shellMat); shell.renderOrder = 4;
  const slices = new T.LineSegments(geo.slices, sliceMat); slices.renderOrder = 5;
  const g = new T.Group(); g.name = 'dataBlock'; g.add(shell, slices); g.scale.setScalar(size);
  g.userData.setOpacity = (k: number) => { shellMat.opacity = .62 * k; sliceMat.opacity = .22 * k; g.visible = k > .001; };
  return g;
}
