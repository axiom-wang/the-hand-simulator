import * as THREE from 'three';
import { clamp, rng } from '../../core/math';
import { PEEL_TILE } from './textures';

/*
 * Mandarin peel geometry.
 *
 * Fruit-local frame: centre at origin, +Y through the stem. The peel is an oblate ellipsoid
 * shell (RX equatorial, RY polar, thickness PEEL_T). Polar angle θ is measured from the stem
 * (θ = 0) to the blossom end (θ = π).
 *
 * The peel is split into: a small top cap around the stem (θ < THETA_TOP) that pops off when
 * pierced, PETALS spherical lunes running from the top cap down to a hinge ring at THETA_HINGE,
 * and a bottom cap below the hinge that stays on the fruit and joins the petals.
 *
 * Each petal is authored in its own frame: x = radial (outward through the lune's centre
 * meridian), y = up, z = lateral. Its shape is driven by four numbers:
 *   front  s_f ∈ [0,1]  — separation line along the centre meridian (1 = attached, 0 = hinge)
 *   gamma  Γ            — fold angle of the detached part about the front line (outward +)
 *   kappa  κ            — curvature scale of the detached part (1 natural, 0 straight)
 *   shear  ζ            — lateral (z) offset of the grab point when pulled sideways
 * Vertices are stored relative to the centre meridian's (T, N, Z) frame, so bending the
 * centreline bends the whole thick lune without tearing it.
 */

export const RX = 0.0335;
export const RY = 0.0285;
export const PEEL_T = 0.0028;
export const THETA_TOP = 0.17;
export const THETA_HINGE = 2.3;
export const PETALS = 8;
export const DPHI = (Math.PI * 2) / PETALS;
/** rows along a petal (hinge → tip) */
const ROWS = 30;
const COLS = 8;
/** normalised arc position of the grab point (from the hinge) */
export const GRAB_S = 0.925;
/** fraction of the thickness that is coloured flavedo */
const FLAVEDO = 0.16;

const PEEL_COL = new THREE.Color('#F5850B');
const PEEL_STEM = new THREE.Color('#F2A020');
const PEEL_DEEP = new THREE.Color('#EE740A');
const PITH_COL = new THREE.Color('#F8F1E2');
const PITH_EDGE = new THREE.Color('#F6E2BE');

export function ellipsoidPoint(theta: number, phi: number, rx = RX, ry = RY, out = new THREE.Vector3()) {
  const s = Math.sin(theta);
  return out.set(rx * s * Math.cos(phi), ry * Math.cos(theta), rx * s * Math.sin(phi));
}

export function ellipsoidNormal(p: THREE.Vector3, rx = RX, ry = RY, out = new THREE.Vector3()) {
  out.set(p.x / (rx * rx), p.y / (ry * ry), p.z / (rx * rx));
  if (out.lengthSq() < 1e-12) out.set(0, Math.sign(p.y) || 1, 0);
  return out.normalize();
}

/** cumulative meridian arc length from the stem to θ (outer surface) */
const ARC_N = 400;
const arcTable = (() => {
  const t = new Float64Array(ARC_N + 1);
  let prev = ellipsoidPoint(0, 0);
  for (let i = 1; i <= ARC_N; i++) {
    const p = ellipsoidPoint((i / ARC_N) * Math.PI, 0);
    t[i] = t[i - 1] + p.distanceTo(prev);
    prev = p;
  }
  return t;
})();
export function meridianArc(theta: number) {
  const f = clamp(theta / Math.PI, 0, 1) * ARC_N;
  const i = Math.min(ARC_N - 1, Math.floor(f));
  return arcTable[i] + (arcTable[i + 1] - arcTable[i]) * (f - i);
}

