import * as THREE from 'three';
import { rng } from '../../core/math';

/* ───────────────────────────── chopsticks ───────────────────────────── */

/** 22.5 cm graphite-lacquered chopstick: squarish 6.8 mm butt tapering to a 2.7 mm round tip. */
export const STICK = { L: 0.225, rBack: 0.0034, rTip: 0.00135, tipFinish: 0.032, band: [0.046, 0.0495] as [number, number] };

/** radius at normalised position s (0 = butt, 1 = tip) */
export function stickRadius(s: number) {
  const t = s < 0 ? 0 : s > 1 ? 1 : s;
  return STICK.rBack + (STICK.rTip - STICK.rBack) * t;
}

/**
 * Stick along +Y from the butt (y = 0) to the tip (y = L). Cross-section morphs from a rounded
 * square at the butt to a circle; material groups: 0 lacquer, 1 matte tip, 2 accent band.
 */
export function stickGeometry(): THREE.BufferGeometry {
  const { L, rBack, rTip } = STICK;
  const R = 22;
  const rings: { y: number; r: number; p: number; m: number }[] = [];
  const pAt = (y: number) => 2 + 5 * (1 - smooth(0.2, 0.62, y / L));
  rings.push({ y: 0, r: 0, p: 7, m: 0 });
  rings.push({ y: 0, r: rBack * 0.78, p: 7, m: 0 });
  rings.push({ y: 0.00045, r: rBack * 0.97, p: 7, m: 0 });
  rings.push({ y: 0.0011, r: rBack, p: 7, m: 0 });
  const [b0, b1] = STICK.band;
  const yEnd = L - rTip;
  const marks = [b0 - 0.0002, b0, b1, b1 + 0.0002, L - STICK.tipFinish];
  const ys: number[] = [];
  const N = 70;
  for (let i = 1; i <= N; i++) ys.push(0.0011 + ((yEnd - 0.0011) * i) / N);
  ys.push(...marks);
  ys.sort((a, b) => a - b);
  for (const y of ys) {
    const s = y / L;
    let r = rBack + (rTip - rBack) * s;
    const inBand = y >= b0 && y <= b1;
    if (inBand) r += 0.00006;
    rings.push({ y, r, p: pAt(y), m: inBand ? 2 : y > L - STICK.tipFinish ? 1 : 0 });
  }
  for (let i = 1; i <= 8; i++) {
    const a = (i / 8) * (Math.PI / 2);
    rings.push({ y: yEnd + Math.sin(a) * rTip, r: Math.cos(a) * rTip, p: 2, m: 1 });
  }
  const pos: number[] = [];
  for (const ring of rings) {
    for (let j = 0; j < R; j++) {
      const th = (j / R) * Math.PI * 2;
      const c = Math.cos(th), s = Math.sin(th);
      const e = 2 / ring.p;
      pos.push(Math.sign(c) * Math.pow(Math.abs(c), e) * ring.r, ring.y, Math.sign(s) * Math.pow(Math.abs(s), e) * ring.r);
    }
  }
  const idx: number[] = [];
  const g = new THREE.BufferGeometry();
  let start = 0;
  let cur = rings[1].m;
  for (let i = 0; i < rings.length - 1; i++) {
    const m = rings[i + 1].m;
    if (m !== cur) {
      g.addGroup(start, idx.length - start, cur);
      start = idx.length;
      cur = m;
    }
    for (let j = 0; j < R; j++) {
      const a = i * R + j, b = i * R + ((j + 1) % R), c = (i + 1) * R + j, d = (i + 1) * R + ((j + 1) % R);
      idx.push(a, c, b, b, c, d);
    }
  }
  g.addGroup(start, idx.length - start, cur);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Thin strip of tape wrapped around a stick and a jaw plate (pincer adaptation). */
export function tapeGeometry(w: number, h: number, d: number) {
  return new THREE.BoxGeometry(w, h, d);
}

/* ───────────────────────────── peanuts ───────────────────────────── */

/** shelled kernel: 14 × 8.6 × 9.4 mm (length × thickness × width) */
export const PEANUT = { rx: 0.007, ry: 0.0043, rz: 0.0047, mass: 0.0007 };

let skinTex: THREE.CanvasTexture | null = null;
/** papery seed-coat texture in sphere UV space (v runs along the long axis) */
export function peanutSkin() {
  if (skinTex) return skinTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  const r = rng(91);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 256, 128);
  // mottled thin/thick patches of the seed coat
  for (let i = 0; i < 140; i++) {
    const x = r() * 256, y = r() * 128;
    const rad = 4 + r() * 14;
    const light = r() < 0.45;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, light ? 'rgba(255,236,205,0.35)' : 'rgba(120,62,34,0.16)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // fine veins running along the kernel
  g.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    let x = r() * 256;
    let y = r() * 128;
    g.strokeStyle = `rgba(110,56,30,${0.12 + r() * 0.16})`;
    g.lineWidth = 0.6 + r() * 0.9;
    g.beginPath();
    g.moveTo(x, y);
    const n = 4 + Math.floor(r() * 6);
    for (let k = 0; k < n; k++) {
      x += (r() - 0.5) * 6;
      y += 4 + r() * 6;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // seam between the two cotyledons (two opposite meridians)
  for (const u of [64, 192]) {
    g.strokeStyle = 'rgba(96,52,30,0.28)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(u, 6);
    for (let y = 6; y < 122; y += 8) g.lineTo(u + Math.sin(y * 0.2) * 1.2, y);
    g.stroke();
  }
  skinTex = new THREE.CanvasTexture(c);
  skinTex.colorSpace = THREE.SRGBColorSpace;
  skinTex.wrapS = THREE.RepeatWrapping;
  skinTex.anisotropy = 4;
  return skinTex;
}

/** Slightly asymmetric kernel: blunt base, a gently pointed germ end and a faint kidney curve. */
export function peanutGeometry(scale: number, seed: number) {
  const g = new THREE.SphereGeometry(1, 32, 22);
  g.rotateZ(-Math.PI / 2); // poles on ±X so the UV v axis runs along the kernel
  const p = g.attributes.position as THREE.BufferAttribute;
  const r = rng(seed);
  const bend = 0.1 + r() * 0.08;
  const point = 0.08 + r() * 0.06;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const tip = x > 0 ? 1 + point * x * x : 1 - 0.03 * x * x;
    const X = x * PEANUT.rx * (x > 0 ? 1 + 0.03 * x : 1);
    const Y = y * PEANUT.ry * tip + bend * PEANUT.ry * (1 - x * x) * 0.35;
    const Z = z * PEANUT.rz * tip;
    p.setXYZ(i, X * scale, Y * scale, Z * scale);
  }
  g.computeVertexNormals();
  return g;
}

/* ───────────────────────────── lathe solids (plate, bowl) ───────────────────────────── */

/**
 * Exact signed distance to an axisymmetric solid given by its closed (r, y) profile.
 * Used to keep the chopsticks (and a held peanut) out of the plate and bowl.
 */
export class LatheSdf {
  readonly center = new THREE.Vector3();
  bound: number;
  private r: Float64Array;
  private y: Float64Array;
  /** top envelope (r ascending) — what a stick coming from above can rest on */
  private top: [number, number][];
  readonly rTop: number;
  constructor(profile: [number, number][], center: THREE.Vector3) {
    this.center.copy(center);
    this.r = new Float64Array(profile.map((p) => p[0]));
    this.y = new Float64Array(profile.map((p) => p[1]));
    let b = 0;
    for (const [pr, py] of profile) b = Math.max(b, Math.hypot(pr, py));
    this.bound = b;
    let apex = 0;
    profile.forEach((p, i) => {
      if (p[1] > profile[apex][1]) apex = i;
    });
    this.top = profile.slice(apex).reverse();
    this.rTop = profile[apex][0];
  }
  private envelope(rr: number): [number, number] {
    const t = this.top;
    for (let i = 0; i < t.length - 1; i++) {
      const [r0, y0] = t[i], [r1, y1] = t[i + 1];
      if (rr >= r0 && rr <= r1) {
        const k = r1 - r0 > 1e-9 ? (rr - r0) / (r1 - r0) : 0;
        return [y0 + (y1 - y0) * k, r1 - r0 > 1e-9 ? (y1 - y0) / (r1 - r0) : 0];
      }
    }
    return [t[t.length - 1][1], 0];
  }
  /**
   * Penetration of a sphere (centre p, radius rad) coming from above: inside the rim it is measured
   * against the top surface (so a stick can never be pushed out through the underside), outside
   * against the exact solid. Returns depth (> 0 = penetrating) and the push direction.
   */
  fromAbove(p: THREE.Vector3, rad: number, nOut: THREE.Vector3): number {
    const dx = p.x - this.center.x, dz = p.z - this.center.z;
    const rr = Math.hypot(dx, dz);
    if (rr > this.bound + rad) return -Infinity;
    if (rr < this.rTop) {
      const [ys, slope] = this.envelope(rr);
      const ux = rr > 1e-6 ? dx / rr : 0, uz = rr > 1e-6 ? dz / rr : 0;
      nOut.set(-slope * ux, 1, -slope * uz).normalize();
      return (ys - (p.y - this.center.y)) * nOut.y + rad;
    }
    const d = this.distance(p);
    this.normal(p, nOut);
    return rad - d;
  }
  private d2(rr: number, yy: number) {
    const R = this.r, Y = this.y;
    const n = R.length;
    let d = Infinity;
    let inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ex = R[j] - R[i], ey = Y[j] - Y[i];
      const wx = rr - R[i], wy = yy - Y[i];
      const ee = ex * ex + ey * ey;
      let t = ee > 0 ? (wx * ex + wy * ey) / ee : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const bx = wx - ex * t, by = wy - ey * t;
      const dd = bx * bx + by * by;
      if (dd < d) d = dd;
      if ((Y[i] > yy) !== (Y[j] > yy) && rr < ((R[j] - R[i]) * (yy - Y[i])) / (Y[j] - Y[i]) + R[i]) inside = !inside;
    }
    const s = Math.sqrt(d);
    return inside ? -s : s;
  }
  distance(p: THREE.Vector3) {
    const dx = p.x - this.center.x, dz = p.z - this.center.z;
    return this.d2(Math.hypot(dx, dz), p.y - this.center.y);
  }
  normal(p: THREE.Vector3, out: THREE.Vector3) {
    const dx = p.x - this.center.x, dz = p.z - this.center.z;
    const rr = Math.hypot(dx, dz), yy = p.y - this.center.y;
    const e = 0.0002;
    const gr = this.d2(rr + e, yy) - this.d2(Math.max(0, rr - e), yy);
    const gy = this.d2(rr, yy + e) - this.d2(rr, yy - e);
    const ux = rr > 1e-6 ? dx / rr : 0, uz = rr > 1e-6 ? dz / rr : 0;
    out.set(gr * ux, gy, gr * uz);
    if (out.lengthSq() < 1e-14) out.set(0, 1, 0);
    return out.normalize();
  }
}

