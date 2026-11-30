import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { clamp01, lerp, rng } from '../../core/math';
import { unionPart, type Shape } from '../../core/sdf';

/*
 * A 14-fret OM-style flat-top lying on its back. World frame: strings run along Z, the neck points
 * away from the camera (−Z), low E is on the player's left (−X). The sound hole sits at the origin.
 * Dimensions are real: 645 mm scale, 492 mm body, 381 / 286 mm bouts, 43 mm nut, light 12–53 gauge.
 */

export const TOP_Y = 0.095; // spruce top surface (body ≈ 9.5 cm deep)
export const SCALE = 0.645;
export const Z_SADDLE = 0.157; // treble end of the saddle; bass strings are compensated longer
export const Z_NUT = Z_SADDLE - SCALE;
export const BODY_LEN = 0.492;
export const Z_TAIL = 0.362;
export const Z_HEEL = Z_TAIL - BODY_LEN;
export const HOLE_Z = 0.008;
export const HOLE_R = 0.0505;
export const FB_THICK = 0.006;
export const FB_TOP = TOP_Y + FB_THICK;
export const FRET_R = 0.0011;
export const fretFromNut = (n: number) => SCALE * (1 - Math.pow(2, -n / 12));
export const fretZ = (n: number) => Z_NUT + fretFromNut(n);
export const FB_END = fretZ(20) + 0.0055;
const NUT_W = 0.043;
const FB_END_W = 0.0572;
export const fbWidth = (z: number) => NUT_W + (FB_END_W - NUT_W) * clamp01((z - Z_NUT) / (FB_END - Z_NUT));

/* ── strings ── */
export const OPEN_HZ = [82.41, 110.0, 146.83, 196.0, 246.94, 329.63];
const GAUGE_IN = [0.053, 0.042, 0.032, 0.024, 0.016, 0.012];
export const STRING_R = GAUGE_IN.map((g) => (g * 0.0254) / 2);
const WOUND = [true, true, true, true, false, false];
const SADDLE_SPAN = 0.0535;
const NUT_SPAN = 0.0355;
const SADDLE_BOTTOM = TOP_Y + 0.0112; // underside of the strings on the saddle
const NUT_BOTTOM = TOP_Y + 0.0076;
export const saddleX = (i: number) => ((i - 2.5) * SADDLE_SPAN) / 5;
export const nutX = (i: number) => ((i - 2.5) * NUT_SPAN) / 5;
export const saddleZ = (i: number) => Z_SADDLE + (0.0028 * (5 - i)) / 5;
const BRIDGE_Z0 = 0.145;
const BRIDGE_Z1 = 0.173;
const BRIDGE_TOP = TOP_Y + 0.0085;
const PIN_Z = 0.1675;

/* ── chords ── */
export interface Chord {
  name: string;
  /** per string (low E → high e): fret, 0 = open, −1 = not played */
  frets: number[];
}
export const CHORDS: Record<string, Chord> = {
  G: { name: 'G', frets: [3, 2, 0, 0, 0, 3] },
  Em: { name: 'Em', frets: [0, 2, 2, 0, 0, 0] },
  C: { name: 'C', frets: [-1, 3, 2, 0, 1, 0] },
  D: { name: 'D', frets: [-1, -1, 0, 2, 3, 2] },
};
export const chordHz = (c: Chord, i: number) => (c.frets[i] < 0 ? 0 : OPEN_HZ[i] * Math.pow(2, c.frets[i] / 12));

/* ─────────────────────────── materials & textures ─────────────────────────── */

function canvasTex(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Book-matched quartersawn spruce: fine straight grain mirrored about the centre seam. */
function spruceTex() {
  return canvasTex(1024, 1024, (g) => {
    g.fillStyle = '#E9D3A6';
    g.fillRect(0, 0, 1024, 1024);
    const r = rng(23);
    // soft low-frequency colour drift, mirrored
    for (let i = 0; i < 26; i++) {
      const x = r() * 512;
      const w = 20 + r() * 80;
      const a = 0.025 + r() * 0.04;
      const col = r() > 0.5 ? `rgba(196,150,92,${a})` : `rgba(255,244,222,${a})`;
      g.fillStyle = col;
      g.fillRect(512 + x, 0, w, 1024);
      g.fillRect(512 - x - w, 0, w, 1024);
    }
    // grain lines (late wood), tighter near the centre seam
    let x = 0.5;
    while (x < 512) {
      const sp = 2.6 + r() * 3.2 + (x / 512) * 2.2;
      x += sp;
      const w = 0.5 + r() * 0.9;
      const a = 0.07 + r() * 0.12;
      g.fillStyle = `rgba(150,104,54,${a})`;
      const wob = r() * 6;
      for (const s of [-1, 1]) {
        g.beginPath();
        for (let y = 0; y <= 1024; y += 64) {
          const px = 512 + s * (x + Math.sin(y * 0.004 + wob) * 0.8);
          if (y === 0) g.moveTo(px, y);
          else g.lineTo(px, y);
        }
        for (let y = 1024; y >= 0; y -= 64) g.lineTo(512 + s * (x + w + Math.sin(y * 0.004 + wob) * 0.8), y);
        g.closePath();
        g.fill();
      }
    }
    // faint cross-silk (medullary rays)
    for (let i = 0; i < 220; i++) {
      g.fillStyle = `rgba(255,250,236,${0.04 + r() * 0.05})`;
      g.fillRect(r() * 1024, r() * 1024, 6 + r() * 26, 1);
    }
  });
}

/** Dark rosewood with long streaks (fretboard, bridge, sides). */
function rosewoodTex(seed: number, base: string, streak: string) {
  return canvasTex(256, 1024, (g) => {
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 1024);
    const r = rng(seed);
    for (let i = 0; i < 160; i++) {
      g.fillStyle = streak.replace('A', (0.05 + r() * 0.14).toFixed(3));
      const x = r() * 256;
      g.fillRect(x, 0, 0.6 + r() * 2.5, 1024);
    }
    for (let i = 0; i < 400; i++) {
      g.fillStyle = `rgba(0,0,0,${0.08 + r() * 0.12})`;
      g.fillRect(r() * 256, r() * 1024, 0.8, 3 + r() * 10);
    }
  });
}