/** outer peel colour: a touch yellower toward the stem, deeper toward the blossom end */
export function peelTint(theta: number, phi: number, out = new THREE.Color()) {
  const seed = 1.3;
  out.copy(PEEL_COL);
  const top = clamp(1 - theta / 0.7, 0, 1);
  out.lerp(PEEL_STEM, top * 0.55);
  const bottom = clamp((theta - 2.2) / 0.9, 0, 1);
  out.lerp(PEEL_DEEP, bottom * 0.6);
  // soft blotchy variation
  const n = Math.sin(phi * 3 + seed) * Math.sin(theta * 4.3 + seed * 1.7) + 0.5 * Math.sin(phi * 7 - theta * 5 + seed * 3.1);
  out.offsetHSL(n * 0.006, 0, n * 0.012);
  return out;
}

interface PatchOpts {
  th0: number;
  th1: number;
  rows: number;
  d0: number;
  d1: number;
  cols: number;
  rimStart?: boolean;
  rimEnd?: boolean;
  rimSides?: boolean;
  /** azimuth of this patch's δ = 0 in fruit coordinates (for seamless colour) */
  phi0?: number;
}

/** Built geometry plus per-vertex row index (for re-skinning onto a bent centreline). */
interface Patch {
  geo: THREE.BufferGeometry;
  row: Uint16Array;
}

/**
 * Thick ellipsoidal shell patch: outer peel (group 0), inner pith (group 1), cut faces (group 2).
 * Triangle winding is fixed up against the intended normals so every face points outward.
 */
