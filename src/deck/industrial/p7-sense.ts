// P7 它知道自己有没有抓到. Flex 2 above a tote of mixed parts, three beats:
// 看 — the wrist camera's frustum sweeps the tote, the target part gets an orange
//      outline, a picture-in-picture shows the camera's view;
// 靠近 — the hand comes down on the part, the palm ToF 8×8 beams shorten with the
//      distance, a speed trail shortens as the hand slows and stops above it;
// 摸 — grasp_miss: the part slides away as the fingers close, nothing lights, a grey
//      hollow circle; grasp_retry: contact patches light orange in the order the
//      fingers touch, the part is lifted; then a gentle pinch of an egg (light orange).
// Only "is there contact" is shown (normal tactile): no slip, no force control.
//
// The hand is placed from where the part must lie: holder = part pose × placementˉ¹ ×
// WR2ˉ¹ (wrist at zero, mount yaw HAND_YAW). The delivered grasps wrap the fingers
// about 2 cm under the part's lowest point, so while the fingers close the hand rises
// just enough to keep every finger above the tote floor (the held part rises with
// it). The miss clip pushes the part along the palm normal, i.e. into the floor for a
// hand that comes from above; the page therefore slides the part on the floor instead.
import * as T from 'three';
import type { Ctx, Page } from '../pages';
import { ORANGE, ease } from '../engine';
import { MAT, tote, plinth, shadows, workpiece, type Work } from './kit';
import { asset, hasClip } from './assets';
import { freeze, poseAt, handFrame, orient, handPoints, handVerts, local, inner, ss } from './p7-rig';

const TOP = .2;                                    // plinth top (tote stands on it)
const TOTE = new T.Vector3(.08, TOP, 0);
const HEAD = new T.Vector3(-1, 0, -.42).normalize(); // fingers' horizontal heading
const TILT = 30 * Math.PI / 180;                   // fingers this far below horizontal
const SLIDE = .05;                                 // fallback slide of the missed part (the page solves the real one)
const EGG_AT = new T.Vector3(.29, TOP, .1);        // egg pedestal on the plinth, right of the tote
const UP = new T.Vector3(0, 1, 0);
const COAST = .012;                                // the pushed part slides on a little after the flick

type X = Ctx & { p7Beat?: (n: number) => void };

export const p7: Page = {
  id: 'i7', chapter: '7', title: '它知道自己有没有抓到', beats: 2,
  notes: '三拍，每拍一层感知，每按一次进下一拍。\n看：腕部相机（选配）扫过料盒，找到目标工件，描成橙色；右下角是相机看到的画面。\n靠近：掌心 ToF 8×8 光束打到工件上，越近光束越短，手放慢，停在工件上方。\n摸：先故意空抓一次，工件滑开，触觉一点都不亮，手知道"没抓到"；再抓一次，手指按接触先后亮起，提起来。最后轻轻捏起一个鸡蛋。\n口径：触觉阵列间距 1mm，法向分辨率 0.1N。这里只讲"有没有接触"；不说能感知滑动，不说 Flex 2 有力控。动作快慢只是画面节奏。',
  html: () => `<style>
      .i7 .steps { margin: 8px 0 22px; font: 500 44px/1.2 var(--cn); color: var(--ink3); letter-spacing: .04em }
      .i7 .steps span { transition: color .5s }
      .i7 .steps span.on { color: var(--ink) }
      .i7 .steps span.on::after { content: ''; display: block; height: 3px; background: var(--orange); margin-top: 6px }
      .i7 .steps span { display: inline-block }
      .i7 .steps i { font-style: normal; margin: 0 14px; color: var(--ink3) }
      .i7 .pip { position: absolute; left: 1472px; top: 662px; width: 384px; height: 288px; box-sizing: border-box; border: 1.5px solid var(--ink); transition: opacity .6s }
      .i7 .pip span { position: absolute; left: 0; bottom: 100%; margin-bottom: 8px; font-size: 15px; color: var(--ink2); white-space: nowrap }
      .i7 .pip.off { opacity: 0 }
      .label.i7miss .in { left: 0; top: 0; transform: translate(-50%, -50%); width: 52px; height: 52px; box-sizing: border-box; border: 5px solid #9a9994; border-radius: 50%; transition: opacity .5s }
    </style>
    <div class="col">
      <p class="kicker"><i></i>07<span>/</span>感知</p>
      <h1 data-at="0">它知道自己<br>有没有抓到</h1>
      <p class="steps" data-at=".4"><span class="s0">看</span><i>·</i><span class="s1">靠近</span><i>·</i><span class="s2">摸</span></p>
      <div data-beat="2"><p class="desc" data-at=".3">触觉阵列间距 1mm ｜ 法向分辨率 0.1N</p></div>
    </div>
    <div class="pip off"><span>腕部相机视角（选配）</span></div>
    <p class="src"><span>手指重复定位精度 ≤±0.3mm ｜ 张开速度 0.5s/次 ｜ 腕部相机为选配</span><em>示意</em></p>`,
  enter(c) { build(c); },
  beat(c, n) { (c as X).p7Beat?.(n); },
};

