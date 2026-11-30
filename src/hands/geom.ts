import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const cache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry) {
  let g = cache.get(key);
  if (!g) {
    g = make();
    cache.set(key, g);
  }
  return g;
}
const k = (n: number) => n.toFixed(4);
const nonIndexed = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);

export function rboxGeo(w: number, h: number, d: number, r: number, seg = 3) {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  return cached(`rb${k(w)}${k(h)}${k(d)}${k(r)}${seg}`, () => new RoundedBoxGeometry(w, h, d, seg, r));
}

/** Cylinder along +Y by default, centred on origin. */
export function cylGeo(r: number, h: number, seg = 28) {
  return cached(`cy${k(r)}${k(h)}${seg}`, () => new THREE.CylinderGeometry(r, r, h, seg, 1));
}

export function capsuleGeo(r: number, len: number, seg = 20) {
  return cached(`ca${k(r)}${k(len)}${seg}`, () => new THREE.CapsuleGeometry(r, len, 8, seg));
}

export function sphereGeo(r: number, seg = 24) {
  return cached(`sp${k(r)}${seg}`, () => new THREE.SphereGeometry(r, seg, Math.max(8, seg * 0.66)));
}

/** A cylinder with chamfered/rounded rims — used for pins, flanges and pucks. */
export function roundedCylGeo(r: number, h: number, bevel: number, seg = 40) {
  return cached(`rc${k(r)}${k(h)}${k(bevel)}${seg}`, () => {
    const pts: THREE.Vector2[] = [];
    const b = Math.min(bevel, r * 0.5, h * 0.5);
    const steps = 5;
    pts.push(new THREE.Vector2(0, -h / 2));
    for (let i = 0; i <= steps; i++) {
      const a = -Math.PI / 2 + (i / steps) * (Math.PI / 2);
      pts.push(new THREE.Vector2(r - b + Math.cos(a) * b, -h / 2 + b + Math.sin(a) * b));
    }
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * (Math.PI / 2);
      pts.push(new THREE.Vector2(r - b + Math.cos(a) * b, h / 2 - b + Math.sin(a) * b));
    }
    pts.push(new THREE.Vector2(0, h / 2));
    const g = new THREE.LatheGeometry(pts, seg);
    g.computeVertexNormals();
    return g;
  });
}

/** Tapered phalanx shell: rounded box whose top is narrower; built by squashing vertices. */
export function taperBoxGeo(w: number, h: number, d: number, r: number, taper: number) {
  return cached(`tb${k(w)}${k(h)}${k(d)}${k(r)}${k(taper)}`, () => {
    const g = nonIndexed(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2 - 1e-4, d / 2 - 1e-4)));
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = (y + h / 2) / h; // 0 bottom .. 1 top
      const s = 1 - taper * t;
      pos.setX(i, pos.getX(i) * s);
      pos.setZ(i, pos.getZ(i) * (1 - taper * 0.5 * t));
    }
    g.computeVertexNormals();
    return BufferGeometryUtils.mergeVertices(g, 1e-5);
  });
}

/** Bellows segment for soft fingers: a ribbed rounded block. */
export function bellowsGeo(w: number, h: number, d: number) {
  return cached(`bl${k(w)}${k(h)}${k(d)}`, () => {
    // lathe-like rib profile along Y, extruded as rounded rect via scaling a rounded box
    const g = nonIndexed(new RoundedBoxGeometry(w, h, d, 4, Math.min(w, d) * 0.32));
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = (y + h / 2) / h;
      // bulge in the middle of each rib
      const bulge = 1 + 0.12 * Math.sin(t * Math.PI);
      pos.setX(i, pos.getX(i) * bulge);
      if (pos.getZ(i) < 0) pos.setZ(i, pos.getZ(i) * bulge);
    }
    g.computeVertexNormals();
    return BufferGeometryUtils.mergeVertices(g, 1e-5);
  });
}

export function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, opts?: { pos?: [number, number, number]; rot?: [number, number, number]; scale?: [number, number, number]; shadow?: boolean }) {
  const m = new THREE.Mesh(geo, mat);
  if (opts?.pos) m.position.set(...opts.pos);
  if (opts?.rot) m.rotation.set(...opts.rot);
  if (opts?.scale) m.scale.set(...opts.scale);
  const shadow = opts?.shadow ?? true;
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

/** Engraved label texture (model code etc.) for hand shells. */
export function labelTexture(text: string, opts: { w?: number; h?: number; color?: string; bg?: string; font?: string; align?: CanvasTextAlign } = {}) {
  const w = opts.w ?? 256;
  const h = opts.h ?? 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = opts.bg ?? 'rgba(0,0,0,0)';
  g.fillRect(0, 0, w, h);
  g.fillStyle = opts.color ?? '#1a1a1a';
  g.font = opts.font ?? `500 ${Math.round(h * 0.55)}px "IBM Plex Mono", ui-monospace, monospace`;
  g.textBaseline = 'middle';
  g.textAlign = opts.align ?? 'left';
  g.fillText(text, opts.align === 'center' ? w / 2 : h * 0.15, h / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function decal(text: string, width: number, height: number, color = '#1a1a1a', align: CanvasTextAlign = 'left') {
  const tex = labelTexture(text, { w: 512, h: Math.round((512 * height) / width), color, align });
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  m.renderOrder = 2;
  m.userData.decal = true; // counter-mirrored on left hands so text stays readable
  return m;
}
