import * as THREE from 'three';
import { rng } from '../../core/math';

/**
 * Procedural canvas textures for the mandarin: dimpled peel (normal + roughness), fibrous pith
 * and the flesh (segments, membranes, albedo threads). Generated once and cached.
 */

let cache: OrangeTextures | null = null;

export interface OrangeTextures {
  /** peel: oil-gland dimples, tiles every PEEL_TILE metres */
  peelNormal: THREE.CanvasTexture;
  peelRough: THREE.CanvasTexture;
  peelColor: THREE.CanvasTexture;
  pith: THREE.CanvasTexture;
  pithBump: THREE.CanvasTexture;
  flesh: THREE.CanvasTexture;
  fleshBump: THREE.CanvasTexture;
}

/** physical size of one peel texture tile (m) */
export const PEEL_TILE = 0.016;

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function tex(c: HTMLCanvasElement, srgb: boolean) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** tileable value noise in [0,1] */
function valueNoise(size: number, cells: number, seed: number) {
  const r = rng(seed);
  const g = new Float32Array(cells * cells).map(() => r());
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, fy = (y / size) * cells;
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = fx - x0, ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = g[(y0 % cells) * cells + (x0 % cells)];
      const b = g[(y0 % cells) * cells + ((x0 + 1) % cells)];
      const c = g[((y0 + 1) % cells) * cells + (x0 % cells)];
      const d = g[((y0 + 1) % cells) * cells + ((x0 + 1) % cells)];
      out[y * size + x] = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    }
  return out;
}

