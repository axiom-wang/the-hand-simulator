// 开场 · 人类的经验，凝成一只手 (P1 ★). Design: 01_产品/模型公司客户介绍PPT_3D设计方案.md 第五节 P1.
//
// Empty studio → ~160k points peel off a few dozen floating "video frames" (each a pixel grid with a
// blurred hand silhouette) and stream into the shape of the 人手虚影 → the ghost makes a fist and opens
// → it dissolves back into points that flow onto the surface of Prima 1 (wrist first, fingertips last)
// → the solid Prima 1 stands palm-forward, one orange fingertip glow (the deck's first accent) → the
// three brand lines and the logo, as in the general P1.
//
// Everything is timed from `t0` = the moment the kit assets are ready (immediately on later visits).
// The point cloud is one THREE.Points per phase with a small shader (start → end with a stagger and a
// bowed path); its attribute arrays are deterministic, so they are built once and cached.
import * as T from 'three';
import type { Page } from '../pages';
import { logoSvg } from '../../brand/logo';
import type { Actor } from '../engine';
import {
  glowDot, overlayGhost, preloadModelKit, retargetReady, robotHandFrame, useGhosts, whenLoaded, type GhostHand, type HumanPose,
} from './kit';

// Load the ghost hands, human clips and retarget configs as early as possible (later pages use them too).
void preloadModelKit();

const query = new URLSearchParams(location.search);
/** Points in the cloud; `?lite` (or a slow first run) draws only N_LITE of them. */
const N = 160_000, N_LITE = 60_000;
let lite = query.has('lite');

// Composition (world metres): Prima 1 stands at the origin, the camera looks from az CAM_AZ.
const CAM_AZ = .18;
const CAM = { target: [0, .1, 0] as [number, number, number], az: CAM_AZ, el: .12, dist: .6, shift: 300 };
/** Palm a little turned from the camera so the hand still reads in 3D. */
const PALM_AZ = CAM_AZ + .2;

// Timeline (seconds after t0).
const TL = {
  frames: [0, .8],        // video frames fade in
  gather: [.5, 3.6],      // points stream from the frames into the hand shape
  ghostIn: [2.9, 3.7],    // ghost skin + skeleton appear
  cloudOutA: [3.5, 4.2],  // the gathered cloud gives way to the ghost
  fist: 3.7,              // ghost: fist, then open (fist_open, 2.6 s)
  cloudInB: [6.3, 6.7],   // ghost dissolves back into points …
  ghostOut: [6.5, 7.1],
  flow: [6.6, 8.6],       // … which flow onto Prima 1
  prima: 8.4,             // solid Prima 1 appears under the dense points
  cloudOutB: [8.45, 9.1],
  glow: 8.9,              // orange fingertip
  text: 9.1,              // brand lines (textStart)
};

const ramp = (t: number, [a, b]: number[]) => T.MathUtils.smoothstep(t, a, b);
/** Colour as raw sRGB triple for the (non colour-managed) point shader. */
const raw = (hex: number) => new T.Color().setHex(hex, T.LinearSRGBColorSpace);

// ───────────────────────── point cloud ─────────────────────────