/** A workpiece with its origin on its underside: modelled asset, else the kit stand-in. */
function part(name: string, fallback: Work, mat = MAT.light) {
  const a = asset('workpieces', name);
  if (a) return a;
  const g = new T.Group(), w = workpiece(fallback, mat);
  const b = new T.Box3().setFromObject(w);
  w.position.y = -b.min.y; g.add(w);
  return g;
}
/** The tote: bins.glb, else the kit one. Origin centred on the floor, returns the inside floor height. */
function makeTote() {
  const a = asset('bins', 'bin_tote');
  const g = new T.Group();
  if (a) {
    const b = new T.Box3().setFromObject(a), ctr = b.getCenter(new T.Vector3());
    a.position.set(-ctr.x, -b.min.y, -ctr.z); g.add(a);
    return { g, floor: .003, half: (b.max.x - b.min.x) / 2 - .008 };
  }
  g.add(tote(.22, .09, .22));
  return { g, floor: .004, half: .1 };
}
/** Prop vertices in the prop's own frame (for bounds and contact distance). */
function propPoints(o: T.Object3D, step = 2) {
  o.updateMatrixWorld(true);
  const inv = o.matrixWorld.clone().invert(), out: T.Vector3[] = [];
  o.traverse(m => {
    if (!(m instanceof T.Mesh)) return;
    const rel = inv.clone().multiply(m.matrixWorld), p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i += step) out.push(new T.Vector3().fromBufferAttribute(p, i).applyMatrix4(rel));
  });
  return out;
}
/** Orange back-face hull around every mesh of `o` (an outline). */
function outline(o: T.Object3D, s = 1.16) {
  const mat = new T.MeshBasicMaterial({ color: ORANGE, side: T.BackSide, transparent: true, opacity: 0, depthWrite: false });
  const meshes: T.Mesh[] = [];
  o.traverse(m => { if (m instanceof T.Mesh) meshes.push(m); });
  for (const m of meshes) {
    m.geometry.computeBoundingBox();
    const ctr = m.geometry.boundingBox!.getCenter(new T.Vector3());
    const h = new T.Mesh(m.geometry, mat); h.scale.setScalar(s); h.position.copy(ctr).multiplyScalar(1 - s);
    h.renderOrder = 2; m.add(h);
  }
  return mat;
}

