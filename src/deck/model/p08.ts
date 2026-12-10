// 第四关 · 数据采集：做一遍，就是一条数据. Design: 01_产品/模型公司客户介绍PPT_3D设计方案.md 第五节 P8.
// Left: the ghost hand (人手虚影) wearing the generic exoskeleton data glove (glove.glb pieces on its joints);
// right: Flex 2, both palm-down. A near-black particle stream flows glove → Flex 2 (mapping). The ghost does
// pick_flip_place; Flex 2 follows through retarget (wrist turn and travel go to its holder, like an arm would)
// and picks a small block. Every frame Flex 2's state becomes a thin slice pushed out behind it — a 3D data
// ribbon (joint angles = grey bars, tactile = orange tiles, camera = grey thumbnail). An orange timestamp blade
// stands across the ribbon and lights the slice passing through it (三路对齐, 示意). Then the ribbon folds into a
// data block that flies onto a shelf; the camera pulls back to a data wall: "1 条数据 · 关节 + 触觉 + 视觉".
// Live mode: press L — the webcam (MediaPipe, src/input/camera.ts) drives the ghost and Flex 2 and a ~6 s
// "own" episode is recorded the same way. No camera / denied / no hand for 2 s → built-in clip, small status line.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Page } from '../pages';
import { ORANGE, ease, smooth, type Actor, type Cam } from '../engine';
import { ORANGE_30 } from '../../brand/tokens';
import { CameraTracker } from '../../input/camera';
import {
  ClipPlayer, FLEX_HUMAN_SCALE, GhostHand, dataBlock, gateBadge, gateDone, humanClipsNow, jointIndex,
  liveHandQuaternion, poseFromMeasurement, preloadModelKit, retarget, retargetReady, robotHandFrame,
  useGhosts, useHands, whenLoaded, wristTransform, type HandJoint, type HumanPose,
} from './kit';
import './p08.css';

// ───────────────────────── assets ─────────────────────────
let glove: T.Object3D | undefined;
let gloveLoad: Promise<T.Object3D> | undefined;
const loadGlove = () => gloveLoad ??= new GLTFLoader().loadAsync('./xynova/model/props/glove.glb').then(g => glove = g.scene);
const isModelDeck = () => new URLSearchParams(location.search).get('v') === 'model' || (window as unknown as { __XYNOVA_VARIANT__?: string }).__XYNOVA_VARIANT__ === 'model';
if (isModelDeck()) { void loadGlove(); void preloadModelKit({ hands: [{ model: 'flex2', slot: 0 }] }); }

// ───────────────────────── layout (metres) ─────────────────────────
/** Palm-down hand frame: thumb side +X (toward Flex 2), fingers +Z (toward the viewer), palm −Y. */
const DOWN = new T.Matrix4().makeBasis(new T.Vector3(1, 0, 0), new T.Vector3(0, 0, 1), new T.Vector3(0, -1, 0));
const GHOST_AT = new T.Vector3(-.16, .2, .06);
const FLEX_AT = new T.Vector3(.12, .2, -.04);
const CUBE = .022;
const CLIP = 'pick_flip_place', CLIP_LEN = 5, GRAB = 1.15, DROP = 3.85;
const CAM_MAIN: Cam = { target: [.12, .15, -.12], az: -.2, el: .4, dist: 1.2, shift: 300 };
const CAM_WALL: Cam = { target: [.24, .33, -.5], az: -.12, el: .12, dist: 2.3, shift: 260 };

// ribbon
const MAXS = 90, RATE = 15, SP = .005, SW = .12, SH = .042, TEXW = 10;
const RIB_FROM = new T.Vector3(.16, -.02, -.08); // relative to FLEX_AT
const RIB_DIR = new T.Vector3(.6, 0, -.8).normalize();
const BLADE_AGE = 14;
const BLOCK = .07, WALL_BLOCK = .06;
// wall
const WALL = { cols: 18, rows: 9, x0: -.42, dx: .078, y0: .06, dy: .07, z: -1 };
const FREE_SLOTS: [number, number][] = [[5, 11], [5, 12], [4, 11], [6, 11], [4, 12], [6, 12]];

// ───────────────────────── slice shader ─────────────────────────
const SLICE_VS = `
  attribute float aRow, aFade, aHi; varying vec2 vUv; varying float vRow, vFade, vHi;
  void main(){ vUv = uv; vRow = aRow; vFade = aFade; vHi = aHi;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }`;