/**
 * Collision mesh for a lathe profile: shared seam vertices and a single vertex on the axis, so
 * there are no zero-area triangles (they make small bodies sink through the surface).
 */
export function latheCollider(profile: [number, number][], segments = 64) {
  const verts: number[] = [];
  const ringIndex: number[] = [];
  for (const [r, y] of profile) {
    ringIndex.push(verts.length / 3);
    if (r < 1e-6) verts.push(0, y, 0);
    else for (let j = 0; j < segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      verts.push(Math.sin(a) * r, y, Math.cos(a) * r);
    }
  }
  const idx: number[] = [];
  const at = (i: number, j: number) => (profile[i][0] < 1e-6 ? ringIndex[i] : ringIndex[i] + (j % segments));
  for (let i = 0; i < profile.length - 1; i++) {
    for (let j = 0; j < segments; j++) {
      const a = at(i, j), b = at(i, j + 1), c = at(i + 1, j), d = at(i + 1, j + 1);
      // outward-facing winding for a profile that runs out along the bottom and back in on top
      if (a !== b) idx.push(a, b, c);
      if (c !== d) idx.push(b, d, c);
    }
  }
  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx) };
}

function smooth(a: number, b: number, v: number) {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function arc(cx: number, cy: number, rad: number, a0: number, a1: number, n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
  }
  return out;
}