function build(c: Ctx) {
  const f = c.a.flex2, rig = f.rig, R = inner(f);
  const startPos = f.holder.position.clone(), startQuat = f.holder.quaternion.clone(), wasVisible = f.visible;
  c.cast({ flex2: { pos: [0, 0, 0] } }, 0);
  f.set({}); freeze(c, f);
  f.holder.scale.setScalar(1);

  // ── scene: plinth, tote, scattered parts, egg on a pedestal ──
  const root = c.add(new T.Group());
  const pl = plinth(.56, .32, TOP, MAT.white); pl.position.set(.14, 0, .03); root.add(pl);
  const tt = makeTote(); tt.g.position.copy(TOTE); root.add(tt.g);
  const floorY = TOP + tt.floor;
  const scatter: [string, Work, number, number, number][] = [
    ['wp_block', 'block', -.06, -.06, .4], ['wp_lbracket', 'lbracket', .06, -.065, -.7], ['wp_ring', 'ring', -.07, .065, 0],
    ['wp_plate', 'block', .075, .07, .3], ['wp_box', 'block', .07, .0, 1.1], ['wp_rod', 'cylinder', -.075, .0, 1.4],
  ];
  const parts: T.Object3D[] = [];
  scatter.forEach(([n, fb, x, z, yaw], i) => {
    const p = part(n, fb, [MAT.light, MAT.wood, MAT.white][i % 3]);
    p.position.set(TOTE.x + x, floorY, TOTE.z + z); p.rotation.y = yaw; root.add(p); parts.push(p);
  });
  const ped = new T.Mesh(new T.CylinderGeometry(.02, .024, .03, 40), MAT.light); ped.position.copy(EGG_AT).add(new T.Vector3(0, .015, 0));
  root.add(shadows(ped));
  const pedTop = TOP + .03;

  // ── hand orientation and placement maths ──
  const Fw = HEAD.clone().multiplyScalar(Math.cos(TILT)).addScaledVector(UP, -Math.sin(TILT));
  const Nw = UP.clone().multiplyScalar(-Math.cos(TILT)).addScaledVector(HEAD, -Math.sin(TILT));
  f.holder.position.set(0, 0, 0); f.holder.quaternion.identity();
  const hf = handFrame(f);
  const Q = orient(hf.F, hf.N, Fw, Nw);
  const RQ = new T.Matrix4().makeRotationFromQuaternion(Q);
  const low = handPoints(f);
  /** Holder position that puts a part (local pose L in WR2, points pts) with centre at (x, z) and underside at y. */
  const solve = (L: T.Matrix4, pts: T.Vector3[], at: T.Vector3) => {
    const O = RQ.clone().multiply(hf.wr2).multiply(L);
    const b = new T.Box3().setFromPoints(pts.map(p => p.clone().applyMatrix4(O)));
    const ctr = b.getCenter(new T.Vector3());
    return { pos: new T.Vector3(at.x - ctr.x, at.y - b.min.y, at.z - ctr.z), O };
  };
  const place = (pos: T.Vector3) => { f.holder.position.copy(pos); f.holder.quaternion.copy(Q); f.holder.updateMatrixWorld(true); };

  const clips = rig.data.clips as Record<string, { placement?: { translation: number[]; rotation: number[] }; propKeys?: { translation: number[]; rotation: number[] }[] }>;
  const cylProp = R.props.get('wp_cylinder');
  const canGrasp = hasClip(rig, 'grasp_miss') && hasClip(rig, 'grasp_retry') && !!cylProp;
  const eggProp = R.props.get('grasp_egg');

  // Target part and egg: copies placed by the page (the rig's own props stay hidden on this page).
  const target = cylProp ? cylProp.clone(true) : part('wp_cylinder', 'cylinder', MAT.wood);
  target.position.set(0, 0, 0); target.quaternion.identity();
  root.add(target);
  const outlineMat = outline(target);
  const cylPts = propPoints(target);
  const P0c = new T.Vector3(TOTE.x + .035, floorY, TOTE.z + .03);
  const slideV = HEAD.clone().multiplyScalar(SLIDE);
  let Hmiss = new T.Vector3(), Hgrasp = new T.Vector3(), O0 = new T.Matrix4();
  let dMiss = 0; const dRetry: number[] = [], push: number[] = [];
  if (canGrasp) {
    const pk = clips.grasp_miss.propKeys![0];
    const Lm = local(pk.translation, pk.rotation), Lf = local(clips.grasp_retry.placement!.translation, clips.grasp_retry.placement!.rotation);
    const sm = solve(Lm, cylPts, P0c); Hmiss = sm.pos; O0 = sm.O;
    // Lift needed so no finger goes below the tote floor.
    place(Hmiss);
    for (let t = 0; t <= 2.8; t += .1) { poseAt(f, 'grasp_miss', t); f.holder.updateMatrixWorld(true); dMiss = Math.max(dMiss, floorY - low()); }
    dMiss += .004;
    // The closing fingers push the part along the floor (fingertip heading): per clip time,
    // the smallest slide that keeps every finger point out of it.
    place(Hmiss.clone().addScaledVector(UP, dMiss));
    const b = new T.Box3().setFromPoints(cylPts), r = (b.max.x - b.min.x) / 2 + .0015, cx = (b.max.x + b.min.x) / 2, cz = (b.max.z + b.min.z) / 2;
    const inv0 = new T.Matrix4().makeTranslation(Hmiss.x, Hmiss.y, Hmiss.z).multiply(O0).invert();
    const pts = handVerts(f, 3);
    const hd = HEAD.clone().transformDirection(inv0);
    let s = 0;
    for (let i = 0; i <= 28; i++) {
      poseAt(f, 'grasp_miss', i * .05); f.holder.updateMatrixWorld(true);
      const local0 = pts().map(p => p.applyMatrix4(inv0)).filter(p => p.y > b.min.y - .002 && p.y < b.max.y + .002);
      const hit = (sv: number) => local0.some(p => Math.hypot(p.x - cx - hd.x * sv, p.z - cz - hd.z * sv) < r);
      while (s < .12 && hit(s)) s += .001;
      push.push(s);
    }
    slideV.copy(HEAD).multiplyScalar(s + COAST);
    Hgrasp = solve(Lf, cylPts, P0c.clone().add(slideV)).pos;
    place(Hgrasp);
    let run = 0;
    for (let i = 0; i <= 23; i++) { poseAt(f, 'grasp_retry', .7 + i * .1); f.holder.updateMatrixWorld(true); run = Math.max(run, floorY - low() + .003); dRetry.push(Math.max(0, run)); }
  } else {
    target.position.copy(P0c); target.rotation.set(Math.PI / 2, 0, 0);
  }
  /** Target pose: slid by k (0..1) along the floor, raised by `up` (held in the hand). */
  const restWorld = (k: number, up = 0) => new T.Matrix4().makeTranslation(Hmiss.x + slideV.x * k, Hmiss.y + up, Hmiss.z + slideV.z * k).multiply(O0);
  const lift = (table: number[], t: number, t0: number, step = .1) => { const x = T.MathUtils.clamp((t - t0) / step, 0, table.length - 1), i = Math.floor(x); return T.MathUtils.lerp(table[i], table[Math.min(i + 1, table.length - 1)], x - i); };

  // Egg on its pedestal.
  let Hegg = new T.Vector3(), Oegg = new T.Matrix4(); const dEgg: number[] = [];
  const eggStatic = eggProp ? eggProp.clone(true) : new T.Mesh(new T.SphereGeometry(.021, 32, 24).scale(1.18, .95, 1), new T.MeshStandardMaterial({ color: 0xf1e6d6, roughness: .6 }));
  eggStatic.position.set(0, 0, 0); eggStatic.quaternion.identity();
  root.add(eggStatic);
  const eggPts = propPoints(eggStatic);
  if (eggProp) {
    const pc = clips.grasp_egg.placement!;
    const se = solve(local(pc.translation, pc.rotation), eggPts, new T.Vector3(EGG_AT.x, pedTop, EGG_AT.z)); Hegg = se.pos; Oegg = se.O;
    place(Hegg);
    let run = 0;
    for (let i = 0; i <= 25; i++) { poseAt(f, 'grasp_egg', i * .1); f.holder.updateMatrixWorld(true); run = Math.max(run, pedTop - low() + .003); dEgg.push(Math.max(0, run)); }
  }
  const eggWorld = (up: number) => {
    if (eggProp) new T.Matrix4().makeTranslation(Hegg.x, Hegg.y + up, Hegg.z).multiply(Oegg).decompose(eggStatic.position, eggStatic.quaternion, eggStatic.scale);
    else eggStatic.position.set(EGG_AT.x, pedTop + .02 + up, EGG_AT.z);
  };
  eggWorld(0);

  for (const p of [cylProp, eggProp]) if (p) { p.visible = false; c.exit(() => { p.visible = true; }); }
  if (canGrasp) poseAt(f, 'grasp_miss', 0); else poseAt(f, 'open_sequence', 3);

  // ── sensing visuals ──
  const camLink = rig.root.getObjectByName('Wrist_Camera_Link')!, tofLink = rig.root.getObjectByName('Proximity_Sensor_Link')!;
  // Camera frustum: apex at the camera, depth 1 along local +y (scaled to reach the floor each frame).
  const fr = new T.Group();
  {
    const hx = Math.tan(T.MathUtils.degToRad(33)), hz = Math.tan(T.MathUtils.degToRad(25));
    const cs = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([x, z]) => new T.Vector3(x, 1, z));
    const pos: number[] = [];
    for (let i = 0; i < 4; i++) { const a = cs[i], b = cs[(i + 1) % 4]; pos.push(0, 0, 0, a.x, a.y, a.z, b.x, b.y, b.z); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    const faces = new T.Mesh(g, new T.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: .07, side: T.DoubleSide, depthWrite: false }));
    const lp: number[] = [];
    for (let i = 0; i < 4; i++) { const a = cs[i], b = cs[(i + 1) % 4]; lp.push(0, 0, 0, a.x, a.y, a.z, a.x, a.y, a.z, b.x, b.y, b.z); }
    const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(lp, 3));
    const lines = new T.LineSegments(lg, new T.LineBasicMaterial({ color: ORANGE, transparent: true, opacity: .7, depthWrite: false }));
    fr.add(faces, lines);
  }
  c.add(fr, camLink);
  const frMats = fr.children.map(o => (o as T.Mesh).material as T.Material & { opacity: number });
  const frBase = frMats.map(m => m.opacity);

  // ToF beams.
  const N8 = 8, beams = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ color: ORANGE, transparent: true, opacity: .55, depthWrite: false }));
  const beamPos = new Float32Array(N8 * N8 * 6); beams.geometry.setAttribute('position', new T.BufferAttribute(beamPos, 3));
  beams.frustumCulled = false; c.add(beams);
  const hits = new T.InstancedMesh(new T.SphereGeometry(.0022, 8, 6), new T.MeshBasicMaterial({ color: ORANGE, transparent: true }), N8 * N8);
  hits.frustumCulled = false; c.add(hits);
  const dirs: T.Vector3[] = [];
  for (let i = 0; i < N8; i++) for (let j = 0; j < N8; j++) {
    const a = T.MathUtils.degToRad(-20 + 40 * i / (N8 - 1)), b = T.MathUtils.degToRad(-20 + 40 * j / (N8 - 1));
    dirs.push(new T.Vector3(Math.tan(a), 1, Math.tan(b)).normalize());
  }
  const ray = new T.Raycaster(); ray.far = .4;
  const rayTargets: T.Object3D[] = [tt.g, ...parts, target];

  // Speed trail: dots spaced by equal time steps, so they spread out with speed.
  const trailMat = new T.MeshBasicMaterial({ color: 0xa9a8a3, transparent: true, depthWrite: false });
  const trail = new T.InstancedMesh(new T.SphereGeometry(.004, 10, 8), trailMat, 18);
  trail.frustumCulled = false; c.add(trail);
  const hist: { t: number; p: T.Vector3 }[] = [];

  // Grey hollow circle after the miss.
  const missEl = c.label(() => tofLink.getWorldPosition(new T.Vector3()).addScaledVector(UP, .11).addScaledVector(HEAD, -.06), '', 'i7miss');
  missEl.style.opacity = '0';

  // Tactile patches: sampled points per patch for the contact distance.
  const patches = f.tactile.map(m => {
    const p = m.geometry.attributes.position, pts: T.Vector3[] = [], step = Math.max(1, Math.floor(p.count / 40));
    for (let i = 0; i < p.count; i += step) pts.push(new T.Vector3().fromBufferAttribute(p, i));
    return { m, pts, k: 0, e: 0 };
  });
  const cylB = new T.Box3().setFromPoints(cylPts), cylR = (cylB.max.x - cylB.min.x) / 2, cylC = cylB.getCenter(new T.Vector3());
  const eggB = new T.Box3().setFromPoints(eggPts), eggC = eggB.getCenter(new T.Vector3()), eggH = eggB.getSize(new T.Vector3()).multiplyScalar(.5);
  const GREY = new T.Color(0xcfcdc7), HOT = new T.Color(ORANGE), SOFT = new T.Color(0xffb08a);
  c.exit(() => { for (const { m } of patches) { const mt = m.material as T.MeshStandardMaterial; mt.color.set(ORANGE); mt.emissive?.set(0); } });

  // Picture-in-picture: the wrist camera's view drawn into the lower-right corner after each frame.
  const pip = new T.PerspectiveCamera(52, 4 / 3, .02, 6);
  const pipBox = c.layer.querySelector<HTMLElement>('.pip')!;
  let pipOn = false, busy = false;
  const scene = c.stage.scene, prevAfter = scene.onAfterRender;
  const vp = new T.Vector4(), sc = new T.Vector4(), cc = new T.Color();
  scene.onAfterRender = (r, s, cam) => {
    prevAfter.call(scene, r, s, cam, undefined as never, undefined as never, undefined as never);
    if (busy || !pipOn || cam === pip) return;
    busy = true;
    const fv = fr.visible, bv = beams.visible, hv = hits.visible, tv = trail.visible; fr.visible = beams.visible = hits.visible = trail.visible = false;
    r.getViewport(vp); r.getScissor(sc); const st = r.getScissorTest(), ca = r.getClearAlpha(); r.getClearColor(cc);
    const auto = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    r.setViewport(1472, 1080 - 662 - 288, 384, 288); r.setScissor(1472, 1080 - 662 - 288, 384, 288); r.setScissorTest(true);
    r.setClearColor(0xe9e8e4, 1); r.clear(true, true, false);
    r.render(scene, pip);
    r.setViewport(vp); r.setScissor(sc); r.setScissorTest(st); r.setClearColor(cc, ca); r.shadowMap.autoUpdate = auto;
    fr.visible = fv; beams.visible = bv; hits.visible = hv; trail.visible = tv;
    busy = false;
  };
  c.exit(() => { scene.onAfterRender = prevAfter; });

  // ── timeline ──
  const steps = [...c.layer.querySelectorAll<HTMLElement>('.steps span')];
  let phase = 0; const pStart = [0, Infinity, Infinity];
  const from = { pos: new T.Vector3(), set: false };
  let locked = false;
  const setPhase = (n: number) => {
    phase = n; pStart[n] = c.t; from.pos.copy(f.holder.position); from.set = true;
    steps.forEach((s, i) => s.classList.toggle('on', i === n));
    if (n === 1) c.look({ target: [P0c.x - .03, TOP + .13, P0c.z], az: .62, el: .3, dist: .95, shift: 90 }, 1.6);
    if (n === 2) {
      c.look({ target: [P0c.x - .03, TOP + .1, P0c.z], az: .75, el: .28, dist: .82, shift: 160 }, 1.4); f.patch({ heat: true });
      c.at(c.t + 12.5, () => { if (phase === 2) c.look({ target: [(P0c.x + EGG_AT.x) / 2, TOP + .1, (P0c.z + EGG_AT.z) / 2], az: .7, el: .26, dist: .9, shift: 160 }, 2); });
    }
  };
  (c as X).p7Beat = n => setPhase(n);
  steps[0].classList.add('on');
  c.look({ target: [TOTE.x - .05, TOP + .16, .02], az: .45, el: .42, dist: 1.25, shift: 110 }, 1.6);
  c.textStart = 1;

  const hover = () => Hmiss.clone().addScaledVector(UP, dMiss + .16);
  const side = new T.Vector3(HEAD.z, 0, -HEAD.x);
  const hold = { clip: canGrasp ? 'grasp_miss' : 'open_sequence', t: canGrasp ? 0 : 3 };
  const entryFrom = wasVisible ? startPos : null;

  // Where the hand is and what it does at page time t.
  const d0 = dRetry[0] ?? 0, e0 = dEgg[0] ?? 0;
  const pushAt = Math.max(.05, (push.findIndex(x => x > 0) - 1) * .05);
  function frame(t: number) {
    let pos = new T.Vector3(), clip = hold.clip, ct = hold.t;
    let slid = 0, cylUp = 0, held = false, eggUp = 0, egg = false;
    if (phase === 0) {
      const u = ease(T.MathUtils.clamp((t - .6) / 3.6, 0, 1));
      pos = hover().addScaledVector(side, .13 * (1 - u)).addScaledVector(UP, .05 * (1 - u));
      if (t < 1.4) {
        const w = ease(t / 1.4);
        pos.lerpVectors(entryFrom ?? pos.clone().addScaledVector(UP, .3), pos, w);
        if (entryFrom) f.holder.quaternion.slerpQuaternions(startQuat, Q, w);
      }
    } else if (phase === 1) {
      const tau = t - pStart[1], u = 1 - Math.pow(1 - T.MathUtils.clamp(tau / 2.8, 0, 1), 3);
      pos.lerpVectors(from.pos, Hmiss.clone().addScaledVector(UP, dMiss), u);
    } else {
      let tau = t - pStart[2];
      const Hm = Hmiss.clone().addScaledVector(UP, dMiss);
      const pre = from.pos.distanceTo(Hm) > .002 ? .9 : 0;
      if (tau < pre) { pos.lerpVectors(from.pos, Hm, ease(tau / pre)); }
      tau -= pre;
      if (!canGrasp) { if (tau >= 0) pos.copy(Hm); }
      else if (tau >= 0 && tau < 2.8) {               // miss: the part slides off along the floor
        // The part starts to go just before the fingers reach it (the push is near-instant in the
        // contact solve); the hand backs off upwards while it reopens so the fingertips clear it.
        pos.copy(Hm).addScaledVector(UP, .05 * ss(tau, 1.9, 2.6)); clip = 'grasp_miss'; ct = tau;
        // Contact push from the solve (a flick: the fingers sweep over the part), then a short coast.
        slid = (lift(push, tau, 0, .05) + COAST * (1 - Math.pow(1 - ss(tau, pushAt, pushAt + .4), 2))) / slideV.length();
      } else if (tau >= 2.8 && tau < 4) {              // up, across, down onto the part
        const v = ss(tau, 2.8, 3.25), w = ss(tau, 3.15, 3.65), dn = ss(tau, 3.55, 4);
        pos.lerpVectors(Hm, Hgrasp.clone().addScaledVector(UP, d0), w).addScaledVector(UP, .05 * (1 - w) + .07 * (v - dn));
        clip = 'grasp_retry'; ct = .7; slid = 1;
      } else if (tau >= 4 && tau < 10.6) {             // close, lift, hold, put down, open
        clip = 'grasp_retry'; slid = 1; held = true;
        if (tau < 6.3) ct = .7 + (tau - 4);
        else if (tau < 9.4) ct = 3;
        else ct = 3 - (tau - 9.4) / 1.2 * 2.3;
        const up = tau < 6.3 ? 0 : tau < 7.5 ? .12 * ease((tau - 6.3) / 1.2) : tau < 8.3 ? .12 : tau < 9.4 ? .12 * (1 - ease((tau - 8.3) / 1.1)) : 0;
        // The part stays on the floor until the fingers are nearly shut, then rides up into the grip.
        const dl = lift(dRetry, ct, .7);
        pos.copy(Hgrasp).addScaledVector(UP, dl + up);
        cylUp = dl * ss(ct, .75, 1.25) + up;
      } else if (tau >= 10.6) {                        // over to the egg
        clip = 'grasp_retry'; ct = .7; slid = 1;
        const Hg = Hgrasp.clone().addScaledVector(UP, d0), Hu = Hg.clone().addScaledVector(UP, .1);
        const He0 = Hegg.clone().addScaledVector(UP, e0), He = He0.clone().addScaledVector(UP, .1);
        if (tau < 11.6) pos.lerpVectors(Hg, Hu, ease(tau - 10.6));
        else if (tau < 13.4) pos.lerpVectors(Hu, He, ease((tau - 11.6) / 1.8));
        else if (tau < 14.6) pos.lerpVectors(He, He0, 1 - Math.pow(1 - (tau - 13.4) / 1.2, 3));
        else {
          egg = true; clip = eggProp ? 'grasp_egg' : 'open_sequence'; ct = eggProp ? Math.min(2.5, tau - 14.6) : 3;
          const up = .07 * ease((tau - 17.3) / 1.6), dl = eggProp ? lift(dEgg, ct, 0) : e0;
          pos.copy(Hegg).addScaledVector(UP, dl + up);
          eggUp = dl * (eggProp ? ss(ct, .15, .6) : 1) + up;
        }
      }
    }
    return { pos, clip, ct, slid, cylUp, held, egg, eggUp };
  }

  const tmp = new T.Vector3(), tmp2 = new T.Vector3(), q0 = new T.Quaternion(), m4 = new T.Matrix4(), inv = new T.Matrix4();
  const camPos = new T.Vector3(), camFwd = new T.Vector3(), camUp = new T.Vector3();
  const col = new T.Color();
  Object.assign(window, { __p7: { target, eggStatic, tt, parts, dMiss, dRetry, dEgg, push, Hmiss, Hgrasp, Hegg, floorY, low, f } }); // DEBUG
  c.every(dt => {
    const t = c.t, s = frame(t);
    f.holder.position.copy(s.pos);
    if (!(phase === 0 && t < 1.4 && entryFrom)) f.holder.quaternion.copy(Q);
    f.holder.visible = true;
    poseAt(f, s.clip, s.ct);
    f.holder.updateMatrixWorld(true);
    // Parts follow the timeline (rigid with the hand while held).
    if (canGrasp) restWorld(s.slid, s.cylUp).decompose(target.position, target.quaternion, target.scale);
    eggWorld(s.eggUp);
    target.updateMatrixWorld(true); eggStatic.updateMatrixWorld(true);

    // 看: frustum and outline.
    camLink.getWorldPosition(camPos); q0.setFromRotationMatrix(m4.extractRotation(camLink.matrixWorld));
    camFwd.set(0, 1, 0).applyQuaternion(q0); camUp.set(0, 0, -1).applyQuaternion(q0);
    const depth = Math.max(.05, (camPos.y - floorY) / Math.max(.2, -camFwd.y));
    fr.scale.setScalar(depth);
    const frOn = phase === 0 ? ss(t, .8, 1.6) : phase === 1 ? 1 - ss(t - pStart[1], 0, .8) : 0;
    frMats.forEach((m, i) => { m.opacity = frBase[i] * frOn; }); fr.visible = frOn > .01;
    if (phase === 0 && !locked) {
      const toT = tmp.copy(P0c).setY(floorY + .015).sub(camPos).normalize();
      if (t > 2 && toT.dot(camFwd) > Math.cos(T.MathUtils.degToRad(16))) locked = true;
    }
    if (phase > 0) locked = true;
    const outOn = locked && phase < 2 ? 1 : phase === 2 ? Math.max(0, 1 - (t - pStart[2]) / .6) : 0;
    outlineMat.opacity = T.MathUtils.damp(outlineMat.opacity, outOn, 6, dt);
    outlineMat.visible = outlineMat.opacity > .01;
    // PiP camera follows the wrist camera.
    pipOn = phase < 2;
    pipBox.classList.toggle('off', !(pipOn && t > 1.2));
    pip.position.copy(camPos); pip.up.copy(camUp); pip.lookAt(tmp2.copy(camPos).add(camFwd)); pip.updateMatrixWorld(true);

    // 靠近: ToF beams and the speed trail.
    const beamOn = phase === 1;
    beams.visible = hits.visible = beamOn;
    if (beamOn) {
      const o = tofLink.getWorldPosition(tmp2.set(0, 0, 0)).clone();
      q0.setFromRotationMatrix(m4.extractRotation(tofLink.matrixWorld));
      dirs.forEach((d, i) => {
        const w = d.clone().applyQuaternion(q0);
        ray.set(o, w);
        const h = ray.intersectObjects(rayTargets, true)[0];
        const end = h ? h.point : o.clone().addScaledVector(w, .12);
        beamPos.set([o.x, o.y, o.z, end.x, end.y, end.z], i * 6);
        m4.makeTranslation(end.x, end.y, end.z); if (!h) m4.scale(tmp.set(.001, .001, .001));
        hits.setMatrixAt(i, m4);
      });
      beams.geometry.attributes.position.needsUpdate = true; hits.instanceMatrix.needsUpdate = true;
      beams.geometry.computeBoundingSphere();
    }
    const palm = tofLink.getWorldPosition(new T.Vector3());
    hist.push({ t, p: palm }); while (hist.length > 2 && hist[0].t < t - 1) hist.shift();
    trail.visible = phase === 1;
    if (trail.visible) {
      let j = hist.length - 1;
      for (let k = 0; k < 18; k++) {
        const tk = t - (k + 1) * .035;
        while (j > 0 && hist[j].t > tk) j--;
        const p = hist[Math.max(0, j)].p;
        const sz = (1 - k / 18) * (tk < pStart[1] ? 0 : 1);
        m4.compose(p, q0.identity(), tmp.set(sz, sz, sz)); trail.setMatrixAt(k, m4);
      }
      trail.instanceMatrix.needsUpdate = true;
      trailMat.opacity = .55;
    }

    // 摸: tactile patches; grey circle after the miss.
    const missOn = phase === 2 && canGrasp && s.clip === 'grasp_miss' && s.ct > 1.3;
    missEl.style.opacity = missOn ? '1' : '0';
    if (phase === 2) {
      // Contact = a patch within 3 mm of the part (the miss never lights: the part has gone).
      const cylM = s.held ? inv.copy(target.matrixWorld).invert() : null;
      const eggM = s.egg ? new T.Matrix4().copy(eggStatic.matrixWorld).invert() : null;
      for (const pt of patches) {
        const mt = pt.m.material as T.MeshStandardMaterial;
        let dc = 1, de = 1;
        if (cylM || eggM) for (const v of pt.pts) {
          tmp2.copy(v).applyMatrix4(pt.m.matrixWorld);
          if (cylM) {
            tmp.copy(tmp2).applyMatrix4(cylM);
            const rr = Math.hypot(tmp.x - cylC.x, tmp.z - cylC.z) - cylR;
            const ay = Math.max(cylB.min.y - tmp.y, tmp.y - cylB.max.y, 0);
            dc = Math.min(dc, Math.hypot(Math.max(rr, 0), ay));
          }
          if (eggM) {
            tmp.copy(tmp2).applyMatrix4(eggM).sub(eggC).divide(eggH);
            de = Math.min(de, (tmp.length() - 1) * Math.min(eggH.x, eggH.y, eggH.z));
          }
        }
        pt.k = T.MathUtils.damp(pt.k, dc < .003 ? 1 : 0, 14, dt);
        pt.e = T.MathUtils.damp(pt.e, de < .003 ? 1 : 0, 10, dt);
        mt.color.copy(GREY).lerp(HOT, pt.k).lerp(SOFT, pt.e);
        mt.emissive?.copy(HOT).multiplyScalar(pt.k * .45).add(col.copy(SOFT).multiplyScalar(pt.e * .3));
      }
    }
  });
}