const VERT = /* glsl */`
attribute vec3 aEnd;
attribute vec4 aRnd;   // x stagger 0..1, y size factor, z phase, w alpha factor
uniform float uK, uSpread, uBow, uTime, uSize, uPx, uOpacity;
uniform vec3 uColA, uColB;
varying vec4 vCol;
void main() {
  float k = clamp((uK - aRnd.x * uSpread) / (1.0 - uSpread), 0.0, 1.0);
  float e = k * k * (3.0 - 2.0 * k);
  vec3 dir = aEnd - position;
  vec3 side = cross(dir, vec3(0.0, 1.0, 0.0));
  float sl = length(side);
  side = sl > 1e-5 ? side / sl : vec3(1.0, 0.0, 0.0);
  vec3 p = mix(position, aEnd, e);
  p += (side * (aRnd.z - 0.5) * 2.0 + vec3(0.0, 0.5, 0.0) * (aRnd.y - 1.0)) * sin(3.14159 * e) * uBow * length(dir);
  float ph = aRnd.z * 60.0;
  p += vec3(sin(uTime * 1.3 + ph), cos(uTime * 1.1 + ph * 1.7), sin(uTime * 0.9 + ph * 2.3)) * 0.0022 * (1.0 - e);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * aRnd.y * uPx * clamp(0.6 / -mv.z, 0.5, 2.2);
  vCol = vec4(mix(uColA, uColB, e), uOpacity * aRnd.w);
}`;
const FRAG = /* glsl */`
varying vec4 vCol;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float r = dot(q, q) * 4.0;
  if (r > 1.0) discard;
  gl_FragColor = vec4(vCol.rgb, vCol.a * (1.0 - r * r));
}`;

interface Phase { geo: T.BufferGeometry; mat: T.ShaderMaterial; points: T.Points }
function makePhase(start: Float32Array, end: Float32Array, rnd: Float32Array, colA: number, colB: number, spread: number, bow: number, size: number): Phase {
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(start, 3));
  geo.setAttribute('aEnd', new T.BufferAttribute(end, 3));
  geo.setAttribute('aRnd', new T.BufferAttribute(rnd, 4));
  geo.boundingSphere = new T.Sphere(new T.Vector3(0, .1, 0), 4);
  const mat = new T.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
    uniforms: {
      uK: { value: 0 }, uSpread: { value: spread }, uBow: { value: bow }, uTime: { value: 0 }, uSize: { value: size },
      uPx: { value: 1 }, uOpacity: { value: 0 }, uColA: { value: raw(colA) }, uColB: { value: raw(colB) },
    },
  });
  const points = new T.Points(geo, mat);
  points.frustumCulled = false; points.renderOrder = 10; points.name = 'p01_cloud';
  return { geo, mat, points };
}