/** Tortoiseshell celluloid: warm amber clouds in near-black, stretched along the grain. */
function tortoiseTex() {
  return canvasTex(512, 512, (g) => {
    g.fillStyle = '#2e170c';
    g.fillRect(0, 0, 512, 512);
    const r = rng(41);
    for (let i = 0; i < 90; i++) {
      const x = r() * 512;
      const y = r() * 512;
      const rad = 10 + r() * 46;
      const amber = r() > 0.35;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, amber ? `rgba(168,82,30,${0.4 + r() * 0.35})` : `rgba(8,4,2,${0.45 + r() * 0.4})`);
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.save();
      g.translate(x, y);
      g.scale(0.55, 1.6);
      g.translate(-x, -y);
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      g.restore();
    }
  });
}

export interface GuitarMats {
  top: THREE.MeshPhysicalMaterial;
  sides: THREE.MeshPhysicalMaterial;
  binding: THREE.MeshPhysicalMaterial;
  purfling: THREE.MeshStandardMaterial;
  neck: THREE.MeshPhysicalMaterial;
  board: THREE.MeshStandardMaterial;
  bridge: THREE.MeshStandardMaterial;
  bone: THREE.MeshStandardMaterial;
  nickel: THREE.MeshStandardMaterial;
  pearl: THREE.MeshPhysicalMaterial;
  ebony: THREE.MeshPhysicalMaterial;
  guard: THREE.MeshPhysicalMaterial;
  hole: THREE.MeshStandardMaterial;
  veneer: THREE.MeshPhysicalMaterial;
  bronze: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  rosette: THREE.MeshStandardMaterial[];
  dot: THREE.MeshBasicMaterial;
  ghost: THREE.MeshBasicMaterial;
  textures: THREE.Texture[];
}

function makeMats(aniso: number): GuitarMats {
  const spruce = spruceTex();
  spruce.anisotropy = aniso;
  spruce.repeat.set(1 / 0.4, 1 / 0.52);
  spruce.offset.set(0.5, 0.72);
  const rw = rosewoodTex(5, '#3a2418', 'rgba(20,10,6,A)');
  rw.anisotropy = aniso;
  rw.repeat.set(1 / 0.06, 1 / 0.7);
  const rwSide = rosewoodTex(9, '#4a2a1b', 'rgba(24,10,5,A)');
  rwSide.repeat.set(6, 1);
  const decal = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const tort = tortoiseTex();
  tort.repeat.set(1 / 0.12, 1 / 0.16);
  return {
    top: new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: spruce, roughness: 0.5, clearcoat: 0.85, clearcoatRoughness: 0.13 }),
    sides: new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: rwSide, roughness: 0.48, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
    binding: new THREE.MeshPhysicalMaterial({ color: '#EEE5D2', roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
    purfling: new THREE.MeshStandardMaterial({ color: '#1a1411', roughness: 0.5 }),
    neck: new THREE.MeshPhysicalMaterial({ color: '#70411f', roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.35 }),
    board: new THREE.MeshStandardMaterial({ color: '#ffffff', map: rw, roughness: 0.68 }),
    bridge: new THREE.MeshStandardMaterial({ color: '#ffffff', map: rw, roughness: 0.55 }),
    bone: new THREE.MeshStandardMaterial({ color: '#EFE8D7', roughness: 0.48 }),
    nickel: new THREE.MeshStandardMaterial({ color: '#D3D3CE', roughness: 0.24, metalness: 1 }),
    pearl: new THREE.MeshPhysicalMaterial({ color: '#EDE7DA', roughness: 0.25, sheen: 0.6, sheenColor: new THREE.Color('#dfe8ff'), ...decal }),
    ebony: new THREE.MeshPhysicalMaterial({ color: '#16110d', roughness: 0.3, clearcoat: 0.6 }),
    guard: new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: tort, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08, ...decal }),
    hole: new THREE.MeshStandardMaterial({ color: '#1e140e', roughness: 0.95 }),
    veneer: new THREE.MeshPhysicalMaterial({ color: '#1b1410', roughness: 0.4, clearcoat: 0.9, clearcoatRoughness: 0.1 }),
    bronze: new THREE.MeshStandardMaterial({ color: '#C4A06A', roughness: 0.34, metalness: 1 }),
    steel: new THREE.MeshStandardMaterial({ color: '#DADCDD', roughness: 0.2, metalness: 1 }),
    rosette: [
      new THREE.MeshStandardMaterial({ color: '#1d1511', roughness: 0.5, ...decal }),
      new THREE.MeshStandardMaterial({ color: '#B58E5E', roughness: 0.45, ...decal }),
      new THREE.MeshStandardMaterial({ color: '#F1E9D6', roughness: 0.45, ...decal }),
    ],
    dot: new THREE.MeshBasicMaterial({ color: '#FF4F1A', toneMapped: false }),
    ghost: new THREE.MeshBasicMaterial({ color: '#FF4F1A', transparent: true, opacity: 0.32, depthWrite: false, toneMapped: false }),
    textures: [spruce, rw, rwSide, tort],
  };
}

