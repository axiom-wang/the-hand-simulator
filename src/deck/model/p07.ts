// 第三关 · 触觉：看起来一样的两次抓取，手感完全不同. Design: 01_产品/模型公司客户介绍PPT_3D设计方案.md 第五节 P7.
// Beat 0 (timed, ~14 s): two Prima 1 lift two identical cups, first seen as "camera footage" (greyscale,
// framed, REC-like corners) — both look the same. At 6.2 s the view switches to the data layer: orange
// fingertip force arrows; left stays steady, right slowly tilts (8–11 s); at 13 s the right cup slips down a bit.
// Beat 1: bridge to P8 — Flex 2 with its three sensing layers (wrist camera cone, palm ToF 8×8, full-palm
// tactile) and three synchronized timelines scrolling beneath.
// The cup grasp (pose + hand placement) was solved offline against cup.glb so that all five fingertip pads
// touch the outer wall with ≤1 mm clearance and nothing penetrates (see GRASP below).
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Page, Ctx } from '../pages';
import { ORANGE, ease, smooth, type Actor, type Cam } from '../engine';
import { ORANGE_30 } from '../../brand/tokens';
import { gateBadge, gateDone, glowDot, lineMaterial, preloadModelKit, retargetReady, robotHandFrame, segments, setSegments, useHands, whenLoaded } from './kit';
import './p07.css';

// ───────────────────────── assets ─────────────────────────
let cupProto: T.Mesh | undefined;
let cupLoad: Promise<T.Mesh> | undefined;
const loadCup = () => cupLoad ??= new GLTFLoader().loadAsync('./xynova/model/props/cup.glb').then(g => {
  const m = g.scene.getObjectByName('cup') as T.Mesh;
  m.castShadow = m.receiveShadow = true;
  // a touch darker than the file's ceramic white so the cups read on the white stage (both identical)
  const mat = (m.material as T.MeshStandardMaterial).clone(); mat.color.set(0xd9d6d0); m.material = mat;
  return cupProto = m;
});
const isModelDeck = () => new URLSearchParams(location.search).get('v') === 'model' || (window as unknown as { __XYNOVA_VARIANT__?: string }).__XYNOVA_VARIANT__ === 'model';
if (isModelDeck()) { void loadCup(); void preloadModelKit({ hands: [{ model: 'prima1', slot: 0 }, { model: 'prima1', slot: 1 }] }); }

// ───────────────────────── grasp (cup frame: origin at the cup's bottom centre, +Y up) ─────────────────────────
/** Outer radius of cup.glb at height y (Ø60 bottom → Ø70 top, 95 mm tall). */
const cupR = (y: number) => .030 + .005 * T.MathUtils.clamp(y / .095, 0, 1);
/** Hand frame in the cup frame: thumb side up, fingers toward −X (around the cup's left side), palm toward +Z. */
const HAND_IN_CUP = new T.Matrix4().makeBasis(new T.Vector3(0, 1, 0), new T.Vector3(-1, 0, 0), new T.Vector3(0, 0, 1)).setPosition(.0798, .05, -.0631);
const GRASP: Record<string, number> = {
  FF4: .76, FF2: .52, FF1: .40, MF4: .84, MF2: .52, MF1: .40, RF4: .76, RF2: .46, RF1: .46, LF4: .56, LF2: .42, LF1: .30,
  TH5: 1.3, TH4: .35, TH3: .06, TH2: .15, TH1: 1.08,
};
const OPEN: Record<string, number> = { TH5: 1.3, TH4: .35, TH2: .15 };
/** Fingertip-pad contact points in link coordinates (the pad point nearest the cup wall in the grasp). */
const CONTACTS: [string, [number, number, number]][] = [
  ['TH1_Link', [.0148, -.0074, -.0064]], ['FF1_Link', [.0088, -.0007, -.0067]], ['MF1_Link', [.0088, -.0007, -.0067]],
  ['RF1_Link', [.0099, -.0012, -.0065]], ['LF1_Link', [.0085, -.0007, -.007]],
];
const CUP_X = [-.13, .17];