/** Deterministic RNG (mulberry32). */
function rng(seed: number) {
  return () => { seed |= 0; seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// A blurred hand silhouette inside a frame (uv in [0,1]², v up): palm ellipse + five finger capsules.
interface Silhouette { cx: number; cy: number; rx: number; ry: number; fingers: [number, number, number, number][] }
function randomSilhouette(r: () => number): Silhouette {
  const cx = .38 + r() * .24, cy = .3 + r() * .14, rx = .085 + r() * .03, ry = .1 + r() * .04, tilt = (r() - .5) * .7;
  const fingers: [number, number, number, number][] = [];
  for (let i = 0; i < 5; i++) {
    const thumb = i === 0;
    const a = tilt + (thumb ? -1.15 : -.38 + i * .2) + (r() - .5) * .15;
    const len = (thumb ? .17 : .22 + (i === 2 ? .04 : 0)) * (.45 + r() * .65); // curled … straight
    const bx = cx + Math.sin(a) * rx * .8, by = cy + Math.cos(a) * ry * .8;
    fingers.push([bx, by, bx + Math.sin(a) * len, by + Math.cos(a) * len]);
  }
  return { cx, cy, rx, ry, fingers };
}
function silhouetteAt(s: Silhouette, u: number, v: number) {
  const asp = 16 / 9;
  let d = Math.hypot((u - s.cx) * asp / s.rx / asp, (v - s.cy) / s.ry) - 1; // ~0 on the palm edge
  d *= Math.min(s.rx, s.ry);
  for (const [x0, y0, x1, y1] of s.fingers) {
    const px = (u - x0) * asp, py = v - y0, dx = (x1 - x0) * asp, dy = y1 - y0;
    const h = T.MathUtils.clamp((px * dx + py * dy) / (dx * dx + dy * dy), 0, 1);
    d = Math.min(d, Math.hypot(px - dx * h, py - dy * h) - .035);
  }
  return 1 - T.MathUtils.smoothstep(d, -.03, .05); // soft = blurred
}

/** Phase A: points on floating video frames (start) → ghost skin samples (end). */
function buildPhaseA(ghostPts: Float32Array): Phase {
  const r = rng(7);
  const start = new Float32Array(N * 3), rnd = new Float32Array(N * 4);
  // camera-aligned basis around the hand centre
  const H = new T.Vector3(0, .1, 0);
  const fwd = new T.Vector3(Math.sin(CAM_AZ), 0, Math.cos(CAM_AZ));
  const right = new T.Vector3(0, 1, 0).cross(fwd).normalize(), up = new T.Vector3(0, 1, 0);
  const F = 30;
  const frames = Array.from({ length: F }, (_, i) => {
    const a = (i / F) * Math.PI * 2 + r() * .3;
    const rad = .62 + r() * .55;
    const c = H.clone().addScaledVector(right, Math.cos(a) * .3 * rad).addScaledVector(up, Math.sin(a) * .17 * rad + .02)
      .addScaledVector(fwd, -.3 + r() * .42);
    c.y = Math.max(c.y, .05);
    const size = .75 + r() * .55, roll = (r() - .5) * .35, yaw = (r() - .5) * .9;
    const q = new T.Quaternion().setFromEuler(new T.Euler(0, CAM_AZ + yaw, roll, 'YXZ'));
    return { c, w: .15 * size, h: .084 * size, x: new T.Vector3(1, 0, 0).applyQuaternion(q), y: new T.Vector3(0, 1, 0).applyQuaternion(q), order: r(), sil: randomSilhouette(r) };
  });
  const v = new T.Vector3();
  for (let k = 0; k < N; k++) {
    const f = frames[k % F];
    let u = 0, w = 0;
    if (r() < .07) { // frame border
      const e = r(), side = Math.floor(r() * 4);
      u = side < 2 ? e : side === 2 ? 0 : 1; w = side < 2 ? side : e;
    } else {
      for (let tries = 0; tries < 12; tries++) {
        u = r(); w = r();
        if (r() < .1 + .9 * silhouetteAt(f.sil, u, w)) break;
      }
      u = (Math.floor(u * 64) + .5) / 64 + (r() - .5) * .004; // pixel grid
      w = (Math.floor(w * 36) + .5) / 36 + (r() - .5) * .006;
    }
    v.copy(f.c).addScaledVector(f.x, (u - .5) * f.w).addScaledVector(f.y, (w - .5) * f.h);
    start.set([v.x, v.y, v.z], k * 3);
    rnd[k * 4] = f.order * .55 + r() * .45;      // frames dissolve in turn, pixel by pixel
    rnd[k * 4 + 1] = .7 + r() * .6;
    rnd[k * 4 + 2] = r();
    rnd[k * 4 + 3] = .55 + r() * .45;
  }
  const phase = makePhase(start, ghostPts, rnd, 0x7d7972, 0x4a4743, .6, .22, 2.1);
  // the frames themselves: faint white cards with a thin outline, dissolving as their points leave
  const plane = new T.PlaneGeometry(1, 1), edge = new T.EdgesGeometry(plane);
  const cards = new T.Group(); cards.name = 'p01_frames';
  for (const f of frames) {
    const g = new T.Group();
    const fill = new T.Mesh(plane, new T.MeshBasicMaterial({ color: 0xd6d4cf, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide }));
    const line = new T.LineSegments(edge, new T.LineBasicMaterial({ color: 0x55544f, transparent: true, opacity: 0, depthWrite: false }));
    fill.renderOrder = 8; line.renderOrder = 9;
    g.add(fill, line);
    g.position.copy(f.c); g.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(f.x, f.y, f.x.clone().cross(f.y)));
    g.scale.set(f.w, f.h, 1);
    g.userData.order = f.order;
    cards.add(g);
  }
  phase.points.add(cards);
  return phase;
}
/** Card opacity: fade in, then dissolve while the frame's points leave (see the stagger in buildPhaseA). */
function updateCards(ph: Phase, fadeIn: number, k: number) {
  const cards = ph.points.getObjectByName('p01_frames');
  if (!cards) return;
  for (const g of cards.children) {
    const o = g.userData.order as number;
    const a = fadeIn * (1 - T.MathUtils.smoothstep(k, o * .33, o * .33 + .3));
    const [fill, line] = g.children as [T.Mesh, T.LineSegments];
    (fill.material as T.MeshBasicMaterial).opacity = .32 * a;
    (line.material as T.LineBasicMaterial).opacity = .6 * a;
    g.visible = a > .002;
  }
}

/** Phase B: ghost samples (final pose) → Prima 1 surface, paired by rank along the hand's finger axis. */
function buildPhaseB(ghostPts: Float32Array, primaPts: Float32Array, origin: T.Vector3, axis: T.Vector3): Phase {
  const r = rng(11);
  const key = (p: Float32Array) => {
    const k = new Float64Array(N);
    for (let i = 0; i < N; i++) k[i] = (p[i * 3] - origin.x) * axis.x + (p[i * 3 + 1] - origin.y) * axis.y + (p[i * 3 + 2] - origin.z) * axis.z;
    return k;
  };
  const order = (k: Float64Array) => Array.from({ length: N }, (_, i) => i).sort((a, b) => k[a] - k[b]);
  const gk = key(ghostPts), pk = key(primaPts);
  const go = order(gk), po = order(pk);
  // random buffer order so any prefix (lite mode) is a uniform subset
  const perm = Array.from({ length: N }, (_, i) => i);
  for (let i = N - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  const start = new Float32Array(N * 3), end = new Float32Array(N * 3), rnd = new Float32Array(N * 4);
  for (let s = 0; s < N; s++) {
    const rank = perm[s], g = go[rank], p = po[rank];
    start[s * 3] = ghostPts[g * 3]; start[s * 3 + 1] = ghostPts[g * 3 + 1]; start[s * 3 + 2] = ghostPts[g * 3 + 2];
    end[s * 3] = primaPts[p * 3]; end[s * 3 + 1] = primaPts[p * 3 + 1]; end[s * 3 + 2] = primaPts[p * 3 + 2];
    rnd[s * 4] = rank / N * .6 + r() * .4;       // wrist first, fingertips last
    rnd[s * 4 + 1] = .75 + r() * .5;
    rnd[s * 4 + 2] = r();
    rnd[s * 4 + 3] = .6 + r() * .4;
  }
  return makePhase(start, end, rnd, 0x8a857d, 0x26272a, .55, .12, 1.8);
}

/** Area-weighted points on the visible link meshes of a robot actor (world space). */
function sampleActorSurface(a: Actor, n: number) {
  const root = a.rig.root;
  root.updateWorldMatrix(true, true);
  const visible = (o: T.Object3D) => { for (let x: T.Object3D | null = o; x && x !== root.parent; x = x.parent) if (!x.visible) return false; return true; };
  const tris: number[] = [];
  const va = new T.Vector3(), vb = new T.Vector3(), vc = new T.Vector3();
  root.traverse(o => {
    if (!(o instanceof T.Mesh) || !visible(o) || /^(marker_|illustrative_|abstract_|touch_)/.test(o.name)) return;
    const pos = o.geometry.attributes.position as T.BufferAttribute, idx = o.geometry.index;
    const count = idx ? idx.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      for (const [v, j] of [[va, 0], [vb, 1], [vc, 2]] as const) v.fromBufferAttribute(pos, idx ? idx.getX(i + j) : i + j).applyMatrix4(o.matrixWorld);
      tris.push(va.x, va.y, va.z, vb.x, vb.y, vb.z, vc.x, vc.y, vc.z);
    }
  });
  const tc = tris.length / 9, cum = new Float64Array(tc);
  let total = 0;
  for (let t = 0; t < tc; t++) {
    va.fromArray(tris, t * 9); vb.fromArray(tris, t * 9 + 3); vc.fromArray(tris, t * 9 + 6);
    total += vb.sub(va).cross(vc.sub(va)).length() / 2; cum[t] = total;
  }
  const r = rng(23), out = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const x = r() * total; let lo = 0, hi = tc - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < x) lo = m + 1; else hi = m; }
    let u = r(), w = r(); if (u + w > 1) { u = 1 - u; w = 1 - w; }
    const o = lo * 9;
    for (let j = 0; j < 3; j++) out[k * 3 + j] = tris[o + j] * (1 - u - w) + tris[o + 3 + j] * u + tris[o + 6 + j] * w;
  }
  return out;
}