/* ─────────────────────────── geometry helpers ─────────────────────────── */

type V2 = THREE.Vector2; // (x, z) in world

/** Half-outline control points (x, distance from tail). OM / 000 proportions. */
const OUTLINE_R: [number, number][] = [
  [0.0, 0.0],
  [0.078, 0.006],
  [0.137, 0.03],
  [0.173, 0.07],
  [0.19, 0.122],
  [0.186, 0.17],
  [0.165, 0.222],
  [0.134, 0.265],
  [0.121, 0.293],
  [0.126, 0.322],
  [0.138, 0.356],
  [0.143, 0.39],
  [0.137, 0.428],
  [0.115, 0.462],
  [0.072, 0.485],
  [0.0, 0.492],
];

function bodyOutline(n = 320): V2[] {
  const right = OUTLINE_R.map(([x, d]) => new THREE.Vector3(x, 0, Z_TAIL - d));
  const left = OUTLINE_R.slice(1, -1)
    .reverse()
    .map(([x, d]) => new THREE.Vector3(-x, 0, Z_TAIL - d));
  const curve = new THREE.CatmullRomCurve3([...right, ...left], true, 'centripetal');
  return curve.getSpacedPoints(n).slice(0, n).map((p) => new THREE.Vector2(p.x, p.z));
}

function signedArea(p: V2[]) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i].x * q.y - q.x * p[i].y;
  }
  return a / 2;
}

/** Offset a closed polyline; d > 0 moves inward. */
function inset(p: V2[], d: number): V2[] {
  const s = signedArea(p) > 0 ? 1 : -1;
  return p.map((v, i) => {
    const a = p[(i - 1 + p.length) % p.length];
    const b = p[(i + 1) % p.length];
    const ex = b.x - a.x;
    const ez = b.y - a.y;
    const l = Math.hypot(ex, ez) || 1;
    return new THREE.Vector2(v.x + (s * -ez * d) / l, v.y + (s * ex * d) / l);
  });
}

/** world (x, z) polyline → Shape in extrude space (x, −z) */
const toPath = <T extends THREE.Path>(p: V2[], into: T) => {
  p.forEach((v, i) => (i ? into.lineTo(v.x, -v.y) : into.moveTo(v.x, -v.y)));
  into.closePath();
  return into;
};
const circlePath = (cx: number, cz: number, r: number) => {
  const p = new THREE.Path();
  p.absarc(cx, -cz, r, 0, Math.PI * 2, true);
  return p;
};

/** Extrude a shape drawn in (x, −z) upward between y0 and y1. */
function slab(shape: THREE.Shape, y0: number, y1: number, curveSegments = 48) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments, steps: 1 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  g.computeVertexNormals();
  return g;
}

function mesh(g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], cast = true, receive = true) {
  const o = new THREE.Mesh(g, m);
  o.castShadow = cast;
  o.receiveShadow = receive;
  return o;
}

/** Cylinder spanning a → b. */
export function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material, seg = 8) {
  const len = a.distanceTo(b);
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg, 1), m);
  o.position.copy(a).add(b).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  o.castShadow = true;
  return o;
}