/** Shallow 136 mm side plate with a foot ring; peanuts rest on the well at y = PLATE_WELL. */
export const PLATE_WELL = 0.0075;
export const PLATE_R = 0.068;
export function plateProfile(): [number, number][] {
  const pts: [number, number][] = [
    [0, 0.0042],
    [0.0355, 0.0042],
    [0.0372, 0.0032],
    [0.0382, 0.0012],
    [0.0395, 0.0002],
    [0.0408, 0],
    [0.0432, 0],
    [0.0446, 0.0004],
    [0.0455, 0.0016],
    [0.0462, 0.0036],
    [0.051, 0.0055],
    [0.0565, 0.0079],
    [0.0612, 0.0109],
    [0.0648, 0.0141],
  ];
  // rolled rim
  pts.push(...arc(0.0664, 0.0168, 0.0019, -2.1, 1.75, 9).slice(1));
  pts.push([0.0638, 0.0172], [0.0606, 0.0149], [0.0566, 0.0122], [0.0523, 0.0101], [0.0482, 0.0087], [0.0446, 0.0079], [0.041, 0.0076], [0.03, PLATE_WELL], [0, PLATE_WELL]);
  return pts;
}

/** Small spherical bowl (Ø 118 mm, 43 mm tall) on a foot ring. */
export const BOWL = { foot: 0.005, Ro: 0.066, Ri: 0.0625, rimY: 0.043 };
export const BOWL_YC = BOWL.foot + BOWL.Ro;
export function bowlProfile(): { outer: [number, number][]; inner: [number, number][]; all: [number, number][] } {
  const { Ro, Ri, rimY } = BOWL;
  const yc = BOWL_YC;
  const yOut = (r: number) => yc - Math.sqrt(Ro * Ro - r * r);
  const yIn = (r: number) => yc - Math.sqrt(Ri * Ri - r * r);
  const rRimO = Math.sqrt(Ro * Ro - (rimY - yc) ** 2);
  const rRimI = Math.sqrt(Ri * Ri - (rimY - yc) ** 2);
  const outer: [number, number][] = [];
  for (let i = 0; i <= 6; i++) {
    const r = (0.0212 * i) / 6;
    outer.push([r, yOut(r)]);
  }
  outer.push([0.0216, 0.0014], [0.0222, 0.0003], [0.0232, 0], [0.0262, 0], [0.0272, 0.0005], [0.0278, 0.002]);
  const a0 = Math.asin(0.0286 / Ro), a1 = Math.asin(rRimO / Ro);
  for (let i = 0; i <= 18; i++) {
    const a = a0 + ((a1 - a0) * i) / 18;
    outer.push([Math.sin(a) * Ro, yc - Math.cos(a) * Ro]);
  }
  // rounded lip joining outer and inner surface
  const lipC: [number, number] = [(rRimO + rRimI) / 2, rimY];
  const lipR = (rRimO - rRimI) / 2;
  const lip = arc(lipC[0], lipC[1], lipR, -0.25, Math.PI + 0.25, 8).slice(1, -1);
  const inner: [number, number][] = [];
  const b0 = Math.asin(rRimI / Ri);
  for (let i = 0; i <= 22; i++) {
    const a = b0 * (1 - i / 22);
    inner.push([Math.sin(a) * Ri, yIn(Math.sin(a) * Ri)]);
  }
  return { outer, inner, all: [...outer, ...lip, ...inner] };
}