const SLICE_FS = `
  uniform sampler2D uData; uniform vec3 uOrange; varying vec2 vUv; varying float vRow, vFade, vHi;
  float D(int k){ int t = k / 4; return texelFetch(uData, ivec2(t, int(vRow + .5)), 0)[k - t * 4]; }
  float box(vec2 p, vec2 a, vec2 b){ return step(a.x, p.x) * step(p.x, b.x) * step(a.y, p.y) * step(p.y, b.y); }
  float frame(vec2 p, vec2 a, vec2 b, float w){ return box(p, a, b) * (1. - box(p, a + w, b - w)); }
  void main(){
    vec2 p = vUv;
    vec4 col = vec4(1., 1., 1., .42);                                   // card
    col = mix(col, vec4(.55, .55, .53, .8), frame(p, vec2(0.), vec2(1.), .012));
    vec2 a0 = vec2(.03, .12), b0 = vec2(.32, .88), a1 = vec2(.355, .12), b1 = vec2(.645, .88), a2 = vec2(.68, .12), b2 = vec2(.97, .88);
    // joint angles: grey bars
    if (box(p, a0, b0) > 0.) {
      vec2 q = (p - a0) / (b0 - a0); float x = q.x * 19.; int i = int(x); float f = fract(x);
      float on = step(.18, f) * step(f, .82) * step(q.y, .05 + .95 * D(i));
      col = mix(vec4(.93, .93, .92, .55), vec4(.5, .5, .49, .95), on);
    }
    // tactile: 5 digits × 3 segments + palm, orange by pressure
    if (box(p, a1, b1) > 0.) {
      vec2 q = (p - a1) / (b1 - a1); col = vec4(.95, .94, .93, .55);
      if (q.y > .34) { float x = q.x * 5., y = (q.y - .34) / .66 * 3.; int c = int(x), r = int(y);
        float g = step(.12, fract(x)) * step(fract(x), .88) * step(.1, fract(y)) * step(fract(y), .9);
        float v = D(20 + c * 3 + r); col = mix(col, vec4(mix(vec3(.94, .89, .86), uOrange, smoothstep(.04, .6, v)), .95), g); }
      else if (q.y > .06 && q.y < .26 && q.x > .06 && q.x < .94) { float v = D(35); col = vec4(mix(vec3(.94, .89, .86), uOrange, smoothstep(.04, .6, v)), .95); }
    }
    // camera thumbnail: grey scene, darker block, finger silhouettes
    if (box(p, a2, b2) > 0.) {
      vec2 q = (p - a2) / (b2 - a2);
      float g = .80 - .08 * q.y;
      vec2 c = vec2(D(36), D(37)); float s = .06 + .22 * D(38);
      float blob = box(q, c - s, c + s);
      float cl = D(39);
      float fl = box(q, vec2(.0, .0), vec2(.16 + .16 * cl, .34)) + box(q, vec2(.84 - .16 * cl, .0), vec2(1., .30));
      g = mix(g, .42, blob); g = mix(g, .62, min(fl, 1.));
      col = vec4(vec3(g), .92);
    }
    if (vHi > .5) {
      float e = frame(p, a0 - .012, b0 + .012, .012) + frame(p, a1 - .012, b1 + .012, .012) + frame(p, a2 - .012, b2 + .012, .012);
      col = mix(col, vec4(uOrange, 1.), min(e, 1.));
    }
    gl_FragColor = vec4(col.rgb, col.a * vFade);
    if (gl_FragColor.a < .01) discard;
  }`;

// ───────────────────────── glove on the ghost ─────────────────────────
interface Piece { obj: T.Object3D; joint: number; scale: number }
function dressGhost(g: GhostHand, src: T.Object3D) {
  const group = new T.Group(); group.name = 'glove';
  const pieces: Piece[] = [];
  const add = (node: string, joint: HandJoint, scale = 1) => {
    const o = src.getObjectByName(node)!.clone(true);
    o.position.set(0, 0, 0); o.matrixAutoUpdate = false;
    o.traverse(m => { if (m instanceof T.Mesh) { m.castShadow = true; m.renderOrder = 5; } });
    group.add(o); pieces.push({ obj: o, joint: jointIndex(joint), scale });
  };
  add('glove_back', 'wrist'); add('glove_wrist', 'wrist');
  const FING: [string, number][] = [['index', 1], ['middle', 1.02], ['ring', .95], ['pinky', .84]];
  for (const [f, s] of FING) {
    add('glove_ring_prox', `${f}-finger-phalanx-proximal` as HandJoint, s);
    add('glove_ring_mid', `${f}-finger-phalanx-intermediate` as HandJoint, s * .95);
    add('glove_tip', `${f}-finger-phalanx-distal` as HandJoint, s * .95);
  }
  add('glove_thumb_ring', 'thumb-phalanx-proximal', 1);
  add('glove_tip', 'thumb-phalanx-distal', 1.05);
  g.wrist.add(group);
  const R = new T.Matrix4().makeRotationX(-Math.PI / 2), S = new T.Matrix4();
  return () => { for (const p of pieces) p.obj.matrix.multiplyMatrices(g.joints[p.joint], R).multiply(S.makeScale(p.scale, p.scale, p.scale)); };
}