/** Loft of U-shaped sections (neck back / heel). */
function uLoft(samples: { z: number; w: number; d: number }[], y0: number, seg = 18) {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const s of samples) {
    for (let j = 0; j <= seg; j++) {
      const th = (j / seg) * Math.PI;
      pos.push((Math.cos(th) * s.w) / 2, y0 - Math.sin(th) * s.d, s.z);
    }
  }
  const row = seg + 1;
  for (let i = 0; i < samples.length - 1; i++)
    for (let j = 0; j < seg; j++) {
      const a = i * row + j;
      const b = a + row;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* ─────────────────────────── strings ─────────────────────────── */

const RINGS = 160;
const RADIAL = 6;
export type StringTone = 'normal' | 'muted' | 'metal';

/**
 * One string between saddle and nut, drawn as a deformable tube. Supports:
 * a fretting kink (pressed onto the fret by the invisible left hand), a press kink from the robot,
 * and a decaying first-mode vibration shown as a jittering string plus a faint lens-shaped blur.
 */
export class GString {
  readonly S: THREE.Vector3;
  readonly N: THREE.Vector3;
  readonly len: number;
  readonly dir: THREE.Vector3;
  readonly r: number;
  readonly mesh: THREE.Mesh;
  readonly blur: THREE.Mesh;
  readonly ends: THREE.Object3D[] = [];
  private lat = new THREE.Vector3();
  private up = new THREE.Vector3();
  private geo: THREE.BufferGeometry;
  private blurGeo: THREE.BufferGeometry;
  /** baseline offset (y) per ring from fretting */
  private base = new Float32Array(RINGS + 1);
  amp = 0;
  tau = 0.7;
  /** vibrating length, as fraction of the scale measured from the saddle */
  sFret = 1;
  fret = 0;
  pressS = 0.3;
  pressD = 0;
  broken = false;
  private dirty = true;

  constructor(readonly i: number, mat: THREE.Material, blurMat: THREE.Material) {
    this.r = STRING_R[i];
    this.S = new THREE.Vector3(saddleX(i), SADDLE_BOTTOM + this.r, saddleZ(i));
    this.N = new THREE.Vector3(nutX(i), NUT_BOTTOM + this.r, Z_NUT);
    this.len = this.S.distanceTo(this.N);
    this.dir = this.N.clone().sub(this.S).normalize();
    this.lat.set(1, 0, 0).addScaledVector(this.dir, -this.dir.x).normalize();
    this.up.crossVectors(this.dir, this.lat).normalize();
    if (this.up.y < 0) this.up.negate();
    // tube
    const n = (RINGS + 1) * RADIAL;
    this.geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    const idx: number[] = [];
    for (let k = 0; k <= RINGS; k++)
      for (let j = 0; j < RADIAL; j++) {
        const a = (j / RADIAL) * Math.PI * 2;
        const v = (k * RADIAL + j) * 3;
        const nx = Math.cos(a) * this.lat.x + Math.sin(a) * this.up.x;
        const ny = Math.cos(a) * this.lat.y + Math.sin(a) * this.up.y;
        const nz = Math.cos(a) * this.lat.z + Math.sin(a) * this.up.z;
        nor[v] = nx;
        nor[v + 1] = ny;
        nor[v + 2] = nz;
        if (k < RINGS) {
          const a0 = k * RADIAL + j;
          const a1 = k * RADIAL + ((j + 1) % RADIAL);
          idx.push(a0, a0 + RADIAL, a1, a1, a0 + RADIAL, a1 + RADIAL);
        }
      }
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    // blur ribbon
    this.blurGeo = new THREE.BufferGeometry();
    this.blurGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RINGS + 1) * 2 * 3), 3));
    const bidx: number[] = [];
    for (let k = 0; k < RINGS; k++) bidx.push(k * 2, k * 2 + 2, k * 2 + 1, k * 2 + 1, k * 2 + 2, k * 2 + 3);
    this.blurGeo.setIndex(bidx);
    this.blur = new THREE.Mesh(this.blurGeo, blurMat);
    this.blur.frustumCulled = false;
    this.blur.renderOrder = 2;
    this.blur.visible = false;
    this.write(0);
  }

  /** ring k → fraction along the string from the saddle (denser over the sound hole) */
  static sOf(k: number) {
    const u = k / RINGS;
    // stretch: first 45 % of rings cover the first 32 % of the string (strum zone)
    return u < 0.45 ? (u / 0.45) * 0.32 : 0.32 + ((u - 0.45) / 0.55) * 0.68;
  }

  /** point on the rest line at world z */
  xAt(z: number) {
    return this.S.x + ((this.S.z - z) / (this.S.z - this.N.z)) * (this.N.x - this.S.x);
  }
  yAt(z: number) {
    return this.S.y + ((this.S.z - z) / (this.S.z - this.N.z)) * (this.N.y - this.S.y);
  }
  sAt(z: number) {
    return clamp01((this.S.z - z) / (this.S.z - this.N.z));
  }

  /** Set the fretted position (−1 = not played → behaves as open, nothing presses it). */
  setFret(fret: number) {
    const f = Math.max(0, fret);
    if (f === this.fret && !this.dirty) return;
    this.fret = f;
    this.sFret = f ? (this.S.z - fretZ(f)) / (this.S.z - this.N.z) : 1;
    this.base.fill(0);
    if (f > 0) {
      // string pressed onto fret f just behind it; straight saddle→fret and finger→nut
      const sF = this.sFret;
      const zP = fretZ(f) - 0.3 * (fretZ(f) - fretZ(f - 1));
      const sP = (this.S.z - zP) / (this.S.z - this.N.z);
      const restF = lerp(this.S.y, this.N.y, sF);
      const restP = lerp(this.S.y, this.N.y, sP);
      const dF = FB_TOP + 2 * FRET_R - 0.0001 + this.r - restF;
      const dP = FB_TOP + 0.0009 + this.r - restP;
      for (let k = 0; k <= RINGS; k++) {
        const s = GString.sOf(k);
        let d = 0;
        if (s <= sF) d = (s / sF) * dF;
        else if (s <= sP) d = dF + ((s - sF) / (sP - sF)) * (dP - dF);
        else d = dP * (1 - (s - sP) / (1 - sP));
        this.base[k] = d;
      }
    }
    this.dirty = true;
  }

  excite(v: number, tone: StringTone) {
    if (this.broken) return;
    // visual amplitude, exaggerated ~2× over a real strum so it reads at a metre's distance
    const a = tone === 'muted' ? 0.0004 + 0.0009 * v : 0.0009 + 0.0028 * v;
    this.amp = Math.max(this.amp, a);
    this.tau = tone === 'muted' ? 0.07 : tone === 'metal' ? 0.95 : 0.75;
  }

  update(dt: number, damp: boolean) {
    if (this.broken) return;
    if (this.amp > 0) {
      this.amp *= Math.exp(-dt / (damp ? 0.045 : this.tau));
      if (this.amp < 0.00003) this.amp = 0;
      this.dirty = true;
    }
    if (this.pressD > 0 || this.dirty) {
      this.write(this.amp ? Math.sin(Math.random() * Math.PI * 2) : 0);
      this.dirty = this.pressD > 0;
    }
  }

  private write(jit: number) {
    const pos = this.geo.attributes.position.array as Float32Array;
    const nor = this.geo.attributes.normal.array as Float32Array;
    const bpos = this.blurGeo.attributes.position.array as Float32Array;
    const { S, dir, lat, up, len, r } = this;
    const amp = this.amp;
    const sp = Math.min(this.pressS, this.sFret - 0.01);
    const pd = this.pressD;
    for (let k = 0; k <= RINGS; k++) {
      const s = GString.sOf(k);
      const vib = s < this.sFret ? Math.sin((Math.PI * s) / this.sFret) : 0;
      let dy = this.base[k];
      if (pd > 0 && s < this.sFret) dy -= pd * (s < sp ? s / sp : (this.sFret - s) / (this.sFret - sp));
      const dx = amp * vib * jit;
      const cx = S.x + dir.x * len * s + lat.x * dx + up.x * dy;
      const cy = S.y + dir.y * len * s + lat.y * dx + up.y * dy;
      const cz = S.z + dir.z * len * s + lat.z * dx + up.z * dy;
      for (let j = 0; j < RADIAL; j++) {
        const v = (k * RADIAL + j) * 3;
        pos[v] = cx + nor[v] * r;
        pos[v + 1] = cy + nor[v + 1] * r;
        pos[v + 2] = cz + nor[v + 2] * r;
      }
      const w = amp * vib + r * 0.5;
      const b = k * 6;
      bpos[b] = cx - lat.x * w;
      bpos[b + 1] = cy - lat.y * w + 0.00005;
      bpos[b + 2] = cz - lat.z * w;
      bpos[b + 3] = cx + lat.x * w;
      bpos[b + 4] = cy + lat.y * w + 0.00005;
      bpos[b + 5] = cz + lat.z * w;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.blurGeo.attributes.position.needsUpdate = true;
    this.blur.visible = amp > 0.00012;
  }

  setBroken(b: boolean) {
    this.broken = b;
    this.mesh.visible = !b;
    this.blur.visible = false;
    if (!b) {
      this.amp = 0;
      this.pressD = 0;
      this.dirty = true;
      this.write(0);
    }
  }

  dispose() {
    this.geo.dispose();
    this.blurGeo.dispose();
  }
}