// ───────────────────────── timing (seconds of page time, beat 0) ─────────────────────────
const TL = { approach: [1, 2], close: [2, 2.8], lift: [3, 4.4], data: 6.2, arrows: 7, tilt: [8, 11], slip: 13, slipDur: .22 };
const LIFT = .07, SLIP = .012;
const CAM_A: Cam = { target: [.06, .07, 0], az: -.42, el: .36, dist: .98, shift: 300 };
const CAM_B: Cam = { target: [.05, .1, 0], az: -.5, el: .2, dist: .74, shift: 330 };
const CAM_FLEX: Cam = { target: [0, .19, .02], az: .85, el: .16, dist: 1.08, shift: 300 };

// ───────────────────────── force arrows ─────────────────────────
const ARROW_LEN = .028, HEAD = .008;
let arrowGeo: { shaft: T.BufferGeometry; head: T.BufferGeometry } | undefined;
const arrowMat = () => new T.MeshBasicMaterial({ color: ORANGE, transparent: true, depthTest: false, depthWrite: false });
function makeArrow(mat: T.Material) {
  arrowGeo ??= {
    shaft: new T.CylinderGeometry(.0011, .0011, 1, 10).translate(0, .5, 0),
    head: new T.ConeGeometry(.0032, HEAD, 14).translate(0, HEAD / 2, 0),
  };
  const g = new T.Group();
  const shaft = new T.Mesh(arrowGeo.shaft, mat), head = new T.Mesh(arrowGeo.head, mat);
  shaft.scale.y = ARROW_LEN - HEAD; head.position.y = ARROW_LEN - HEAD;
  shaft.renderOrder = head.renderOrder = 12;
  g.add(shaft, head);
  return g;
}

// ───────────────────────── timelines (beat 1) ─────────────────────────
const HIST = 120, RATE = 20;
const STRIP_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const STRIP_FS = `
  uniform sampler2D uHist; uniform float uHead, uKind, uOpacity; uniform vec3 uOrange; varying vec2 vUv;
  float val(float cell){ float i = mod(cell, ${HIST}.); return texelFetch(uHist, ivec2(int(i), 0), 0)[int(uKind)]; }
  void main(){
    float s = uHead - (1. - vUv.x) * ${HIST - 2}.;
    float cell = floor(s), f = fract(s), v = val(cell);
    vec3 col = vec3(.54); float a = 0.;
    if (uKind < .5) {                       // 视觉: grey thumbnail cards every 6 samples, blob = what the camera sees
      float card = floor(s / 6.), u = fract(s / 6.) * 6.;
      float vc = val(card * 6. + 3.);
      vec2 p = vec2(u / 5.2 - .5, vUv.y - .5) * vec2(1.25, 1.);
      float inside = step(u, 5.2) * step(.08, vUv.y) * step(vUv.y, .92);
      float blob = 1. - smoothstep(.12 + .16 * vc, .16 + .16 * vc, length(p));
      col = mix(vec3(.80), vec3(.38), blob); a = inside * .9;
    } else if (uKind < 1.5) {               // 接近觉: grey bars
      float h = .08 + .86 * v; a = step(vUv.y, h) * step(.18, f) * step(f, .82) * .85; col = vec3(.45);
    } else {                                // 触觉: orange bars, light when nothing is touched
      float h = .08 + .86 * v; a = step(vUv.y, h) * step(.18, f) * step(f, .82) * .95;
      col = mix(vec3(.93, .86, .82), uOrange, smoothstep(.05, .5, v));
    }
    a *= smoothstep(0., .12, vUv.x);        // fade out to the left (older)
    float base = (1. - smoothstep(0., .05, vUv.y)) * .5;
    gl_FragColor = vec4(mix(vec3(.55), col, a > 0. ? 1. : 0.), max(a, base) * uOpacity);
  }`;