function buildPatch(o: PatchOpts): Patch {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const rowOf: number[] = [];
  const groups: number[][] = [[], [], []];
  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const C = new THREE.Color();
  const rxi = RX - PEEL_T, ryi = RY - PEEL_T;
  const th = (i: number) => o.th0 + ((o.th1 - o.th0) * i) / o.rows;
  const dl = (j: number) => o.d0 + ((o.d1 - o.d0) * j) / o.cols;
  const push = (p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, c: THREE.Color, row: number) => {
    pos.push(p.x, p.y, p.z);
    nrm.push(n.x, n.y, n.z);
    uv.push(u, v);
    col.push(c.r, c.g, c.b);
    rowOf.push(row);
    return pos.length / 3 - 1;
  };
  const quad = (g: number, a: number, b: number, c: number, d: number) => {
    // choose winding so the geometric normal agrees with the stored vertex normals
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const e1 = new THREE.Vector3(pos[b * 3] - ax, pos[b * 3 + 1] - ay, pos[b * 3 + 2] - az);
    const e2 = new THREE.Vector3(pos[c * 3] - ax, pos[c * 3 + 1] - ay, pos[c * 3 + 2] - az);
    const fn = new THREE.Vector3().crossVectors(e1, e2);
    if (fn.lengthSq() < 1e-16) {
      const e3 = new THREE.Vector3(pos[d * 3] - ax, pos[d * 3 + 1] - ay, pos[d * 3 + 2] - az);
      fn.crossVectors(e2, e3);
    }
    const vn = new THREE.Vector3();
    for (const k of [a, b, c, d]) vn.x += nrm[k * 3], vn.y += nrm[k * 3 + 1], vn.z += nrm[k * 3 + 2];
    if (fn.dot(vn) >= 0) groups[g].push(a, b, c, a, c, d);
    else groups[g].push(a, c, b, a, d, c);
  };
  const phi0 = o.phi0 ?? 0;
  const vArc = (t: number) => meridianArc(t) / PEEL_TILE;
  // outer & inner surfaces
  for (const layer of [0, 1]) {
    const idx: number[][] = [];
    for (let i = 0; i <= o.rows; i++) {
      idx.push([]);
      const t = th(i);
      for (let j = 0; j <= o.cols; j++) {
        const d = dl(j);
        if (layer === 0) {
          ellipsoidPoint(t, d, RX, RY, P);
          ellipsoidNormal(P, RX, RY, N);
          peelTint(t, phi0 + d, C);
        } else {
          ellipsoidPoint(t, d, rxi, ryi, P);
          ellipsoidNormal(P, rxi, ryi, N).negate();
          C.copy(PITH_COL).offsetHSL(0, 0, Math.sin(t * 9 + (phi0 + d) * 5) * 0.01);
        }
        const u = (RX * Math.sin(t) * d) / PEEL_TILE;
        idx[i].push(push(P, N, u, vArc(t), C, i));
      }
    }
    for (let i = 0; i < o.rows; i++) for (let j = 0; j < o.cols; j++) quad(layer, idx[i][j], idx[i + 1][j], idx[i + 1][j + 1], idx[i][j + 1]);
  }
  // cut faces: 3 vertices across the thickness (flavedo → albedo)
  const across = (t: number, d: number, k: number, out: THREE.Vector3) => {
    const f = [0, FLAVEDO, 1][k];
    const a = ellipsoidPoint(t, d, RX, RY, new THREE.Vector3());
    const b = ellipsoidPoint(t, d, rxi, ryi, new THREE.Vector3());
    return out.copy(a).lerp(b, f);
  };
  const rimCol = (k: number) => (k === 0 ? C.copy(PEEL_DEEP) : k === 1 ? C.copy(PITH_EDGE) : C.copy(PITH_COL));
  if (o.rimSides) {
    for (const side of [0, 1]) {
      const d = side ? o.d1 : o.d0;
      const sgn = side ? 1 : -1;
      const ids: number[][] = [];
      for (let i = 0; i <= o.rows; i++) {
        const t = th(i);
        N.set(-Math.sin(d), 0, Math.cos(d)).multiplyScalar(sgn);
        ids.push([0, 1, 2].map((k) => push(across(t, d, k, P), N, vArc(t), k * 0.1, rimCol(k), i)));
      }
      for (let i = 0; i < o.rows; i++) for (let k = 0; k < 2; k++) quad(2, ids[i][k], ids[i + 1][k], ids[i + 1][k + 1], ids[i][k + 1]);
    }
  }
  const endRim = (i: number, dir: number) => {
    const t = th(i);
    const ids: number[][] = [];
    for (let j = 0; j <= o.cols; j++) {
      const d = dl(j);
      // meridian tangent toward decreasing θ (toward the stem), rotated to this column
      const tx = -RX * Math.cos(t), ty = RY * Math.sin(t);
      const l = Math.hypot(tx, ty) || 1;
      N.set((tx / l) * Math.cos(d), ty / l, (tx / l) * Math.sin(d)).multiplyScalar(dir);
      ids.push([0, 1, 2].map((k) => push(across(t, d, k, P), N, (RX * Math.sin(t) * d) / PEEL_TILE, k * 0.1, rimCol(k), i)));
    }
    for (let j = 0; j < o.cols; j++) for (let k = 0; k < 2; k++) quad(2, ids[j][k], ids[j + 1][k], ids[j + 1][k + 1], ids[j][k + 1]);
  };
  // th0 → th1 direction decides which way "toward the stem" faces
  const towardStemAtEnd = o.th1 < o.th0 ? 1 : -1;
  if (o.rimEnd) endRim(o.rows, towardStemAtEnd);
  if (o.rimStart) endRim(0, -towardStemAtEnd);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const index: number[] = [];
  let start = 0;
  groups.forEach((g, gi) => {
    index.push(...g);
    geo.addGroup(start, g.length, gi);
    start += g.length;
  });
  geo.setIndex(index);
  return { geo, row: Uint16Array.from(rowOf) };
}

/** Bottom cap: everything below the hinge ring; stays on the fruit. */
export function bottomCapGeometry() {
  return buildPatch({ th0: THETA_HINGE, th1: Math.PI, rows: 14, d0: 0, d1: Math.PI * 2, cols: 64, rimStart: true }).geo;
}

/** Top cap around the stem (pops off when pierced). */
export function topCapGeometry() {
  return buildPatch({ th0: 0, th1: THETA_TOP, rows: 4, d0: 0, d1: Math.PI * 2, cols: 40, rimEnd: true }).geo;
}