function heightToNormal(h: Float32Array, size: number, strength: number) {
  const c = canvas(size, size);
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const xl = (x - 1 + size) % size, xr = (x + 1) % size;
      const yu = (y - 1 + size) % size, yd = (y + 1) % size;
      const dx = (h[y * size + xr] - h[y * size + xl]) * strength;
      const dy = (h[yd * size + x] - h[yu * size + x]) * strength;
      // tangent space (OpenGL): +v is image-up because canvas textures are flipped
      let nx = -dx, ny = dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      const i = (y * size + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  return c;
}

function grayCanvas(v: Float32Array, size: number, map: (x: number) => number) {
  const c = canvas(size, size);
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const s = Math.max(0, Math.min(255, map(v[i]) * 255));
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = s;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

function makePeel() {
  const size = 512;
  const h = new Float32Array(size * size);
  const gland = new Float32Array(size * size);
  const r = rng(11);
  // oil glands: jittered grid, ~0.7 mm pitch, each a soft pit with a faint raised rim
  const n = 23;
  for (let gy = 0; gy < n; gy++)
    for (let gx = 0; gx < n; gx++) {
      const cx = ((gx + 0.5 + (r() - 0.5) * 0.9) / n) * size;
      const cy = ((gy + 0.5 + (r() - 0.5) * 0.9) / n) * size;
      const rad = ((0.2 + r() * 0.17) * size) / n;
      const depth = 0.55 + r() * 0.45;
      const R = Math.ceil(rad * 1.8);
      for (let dy = -R; dy <= R; dy++)
        for (let dx = -R; dx <= R; dx++) {
          const d = Math.hypot(dx, dy) / rad;
          if (d > 1.8) continue;
          const x = (Math.round(cx + dx) + size) % size;
          const y = (Math.round(cy + dy) + size) % size;
          const i = y * size + x;
          h[i] += -depth * Math.exp(-d * d * 2.4) + 0.18 * depth * Math.exp(-((d - 1.25) ** 2) * 9);
          gland[i] = Math.max(gland[i], Math.exp(-d * d * 2.0) * depth);
        }
    }
  // fine skin texture + gentle undulation
  const n1 = valueNoise(size, 64, 5);
  const n2 = valueNoise(size, 16, 9);
  for (let i = 0; i < size * size; i++) h[i] += (n1[i] - 0.5) * 0.35 + (n2[i] - 0.5) * 0.5;
  const normal = heightToNormal(h, size, 2.2);
  // glands are slightly glossier (oil); the skin between them a little satin
  const rough = grayCanvas(
    gland.map((g, i) => g * 0.6 + n1[i] * 0.4),
    size,
    (v) => 0.62 - v * 0.28,
  );
  // colour detail: glands read a touch darker/redder, the skin between a little lighter
  const col = canvas(size, size);
  const g = col.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const k = gland[i];
    const m = (n2[i] - 0.5) * 0.06;
    img.data[i * 4] = 255 * (1 - k * 0.05 + m);
    img.data[i * 4 + 1] = 255 * (1 - k * 0.16 + m);
    img.data[i * 4 + 2] = 255 * (1 - k * 0.22 + m);
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return { normal: tex(normal, false), rough: tex(rough, false), color: tex(col, true) };
}

function makePith() {
  const size = 256;
  const c = canvas(size, size);
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, size, size);
  const r = rng(23);
  const bump = new Float32Array(size * size);
  // spongy albedo: soft blotches + fibres running along the meridian (v)
  const blot = valueNoise(size, 24, 31);
  const img = g.getImageData(0, 0, size, size);
  for (let i = 0; i < size * size; i++) {
    const v = 0.93 + blot[i] * 0.07;
    img.data[i * 4] = 255 * v;
    img.data[i * 4 + 1] = 255 * (v - 0.01);
    img.data[i * 4 + 2] = 255 * (v - 0.04);
    bump[i] = blot[i] * 0.6;
  }
  g.putImageData(img, 0, 0);
  for (let k = 0; k < 140; k++) {
    let x = r() * size;
    let y = r() * size;
    const len = 30 + r() * 120;
    g.strokeStyle = `rgba(${r() < 0.5 ? '232,214,180' : '255,255,250'},${0.25 + r() * 0.35})`;
    g.lineWidth = 0.6 + r() * 1.2;
    g.beginPath();
    g.moveTo(x, y);
    for (let s = 0; s < len; s += 6) {
      x += (r() - 0.5) * 2.2;
      y += 6;
      g.lineTo(x, y);
      const xi = ((Math.round(x) % size) + size) % size, yi = ((Math.round(y) % size) + size) % size;
      bump[yi * size + xi] += 0.5;
    }
    g.stroke();
    // wrap
    g.save();
    g.translate(0, -size);
    g.stroke();
    g.restore();
  }
  const b = grayCanvas(bump, size, (v) => 0.4 + v * 0.4);
  return { color: tex(c, true), bump: tex(b, false) };
}

/** equirectangular flesh map: u = azimuth, v = polar angle (0 top) */
function makeFlesh(segments: number) {
  const W = 1024, H = 512;
  const c = canvas(W, H);
  const g = c.getContext('2d')!;
  const r = rng(77);
  // segment bodies: warm orange with slight per-segment variation and vesicle streaks
  for (let s = 0; s < segments; s++) {
    const x0 = (s / segments) * W, x1 = ((s + 1) / segments) * W;
    const hue = 30 + r() * 5;
    const light = 55 + r() * 5;
    const grad = g.createLinearGradient(x0, 0, x1, 0);
    grad.addColorStop(0, `hsl(${hue},92%,${light - 7}%)`);
    grad.addColorStop(0.5, `hsl(${hue + 2},95%,${light + 3}%)`);
    grad.addColorStop(1, `hsl(${hue},92%,${light - 7}%)`);
    g.fillStyle = grad;
    g.fillRect(x0, 0, x1 - x0, H);
  }
  // juice vesicles: elongated translucent cells radiating from the core (along v)
  for (let k = 0; k < 2600; k++) {
    const x = r() * W, y = 30 + r() * (H - 60);
    const len = 10 + r() * 22, w = 2 + r() * 3.5;
    g.fillStyle = r() < 0.5 ? `rgba(255,200,120,${0.1 + r() * 0.14})` : `rgba(200,90,10,${0.06 + r() * 0.1})`;
    g.beginPath();
    g.ellipse(x, y, w, len, (r() - 0.5) * 0.3, 0, Math.PI * 2);
    g.fill();
  }
  // membrane seams between segments
  for (let s = 0; s < segments; s++) {
    const x = (s / segments) * W;
    g.strokeStyle = 'rgba(255,236,205,0.85)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, H);
    g.stroke();
    g.strokeStyle = 'rgba(150,60,0,0.28)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(x + 2.5, 0);
    g.lineTo(x + 2.5, H);
    g.stroke();
  }
  // white albedo threads (pith strands) running pole to pole, wandering across segments
  for (let k = 0; k < 70; k++) {
    let x = r() * W;
    let y = r() * 40;
    const yEnd = H - r() * 60;
    g.strokeStyle = `rgba(255,250,238,${0.35 + r() * 0.45})`;
    g.lineWidth = 1 + r() * 2.6;
    g.beginPath();
    g.moveTo(x, y);
    let drift = (r() - 0.5) * 1.4;
    while (y < yEnd) {
      drift += (r() - 0.5) * 0.5;
      drift = Math.max(-1.6, Math.min(1.6, drift));
      x += drift * 3;
      y += 7;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // pith cap at the stem end and blossom end
  const cap = (y: number, h: number) => {
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, 'rgba(252,244,226,0.95)');
    grad.addColorStop(1, 'rgba(252,244,226,0)');
    g.fillStyle = grad;
    g.fillRect(0, y, W, h);
  };
  cap(0, 34);
  g.save();
  g.translate(0, H);
  g.scale(1, -1);
  cap(0, 26);
  g.restore();
  // bump: seams are grooves, vesicles a fine relief
  const bump = canvas(W, H);
  const bg = bump.getContext('2d')!;
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, W, H);
  const r2 = rng(78);
  for (let k = 0; k < 3000; k++) {
    const x = r2() * W, y = 20 + r2() * (H - 40);
    bg.fillStyle = `rgba(${r2() < 0.5 ? '255,255,255' : '0,0,0'},${0.08 + r2() * 0.12})`;
    bg.beginPath();
    bg.ellipse(x, y, 2 + r2() * 3, 9 + r2() * 18, 0, 0, Math.PI * 2);
    bg.fill();
  }
  for (let s = 0; s < segments; s++) {
    const x = (s / segments) * W;
    bg.strokeStyle = 'rgba(0,0,0,0.55)';
    bg.lineWidth = 4;
    bg.beginPath();
    bg.moveTo(x, 0);
    bg.lineTo(x, H);
    bg.stroke();
  }
  const ft = tex(c, true);
  ft.wrapT = THREE.ClampToEdgeWrapping;
  const bt = tex(bump, false);
  bt.wrapT = THREE.ClampToEdgeWrapping;
  return { color: ft, bump: bt };
}

export function orangeTextures(segments: number): OrangeTextures {
  if (cache) return cache;
  const peel = makePeel();
  const pith = makePith();
  const flesh = makeFlesh(segments);
  cache = {
    peelNormal: peel.normal,
    peelRough: peel.rough,
    peelColor: peel.color,
    pith: pith.color,
    pithBump: pith.bump,
    flesh: flesh.color,
    fleshBump: flesh.bump,
  };
  return cache;
}