/**
 * A snapped string end recoiling into a loose curl. Integrates a planar spiral whose curvature
 * grows toward the free end; `t` animates 0 (straight) → 1 (curled) with a little overshoot.
 */
export class Curl {
  mesh: THREE.Mesh;
  private t = 0;
  constructor(
    private anchor: THREE.Vector3,
    private along: THREE.Vector3,
    private bend: THREE.Vector3,
    private length: number,
    private r: number,
    mat: THREE.Material,
    private turns: number,
  ) {
    this.mesh = new THREE.Mesh(this.build(0), mat);
    this.mesh.castShadow = true;
  }
  private build(t: number) {
    const n = 48;
    const L = this.length * (1 - 0.35 * Math.min(1, t));
    const kMax = (this.turns * Math.PI * 2 * 2.5) / Math.max(0.02, this.length);
    const pts: THREE.Vector3[] = [];
    const p = this.anchor.clone();
    let th = 0;
    const du = L / n;
    pts.push(p.clone());
    for (let i = 1; i <= n; i++) {
      const u = (i / n) * L;
      th += t * kMax * Math.pow(u / L, 1.5) * du;
      p.addScaledVector(this.along, Math.cos(th) * du).addScaledVector(this.bend, Math.sin(th) * du);
      pts.push(p.clone());
    }
    for (const q of pts) q.y = Math.max(q.y, TOP_Y + this.r);
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 96, this.r, 5, false);
  }
  /** returns false once settled */
  update(dt: number) {
    if (this.t >= 1.6) return false;
    this.t = Math.min(1.6, this.t + dt / 0.18);
    // ease out with overshoot, settling at 1
    const x = Math.min(1, this.t / 1.6);
    const e = 1 + 0.12 * Math.sin(x * Math.PI * 1.5) * (1 - x) + (1 - Math.pow(1 - x, 3)) - 1;
    this.mesh.geometry.dispose();
    this.mesh.geometry = this.build(Math.max(0, Math.min(1.12, e)));
    return true;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.removeFromParent();
  }
}

/* ─────────────────────────── the guitar ─────────────────────────── */

export interface Guitar {
  group: THREE.Group;
  strings: GString[];
  mats: GuitarMats;
  /** fretting-hand markers per string: dot (fretted) and cross (not played) */
  dots: THREE.Mesh[];
  ghosts: THREE.Mesh[];
  crosses: THREE.Object3D[];
  shape: Shape;
  dispose(): void;
}