/** Calyx & stem nub, sitting on the top pole. */
export function stemMesh() {
  const g = new THREE.Group();
  const calyxMat = new THREE.MeshStandardMaterial({ color: '#7E7A3E', roughness: 0.72 });
  const stemMat = new THREE.MeshStandardMaterial({ color: '#6B6236', roughness: 0.8 });
  // five-lobed calyx disc
  const shape = new THREE.Shape();
  const lobes = 5;
  for (let i = 0; i <= 80; i++) {
    const a = (i / 80) * Math.PI * 2;
    const r = 0.0034 * (0.78 + 0.22 * Math.cos(a * lobes));
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  const calyx = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.0006, bevelEnabled: true, bevelThickness: 0.0003, bevelSize: 0.0003, bevelSegments: 2, curveSegments: 4 }), calyxMat);
  calyx.rotation.x = -Math.PI / 2;
  calyx.position.y = RY - 0.0004;
  g.add(calyx);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0013, 0.0032, 12), stemMat);
  stem.position.y = RY + 0.0018;
  stem.rotation.z = 0.12;
  g.add(stem);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.00095, 10, 6), stemMat);
  tip.position.set(-0.0002, RY + 0.0034, 0);
  tip.scale.y = 0.5;
  g.add(tip);
  g.traverse((o) => ((o as THREE.Mesh).isMesh ? ((o.castShadow = true), (o.receiveShadow = true)) : null));
  return g;
}

/** Peeled fruit: slightly smaller ellipsoid with grooves between the segments. */
export function fleshGeometry(segments: number) {
  const rx = RX - PEEL_T - 0.0001, ry = RY - PEEL_T - 0.0001;
  const g = new THREE.SphereGeometry(1, 96, 64);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // SphereGeometry: u runs around +Y from -X; v from the top
    const u = uv.getX(i);
    const phi = u * Math.PI * 2;
    const f = (phi / (Math.PI * 2)) * segments;
    const dist = Math.abs(f - Math.round(f)); // 0 at a seam
    const polar = Math.sqrt(Math.max(0, 1 - v.y * v.y));
    const groove = 1 - 0.035 * Math.exp(-(dist * dist) / 0.006) * polar - 0.006 * Math.cos(dist * Math.PI * 2) * polar;
    p.setXYZ(i, v.x * rx * groove, v.y * ry * (1 - 0.01 * polar), v.z * rx * groove);
  }
  g.computeVertexNormals();
  return g;
}

/* ───────────────────────────── petals ───────────────────────────── */

export interface FollowResult {
  kappa: number;
  gamma: number;
  shear: number;
  tension: number;
  /** stretch beyond the straight length (m) */
  stretch: number;
}

const _v = new THREE.Vector3();

export class Petal {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  readonly index: number;
  /** rest centre meridian */
  readonly cx = new Float64Array(ROWS + 1);
  readonly cy = new Float64Array(ROWS + 1);
  readonly tau = new Float64Array(ROWS + 1);
  readonly S = new Float64Array(ROWS + 1);
  readonly theta = new Float64Array(ROWS + 1);
  readonly length: number;
  /** deformed centreline (rows) — valid after shape() */
  readonly dx = new Float64Array(ROWS + 1);
  readonly dy = new Float64Array(ROWS + 1);
  readonly dtau = new Float64Array(ROWS + 1);
  readonly dz = new Float64Array(ROWS + 1);
  private vRow: Uint16Array;
  private aT: Float32Array;
  private aN: Float32Array;
  private aZ: Float32Array;
  private nT: Float32Array;
  private nN: Float32Array;
  private nZ: Float32Array;
  // state
  front = 1;
  gamma = 0;
  kappa = 1;
  shear = 0;
  private applied = '';