function buildTimelines(c: Ctx) {
  const data = new Float32Array(HIST * 4);
  const tex = new T.DataTexture(data, HIST, 1, T.RGBAFormat, T.FloatType);
  tex.needsUpdate = true;
  const group = new T.Group(); group.name = 'p7-timelines';
  const W = .28, H = .024, GAP = .011;
  const mats: T.ShaderMaterial[] = [];
  const geo = new T.PlaneGeometry(W, H);
  for (let k = 0; k < 3; k++) {
    const m = new T.ShaderMaterial({
      vertexShader: STRIP_VS, fragmentShader: STRIP_FS, transparent: true, depthTest: false, depthWrite: false,
      uniforms: { uHist: { value: tex }, uHead: { value: 0 }, uKind: { value: k }, uOpacity: { value: 0 }, uOrange: { value: new T.Color(ORANGE) } },
    });
    const mesh = new T.Mesh(geo, m); mesh.renderOrder = 13;
    mesh.position.y = (1 - k) * (H + GAP);
    group.add(mesh); mats.push(m);
  }
  // "now" line through all three strips at the right end
  const now = segments(1, lineMaterial({ width: 1.4, onTop: true }));
  setSegments(now, [new T.Vector3(W / 2, 1.5 * H + GAP + .004, 0), new T.Vector3(W / 2, -1.5 * H - GAP - .004, 0)]);
  now.renderOrder = 14; group.add(now);
  c.add(group);
  const names = ['视觉', '接近觉', '触觉'];
  const labels = names.map((n, k) => {
    const anchor = new T.Object3D(); anchor.position.set(-W / 2 - .004, (1 - k) * (H + GAP), 0); group.add(anchor);
    const el = c.label(anchor, n, 'p7-tl'); el.style.opacity = '0'; return el;
  });
  let head = 0, acc = 0;
  c.exit(() => { geo.dispose(); mats.forEach(m => m.dispose()); tex.dispose(); now.geometry.dispose(); (now.material as T.Material).dispose(); });
  return {
    group,
    show(k: number) { mats.forEach(m => m.uniforms.uOpacity.value = k); labels.forEach(l => l.style.opacity = String(k)); group.visible = k > .001; },
    push(dt: number, cam: number, tof: number, touch: number) {
      acc += dt * RATE;
      while (acc >= 1) {
        acc -= 1; head++;
        const i = (head % HIST) * 4;
        data[i] = cam; data[i + 1] = tof; data[i + 2] = touch; data[i + 3] = 1;
        tex.needsUpdate = true;
      }
      mats.forEach(m => m.uniforms.uHead.value = head + acc);
    },
  };
}

// ───────────────────────── page ─────────────────────────
interface Rig { a: Actor; cup: T.Mesh; L: T.Matrix4; arrows: T.Group[]; refs: T.Vector3[]; dots: T.Group[]; links: T.Object3D[] }

function setJoints(a: Actor, pose: Record<string, number>) {
  a.rig.control.setPose(pose);
  Object.assign(a.rig.control.values, a.rig.control.targets);
  a.rig.control.update(0);
}