export function buildGuitar(aniso = 8): Guitar {
  const m = makeMats(aniso);
  const group = new THREE.Group();
  group.name = 'guitar';
  const geos: THREE.BufferGeometry[] = [];
  const add = (o: THREE.Object3D) => {
    group.add(o);
    o.traverse((c) => {
      const g = (c as THREE.Mesh).geometry;
      if (g) geos.push(g);
    });
    return o;
  };

  /* body */
  const outline = bodyOutline();
  const hole = () => circlePath(0, HOLE_Z, HOLE_R);
  const bodyShape = toPath(outline, new THREE.Shape());
  bodyShape.holes.push(hole());
  add(mesh(slab(bodyShape, 0.0005, TOP_Y - 0.0032), m.sides));
  // binding / purfling / top
  const ring = (outer: V2[], inner: V2[]) => {
    const s = toPath(outer, new THREE.Shape());
    s.holes.push(toPath(inner, new THREE.Path()));
    return s;
  };
  const in14 = inset(outline, 0.0016);
  const in26 = inset(outline, 0.0026);
  add(mesh(slab(ring(outline, in14), TOP_Y - 0.0032, TOP_Y - 0.0001), m.binding));
  add(mesh(slab(ring(in14, in26), TOP_Y - 0.0032, TOP_Y - 0.00005), m.purfling, false));
  const topShape = toPath(in26, new THREE.Shape());
  topShape.holes.push(hole());
  add(mesh(slab(topShape, TOP_Y - 0.0032, TOP_Y), m.top, false, true));
  // sound-hole interior: dark back seen through the hole
  const inner = mesh(new THREE.CircleGeometry(HOLE_R, 64), m.hole, false, true);
  inner.rotation.x = -Math.PI / 2;
  inner.position.set(0, 0.004, HOLE_Z);
  add(inner);
  // rosette
  const rings: [number, number, number][] = [
    [0.0548, 0.0554, 0],
    [0.0562, 0.0568, 2],
    [0.0571, 0.0601, 1],
    [0.0604, 0.061, 2],
    [0.0618, 0.0624, 0],
  ];
  for (const [r0, r1, mi] of rings) {
    const rg = mesh(new THREE.RingGeometry(r0, r1, 128), m.rosette[mi], false, true);
    rg.rotation.x = -Math.PI / 2;
    rg.position.set(0, TOP_Y + 0.00002, HOLE_Z);
    add(rg);
  }
  // pickguard (treble side, hugging the rosette)
  const g0 = new THREE.Vector2(0, HOLE_Z);
  const gp: [number, number][] = [
    [0.0506, -0.0424],
    [0.0638, -0.0171],
    [0.065, 0.0115],
    [0.0541, 0.0379],
    [0.033, 0.0572],
    [0.04, 0.085],
    [0.062, 0.104],
    [0.092, 0.103],
    [0.113, 0.08],
    [0.12, 0.04],
    [0.112, 0.0],
    [0.093, -0.03],
    [0.069, -0.05],
  ];
  // shrink toward the rosette edge so the guard stays slim
  const gsc = (x: number, z: number) => {
    const rr = Math.hypot(x, z);
    const k = rr > 0.068 ? 0.068 + (rr - 0.068) * 0.62 : rr;
    return new THREE.Vector3((x / rr) * k + g0.x, 0, (z / rr) * k + g0.y);
  };
  const gc = new THREE.CatmullRomCurve3(gp.map(([x, z]) => gsc(x, z)), true, 'centripetal', 0.4);
  const gpts = gc.getSpacedPoints(120).slice(0, 120).map((p) => new THREE.Vector2(p.x, p.z));
  add(mesh(slab(toPath(gpts, new THREE.Shape()), TOP_Y, TOP_Y + 0.0005), m.guard, false, true));

  /* bridge, saddle, pins */
  const bp = new THREE.Shape();
  const bx: [number, number][] = [
    [-0.0765, 0],
    [0.0765, 0],
    [0.0765, 0.0036],
    [0.066, 0.0044],
    [0.047, 0.0074],
    [0.04, 0.0085 - 0.0012],
    [-0.04, 0.0085 - 0.0012],
    [-0.047, 0.0074],
    [-0.066, 0.0044],
    [-0.0765, 0.0036],
  ];
  bx.forEach(([x, y], i) => (i ? bp.lineTo(x, y) : bp.moveTo(x, y)));
  bp.closePath();
  const bdepth = BRIDGE_Z1 - BRIDGE_Z0;
  const bg = new THREE.ExtrudeGeometry(bp, { depth: bdepth - 0.0024, bevelEnabled: true, bevelThickness: 0.0012, bevelSize: 0.0012, bevelSegments: 3, curveSegments: 8 });
  bg.translate(0, TOP_Y, BRIDGE_Z0 + 0.0012);
  add(mesh(bg, m.bridge));
  const saddle = mesh(new RoundedBoxGeometry(0.072, BRIDGE_TOP + 0.0045 - TOP_Y, 0.0032, 2, 0.0012), m.bone);
  saddle.position.set(0, TOP_Y + (SADDLE_BOTTOM - 0.0035 - TOP_Y) / 2 + 0.0012, Z_SADDLE + 0.0014);
  saddle.scale.y = 1;
  saddle.rotation.y = 0.039;
  // place the saddle top exactly under the strings
  saddle.geometry.computeBoundingBox();
  const sh = saddle.geometry.boundingBox!.max.y;
  saddle.position.y = SADDLE_BOTTOM - sh;
  add(saddle);
  const pinGeo = new THREE.CylinderGeometry(0.0024, 0.0026, 0.002, 20);
  const pinTop = new THREE.SphereGeometry(0.0024, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const pinDot = new THREE.CircleGeometry(0.0008, 16);
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group();
    g.position.set(saddleX(i), BRIDGE_TOP - 0.001, PIN_Z);
    const a = mesh(pinGeo, m.ebony);
    a.position.y = 0.001;
    const b = mesh(pinTop, m.ebony);
    b.position.y = 0.002;
    b.scale.y = 0.45;
    const d = mesh(pinDot, m.pearl, false, false);
    d.rotation.x = -Math.PI / 2;
    d.position.y = 0.00312;
    g.add(a, b, d);
    add(g);
  }

  /* neck, heel, fretboard, frets, inlays, nut */
  const neckSamples: { z: number; w: number; d: number }[] = [];
  for (let i = 0; i <= 24; i++) {
    const z = lerp(Z_NUT - 0.006, Z_HEEL + 0.002, i / 24);
    neckSamples.push({ z, w: fbWidth(Math.max(z, Z_NUT)) - 0.0004, d: lerp(0.0205, 0.0235, (z - Z_NUT) / (Z_HEEL - Z_NUT)) });
  }
  add(mesh(uLoft(neckSamples, TOP_Y), m.neck));
  const heelSamples: { z: number; w: number; d: number }[] = [];
  for (let i = 0; i <= 14; i++) {
    const u = i / 14; // 0 at the body, 1 at 7 cm toward the nut
    const z = Z_HEEL + 0.002 - u * 0.075;
    const d = lerp(TOP_Y - 0.012, 0.0235, 1 - Math.pow(1 - u, 2.2));
    heelSamples.push({ z, w: lerp(0.036, fbWidth(Z_HEEL) - 0.0006, Math.pow(u, 0.6)), d });
  }
  add(mesh(uLoft(heelSamples, TOP_Y), m.neck));
  const fbShape = new THREE.Shape();
  const fbIn = 0.0005;
  fbShape.moveTo(-NUT_W / 2 + fbIn, -Z_NUT);
  fbShape.lineTo(NUT_W / 2 - fbIn, -Z_NUT);
  fbShape.lineTo(FB_END_W / 2 - fbIn, -FB_END);
  fbShape.lineTo(-FB_END_W / 2 + fbIn, -FB_END);
  fbShape.closePath();
  const fbg = new THREE.ExtrudeGeometry(fbShape, { depth: FB_THICK - 2 * fbIn, bevelEnabled: true, bevelThickness: fbIn, bevelSize: fbIn, bevelSegments: 2 });
  fbg.rotateX(-Math.PI / 2);
  fbg.translate(0, TOP_Y + fbIn, 0);
  fbg.computeVertexNormals();
  // UVs: rosewood streaks run along the neck
  {
    const p = fbg.attributes.position;
    const uv = fbg.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i), p.getZ(i));
  }
  add(mesh(fbg, m.board));
  const fretGeo = new THREE.CylinderGeometry(FRET_R, FRET_R, 1, 10, 1);
  fretGeo.rotateZ(Math.PI / 2);
  for (let n = 1; n <= 20; n++) {
    const z = fretZ(n);
    const f = mesh(fretGeo, m.nickel, true, false);
    f.scale.x = fbWidth(z) - 0.0012;
    f.position.set(0, FB_TOP + FRET_R - 0.0001, z);
    group.add(f);
  }
  geos.push(fretGeo);
  const inlay = new THREE.CircleGeometry(0.003, 32);
  inlay.rotateX(-Math.PI / 2);
  geos.push(inlay);
  for (const n of [3, 5, 7, 9, 12, 15, 17]) {
    const z = (fretZ(n) + fretZ(n - 1)) / 2;
    for (const x of n === 12 ? [-0.0095, 0.0095] : [0]) {
      const d = mesh(inlay, m.pearl, false, true);
      d.position.set(x, FB_TOP + 0.00003, z);
      group.add(d);
    }
  }
  const nut = mesh(new RoundedBoxGeometry(NUT_W, NUT_BOTTOM - TOP_Y, 0.005, 2, 0.001), m.bone);
  nut.position.set(0, TOP_Y + (NUT_BOTTOM - TOP_Y) / 2, Z_NUT - 0.0025);
  add(nut);

  /* headstock: tilted back 14°, 3 + 3 tuners */
  const head = new THREE.Group();
  head.position.set(0, TOP_Y, Z_NUT - 0.005);
  head.rotation.x = -0.245;
  const hs = new THREE.Shape();
  hs.moveTo(-0.026, 0);
  hs.lineTo(0.026, 0);
  hs.bezierCurveTo(0.03, 0.06, 0.037, 0.12, 0.0375, 0.168);
  hs.quadraticCurveTo(0.03, 0.182, 0, 0.18);
  hs.quadraticCurveTo(-0.03, 0.182, -0.0375, 0.168);
  hs.bezierCurveTo(-0.037, 0.12, -0.03, 0.06, -0.026, 0);
  const hg = new THREE.ExtrudeGeometry(hs, { depth: 0.0136, bevelEnabled: true, bevelThickness: 0.0007, bevelSize: 0.0007, bevelSegments: 2, curveSegments: 24 });
  hg.rotateX(-Math.PI / 2); // shape +y → −z
  hg.translate(0, -0.0143, 0);
  const headMesh = mesh(hg, [m.veneer, m.neck]);
  head.add(headMesh);
  const posts: THREE.Vector3[] = [];
  const postGeo = new THREE.CylinderGeometry(0.003, 0.003, 0.012, 16);
  const washer = new THREE.CylinderGeometry(0.0056, 0.0056, 0.0012, 24);
  const button = new RoundedBoxGeometry(0.016, 0.0045, 0.012, 2, 0.0018);
  const housing = new RoundedBoxGeometry(0.012, 0.009, 0.016, 2, 0.002);
  for (let i = 0; i < 6; i++) {
    const side = i < 3 ? -1 : 1;
    const k = i < 3 ? 2 - i : i - 3;
    const pz = -0.05 - k * 0.037;
    const px = side * 0.021;
    const p = mesh(postGeo, m.nickel);
    p.position.set(px, 0.006, pz);
    const w = mesh(washer, m.nickel);
    w.position.set(px, 0.0006, pz);
    const hsg = mesh(housing, m.nickel);
    hsg.position.set(px + side * 0.006, -0.0195, pz);
    const b = mesh(button, m.nickel);
    b.position.set(side * 0.05, -0.0195, pz);
    head.add(p, w, hsg, b, rod(new THREE.Vector3(side * 0.03, -0.0195, pz), new THREE.Vector3(side * 0.043, -0.0195, pz), 0.0013, m.nickel));
    posts.push(new THREE.Vector3(px - side * 0.003, 0.009 - k * 0.0012, pz));
  }
  add(head);
  head.updateMatrixWorld(true);
  geos.push(postGeo, washer, button, housing);

  /* strings */
  const strings: GString[] = [];
  for (let i = 0; i < 6; i++) {
    const mat = WOUND[i] ? m.bronze : m.steel;
    const blurMat = new THREE.MeshBasicMaterial({ color: WOUND[i] ? '#8d7350' : '#9a9c9e', transparent: true, opacity: 0.38, depthWrite: false });
    const s = new GString(i, mat, blurMat);
    group.add(s.mesh, s.blur);
    // saddle → bridge pin
    const pin = new THREE.Vector3(saddleX(i), BRIDGE_TOP + s.r * 0.5, PIN_Z - 0.0012);
    const tail = rod(s.S, pin, s.r, mat, 6);
    // nut → tuner post (world)
    const post = posts[i].clone().applyMatrix4(head.matrixWorld);
    const nutBack = new THREE.Vector3(s.N.x, s.N.y, Z_NUT - 0.005);
    const a = rod(s.N, nutBack, s.r, mat, 6);
    const b = rod(nutBack, post, s.r, mat, 6);
    s.ends.push(tail, a, b);
    add(tail);
    add(a);
    add(b);
    strings.push(s);
  }

  /* fretting-hand markers */
  const dotGeo = new THREE.CircleGeometry(0.0032, 32);
  dotGeo.rotateX(-Math.PI / 2);
  const crossBar = new THREE.PlaneGeometry(0.0055, 0.0009);
  crossBar.rotateX(-Math.PI / 2);
  geos.push(dotGeo, crossBar);
  const dots: THREE.Mesh[] = [];
  const ghosts: THREE.Mesh[] = [];
  const crosses: THREE.Object3D[] = [];
  for (let i = 0; i < 6; i++) {
    const d = new THREE.Mesh(dotGeo, m.dot);
    d.renderOrder = 3;
    d.visible = false;
    const gh = new THREE.Mesh(dotGeo, m.ghost);
    gh.renderOrder = 3;
    gh.visible = false;
    const x = new THREE.Group();
    for (const a of [Math.PI / 4, -Math.PI / 4]) {
      const bar = new THREE.Mesh(crossBar, m.dot);
      bar.rotation.y = a;
      x.add(bar);
    }
    x.position.set(nutX(i), FB_TOP + 0.0004, Z_NUT + 0.0075);
    x.visible = false;
    group.add(d, gh, x);
    dots.push(d);
    ghosts.push(gh);
    crosses.push(x);
  }

  /* hand-side collision: union of boxes approximating body, fretboard, bridge */
  const T = TOP_Y;
  const shape: Shape = {
    kind: 'union',
    parts: [
      unionPart({ kind: 'box', hx: 0.178, hy: T / 2, hz: 0.14, round: 0.035 }, new THREE.Vector3(0, T / 2, 0.215)),
      unionPart({ kind: 'box', hx: 0.122, hy: T / 2, hz: 0.045, round: 0.02 }, new THREE.Vector3(0, T / 2, 0.075)),
      unionPart({ kind: 'box', hx: 0.136, hy: T / 2, hz: 0.098, round: 0.035 }, new THREE.Vector3(0, T / 2, -0.03)),
      unionPart({ kind: 'box', hx: FB_END_W / 2, hy: FB_THICK / 2, hz: (FB_END - Z_HEEL) / 2 }, new THREE.Vector3(0, T + FB_THICK / 2, (FB_END + Z_HEEL) / 2)),
      unionPart({ kind: 'box', hx: 0.027, hy: 0.0145, hz: (Z_HEEL - Z_NUT) / 2, round: 0.004 }, new THREE.Vector3(0, T - 0.0085, (Z_HEEL + Z_NUT) / 2)),
      unionPart({ kind: 'box', hx: 0.0765, hy: 0.00425, hz: (BRIDGE_Z1 - BRIDGE_Z0) / 2, round: 0.0015 }, new THREE.Vector3(0, T + 0.00425, (BRIDGE_Z0 + BRIDGE_Z1) / 2)),
    ],
  };

  return {
    group,
    strings,
    mats: m,
    dots,
    ghosts,
    crosses,
    shape,
    dispose() {
      for (const g of geos) g.dispose();
      for (const s of strings) {
        s.dispose();
        (s.blur.material as THREE.Material).dispose();
      }
      for (const t of m.textures) t.dispose();
      for (const v of Object.values(m)) {
        if (v instanceof THREE.Material) v.dispose();
      }
      for (const r of m.rosette) r.dispose();
    },
  };
}

/** Where the invisible fretting finger presses string i at fret f. */
export function dotPosition(i: number, f: number, out = new THREE.Vector3()) {
  const z = fretZ(f) - 0.32 * (fretZ(f) - fretZ(f - 1));
  const t = (saddleZ(i) - z) / (saddleZ(i) - Z_NUT);
  out.set(lerp(saddleX(i), nutX(i), t), FB_TOP + 0.0009 + STRING_R[i] * 2 + 0.0002, z);
  return out;
}