  constructor(index: number, materials: THREE.Material[]) {
    this.index = index;
    this.group.rotation.y = index * DPHI;
    const patch = buildPatch({ th0: THETA_HINGE, th1: THETA_TOP, rows: ROWS, d0: -DPHI / 2, d1: DPHI / 2, cols: COLS, rimStart: true, rimEnd: true, rimSides: true, phi0: -index * DPHI });
    const geo = patch.geo;
    this.vRow = patch.row;
    // centre meridian
    let arc = 0;
    for (let i = 0; i <= ROWS; i++) {
      const t = THETA_HINGE + ((THETA_TOP - THETA_HINGE) * i) / ROWS;
      this.theta[i] = t;
      this.cx[i] = RX * Math.sin(t);
      this.cy[i] = RY * Math.cos(t);
      const tx = -RX * Math.cos(t), ty = RY * Math.sin(t);
      this.tau[i] = Math.atan2(ty, tx);
      if (i) arc += Math.hypot(this.cx[i] - this.cx[i - 1], this.cy[i] - this.cy[i - 1]);
      this.S[i] = arc;
    }
    this.length = arc;
    for (let i = 0; i <= ROWS; i++) this.S[i] /= arc;
    // express every vertex in its row's (T, N, Z) frame
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const nrm = geo.attributes.normal as THREE.BufferAttribute;
    const n = pos.count;
    this.aT = new Float32Array(n);
    this.aN = new Float32Array(n);
    this.aZ = new Float32Array(n);
    this.nT = new Float32Array(n);
    this.nN = new Float32Array(n);
    this.nZ = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const i = this.vRow[k];
      const Tx = Math.cos(this.tau[i]), Ty = Math.sin(this.tau[i]);
      const Nx = Ty, Ny = -Tx;
      const px = pos.getX(k) - this.cx[i], py = pos.getY(k) - this.cy[i];
      this.aT[k] = px * Tx + py * Ty;
      this.aN[k] = px * Nx + py * Ny;
      this.aZ[k] = pos.getZ(k);
      const nx = nrm.getX(k), ny = nrm.getY(k);
      this.nT[k] = nx * Tx + ny * Ty;
      this.nN[k] = nx * Nx + ny * Ny;
      this.nZ[k] = nrm.getZ(k);
    }
    (pos as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    (nrm as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    geo.computeBoundingSphere();
    if (geo.boundingSphere) geo.boundingSphere.radius = 0.12;
    this.mesh = new THREE.Mesh(geo, materials);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.group.add(this.mesh);
    this.shape(1, 0, 1, 0);
  }

  /** arc position → rest θ (for the peel width at the front) */
  thetaAt(s: number) {
    const f = clamp(s, 0, 1);
    for (let i = 0; i < ROWS; i++) {
      if (f <= this.S[i + 1]) {
        const k = (f - this.S[i]) / (this.S[i + 1] - this.S[i] || 1);
        return this.theta[i] + (this.theta[i + 1] - this.theta[i]) * k;
      }
    }
    return this.theta[ROWS];
  }

  /** peel width at the separation front (m) */
  widthAt(s: number) {
    return RX * Math.sin(this.thetaAt(s)) * DPHI;
  }

  /** rest centre-meridian point at arc position s (petal frame, z = 0) */
  restPoint(s: number, out = new THREE.Vector3()) {
    const f = clamp(s, 0, 1);
    for (let i = 0; i < ROWS; i++) {
      if (f <= this.S[i + 1]) {
        const k = (f - this.S[i]) / (this.S[i + 1] - this.S[i] || 1);
        return out.set(this.cx[i] + (this.cx[i + 1] - this.cx[i]) * k, this.cy[i] + (this.cy[i + 1] - this.cy[i]) * k, 0);
      }
    }
    return out.set(this.cx[ROWS], this.cy[ROWS], 0);
  }

  /**
   * Compute the deformed centreline for a state into dx/dy/dtau/dz.
   * Returns the row index k of the last attached row.
   */
  shape(front: number, gamma: number, kappa: number, shear: number) {
    const sf = clamp(front, 0, 1);
    let k = ROWS;
    for (let i = 0; i < ROWS; i++) if (sf < this.S[i + 1]) { k = i; break; }
    for (let i = 0; i <= k; i++) {
      this.dx[i] = this.cx[i];
      this.dy[i] = this.cy[i];
      this.dtau[i] = this.tau[i];
      this.dz[i] = 0;
    }
    if (k >= ROWS) return k;
    const f = (sf - this.S[k]) / (this.S[k + 1] - this.S[k] || 1);
    const Fx = this.cx[k] + (this.cx[k + 1] - this.cx[k]) * f;
    const Fy = this.cy[k] + (this.cy[k + 1] - this.cy[k]) * f;
    const tauF = this.tau[k] + (this.tau[k + 1] - this.tau[k]) * f;
    const map = (a: number) => tauF - gamma + (a - tauF) * kappa;
    let px = Fx, py = Fy;
    const span = Math.max(1e-4, GRAB_S - sf);
    for (let i = k + 1; i <= ROWS; i++) {
      const ax = this.cx[i] - (i === k + 1 ? Fx : this.cx[i - 1]);
      const ay = this.cy[i] - (i === k + 1 ? Fy : this.cy[i - 1]);
      const len = Math.hypot(ax, ay);
      const a = map(Math.atan2(ay, ax));
      px += Math.cos(a) * len;
      py += Math.sin(a) * len;
      this.dx[i] = px;
      this.dy[i] = py;
      this.dtau[i] = map(this.tau[i]);
      this.dz[i] = shear * Math.min((this.S[i] - sf) / span, 1.15);
    }
    return k;
  }

  /** front point (petal frame) for the current shape */
  frontPoint(front: number, out = new THREE.Vector3()) {
    return this.restPoint(front, out);
  }

  /** grab point (mid-thickness on the centre meridian at GRAB_S) for the last shape() */
  grabPoint(front: number, out = new THREE.Vector3()) {
    const s = Math.max(GRAB_S, front);
    let i = 0;
    while (i < ROWS - 1 && this.S[i + 1] < s) i++;
    const k = (s - this.S[i]) / (this.S[i + 1] - this.S[i] || 1);
    const x = this.dx[i] + (this.dx[i + 1] - this.dx[i]) * k;
    const y = this.dy[i] + (this.dy[i + 1] - this.dy[i]) * k;
    const z = this.dz[i] + (this.dz[i + 1] - this.dz[i]) * k;
    const t = this.dtau[i] + (this.dtau[i + 1] - this.dtau[i]) * k;
    // half the thickness inward along N = (sin τ, −cos τ)
    const h = -PEEL_T * 0.5;
    return out.set(x + Math.sin(t) * h, y - Math.cos(t) * h, z);
  }

  /** tip (outer edge, centre) for the last shape() */
  tipPoint(out = new THREE.Vector3()) {
    return out.set(this.dx[ROWS], this.dy[ROWS], this.dz[ROWS]);
  }

  /** chord from the front to the grab point for a given curvature (Γ = 0) */
  private chord(front: number, kappa: number) {
    this.shape(front, 0, kappa, 0);
    const F = this.restPoint(front, _v);
    const fx = F.x, fy = F.y;
    const g = this.grabPoint(front, _v);
    return { x: g.x - fx, y: g.y - fy };
  }

  /**
   * Make the grab point follow a target (petal frame). Solves curvature (straightening under
   * tension, buckling when pushed back), fold angle and lateral shear; reports the tension a
   * peel with natural curvature `kappaRest` would carry. Does not move the front.
   */
  follow(front: number, target: THREE.Vector3, kappaRest: number, tStraight: number, kStretch: number): FollowResult {
    const F = this.restPoint(front, new THREE.Vector3());
    const gx = target.x - F.x, gy = target.y - F.y, gz = target.z;
    const D2 = Math.hypot(gx, gy);
    const KMAX = 1.5;
    const len = (k: number) => {
      const c = this.chord(front, k);
      return Math.hypot(c.x, c.y);
    };
    const Lnat = len(kappaRest);
    const Lstr = len(0);
    const Lmin = len(KMAX);
    let kappa: number;
    if (D2 >= Lstr) kappa = 0;
    else if (D2 <= Lmin) kappa = KMAX;
    else {
      let lo = 0, hi = KMAX;
      for (let it = 0; it < 14; it++) {
        const mid = (lo + hi) / 2;
        if (len(mid) > D2) lo = mid;
        else hi = mid;
      }
      kappa = (lo + hi) / 2;
    }
    const c = this.chord(front, kappa);
    let gamma = Math.atan2(c.y, c.x) - Math.atan2(gy, gx);
    while (gamma > Math.PI) gamma -= Math.PI * 2;
    while (gamma < -Math.PI) gamma += Math.PI * 2;
    gamma = clamp(gamma, 0, 2.75);
    const shear = clamp(gz, -0.6 * Math.max(D2, 0.005), 0.6 * Math.max(D2, 0.005));
    const D3 = Math.hypot(D2, gz);
    let tension = 0;
    let stretch = 0;
    if (D3 > Lnat) {
      if (D3 <= Lstr) tension = (tStraight * (D3 - Lnat)) / Math.max(1e-4, Lstr - Lnat);
      else {
        stretch = D3 - Lstr;
        tension = tStraight + kStretch * stretch;
      }
    }
    return { kappa, gamma, shear, tension, stretch };
  }

  /** Re-skin the mesh for the current state (cheap no-op if unchanged). */
  apply() {
    const key = `${this.front.toFixed(4)}|${this.gamma.toFixed(4)}|${this.kappa.toFixed(4)}|${this.shear.toFixed(5)}`;
    if (key === this.applied) return;
    this.applied = key;
    this.shape(this.front, this.gamma, this.kappa, this.shear);
    const geo = this.mesh.geometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const nrm = geo.attributes.normal as THREE.BufferAttribute;
    const P = pos.array as Float32Array;
    const Nn = nrm.array as Float32Array;
    for (let v = 0; v < pos.count; v++) {
      const i = this.vRow[v];
      const Tx = Math.cos(this.dtau[i]), Ty = Math.sin(this.dtau[i]);
      const Nx = Ty, Ny = -Tx;
      const aT = this.aT[v], aN = this.aN[v];
      P[v * 3] = this.dx[i] + aT * Tx + aN * Nx;
      P[v * 3 + 1] = this.dy[i] + aT * Ty + aN * Ny;
      P[v * 3 + 2] = this.aZ[v] + this.dz[i];
      const nT = this.nT[v], nN = this.nN[v];
      Nn[v * 3] = nT * Tx + nN * Nx;
      Nn[v * 3 + 1] = nT * Ty + nN * Ny;
      Nn[v * 3 + 2] = this.nZ[v];
    }
    pos.needsUpdate = true;
    nrm.needsUpdate = true;
  }

  /** world-space vertices of the current shape (for a torn-off piece's collider) */
  hullPoints(matrix: THREE.Matrix4, stride = 3) {
    const pos = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const out: THREE.Vector3[] = [];
    for (let v = 0; v < pos.count; v += stride) out.push(new THREE.Vector3().fromBufferAttribute(pos, v).applyMatrix4(matrix));
    return out;
  }

  reset() {
    this.front = 1;
    this.gamma = 0;
    this.kappa = 1;
    this.shear = 0;
    this.applied = '';
    this.apply();
  }
}

/** deterministic per-petal jitter (so the flower is not perfectly regular) */
export function petalJitter(i: number) {
  const r = rng(i * 97 + 13);
  return { gamma: (r() - 0.5) * 0.16, kappa: (r() - 0.5) * 0.08, delay: r() * 0.18 };
}
