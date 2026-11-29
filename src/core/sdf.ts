import * as THREE from 'three';

/**
 * Small signed-distance-field library used by the contact solver.
 * Every shape is defined in the local frame of the body that owns it (metres).
 * Distances are exact for sphere/capsule/box/cylinder, approximate for egg/ellipsoid.
 */
export type Shape =
  | { kind: 'sphere'; r: number }
  | { kind: 'egg'; r: number; top: number; bottom: number }
  | { kind: 'ellipsoid'; rx: number; ry: number; rz: number }
  | { kind: 'capsule'; a: THREE.Vector3; b: THREE.Vector3; r: number }
  | { kind: 'box'; hx: number; hy: number; hz: number; round?: number }
  | { kind: 'cylinder'; h: number; r: number; round?: number }
  | { kind: 'bowl'; R: number; t: number; rimY: number }
  | { kind: 'halfspace' }
  | { kind: 'torus'; R: number; r: number }
  | { kind: 'union'; parts: { shape: Shape; matrix: THREE.Matrix4; inv?: THREE.Matrix4 }[] };

const _p = new THREE.Vector3();
const _a = new THREE.Vector3();

function sdCapsule(px: number, py: number, pz: number, a: THREE.Vector3, b: THREE.Vector3, r: number) {
  const bax = b.x - a.x, bay = b.y - a.y, baz = b.z - a.z;
  const pax = px - a.x, pay = py - a.y, paz = pz - a.z;
  const dd = bax * bax + bay * bay + baz * baz;
  let h = dd > 0 ? (pax * bax + pay * bay + paz * baz) / dd : 0;
  h = h < 0 ? 0 : h > 1 ? 1 : h;
  const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
}

function sdBox(px: number, py: number, pz: number, hx: number, hy: number, hz: number, rr: number) {
  const qx = Math.abs(px) - hx + rr, qy = Math.abs(py) - hy + rr, qz = Math.abs(pz) - hz + rr;
  const mx = Math.max(qx, 0), my = Math.max(qy, 0), mz = Math.max(qz, 0);
  return Math.sqrt(mx * mx + my * my + mz * mz) + Math.min(Math.max(qx, Math.max(qy, qz)), 0) - rr;
}

function sdEllipsoid(px: number, py: number, pz: number, rx: number, ry: number, rz: number) {
  const k0 = Math.sqrt((px / rx) ** 2 + (py / ry) ** 2 + (pz / rz) ** 2);
  const k1 = Math.sqrt((px / (rx * rx)) ** 2 + (py / (ry * ry)) ** 2 + (pz / (rz * rz)) ** 2);
  if (k1 < 1e-9) return -Math.min(rx, ry, rz);
  return (k0 * (k0 - 1)) / k1;
}

export function sdLocal(s: Shape, x: number, y: number, z: number): number {
  switch (s.kind) {
    case 'sphere':
      return Math.sqrt(x * x + y * y + z * z) - s.r;
    case 'egg': {
      const ry = y > 0 ? s.top : s.bottom;
      return sdEllipsoid(x, y, z, s.r, ry, s.r);
    }
    case 'ellipsoid':
      return sdEllipsoid(x, y, z, s.rx, s.ry, s.rz);
    case 'capsule':
      return sdCapsule(x, y, z, s.a, s.b, s.r);
    case 'box':
      return sdBox(x, y, z, s.hx, s.hy, s.hz, s.round ?? 0);
    case 'cylinder': {
      const rr = s.round ?? 0;
      const dx = Math.sqrt(x * x + z * z) - s.r + rr;
      const dy = Math.abs(y) - s.h + rr;
      return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - rr;
    }
    case 'bowl': {
      // spherical shell of radius R centred at (0,R,0) (bottom touches y=0), cut at rimY
      const cy = s.R;
      const d = Math.abs(Math.sqrt(x * x + (y - cy) ** 2 + z * z) - s.R) - s.t;
      const cut = y - s.rimY;
      return Math.max(d, cut);
    }
    case 'halfspace':
      return y;
    case 'torus':
      return Math.hypot(Math.hypot(x, z) - s.R, y) - s.r;
    case 'union': {
      let d = Infinity;
      for (const part of s.parts) {
        if (!part.inv) part.inv = part.matrix.clone().invert();
        _p.set(x, y, z).applyMatrix4(part.inv);
        const dd = sdLocal(part.shape, _p.x, _p.y, _p.z);
        if (dd < d) d = dd;
      }
      return d;
    }
  }
}

/** Conservative bounding radius of a shape around its local origin. */
export function shapeBound(s: Shape): number {
  switch (s.kind) {
    case 'sphere':
      return s.r;
    case 'egg':
      return Math.max(s.r, s.top, s.bottom);
    case 'ellipsoid':
      return Math.max(s.rx, s.ry, s.rz);
    case 'capsule':
      return Math.max(s.a.length(), s.b.length()) + s.r;
    case 'box':
      return Math.hypot(s.hx, s.hy, s.hz);
    case 'cylinder':
      return Math.hypot(s.h, s.r);
    case 'bowl':
      return s.R * 2;
    case 'halfspace':
      return Infinity;
    case 'torus':
      return s.R + s.r;
    case 'union': {
      let b = 0;
      for (const p of s.parts) {
        _a.setFromMatrixPosition(p.matrix);
        b = Math.max(b, _a.length() + shapeBound(p.shape));
      }
      return b;
    }
  }
}

/**
 * A shape placed in the world. `matrix` is the world transform (rigid, no scale).
 */
export class SdfBody {
  readonly matrix = new THREE.Matrix4();
  readonly inverse = new THREE.Matrix4();
  readonly center = new THREE.Vector3();
  bound: number;
  constructor(public shape: Shape) {
    this.bound = shapeBound(shape);
  }
  setTransform(position: THREE.Vector3 | { x: number; y: number; z: number }, quaternion: THREE.Quaternion | { x: number; y: number; z: number; w: number }) {
    _pos.set(position.x, position.y, position.z);
    _quat.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    this.matrix.compose(_pos, _quat, _one);
    this.inverse.copy(this.matrix).invert();
    this.center.copy(_pos);
  }
  setMatrix(m: THREE.Matrix4) {
    this.matrix.copy(m);
    this.inverse.copy(m).invert();
    this.center.setFromMatrixPosition(m);
  }
  distance(p: THREE.Vector3): number {
    _p.copy(p).applyMatrix4(this.inverse);
    return sdLocal(this.shape, _p.x, _p.y, _p.z);
  }
  /** World-space outward normal at point p (central differences). */
  normal(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    const e = 0.0005;
    _p.copy(p).applyMatrix4(this.inverse);
    const s = this.shape;
    const x = _p.x, y = _p.y, z = _p.z;
    const nx = sdLocal(s, x + e, y, z) - sdLocal(s, x - e, y, z);
    const ny = sdLocal(s, x, y + e, z) - sdLocal(s, x, y - e, z);
    const nz = sdLocal(s, x, y, z + e) - sdLocal(s, x, y, z - e);
    out.set(nx, ny, nz);
    if (out.lengthSq() < 1e-14) out.set(0, 1, 0);
    out.normalize();
    // rotate to world (matrix is rigid)
    return out.transformDirection(this.matrix);
  }
}
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);

export function unionPart(shape: Shape, position: THREE.Vector3, quaternion = new THREE.Quaternion()) {
  return { shape, matrix: new THREE.Matrix4().compose(position, quaternion, new THREE.Vector3(1, 1, 1)) };
}