export const p07: Page = {
  id: 'm-p07', chapter: '6', title: '第三关 · 触觉', beats: 1,
  notes: [
    '开场先别说话，让对方看几秒"监控画面"：两只 Prima 1 抓起两个一模一样的杯子。从相机里看，两次抓取一模一样。',
    '画面自己切到数据层：橙色箭头是指尖视触觉读到的三维力。左边的力方向一直稳；右边的力方向在慢慢变，这时候相机里什么都看不出来。再过两秒，右边的杯子往下一滑。',
    '要讲的一句话：眼睛看不到的，手能感觉到。现在大部分模型的数据只有"看"和"动"，谁先把"摸"放进数据，谁的模型在精细操作上就先拉开差距——这是下一代数据的壁垒。',
    '→ 再按一次：切到 Flex 2。腕部相机（选配）、掌心 ToF 8×8 接近觉、全掌触觉叠成三层，下面三条时间轴同步在走。顺势引出下一页：这三路数据怎么录下来。',
    '边界：只说"力的方向在变"，不说"检测到滑移"。不说视触觉已经能在仿真里训练（还在和合作方联合开发）。演示样机没有视触觉，这一页只看 3D，现场不演。腕部相机是选配。',
  ].join('\n'),
  html: () => `<div class="col">
      <p class="kicker"><i></i>07<span>/</span>第三关 · 触觉</p>
      <h1 data-at="0">眼睛看不到的，<br>手能感觉到</h1>
      <p class="desc small p7-line" data-at="5.4"><b>Prima 1</b>五指视触觉 · 三维力</p>
      <div data-beat="1"><p class="desc small p7-line" data-at="0"><b>Flex 2</b>全掌触觉 + 接近觉 + 腕部相机（选配）</p></div>
    </div>
    <div class="p7-cam"><i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i>
      <span class="id"><b></b>CAM 01</span><span class="tc">00:00:00:00</span></div>
    <p class="src"><span data-at="0">力箭头、杯子下滑、三层感知与时间轴均为示意 · 腕部相机为选配</span><em data-at="0">示意</em></p>`,
  enter(c) {
    const badge = gateBadge(c, 3);
    c.cast({}, 0); // clear at once: an exit tween slid the previous page's hand across the new view
    c.look(CAM_A, 1.4);
    c.textStart = .8;
    const canvas = c.stage.renderer.domElement;
    const cam = c.layer.querySelector<HTMLElement>('.p7-cam')!;
    const tc = cam.querySelector<HTMLElement>('.tc')!;
    const footage = (on: boolean) => { cam.classList.toggle('on', on); canvas.style.filter = on ? 'grayscale(1) contrast(1.06) brightness(1.02)' : ''; };
    c.exit(() => { canvas.style.filter = ''; });
    c.at(.3, () => footage(true));
    c.at(TL.data, () => { if (c.beat === 0) footage(false); });
    c.every(() => {
      const f = Math.floor(c.t * 25), s = Math.floor(f / 25);
      tc.textContent = `00:00:${String(s % 60).padStart(2, '0')}:${String(f % 25).padStart(2, '0')}`;
    });

    const rigs: Rig[] = [];
    const tilt = { label: null as HTMLElement | null };
    const tmp = new T.Matrix4(), cupM = new T.Matrix4(), p = new T.Vector3(), n = new T.Vector3(), up = new T.Vector3(0, 1, 0);
    const pose: Record<string, number> = {};
    const arrowMaterial = arrowMat();
    const refMat = lineMaterial({ width: 1.1, opacity: .45, onTop: true, dashed: true });
    refMat.dashSize = .003; refMat.gapSize = .002;
    const refLines = segments(10, refMat);
    c.add(refLines); refLines.visible = false;
    c.exit(() => { arrowMaterial.dispose(); refMat.dispose(); refLines.geometry.dispose(); });

    whenLoaded(c, [cupProto, retargetReady('prima1') ? cupProto : undefined], () => Promise.all([loadCup(), preloadModelKit()]).then(() => [cupProto!, cupProto!]), () => {
      useHands(c, [{ model: 'prima1', slot: 0 }, { model: 'prima1', slot: 1 }], actors => {
        actors.forEach((a, i) => {
          a.place({ pos: [0, 0, 0] }, 0);
          a.frozen = true;
          a.rig.mount.quaternion.setFromEuler(new T.Euler(0, -Math.PI * .48, 0)); a.rig.mount.position.y = .004;
          a.holder.position.set(0, 0, 0); a.holder.quaternion.identity(); a.holder.scale.setScalar(1);
          setJoints(a, OPEN);
          const L = robotHandFrame(a).clone();
          const cup = c.add(cupProto!.clone());
          cup.position.set(CUP_X[i], 0, 0);
          const arrows = CONTACTS.map(() => { const g = makeArrow(arrowMaterial); g.visible = false; return c.add(g); });
          const dots = CONTACTS.map(() => c.add(glowDot(.0026)));
          const links = CONTACTS.map(([l]) => a.rig.root.getObjectByName(l)!);
          rigs.push({ a, cup, L, arrows, refs: CONTACTS.map(() => new T.Vector3()), dots, links });
        });
        (window as unknown as { __p07: unknown }).__p07 = { rigs, penetration: () => rigs.map(r => penetration(r)) };
        if (c.beat >= 1) bridge(c, rigs, badge);
      });
    });

    c.every(dt => {
      if (c.beat >= 1) refLines.visible = false;
      if (c.beat >= 1 || !rigs.length) return;
      const t = c.t;
      const approach = ease(smooth(t, TL.approach[0], TL.approach[1]));
      const closing = ease(smooth(t, TL.close[0], TL.close[1]));
      const lift = ease(smooth(t, TL.lift[0], TL.lift[1])) * LIFT;
      for (const k of Object.keys(GRASP)) pose[k] = T.MathUtils.lerp(OPEN[k] ?? 0, GRASP[k], closing);
      const data = t >= TL.data;
      const arrowsOn = smooth(t, TL.arrows, TL.arrows + .6);
      const pairs: T.Vector3[] = [];
      rigs.forEach((r, i) => {
        const right = i === 1;
        const slipK = right ? ease(smooth(t, TL.slip, TL.slip + TL.slipDur)) : 0;
        // the hand: approach from behind (−Z) and from above, then lift with the cup
        cupM.makeTranslation(CUP_X[i], lift, 0);
        tmp.copy(cupM).multiply(HAND_IN_CUP);
        tmp.elements[14] -= (1 - approach) * .07; tmp.elements[13] += (1 - approach) * .025;
        tmp.multiply(new T.Matrix4().copy(r.L).invert());
        tmp.decompose(r.a.holder.position, r.a.holder.quaternion, r.a.holder.scale);
        setJoints(r.a, pose);
        r.cup.position.set(CUP_X[i], lift - slipK * SLIP, 0);
        r.a.holder.updateWorldMatrix(true, true);
        // force direction: inward normal tilted up by the share of friction (steady on the left, slowly
        // tilting on the right; after the slip it settles back a little)
        let ang = T.MathUtils.degToRad(22 + 1.5 * Math.sin(t * 2.1 + i));
        if (right) {
          const tk = ease(smooth(t, TL.tilt[0], TL.tilt[1]));
          ang = T.MathUtils.degToRad(22 + 34 * tk + 1.5 * Math.sin(t * 2.1 + i));
          if (t > TL.slip) ang -= T.MathUtils.degToRad(16 * smooth(t, TL.slip, TL.slip + .6)) - T.MathUtils.degToRad(6 * Math.exp(-(t - TL.slip) * 5) * Math.sin((t - TL.slip) * 40));
        }
        CONTACTS.forEach(([, loc], k) => {
          p.set(...loc).applyMatrix4(r.links[k].matrixWorld);
          n.set(CUP_X[i] - p.x, 0, -p.z).normalize();
          const dir = n.clone().multiplyScalar(Math.cos(ang)).addScaledVector(up, Math.sin(ang)).normalize();
          const g = r.arrows[k];
          g.visible = data && arrowsOn > .001;
          g.scale.setScalar(Math.max(arrowsOn, .001));
          g.quaternion.setFromUnitVectors(up, dir);
          g.position.copy(p).addScaledVector(dir, -ARROW_LEN * arrowsOn - .0012);
          // dashed reference: the direction the force had when the grasp settled
          const d0 = n.clone().multiplyScalar(Math.cos(T.MathUtils.degToRad(22))).addScaledVector(up, Math.sin(T.MathUtils.degToRad(22)));
          r.refs[k].copy(p).addScaledVector(d0, -ARROW_LEN * 1.15);
          pairs.push(r.refs[k].clone(), p.clone());
          const dot = r.dots[k];
          dot.position.copy(p);
          const on = data ? arrowsOn : 0;
          dot.scale.setScalar(Math.max(T.MathUtils.damp(dot.scale.x, on, 6, dt), .0001));
        });
      });
      refLines.visible = data && arrowsOn > .5;
      if (refLines.visible) setSegments(refLines, pairs);
      // the right label appears once the tilt is visible
      if (!tilt.label && t >= TL.tilt[0] + 1.2 && rigs[1]) {
        const r = rigs[1];
        tilt.label = c.label(() => r.cup.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, 0, .05)), '力的方向在变', 'p7-note');
      }
    });
    c.at(TL.data, () => {
      if (c.beat >= 1) return;
      c.stage.look(CAM_B, 1.4);
      for (const r of rigs) r.a.set({ data: true, heat: true });
    });
    c.at(TL.slip + 1, () => gateDone(badge));
    // dev/peek handle (also available before the hands load)
    (window as unknown as { __p07: unknown }).__p07 = { rigs, penetration: () => rigs.map(r => penetration(r)) };
  },
  beat(c, n) {
    if (n !== 1) return;
    const w = (window as unknown as { __p07?: { rigs: Rig[] } }).__p07;
    bridge(c, w?.rigs ?? [], c.layer.querySelector<HTMLElement>('.gates'));
  },
};

