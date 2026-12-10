// 判断 · 手是模型的出口 (P3 ★). Design: 01_产品/模型公司客户介绍PPT_3D设计方案.md 第五节 P3.
// From P2's three-hand beat: Prima 1 moves live from its pedestal to the exit while Flex 2, Synca XFS and
// the plinths fade out (still of P2's last frame), then the river starts.
//
// Left: a river of thin translucent "video frame" cards (instanced, each a blurred grey hand silhouette,
// no real video) flows in from the far distance and condenses into a bundle of near-black human-motion
// trajectories (their wiggles are channels of the hand-authored human clips). The bundle runs through a
// thin "exit" ring in front of one Prima 1. Trajectories the hand can express go on into its fingertips
// and stay dark, with a slow pulse flowing along them, while the hand moves (retargeted human clips);
// the others break off at the ring, dim and fall. Whole page labelled 示意; nothing maps to a product or DOF.
import * as T from 'three';
import type { Page } from '../pages';
import type { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import type { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import type { Line2 } from 'three/addons/lines/Line2.js';
import {
  ClipPlayer, humanClipsNow, lineMaterial, polyline, preloadModelKit, retarget, retargetReady, robotHandFrame, segments,
  whenLoaded, type Channel, type HumanClipFile,
} from './kit';
import { fpsProbe } from './p01';
import { arriveFrom, fadeStill } from './handoff';
import './p03.css';

const query = new URLSearchParams(location.search);
const CARDS = 2400, CARDS_LITE = 900;
let lite = query.has('lite');

// ── composition (world metres) ──
const EXIT = new T.Vector3(-.105, .112, 0);  // centre of the exit ring (normal along +X)
const RING_R = .085;
const BUNDLE = new T.Vector3(-.64, .11, 0);  // where the river has become a bundle of trajectories
const RIVER = { p0: new T.Vector3(-2.1, .1, -.45), p1: new T.Vector3(-1.25, .1, .06), p2: BUNDLE.clone(), w: new T.Vector2(.075, .32) };
const PALM_AZ = -.75;                          // palm turned toward the incoming bundle (and a little to the camera)
const CAM_WIDE = { target: [-.5, .2, 0] as [number, number, number], az: .16, el: .06, dist: 1.6, shift: 200 };
const CAM_HAND = { target: [-.1, .15, 0] as [number, number, number], az: .35, el: .05, dist: .9, shift: 260 };

// ── timeline (seconds after t0) ──
const GROW = [.9, 3.3];      // trajectories grow from the bundle to the ring
const THROUGH = [3.1, 4.4];  // expressible ones continue into the fingertips
const MOVE = 3.6;            // the hand starts to move
const BREAK = 4.4;           // first break (then staggered)
const CLOSE = 6.4;           // camera settles on the hand
const FROM_P2 = { move: 1.6, camera: 2.4, fade: .8, river: [.5, 1.9] }; // hand-over from P2

const NTRAJ = 44, PRE = 40, POST = 16, SEG = PRE + POST;
const TIPS = ['TH1_tip', 'FF1_tip', 'MF1_tip', 'RF1_tip', 'LF1_tip'];
const CLIPS = ['twist_cap', 'cylinder_wrap', 'thumb_little_pinch', 'pick_flip_place'];
const WIGGLE: Channel[] = ['ix_mcp', 'md_pip', 'th_opp', 'rg_mcp', 'pk_pip', 'th_mcp', 'ix_pip', 'md_mcp', 'arch', 'th_abd', 'rg_pip', 'pk_mcp'];

function rng(seed: number) {
  return () => { seed |= 0; seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// ───────────────────────── frame cards (instanced) ─────────────────────────

/** 4×2 atlas of blurred hand silhouettes (white on black; the shader uses the red channel). */
function silhouetteAtlas() {
  const W = 1024, H = 256, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!, r = rng(5);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.filter = 'blur(7px)'; g.fillStyle = g.strokeStyle = '#fff'; g.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const ox = (i % 4) * 256, oy = Math.floor(i / 4) * 128;
    const cx = ox + 100 + r() * 56, cy = oy + 86 + r() * 16, tilt = (r() - .5) * .8, s = .8 + r() * .35;
    g.beginPath(); g.ellipse(cx, cy, 24 * s, 28 * s, tilt, 0, Math.PI * 2); g.fill();
    for (let f = 0; f < 5; f++) {
      const thumb = f === 0, a = tilt + (thumb ? -1.2 : -.42 + f * .21) + (r() - .5) * .2;
      const len = (thumb ? 36 : 48 + (f === 2 ? 8 : 0)) * s * (.4 + r() * .7);
      const bx = cx + Math.sin(a) * 18 * s, by = cy - Math.cos(a) * 20 * s;
      g.lineWidth = (thumb ? 14 : 11) * s;
      g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + Math.sin(a) * len, by - Math.cos(a) * len); g.stroke();
    }
    g.lineWidth = 30 * s; g.beginPath(); g.moveTo(cx, cy + 20 * s); g.lineTo(cx - Math.sin(tilt) * 30, cy + 64 * s); g.stroke(); // wrist
  }
  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.NoColorSpace; tex.generateMipmaps = true; tex.minFilter = T.LinearMipmapLinearFilter;
  return tex;
}

const CARD_VERT = /* glsl */`
attribute vec4 aA;  // lane y, lane z (-1..1), phase, speed
attribute vec4 aB;  // tile, roll, size, turn
uniform float uTime;
uniform vec3 uP0, uP1, uP2;
uniform vec2 uW;
varying vec2 vUv; varying float vA; varying float vTile;
void main() {
  float s = fract(aA.z + uTime * aA.w);
  vec3 c0 = uP0 + vec3(0.0, aA.x * uW.x, aA.y * uW.y);
  vec3 c1 = uP1 + vec3(0.0, aA.x * uW.x * 0.55, aA.y * uW.y * 0.45);
  vec3 c2 = uP2 + vec3(0.0, aA.x * 0.018, aA.y * 0.022);
  vec3 p = mix(mix(c0, c1, s), mix(c1, c2, s), s);
  p.y += sin(uTime * 1.7 + aA.z * 30.0) * 0.005 * (1.0 - s);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float size = 0.05 * aB.z * mix(1.0, 0.2, smoothstep(0.72, 1.0, s));
  float r = aB.y + sin(uTime * 0.7 + aA.z * 20.0) * 0.12;
  vec2 q = position.xy * vec2(size, size * 0.5625);
  q.x *= aB.w;
  mv.xy += vec2(q.x * cos(r) - q.y * sin(r), q.x * sin(r) + q.y * cos(r));
  gl_Position = projectionMatrix * mv;
  vUv = uv; vTile = aB.x;
  vA = smoothstep(0.0, 0.06, s) * (1.0 - smoothstep(0.82, 0.98, s));
}`;
const CARD_FRAG = /* glsl */`
uniform sampler2D uMap;
uniform float uOpacity;
varying vec2 vUv; varying float vA; varying float vTile;
void main() {
  vec2 uv = (vec2(mod(vTile, 4.0), floor(vTile / 4.0)) + vec2(vUv.x, 1.0 - vUv.y)) / vec2(4.0, 2.0);
  uv.y = 1.0 - uv.y;
  float sil = texture2D(uMap, uv).r;
  vec2 e = min(vUv, 1.0 - vUv);
  float border = 1.0 - smoothstep(0.0, 0.05, min(e.x, e.y * 1.7));
  vec3 c = mix(vec3(0.94, 0.935, 0.92), vec3(0.42, 0.41, 0.39), sil * 0.85);
  c = mix(c, vec3(0.33), border * 0.75);
  float a = (0.32 + 0.45 * sil + 0.45 * border) * vA * uOpacity;
  if (a < 0.004) discard;
  gl_FragColor = vec4(c, a);
}`;

let cardMesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial> | undefined;
function cards() {
  if (cardMesh) return cardMesh;
  const base = new T.PlaneGeometry(1, 1);
  const geo = new T.InstancedBufferGeometry();
  geo.index = base.index; geo.setAttribute('position', base.attributes.position); geo.setAttribute('uv', base.attributes.uv);
  const r = rng(3), A = new Float32Array(CARDS * 4), B = new Float32Array(CARDS * 4);
  const gauss = () => (r() + r() + r() - 1.5) / 1.5;
  for (let i = 0; i < CARDS; i++) {
    A.set([gauss(), gauss(), r(), .055 + r() * .03], i * 4);
    B.set([Math.floor(r() * 8), (r() - .5) * .5, .75 + r() * .5, .35 + r() * .65], i * 4);
  }
  geo.setAttribute('aA', new T.InstancedBufferAttribute(A, 4));
  geo.setAttribute('aB', new T.InstancedBufferAttribute(B, 4));
  geo.instanceCount = CARDS;
  geo.boundingSphere = new T.Sphere(new T.Vector3(-1, .2, -.4), 3);
  const mat = new T.ShaderMaterial({
    vertexShader: CARD_VERT, fragmentShader: CARD_FRAG, transparent: true, depthWrite: false,
    uniforms: {
      uTime: { value: 0 }, uOpacity: { value: 0 }, uMap: { value: silhouetteAtlas() },
      uP0: { value: RIVER.p0 }, uP1: { value: RIVER.p1 }, uP2: { value: RIVER.p2 }, uW: { value: RIVER.w },
    },
  });
  cardMesh = new T.Mesh(geo, mat);
  cardMesh.frustumCulled = false; cardMesh.renderOrder = 3; cardMesh.name = 'p03_cards';
  return cardMesh;
}

// ───────────────────────── trajectories ─────────────────────────

interface Traj { start: T.Vector3; ring: T.Vector3; dy: Float32Array; dz: Float32Array; lit: boolean; tip: string; tipOff: T.Vector3; delay: number; breakAt: number; phase: number }

/** Trajectory shapes from the human clips: two channels of one clip plotted along the path. */
function buildTrajectories(clips: HumanClipFile): Traj[] {
  const r = rng(17), out: Traj[] = [];
  const player = new ClipPlayer(clips.clips);
  let nBroken = 0;
  for (let i = 0; i < NTRAJ; i++) {
    const clip = CLIPS[i % CLIPS.length], dur = player.duration(clip);
    const ca = WIGGLE[i % WIGGLE.length], cb = WIGGLE[(i * 7 + 3) % WIGGLE.length];
    const va = new Float32Array(PRE + 1), vb = new Float32Array(PRE + 1);
    const t0 = r() * .3;
    for (let k = 0; k <= PRE; k++) {
      player.hold(clip, (t0 + k / PRE * (1 - t0)) * dur);
      va[k] = player.pose[ca] ?? 0; vb[k] = player.pose[cb] ?? 0;
    }
    const mean = (v: Float32Array) => v.reduce((s, x) => s + x, 0) / v.length;
    const ma = mean(va), mb = mean(vb), amp = .045 + r() * .03;
    const dy = va.map((x, k) => (x - ma) * amp * Math.pow(Math.sin(Math.PI * k / PRE), .8));
    const dz = vb.map((x, k) => (x - mb) * amp * 1.3 * Math.pow(Math.sin(Math.PI * k / PRE), .8));
    const lit = (i * 37) % NTRAJ >= 14; // 30 pass, 14 break — illustrative, no meaning per line
    const phi = r() * Math.PI * 2, rr = RING_R * (.25 + .6 * Math.sqrt(r()));
    out.push({
      start: BUNDLE.clone().add(new T.Vector3(0, (r() - .5) * .03, (r() - .5) * .04)),
      ring: EXIT.clone().add(new T.Vector3(0, Math.sin(phi) * rr, Math.cos(phi) * rr)),
      dy, dz, lit, tip: TIPS[i % TIPS.length], tipOff: new T.Vector3((r() - .5) * .004, (r() - .5) * .004, (r() - .5) * .004),
      delay: r() * .5, breakAt: lit ? 0 : BREAK + (nBroken++) * .13 + r() * .1, phase: r(),
    });
  }
  return out;
}

const INK = new T.Color(0x1c1c1c), PULSE = new T.Color(0x8a8883), DIM = new T.Color(0xc4c2bd), BG = new T.Color(0xeeedea);
const FAR = new T.Vector3(0, -60, 0);

// ───────────────────────── page ─────────────────────────

export const p03: Page = {
  id: 'm-p03', chapter: '3', title: '判断 · 手是模型的出口',
  notes: [
    '1:00 ｜ → 1 次｜这块您比我们熟：路线是先从人手视频、手套这类人类数据学，再用少量真机数据适配到一只具体的手。',
    '指左边：这些是人的动作，最后都要落到一只手上执行。',
    '指出口断掉的线：手做不出来的动作，模型在这部分学到的东西，到真机上用不上。',
    '收尾：手的能力，很大程度上限制了模型在真机上能做到什么程度。',
    '示意页：断线不对应任何产品或自由度；不说"我们的手能表达全部人手动作"。',
  ].join('\n'),
  html: () => `<div class="col">
      <p class="kicker"><i></i>03<span>/</span>判断</p>
      <h1 data-at="0">手，是模型的出口</h1>
      <p class="desc" data-at=".5">模型能学到多少，<br>由手能做出多少决定。</p></div>
      <p class="src"><span data-at="1">示意 · 视频帧与轨迹为示意，不对应任何具体产品或自由度</span></p>`,
  enter(c) {
    const p = c.a.prima1;
    const prev = arriveFrom('m-p02');
    const fromP2 = prev?.beat === 2 ? prev : null;
    // where P2 left the hand (pedestal) and how its fingers stood
    const left = { pos: p.holder.position.clone(), quat: p.holder.quaternion.clone(), scale: p.holder.scale.x };
    const fingers = fromP2 ? { ...p.rig.control.targets } : null;
    c.cast({ prima1: { pos: [0, 0, 0] } }, 0);
    p.set({});
    if (!fromP2) { p.hold('idle_breath', 0); p.update(1); }
    p.holder.updateMatrixWorld(true);
    const z0 = new T.Vector3().setFromMatrixColumn(robotHandFrame(p), 2);
    const exit = { pos: [0, 0, 0] as [number, number, number], yaw: PALM_AZ - Math.atan2(z0.x, z0.z) };
    if (fromP2) {
      p.holder.position.copy(left.pos); p.holder.quaternion.copy(left.quat); p.holder.scale.setScalar(left.scale);
      p.place(exit, FROM_P2.move);
      c.look(CAM_WIDE, FROM_P2.camera);
      fadeStill(c, fromP2.still, FROM_P2.fade);
    } else {
      c.cast({ prima1: exit }, 0);
      c.look({ ...CAM_WIDE, dist: 1.8, az: .1 }, 0);
      c.look(CAM_WIDE, 3);
    }
    p.play([], 'idle_breath');

    // the river runs from the first frame (pre-rolled so it is already full); after P2 it comes in a little later
    const cm = c.add(cards());
    cm.geometry.instanceCount = lite ? CARDS_LITE : CARDS;
    const roll = 9;
    c.every(() => {
      cm.material.uniforms.uTime.value = c.t + roll;
      cm.material.uniforms.uOpacity.value = T.MathUtils.smoothstep(c.t, ...(fromP2 ? FROM_P2.river : [0, .8]) as [number, number]);
    });
    // fps check (real frame intervals): fewer cards on a slow machine
    const fps = fpsProbe();
    c.every(() => {
      if (lite || c.t < .5 || c.t > 4) return;
      const f = fps();
      if (f !== null && f < 40) { lite = true; cm.geometry.instanceCount = CARDS_LITE; console.info('p03: low frame rate, cards reduced to', CARDS_LITE); }
    });

    // exit ring
    const ringPts: T.Vector3[] = [];
    for (let k = 0; k <= 72; k++) { const a = k / 72 * Math.PI * 2; ringPts.push(EXIT.clone().add(new T.Vector3(0, Math.sin(a) * RING_R, Math.cos(a) * RING_R))); }
    const ringMat = lineMaterial({ width: 1.4, color: 0x55544f, opacity: 0 });
    const ring = c.add(polyline(ringPts, ringMat)) as Line2;
    c.exit(() => { ringMat.dispose(); ring.geometry.dispose(); });

    whenLoaded(c, [retargetReady('prima1') && humanClipsNow() ? true : undefined], () => preloadModelKit().then(() => [true]), () => {
      const t0 = c.t;
      const clips = humanClipsNow()!;
      const trajs = buildTrajectories(clips);
      const mat = lineMaterial({ width: 1.3, color: 0xffffff });
      mat.vertexColors = true;
      const lines = c.add(segments(NTRAJ * SEG, mat)) as LineSegments2;
      const geo = lines.geometry as LineSegmentsGeometry;
      geo.setColors(new Float32Array(NTRAJ * SEG * 6));
      geo.instanceCount = NTRAJ * SEG;
      c.exit(() => { mat.dispose(); geo.dispose(); });
      const posArr = (geo.attributes.instanceStart as T.InterleavedBufferAttribute).data;
      const colArr = (geo.attributes.instanceColorStart as T.InterleavedBufferAttribute).data;

      // the hand follows human clips through retargeting
      const player = new ClipPlayer(clips.clips);
      player.play('relaxed');
      let moving = false;
      const cycle = () => player.play(['twist_cap', 'cylinder_wrap', 'thumb_little_pinch'], { idle: 'relaxed', blend: .7 });
      player.onEnd.push(name => { if (name === 'thumb_little_pinch') c.at(c.t + 1.6, cycle); });
      p.frozen = true;
      c.exit(() => { p.frozen = false; });
      const tipNode = Object.fromEntries(TIPS.map(n => [n, p.rig.root.getObjectByName(n)!]));
      const tipPos = Object.fromEntries(TIPS.map(n => [n, new T.Vector3()]));

      const a = new T.Vector3(), b = new T.Vector3(), q0 = new T.Vector3(), q1 = new T.Vector3(), q2 = new T.Vector3(), q3 = new T.Vector3();
      const ca = new T.Color(), cb = new T.Color();
      const pre = (tr: Traj, u: number, out: T.Vector3) => {
        const x = u * PRE, k = Math.min(PRE - 1, Math.floor(x)), f = x - k;
        out.lerpVectors(tr.start, tr.ring, u);
        out.y += tr.dy[k] + (tr.dy[k + 1] - tr.dy[k]) * f;
        out.z += tr.dz[k] + (tr.dz[k + 1] - tr.dz[k]) * f;
        return out;
      };
      const post = (v: number, out: T.Vector3) => { // cubic bezier q0..q3
        const w = 1 - v;
        return out.set(0, 0, 0).addScaledVector(q0, w * w * w).addScaledVector(q1, 3 * w * w * v).addScaledVector(q2, 3 * w * v * v).addScaledVector(q3, v * v * v);
      };
      const colour = (tr: Traj, u: number, t: number, dim: number, out: T.Color) => {
        const f = .5 + .5 * Math.sin(Math.PI * 2 * (u * 2.4 - t * .45 + tr.phase));
        out.copy(INK).lerp(PULSE, .55 * Math.pow(f, 6));
        return out.lerp(DIM, dim);
      };

      c.every(dt => {
        const t = c.t - t0;
        ringMat.opacity = .75 * T.MathUtils.smoothstep(t, .4, 1.6);
        // hand
        if (!moving && t >= MOVE) { moving = true; cycle(); }
        const pose = player.update(dt);
        const res = retarget(pose, 'prima1', 'right');
        p.rig.control.setPose(res.targets);
        if (fingers && c.t < .8) { // ease the fingers out of P2's pose instead of snapping
          const k = T.MathUtils.smoothstep(c.t, 0, .8), to = p.rig.control.targets;
          for (const n in to) if (n in fingers) to[n] = T.MathUtils.lerp(fingers[n], to[n], k);
        }
        Object.assign(p.rig.control.values, p.rig.control.targets); p.rig.control.update(0);
        p.holder.updateMatrixWorld(true);
        for (const n of TIPS) tipNode[n].getWorldPosition(tipPos[n]);

        const P = posArr.array as Float32Array, C = colArr.array as Float32Array;
        trajs.forEach((tr, i) => {
          const head = T.MathUtils.clamp((t - GROW[0] - tr.delay) / (GROW[1] - GROW[0] - .5), 0, 1);
          const head2 = tr.lit ? T.MathUtils.clamp((t - THROUGH[0] - tr.delay) / (THROUGH[1] - THROUGH[0] - .5), 0, 1) : 0;
          const tb = tr.lit ? -1 : t - tr.breakAt;           // seconds since this line broke
          const dimAll = tb > 0 ? T.MathUtils.smoothstep(tb, 0, 1.2) : 0;
          // post-ring curve into the fingertip
          q0.copy(tr.ring); q3.copy(tipPos[tr.tip]).add(tr.tipOff);
          q1.copy(tr.ring).add(a.set(.05, 0, 0));
          q2.copy(q3).lerp(tr.ring, .35).add(b.set(0, -.015, 0));
          for (let s = 0; s < SEG; s++) {
            const o = (i * SEG + s) * 6;
            let visible: boolean, u0: number, u1: number;
            if (s < PRE) {
              u0 = s / PRE; u1 = (s + 1) / PRE;
              visible = u1 <= head + 1e-6;
              pre(tr, u0, a); pre(tr, u1, b);
              colour(tr, u0, t, dimAll * .85, ca); colour(tr, u1, t, dimAll * .85, cb);
              if (tb > 0 && u0 >= .62) { // the piece at the exit breaks off and falls
                const fall = Math.max(0, tb - (1 - u0) * .25);
                const dy = -.5 * 1.6 * fall * fall, dx = .025 * fall;
                a.y += dy; b.y += dy; a.x += dx; b.x += dx;
                const fade = T.MathUtils.smoothstep(fall, .1, 1.3);
                ca.lerp(BG, fade); cb.lerp(BG, fade);
                if (fall > 1.5) visible = false;
              }
              // before it breaks, an unexpressible line stalls at the ring with a short flicker
              if (!tr.lit && tb <= 0 && u1 > .95 && head >= 1) { const fl = .5 + .5 * Math.sin(t * 20 + i); ca.lerp(DIM, .5 * fl); cb.lerp(DIM, .5 * fl); }
            } else {
              const v0 = (s - PRE) / POST, v1 = (s - PRE + 1) / POST;
              visible = tr.lit && v1 <= head2 + 1e-6;
              post(v0, a); post(v1, b);
              colour(tr, 1 + v0 * .4, t, 0, ca); colour(tr, 1 + v1 * .4, t, 0, cb);
            }
            if (!visible) { a.copy(FAR); b.copy(FAR); }
            P[o] = a.x; P[o + 1] = a.y; P[o + 2] = a.z; P[o + 3] = b.x; P[o + 4] = b.y; P[o + 5] = b.z;
            C[o] = ca.r; C[o + 1] = ca.g; C[o + 2] = ca.b; C[o + 3] = cb.r; C[o + 4] = cb.g; C[o + 5] = cb.b;
          }
        });
        posArr.needsUpdate = true; colArr.needsUpdate = true;
      });
      c.at(t0 + CLOSE - 2.4, () => c.look(CAM_HAND, 3.2));
      (window as unknown as { __p03?: unknown }).__p03 ={ trajs, cards: cm, get lite() { return lite; } };
    });
  },
};