// ───────────────────────── page ─────────────────────────
type Phase = 'pre' | 'rec' | 'fold' | 'fly' | 'wall';
type Source = 'clip' | 'live';
const setJoints = (a: Actor, pose: Record<string, number>) => {
  a.rig.control.setPose(pose); Object.assign(a.rig.control.values, a.rig.control.targets); a.rig.control.update(0);
};
const ROT_MAX = 1.75;

export const p08: Page = {
  id: 'm-p08', chapter: '7', title: '第四关 · 数据采集',
  notes: [
    '左边是戴着通用数据手套的人手虚影，右边是 Flex 2。中间这股细点流，表示人手的动作映射到机器手上。',
    '人做一遍"拿起、翻转、放下"，Flex 2 同步跟着做。每一帧，机器手的状态变成一片薄层往后挤，长成一条数据带：每片里有关节角（灰条）、触觉（橙色小图）、相机画面（灰色缩略图）。橙色的"刀"竖着切过数据带，表示三路数据按同一时刻对在一起——这一块是示意。',
    '做完，这条数据折成一个数据块，放上架子。镜头拉开，架子上已经有很多块：这就是数据墙。一句话：做一遍，就是一条数据。',
    '讲稿：真机遥操作用的是数据手套，已经适配 Manus；其他手套可以通过 SDK 接进来。',
    '现场互动（可选）：带了摄像头时按 L，请老板举起一只手，3D 里的人手和 Flex 2 跟着他的手动，约 6 秒后生成一条"他自己的数据"放上数据墙；再按 L 可以再录一条。没有摄像头、没授权、或 2 秒内没看到手，会自动播内置示范，左下角有一行小字。翻页时摄像头自动关闭。',
    '边界：摄像头只是 3D 演示，不能说成"我们的产品可以用摄像头遥操作"。不说"一键导出"，不报数据格式（录制格式和三路同步研发还在定）。手套是通用造型，不是 Manus。',
  ].join('\n'),
  html: () => `<div class="col">
      <p class="kicker"><i></i>08<span>/</span>第四关 · 数据采集</p>
      <h1 data-at="0">做一遍，<br>就是一条数据</h1>
      <p class="desc" data-at=".4">人手示范一遍，机器手同步做一遍。</p>
      <p class="desc strong p8-land">1 条数据 · 关节 + 触觉 + 视觉</p>
    </div>
    <p class="p8-status"></p>
    <p class="src"><span data-at="0">数据手套为通用造型 · 数据带、时间戳刀与数据块为示意 · 摄像头互动仅为 3D 演示</span><em data-at="0">示意</em></p>`,
  enter(c) {
    const badge = gateBadge(c, 4);
    // clear the stage at once: a 1 s exit tween slid P7's Flex 2 across the new camera view
    c.cast({}, 0);
    c.look(CAM_MAIN, 1.2);
    c.textStart = .6;
    const status = c.layer.querySelector<HTMLElement>('.p8-status')!;
    const landEl = c.layer.querySelector<HTMLElement>('.p8-land')!;
    const say = (s: string) => { status.textContent = s; status.classList.toggle('in', !!s); };

    // ── live webcam (L key) ──
    let tracker: CameraTracker | null = null;
    let liveSince = 0;          // page time the tracker started running
    let source: Source = 'clip';
    /** Start another live episode if a hand is in view (set once the scene is built). */
    let again = () => false;
    const stopCamera = () => { tracker?.stop(); tracker = null; };
    c.exit(stopCamera);
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || (e.key !== 'l' && e.key !== 'L')) return;
      e.preventDefault();
      if (!tracker) startCamera();
      else if (tracker.state === 'running') { liveSince = c.t; if (!again()) say('请对着摄像头举起一只手'); }
    };
    addEventListener('keydown', onKey);
    c.exit(() => removeEventListener('keydown', onKey));
    function startCamera() {
      const t = new CameraTracker();
      tracker = t;
      say('正在打开摄像头…');
      void t.start().then(() => {
        if (tracker !== t) { t.stop(); return; }
        liveSince = c.t; say('请对着摄像头举起一只手');
      }).catch(() => {
        if (tracker === t) { t.stop(); tracker = null; }
        say('未检测到摄像头 · 播放内置示范');
      });
    }

    whenLoaded(c, [glove, retargetReady('flex2') ? glove : undefined], () => Promise.all([loadGlove(), preloadModelKit()]).then(() => [glove!, glove!]), () => {
      useGhosts(c, [{ side: 'right' }], ([g]) => useHands(c, [{ model: 'flex2', slot: 0 }], ([f]) => build(g, f)));
    });

    function build(g: GhostHand, f: Actor) {
      // ── ghost + glove ──
      const Bg = DOWN.clone().setPosition(GHOST_AT);
      Bg.decompose(g.holder.position, g.holder.quaternion, g.holder.scale);
      g.skin = .5;
      const dress = dressGhost(g, glove!);
      g.play('relaxed');
      // ── Flex 2 ──
      f.place({ pos: [0, 0, 0] }, 0);
      f.frozen = true;
      f.rig.mount.quaternion.setFromEuler(new T.Euler(0, -Math.PI * .48, 0)); f.rig.mount.position.y = .004;
      f.holder.position.set(0, 0, 0); f.holder.quaternion.identity(); f.holder.scale.setScalar(1);
      setJoints(f, {});
      f.set({ heat: true });
      const Linv = robotHandFrame(f).clone().invert();
      const Bf = DOWN.clone().setPosition(FLEX_AT);
      const W = new T.Matrix4(), M = new T.Matrix4(), qLive = new T.Quaternion(), one = new T.Vector3(1, 1, 1);
      /** Drive Flex 2 from a human pose (clip: wrist travel/turn → holder; live: palm rotation → holder). */
      const follow = (pose: HumanPose, live: T.Quaternion | null) => {
        const res = retarget(pose, 'flex2', 'right');
        setJoints(f, res.targets);
        if (live) W.makeRotationFromQuaternion(live);
        else {
          const k = FLEX_HUMAN_SCALE, r = res.wristResidual;
          const w = wristTransform({ wr_flex: r.flex, wr_dev: r.dev, wr_rot: r.rot, tx: (pose.tx ?? 0) * k, ty: (pose.ty ?? 0) * k, tz: (pose.tz ?? 0) * k }, 'right');
          W.compose(w.pos, w.quat, one);
        }
        M.copy(Bf).multiply(W).multiply(Linv);
        M.decompose(f.holder.position, f.holder.quaternion, f.holder.scale);
        f.holder.updateWorldMatrix(true, true);
        return res;
      };
      const node = (n: string) => f.rig.root.getObjectByName(n)!;
      const tips = ['TH1_tip', 'FF1_tip', 'MF1_tip'].map(node);
      const pinch = (out: T.Vector3) => {
        const a = tips[0].getWorldPosition(new T.Vector3()), b = tips[1].getWorldPosition(new T.Vector3()).add(tips[2].getWorldPosition(new T.Vector3())).multiplyScalar(.5);
        return out.copy(a).add(b).multiplyScalar(.5);
      };
      const handQ = (out: T.Quaternion) => { const F = robotHandFrame(f); return out.setFromRotationMatrix(F); };

      // ── the block Flex 2 picks, and its two stands (solved from the clip at grab / drop time) ──
      const probe = new ClipPlayer(humanClipsNow()!.clips);
      const at = (t: number) => { probe.hold(CLIP, t); follow(probe.pose, null); return { p: pinch(new T.Vector3()), q: handQ(new T.Quaternion()) }; };
      const grab = at(GRAB), drop = at(DROP);
      const qRel = grab.q.clone().invert();           // block axis-aligned when picked up
      const dropQ = drop.q.clone().multiply(qRel);
      const snapQ = snapFlat(dropQ);
      const cubeMat = new T.MeshStandardMaterial({ color: 0xcdb89a, roughness: .6 });
      const cubeGeo = new RoundedBoxGeometry(CUBE, CUBE, CUBE, 2, .003);
      const cube = c.add(new T.Mesh(cubeGeo, cubeMat)); cube.castShadow = cube.receiveShadow = true;
      const standMat = new T.MeshStandardMaterial({ color: 0xd9d8d4, roughness: .7 });
      const standGeo = new T.CylinderGeometry(.022, .026, 1, 40);
      const stands = [grab.p, drop.p].map(p => {
        const s = c.add(new T.Mesh(standGeo, standMat));
        const top = p.y - CUBE / 2;
        s.scale.y = top; s.position.set(p.x, top / 2, p.z); s.castShadow = s.receiveShadow = true;
        return s;
      });
      const dropRest = drop.p.clone();
      c.exit(() => { cubeMat.dispose(); cubeGeo.dispose(); standMat.dispose(); standGeo.dispose(); });

      // ── particle stream glove → Flex 2 ──
      const NP = 120;
      const pPos = new Float32Array(NP * 3), seeds = Float32Array.from({ length: NP * 2 }, (_, i) => fract(Math.sin(i * 91.7) * 4375.5));
      const pGeo = new T.BufferGeometry(); pGeo.setAttribute('position', new T.BufferAttribute(pPos, 3));
      const pMat = new T.PointsMaterial({ color: 0x262626, size: 3.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false });
      const stream = c.add(new T.Points(pGeo, pMat)); stream.frustumCulled = false; stream.renderOrder = 9;
      c.exit(() => { pGeo.dispose(); pMat.dispose(); });

      // ── data ribbon ──
      const data = new Float32Array(TEXW * MAXS * 4);
      const tex = new T.DataTexture(data, TEXW, MAXS, T.RGBAFormat, T.FloatType); tex.needsUpdate = true;
      const sGeo = new T.PlaneGeometry(SW, SH);
      const aRow = new T.InstancedBufferAttribute(new Float32Array(MAXS), 1), aFade = new T.InstancedBufferAttribute(new Float32Array(MAXS), 1), aHi = new T.InstancedBufferAttribute(new Float32Array(MAXS), 1);
      sGeo.setAttribute('aRow', aRow); sGeo.setAttribute('aFade', aFade); sGeo.setAttribute('aHi', aHi);
      const sMat = new T.ShaderMaterial({ vertexShader: SLICE_VS, fragmentShader: SLICE_FS, transparent: true, depthWrite: false, side: T.DoubleSide,
        uniforms: { uData: { value: tex }, uOrange: { value: new T.Color(ORANGE) } } });
      const ribbon = c.add(new T.InstancedMesh(sGeo, sMat, MAXS)); ribbon.count = 0; ribbon.frustumCulled = false; ribbon.renderOrder = 7;
      c.exit(() => { sGeo.dispose(); sMat.dispose(); tex.dispose(); ribbon.dispose(); });
      const ribO = FLEX_AT.clone().add(RIB_FROM);
      const n = RIB_DIR.clone().negate();                                  // slice faces the viewer
      const xs = new T.Vector3(0, 1, 0).cross(n).normalize(), ys = n.clone().cross(xs).normalize();
      const sliceQ = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(xs, ys, n));
      const blockQ = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(RIB_DIR, ys, RIB_DIR.clone().cross(ys).normalize()));
      // timestamp blade: orange outline + faint fill, standing across the ribbon
      const blade = new T.Group();
      const bw = SW * 1.12, bh = SH * 1.5;
      const bladeFill = new T.Mesh(new T.PlaneGeometry(bw, bh), new T.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: .1, depthWrite: false, side: T.DoubleSide }));
      const bladeEdge = new T.LineSegments(new T.EdgesGeometry(new T.PlaneGeometry(bw, bh)), new T.LineBasicMaterial({ color: ORANGE, transparent: true }));
      bladeFill.renderOrder = 8; bladeEdge.renderOrder = 8;
      blade.add(bladeFill, bladeEdge); blade.quaternion.copy(sliceQ); blade.visible = false;
      c.add(blade);
      c.exit(() => { bladeFill.geometry.dispose(); (bladeFill.material as T.Material).dispose(); bladeEdge.geometry.dispose(); (bladeEdge.material as T.Material).dispose(); });

      // ── data wall ──
      const proto = dataBlock(1);
      const shellGeo = (proto.children[0] as T.Mesh).geometry;
      const wallMat = new T.MeshStandardMaterial({ color: 0xc6c5c1, roughness: .55, metalness: 0 });
      const slots: [number, number][] = [];
      for (let r = 0; r < WALL.rows; r++) for (let k = 0; k < WALL.cols; k++) if (!FREE_SLOTS.some(([a, b]) => a === r && b === k)) slots.push([r, k]);
      const wall = c.add(new T.InstancedMesh(shellGeo, wallMat, slots.length));
      const slotPos = (r: number, k: number, out = new T.Vector3()) => out.set(WALL.x0 + k * WALL.dx, WALL.y0 + r * WALL.dy, WALL.z);
      const m4 = new T.Matrix4(), v = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3();
      slots.forEach(([r, k], i) => wall.setMatrixAt(i, m4.compose(slotPos(r, k, v), q.identity(), s.setScalar(WALL_BLOCK))));
      wall.castShadow = true; wall.renderOrder = 4;
      const shelfGeo = new T.BoxGeometry(WALL.cols * WALL.dx + .04, .005, .07), shelfMat = new T.MeshStandardMaterial({ color: 0xd6d5d1, roughness: .7 });
      const shelves = c.add(new T.InstancedMesh(shelfGeo, shelfMat, WALL.rows));
      for (let r = 0; r < WALL.rows; r++) shelves.setMatrixAt(r, m4.makeTranslation(WALL.x0 + (WALL.cols - 1) * WALL.dx / 2, WALL.y0 + r * WALL.dy - WALL_BLOCK * .31 - .003, WALL.z));
      shelves.receiveShadow = true;
      const landed: T.Group[] = [];
      c.exit(() => { wallMat.dispose(); wall.dispose(); shelfGeo.dispose(); shelfMat.dispose(); shelves.dispose(); });

      // ── episode state ──
      let phase: Phase = 'pre', recStart = 1.2, recLen = CLIP_LEN, phaseT = 0, emitted = 0, lastEmit = 0, episode = 0;
      let block: T.Group | null = null;
      const foldFrom = new T.Vector3(), flyTo = new T.Vector3();
      let held = false, settleT = -1;
      const cubeQ = new T.Quaternion(), cubeFromQ = new T.Quaternion(), cubeFromP = new T.Vector3();
      const resetCube = () => { held = false; settleT = -1; cube.position.copy(grab.p); cube.quaternion.identity(); };
      resetCube();
      const startCycle = (src: Source, lead: number) => {
        source = src; phase = 'pre'; recStart = c.t + lead; recLen = src === 'live' ? 6 : CLIP_LEN;
        emitted = 0; ribbon.count = 0; landEl.classList.remove('in'); resetCube();
        if (src === 'clip') g.play('relaxed', { blend: .4 });
      };
      startCycle('clip', 1.2);
      const liveState = { present: false };
      again = () => {
        if (!liveState.present || phase === 'fold' || phase === 'fly') return false;
        say('摄像头手势 · 正在录一条'); startCycle('live', .3); return true;
      };
      c.exit(() => { for (const b of landed) b.traverse(o => { if (o instanceof T.Mesh || o instanceof T.LineSegments) (o.material as T.Material).dispose(); }); });

      // per-frame state → slice row
      const jointNames = f.rig.control.config.joints.filter(j => j.type === 'revolute' && !j.mimic).map(j => j.name);
      const lim = jointNames.map(n => f.rig.control.config.joints.find(j => j.name === n)!.limit!);
      const DIGIT: Record<string, number> = { TH: 0, FF: 1, MF: 2, RF: 3, LF: 4 };
      const tact = f.tactile.map(m => {
        const mm = /touch_([A-Z]{2})(\d)_Link/.exec(m.name);
        return { m, slot: mm ? 20 + DIGIT[mm[1]] * 3 + (3 - Number(mm[2])) : 35 };
      });
      const camLink = node('Wrist_Camera_Link');
      const light = new T.Color(ORANGE_30), hot = new T.Color(ORANGE), box = new T.Box3(), bp = new T.Vector3(), bq = new T.Vector3();
      const touchedMats = new Set<T.MeshStandardMaterial>();
      c.exit(() => { for (const m of touchedMats) m.emissive?.setRGB(0, 0, 0); });
      const tvals = new Float32Array(16);
      const sense = () => {
        box.setFromObject(cube);
        tvals.fill(0);
        for (const { m, slot } of tact) {
          m.geometry.boundingSphere ?? m.geometry.computeBoundingSphere();
          bp.copy(m.geometry.boundingSphere!.center); m.localToWorld(bp);
          box.clampPoint(bp, bq);
          const k = 1 - T.MathUtils.clamp((bp.distanceTo(bq) - .003) / .014, 0, 1);
          tvals[slot - 20] = Math.max(tvals[slot - 20], k);
          const mat = m.material as T.MeshStandardMaterial;
          mat.color.copy(light).lerp(hot, k); mat.emissive?.copy(hot).multiplyScalar(k * .5); touchedMats.add(mat);
        }
      };
      const writeRow = (row: number) => {
        const o = row * TEXW * 4, vals = f.rig.control.values;
        for (let i = 0; i < 20; i++) data[o + i] = i < jointNames.length ? T.MathUtils.clamp((vals[jointNames[i]] - lim[i].lower) / (lim[i].upper - lim[i].lower), 0, 1) : 0;
        for (let i = 0; i < 16; i++) data[o + 20 + i] = tvals[i];
        // what the wrist camera sees (illustrative): the block's direction in the camera frame
        camLink.updateWorldMatrix(true, false);
        const lc = cube.getWorldPosition(new T.Vector3()).applyMatrix4(camLink.matrixWorld.clone().invert());
        const fwd = Math.max(lc.y, .02);
        data[o + 36] = T.MathUtils.clamp(.5 + lc.x / fwd * .8, .1, .9);
        data[o + 37] = T.MathUtils.clamp(.5 - lc.z / fwd * .8, .1, .9);
        data[o + 38] = T.MathUtils.clamp(.03 / fwd, 0, 1);
        data[o + 39] = T.MathUtils.clamp(((vals.FF3 ?? 0) + (vals.MF3 ?? 0)) / 2.4, 0, 1);
        tex.needsUpdate = true;
      };
      const pathAt = (age: number, out: T.Vector3) => out.copy(ribO).addScaledVector(RIB_DIR, age * SP);

      const dbg = {
        /** Screen bounds (deck px) of the main subjects, for layout checks. */
        bounds: () => {
          const pts: [string, T.Vector3][] = [
            ['ghostWrist', g.holder.position.clone()], ['ghostTip', g.joint('middle-finger-tip')], ['ghostThumb', g.joint('thumb-tip')],
            ['flexWrist', node('WR2_Link').getWorldPosition(new T.Vector3())], ['flexTip', node('MF1_tip').getWorldPosition(new T.Vector3())],
            ['flexElbow', f.holder.localToWorld(new T.Vector3(0, .02, 0))], ['ribNew', pathAt(0, new T.Vector3())], ['ribOld', pathAt(MAXS - 1, new T.Vector3())],
            ['stand2', stands[1].position.clone()], ['wallTL', slotPos(WALL.rows - 1, 0)], ['wallBR', slotPos(0, WALL.cols - 1)],
          ];
          return Object.fromEntries(pts.map(([k, p]) => { const s = c.stage.project(p); return [k, [Math.round(s.x), Math.round(s.y)]]; }));
        },
        phase: () => phase, slices: () => ribbon.count, emitted: () => emitted, source: () => source, cube, stands, ribbon, f, g, landed, live: () => !!tracker };
      (window as unknown as { __p08: unknown }).__p08 = dbg;

      const ctrlA = new T.Vector3(), ctrlB = new T.Vector3(), ctrlC = new T.Vector3(), tmp = new T.Vector3(), up = new T.Vector3();
      c.every(dt => {
        const t = c.t;
        // ── live source ──
        let livePose: HumanPose | null = null;
        if (tracker && tracker.state === 'running') {
          const m = tracker.measurement;
          liveState.present = tracker.present && !!m;
          if (liveState.present && m) {
            livePose = poseFromMeasurement(m);
            liveHandQuaternion(m, qLive);
            const ang = 2 * Math.acos(T.MathUtils.clamp(Math.abs(qLive.w), 0, 1));
            if (ang > ROT_MAX) qLive.slerp(new T.Quaternion(), 1 - ROT_MAX / ang);
            if (source === 'clip' && (phase === 'pre' || phase === 'wall' || phase === 'rec')) { say('摄像头手势 · 正在录一条'); startCycle('live', .3); }
          } else if (t - liveSince > 2 && (tracker.lostFor > 2 || !tracker.measurement)) {
            if (source === 'live' && phase === 'rec') { say('未检测到手 · 播放内置示范'); startCycle('clip', .4); }
            else if (source === 'clip' && status.textContent === '请对着摄像头举起一只手') say('未检测到手 · 播放内置示范');
          }
        }
        // ── ghost pose ──
        if (phase === 'pre' && t >= recStart) {
          phase = 'rec'; phaseT = t; lastEmit = t - 1 / RATE;
          if (source === 'clip') g.play(CLIP, { idle: 'relaxed', blend: .3 });
        }
        const useLive = source === 'live' && livePose;
        if (useLive) {
          g.setPose(livePose!);
          M.copy(DOWN).multiply(W.makeRotationFromQuaternion(qLive)).setPosition(GHOST_AT);
          M.decompose(g.holder.position, g.holder.quaternion, g.holder.scale);
        } else {
          g.update(dt);
          if (source === 'clip') Bg.decompose(g.holder.position, g.holder.quaternion, g.holder.scale);
        }
        dress();
        follow(g.pose, useLive ? qLive : null);
        // ── the block ──
        const clipT = g.player.clip === CLIP ? g.player.t : -1;
        if (source === 'clip' && clipT >= GRAB && clipT < DROP && !held && settleT < 0) { held = true; }
        if (held && (source !== 'clip' || clipT >= DROP || clipT < 0)) {
          held = false; settleT = t; cubeFromQ.copy(cube.quaternion); cubeFromP.copy(cube.position);
        }
        if (held) { pinch(cube.position); handQ(cubeQ).multiply(qRel); cube.quaternion.copy(cubeQ); }
        else if (settleT >= 0) {
          const k = ease(smooth(t, settleT, settleT + .3));
          cube.quaternion.slerpQuaternions(cubeFromQ, snapQ, k);
          cube.position.lerpVectors(cubeFromP, tmp.copy(dropRest), k);
        }
        sense();
        // ── particle stream ──
        const streamOn = phase === 'rec' || (phase === 'pre' && t > recStart - .6) ? 1 : 0;
        pMat.opacity = T.MathUtils.damp(pMat.opacity, .6 * streamOn, 4, dt);
        stream.visible = pMat.opacity > .01;
        if (stream.visible) {
          g.joint('middle-finger-metacarpal', ctrlA).add(up.set(0, 0, -.028).transformDirection(g.wrist.matrixWorld).multiplyScalar(.028));
          const F = robotHandFrame(f);
          ctrlC.setFromMatrixPosition(F).add(tmp.set(0, .075, -.04).applyMatrix4(new T.Matrix4().extractRotation(F)));
          ctrlB.copy(ctrlA).add(ctrlC).multiplyScalar(.5); ctrlB.y += .1;
          for (let i = 0; i < NP; i++) {
            const u = .04 + .92 * fract(seeds[i * 2] + t * .42);
            const a = (1 - u) * (1 - u), b = 2 * u * (1 - u), cc = u * u;
            const j = (seeds[i * 2 + 1] - .5) * .012 * Math.sin(u * Math.PI);
            pPos[i * 3] = a * ctrlA.x + b * ctrlB.x + cc * ctrlC.x + j;
            pPos[i * 3 + 1] = a * ctrlA.y + b * ctrlB.y + cc * ctrlC.y + j * .6;
            pPos[i * 3 + 2] = a * ctrlA.z + b * ctrlB.z + cc * ctrlC.z - j;
          }
          pGeo.attributes.position.needsUpdate = true;
        }
        // ── recording ──
        if (phase === 'rec') {
          while (t - lastEmit >= 1 / RATE && emitted < MAXS) { lastEmit += 1 / RATE; writeRow(emitted % MAXS); emitted++; }
          if (t - phaseT >= recLen) { phase = 'fold'; phaseT = t; pathAt((Math.min(emitted, MAXS) - 1) / 2, foldFrom); }
        }
        // ── ribbon instances ──
        const count = Math.min(emitted, MAXS);
        const frac = phase === 'rec' ? T.MathUtils.clamp((t - lastEmit) * RATE, 0, 1) : 0;
        const foldK = phase === 'fold' ? ease(smooth(t, phaseT, phaseT + 1)) : phase === 'pre' || phase === 'rec' ? 0 : 1;
        const fadeK = phase === 'fold' ? 1 - smooth(t, phaseT + .9, phaseT + 1.3) : phase === 'pre' || phase === 'rec' ? 1 : 0;
        let hiAge = -1;
        if (phase === 'rec' && t - phaseT > 1.4) hiAge = BLADE_AGE;
        blade.visible = hiAge >= 0 && count > BLADE_AGE;
        if (blade.visible) pathAt(BLADE_AGE + frac, blade.position);
        for (let i = 0; i < count; i++) {
          const e = emitted - count + i;              // emission number, oldest first
          const age = emitted - 1 - e;
          pathAt(age + frac, v);
          const fk = count > 1 ? age / (count - 1) : .5;
          tmp.copy(foldFrom).addScaledVector(RIB_DIR, (.5 - fk) * BLOCK * .8);
          v.lerp(tmp, foldK);
          s.set(T.MathUtils.lerp(1, .42, foldK), T.MathUtils.lerp(1, .8, foldK), 1);
          ribbon.setMatrixAt(i, m4.compose(v, sliceQ, s));
          aRow.setX(i, e % MAXS);
          aFade.setX(i, fadeK * (.35 + .65 * Math.pow(1 - age / MAXS, 1.5)));
          aHi.setX(i, age === hiAge ? 1 : 0);
        }
        ribbon.count = count;
        ribbon.instanceMatrix.needsUpdate = true; aRow.needsUpdate = aFade.needsUpdate = aHi.needsUpdate = true;
        // ── fold → block → fly → land ──
        if (phase === 'fold' && t - phaseT > .7 && !block) {
          block = c.add(dataBlock(1)); block.position.copy(foldFrom); block.quaternion.copy(blockQ); block.scale.setScalar(BLOCK);
          (block.userData.setOpacity as (k: number) => void)(0);
          landed.push(block);
        }
        if (block && phase === 'fold') (block.userData.setOpacity as (k: number) => void)(smooth(t, phaseT + .7, phaseT + 1.2));
        if (phase === 'fold' && t - phaseT > 1.4) {
          phase = 'fly'; phaseT = t;
          const [r, k] = FREE_SLOTS[episode % FREE_SLOTS.length];
          slotPos(r, k, flyTo);
          c.stage.look(CAM_WALL, 2.4);
        }
        if (phase === 'fly' && block) {
          const k = ease(smooth(t, phaseT, phaseT + 1.5));
          block.position.lerpVectors(foldFrom, flyTo, k); block.position.y += Math.sin(k * Math.PI) * .12;
          block.quaternion.slerpQuaternions(blockQ, q.identity(), k);
          block.scale.setScalar(T.MathUtils.lerp(BLOCK, WALL_BLOCK, k));
          if (t - phaseT >= 1.5) {
            phase = 'wall'; phaseT = t; episode++; block = null;
            landEl.classList.add('in'); gateDone(badge);
            if (source === 'live') say(tracker ? '已录一条 · 按 L 再录一条' : '');
          }
        }
        if (phase === 'wall' && landed.length) {
          const b = landed[landed.length - 1], k = t - phaseT;
          b.position.y = flyTo.y + Math.max(0, Math.sin(k * 9) * .006 * Math.exp(-k * 5));
        }
      });
      // when a new cycle starts from the wall, come back to the hands
      let lastPhase: Phase = phase;
      c.every(() => {
        if (lastPhase === 'wall' && phase === 'pre') c.stage.look(CAM_MAIN, 1.4);
        lastPhase = phase;
      });
    }
  },
};

const fract = (x: number) => x - Math.floor(x);
/** The nearest orientation in which a cube lies flat (each local axis snapped to a world axis). */
function snapFlat(qIn: T.Quaternion) {
  const m = new T.Matrix4().makeRotationFromQuaternion(qIn);
  const ax = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
  m.extractBasis(ax[0], ax[1], ax[2]);
  const snap = (v: T.Vector3) => { const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)]; const i = a.indexOf(Math.max(...a)); const o = new T.Vector3(); o.setComponent(i, Math.sign(v.getComponent(i))); return o; };
  const x = snap(ax[0]);
  let y = snap(ax[1]);
  if (Math.abs(x.dot(y)) > .5) y = new T.Vector3().crossVectors(snap(ax[2]), x);
  const z = new T.Vector3().crossVectors(x, y);
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, z));
}