/**
 * Frame-rate probe: call once per frame; returns fps after 50 real frame intervals, else null.
 * Intervals over 0.25 s (a paused deck, a load hitch) and stepped playback (~0 s) are not counted.
 */
export function fpsProbe() {
  let last = 0, n = 0, sum = 0;
  return () => {
    const now = performance.now(), d = (now - last) / 1000;
    last = now;
    if (d > .004 && d < .25) { n++; sum += d; }
    return n >= 50 ? n / sum : null;
  };
}

// Built once (all inputs are fixed: placement, poses, camera azimuth).
let phases: { a: Phase; b: Phase } | undefined;

/** Pose of a human clip at a time. */
function clipPose(g: GhostHand, name: string, t: number): HumanPose {
  g.player.hold(name, t);
  return { ...g.player.pose };
}

// ───────────────────────── page ─────────────────────────

export const p01: Page = {
  id: 'm-p01', chapter: '1', title: '开场 · 人类的经验，凝成一只手', theme: 'brand',
  revealEnd: 3.4,
  notes: '先不说话。画面上：很多人手视频里的动作，凝成一只人手，再凝成 Prima 1；指尖亮起的橙色，之后整场都代表力和触觉。\n等三行品牌主张和 logo 出完再开口，第一句："今天想和您聊一件事：模型越来越强以后，手会变成什么。"',
  html: () => `<div class="col center-left opening">
      <p class="claim" data-at="0">执灵巧之手</p>
      <p class="claim" data-at=".8">入生产之精微</p>
      <p class="claim" data-at="1.6">平生活之繁杂</p>
      <div class="logo" data-at="2.8">${logoSvg()}</div></div>`,
  enter(c) {
    const p = c.a.prima1;
    c.look({ ...CAM, dist: .74, el: .08 }, 0);
    c.look({ ...CAM }, 10);
    c.textStart = 1e9; // set once the sequence starts
    // Prima 1 at its final placement (hidden): palm toward PALM_AZ.
    c.cast({ prima1: { pos: [0, 0, 0] } }, 0);
    p.set({});
    p.hold('idle_breath', 0); p.update(1);
    p.holder.updateMatrixWorld(true);
    const z0 = new T.Vector3().setFromMatrixColumn(robotHandFrame(p), 2);
    const yaw = PALM_AZ - Math.atan2(z0.x, z0.z);
    c.cast({ prima1: { pos: [0, 0, 0], yaw } }, 0);
    p.holder.updateMatrixWorld(true);
    p.holder.visible = false;
    const dot = c.add(glowDot(.0042), p.rig.root.getObjectByName('FF1_tip')!);

    let started = false;
    const showPrima = () => { p.holder.visible = true; p.play([], 'idle_breath'); };
    // Safety net: if the kit never loads, still end on the solid hand and the brand lines.
    c.at(12, () => { if (!started) { showPrima(); c.textStart = c.t; } });

    // Wait for the whole kit (retarget configs too: robotHandFrame then uses the exact URDF palm frame).
    whenLoaded(c, [retargetReady('prima1') ? true : undefined], () => preloadModelKit().then(() => [true]), () =>
    useGhosts(c, [{ side: 'right' }], ([g]) => {
      started = true;
      const t0 = c.t;
      c.textStart = t0 + TL.text;
      g.skin = 0; g.skeleton = 0; g.jointDots = 0;
      const relaxed = clipPose(g, 'relaxed', 0);
      g.setPose(relaxed);
      overlayGhost(g, p);
      if (!phases) {
        const ms = performance.now();
        const finalPose = clipPose(g, 'fist_open', 2.6);
        g.setPose(finalPose);
        const gB = g.samplePoints(N).slice();
        g.setPose(relaxed);
        const gA = g.samplePoints(N).slice();
        const F = robotHandFrame(p);
        const axis = new T.Vector3().setFromMatrixColumn(F, 1).normalize(), origin = new T.Vector3().setFromMatrixPosition(F);
        phases = { a: buildPhaseA(gA), b: buildPhaseB(gB, sampleActorSurface(p, N), origin, axis) };
        console.debug(`p01: point cloud built in ${Math.round(performance.now() - ms)} ms`);
      }
      g.player.set(relaxed);
      const { a, b } = phases;
      const px = c.stage.renderer.getPixelRatio();
      for (const ph of [a, b]) { ph.mat.uniforms.uPx.value = px; ph.mat.uniforms.uOpacity.value = 0; ph.mat.uniforms.uK.value = 0; ph.geo.setDrawRange(0, lite ? N_LITE : N); }
      c.add(a.points); c.add(b.points);
      b.points.visible = false;

      // fps check while the first points move (real frame intervals; pauses and hitches are ignored)
      const fps = fpsProbe();
      let fistPlayed = false, primaShown = false;
      c.every(dt => {
        const t = c.t - t0;
        // ── phase A: frames → ghost shape
        a.mat.uniforms.uTime.value = c.t;
        a.mat.uniforms.uK.value = ramp(t, TL.gather);
        a.mat.uniforms.uOpacity.value = ramp(t, TL.frames) * (1 - ramp(t, TL.cloudOutA));
        a.points.visible = a.mat.uniforms.uOpacity.value > .001;
        updateCards(a, ramp(t, TL.frames), a.mat.uniforms.uK.value);
        if (t > .6 && t < 3.4 && !lite) {
          const f = fps();
          if (f !== null && f < 40) { lite = true; for (const ph of [a, b]) ph.geo.setDrawRange(0, N_LITE); console.info('p01: low frame rate, point cloud reduced to', N_LITE); }
        }
        // ── ghost
        const gin = ramp(t, TL.ghostIn), gout = ramp(t, TL.ghostOut);
        g.skin = .72 * gin * (1 - gout);
        g.skeleton = .9 * ramp(t, [TL.ghostIn[0] + .3, TL.ghostIn[1] + .3]) * (1 - gout);
        g.jointDots = g.skeleton;
        if (!fistPlayed && t >= TL.fist) { fistPlayed = true; g.play('fist_open', { idle: null, blend: .6 }); }
        if (fistPlayed) g.update(dt);
        // ── phase B: ghost → Prima 1
        b.mat.uniforms.uTime.value = c.t;
        b.mat.uniforms.uK.value = ramp(t, TL.flow);
        b.mat.uniforms.uOpacity.value = ramp(t, TL.cloudInB) * (1 - ramp(t, TL.cloudOutB));
        b.points.visible = b.mat.uniforms.uOpacity.value > .001;
        if (!primaShown && t >= TL.prima) { primaShown = true; showPrima(); }
        // ── orange fingertip
        const k = T.MathUtils.smoothstep(t, TL.glow, TL.glow + .7);
        dot.scale.setScalar(Math.max(k, .0001));
        dot.children[0].scale.setScalar(1 + .15 * Math.sin(c.t * 3));
      });
      (window as unknown as { __p01?: unknown }).__p01 = { a, b, ghost: g, t0, get lite() { return lite; } };
    }));
  },
};