/** Beat 1: Prima 1 + cups leave; Flex 2 shows its three sensing layers with three timelines beneath. */
function bridge(c: Ctx, rigs: Rig[], badge: HTMLElement | null) {
  c.layer.querySelector('.p7-cam')?.classList.remove('on');
  c.stage.renderer.domElement.style.filter = '';
  for (const r of rigs) {
    r.cup.visible = false; r.arrows.forEach(g => g.visible = false); r.dots.forEach(d => d.visible = false);
    r.a.place(null, .9);
  }
  c.layer.querySelectorAll<HTMLElement>('.label.p7-note').forEach(e => e.remove());
  const f = c.a.flex2;
  c.cast({ flex2: { pos: [0, 0, 0] } }, 1.4);
  f.set({ data: true, sensors: 'both', heat: true });
  f.play([], 'idle_breath');
  c.stage.look(CAM_FLEX, 1.6);
  if (badge) gateDone(badge);
  const cycle = () => { if (c.beat < 1) return; f.play(['grasp_egg'], null); c.at(c.t + 4.4, cycle); };
  c.at(c.t + 1.6, cycle);
  const tl = buildTimelines(c);
  tl.show(0);
  // timelines sit under the hand, facing the camera
  tl.group.position.set(.12, .05, .15); tl.group.rotation.y = CAM_FLEX.az;
  const t0 = c.t;
  // tactile contact colouring (illustrative, from distance to the egg), same rule as the general deck's P6
  const light = new T.Color(ORANGE_30), hot = new T.Color(ORANGE);
  const box = new T.Box3(), p = new T.Vector3(), q = new T.Vector3();
  const touched = new Set<T.MeshStandardMaterial>();
  c.exit(() => { for (const m of touched) m.emissive?.setRGB(0, 0, 0); });
  const vals = f.rig.control.values;
  c.every(dt => {
    tl.show(smooth(c.t, t0 + 1.2, t0 + 2));
    const egg = (f.rig as unknown as { props: Map<string, T.Object3D> }).props.get('grasp_egg');
    const has = f.clip === 'grasp_egg' && !!egg?.parent;
    if (has) box.setFromObject(egg!);
    let touch = 0;
    for (const m of f.tactile) {
      let k = 0;
      if (has) {
        m.geometry.boundingSphere ?? m.geometry.computeBoundingSphere();
        p.copy(m.geometry.boundingSphere!.center); m.localToWorld(p);
        box.clampPoint(p, q);
        k = 1 - T.MathUtils.clamp((p.distanceTo(q) - .004) / .016, 0, 1);
      }
      touch = Math.max(touch, k);
      const mat = m.material as T.MeshStandardMaterial;
      mat.color.copy(light).lerp(hot, k); mat.emissive?.copy(hot).multiplyScalar(k * .5); touched.add(mat);
    }
    const closure = T.MathUtils.clamp(((vals.FF3 ?? 0) + (vals.MF3 ?? 0) + (vals.TH2 ?? 0)) / 2.4, 0, 1);
    const wobble = .04 * Math.sin(c.t * 7.3);
    tl.push(dt, .35 + .45 * closure + wobble, T.MathUtils.clamp(.25 + .7 * closure + wobble, 0, 1), touch);
  });
}

/** Max penetration (m, >0 = inside) of the hand's visible surface into its cup wall, for checks. */
function penetration(r: Rig) {
  const v = new T.Vector3(), inv = new T.Matrix4();
  r.cup.updateWorldMatrix(true, false); inv.copy(r.cup.matrixWorld).invert();
  let worst = -1;
  r.a.rig.root.traverse(o => {
    if (!(o instanceof T.Mesh) || !o.visible || /^(marker_|abstract_|illustrative_|touch_)/.test(o.name)) return;
    const pos = o.geometry.attributes.position; const step = Math.max(1, Math.floor(pos.count / 3000));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i);
      if (o instanceof T.SkinnedMesh) o.applyBoneTransform(i, v);
      v.applyMatrix4(o.matrixWorld).applyMatrix4(inv);
      if (v.y < .004 || v.y > .095) continue;
      worst = Math.max(worst, cupR(v.y) - Math.hypot(v.x, v.z));
    }
  });
  return worst;
}
