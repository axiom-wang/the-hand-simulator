// P12 从一个工位开始. P11's scene collapses onto the lit station (the persistent Synca
// work station). Four floor tiles lead to it along -x; the camera walks them. One key
// press per tile (beats 0..3), on each tile one thing happens:
//   调研  a scan light sweeps the station, it turns into a point cloud, five small icons
//         appear: 工件 公差 节拍 班次 环境
//   评估  the cloud condenses back into the station; the parts that need help (camera,
//         fixture) get a light-orange outline, the rest stays white; 能不能做，先说清楚
//   验证  a crate drops and opens, Synca in it is installed on the station and starts working
//   部署  the station copies itself along the floor lines into a row; the camera rises
// The optional "station info card" is 【待定】 and not built.
// Every step is a function of (step, seconds since the step began), so the page works
// entered directly, with beats pressed fast, and backwards (pages are entered fresh).
// p12Row() builds the finished row at once: P13 starts from it.
import * as T from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Ctx, Page } from '../pages';
import { ORANGE, ease, type Cam } from '../engine';
import { ORANGE_30, ORANGE_70 } from '../../brand/tokens';
import { asset } from './assets';
import { MAT, box, shadows, sstep, lerp } from './kit';
import { keepStation, type Station } from './station';
import { floorLines, slotX, SLOTS, type FloorLines } from './floor-lines';
import { customer, p11Layout, p11Module, p11Wire, p11Reach, p11SyncaWork, p11Aim, p11State } from './p11-customer';

// ── layout ──
const TILE_X = [-4.25, -3.3, -2.35, -1.4];
const WORDS = ['调研', '评估', '验证', '部署'];
const CAMS: Cam[] = [
  { target: [-2.4, .25, .1], az: -1.2, el: .3, dist: 6.4, shift: 280 },
  { target: [-1.5, .4, .3], az: -1.15, el: .3, dist: 5.2, shift: 280 },
  { target: [-1.0, .5, .7], az: -1.0, el: .3, dist: 5.0, shift: 250 },
  { target: [3.7, -.5, .3], az: -.6, el: .55, dist: 15, shift: 340 },
];
const CRATE_AT = new T.Vector3(.35, 0, 1.75);
const ROW = 6;                           // stations in the finished row

const ICONS: [string, string][] = [
  ['工件', '<path d="M12 3 20 7.5v9L12 21 4 16.5v-9z"/><path d="M12 12 4 7.5M12 12l8-4.5M12 12v9"/>'],
  ['公差', '<path d="M4 8h16M4 16h16"/><path d="m8 5-3 3 3 3M16 13l3 3-3 3"/>'],
  ['节拍', '<circle cx="12" cy="13" r="7.5"/><path d="M12 8.5V13l3 2M9 3h6"/>'],
  ['班次', '<path d="M5 17a7 7 0 0 1 14 0"/><path d="M3 17h18M12 5v3M5.6 8.6l2 2M18.4 8.6l-2 2"/>'],
  ['环境', '<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z"/><path d="M12 9v7"/>'],
];

// ── what a station needs besides the bench: camera on a mast, a fixture ──
export interface P12Extras { group: T.Group; camera: T.Object3D; fixture: T.Object3D; tint(k: number): void }
const SOFT = new T.Color(ORANGE_30);
export function p12Extras(st: Station): P12Extras {
  const group = new T.Group(); group.name = 'p12Extras';
  const shelf = st.shelfY, pick = st.totes.pick.position, place = st.totes.place.position;
  const fillMat = () => new T.MeshStandardMaterial({ color: 0xffffff, roughness: .5, metalness: .05 });
  const mats: T.MeshStandardMaterial[] = [];
  const part = (w: number, h: number, d: number, x: number, y: number, z: number, parent: T.Object3D) => {
    const m = fillMat(); mats.push(m);
    const b = box(w, h, d, m, .004); b.position.set(x, y, z); parent.add(shadows(b)); return b;
  };
  const camera = new T.Group(); camera.name = 'p12Camera';
  const cx = pick.x, cz = pick.z + .2, top = shelf + .62;
  part(.03, .62, .03, cx, shelf + .31, cz, camera);                     // mast
  part(.026, .026, .2, cx, top, cz - .1, camera);                       // arm over the pick tote
  part(.08, .05, .06, cx, top - .03, pick.z, camera);                   // camera body
  const lens = new T.Mesh(new T.CylinderGeometry(.015, .015, .02, 20), MAT.graphite); lens.position.set(cx, top - .068, pick.z); camera.add(shadows(lens));
  const fixture = new T.Group(); fixture.name = 'p12Fixture';
  const fx = (pick.x + place.x) / 2, fz = pick.z;
  part(.2, .012, .16, fx, shelf + .006, fz, fixture);                   // jig plate
  part(.02, .05, .16, fx - .07, shelf + .037, fz, fixture);
  part(.02, .05, .16, fx + .07, shelf + .037, fz, fixture);
  group.add(camera, fixture);
  // light-orange outlines
  const edges: T.LineSegments[] = [];
  group.traverse(o => { if (o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial && o.material !== MAT.graphite) {
    const l = new T.LineSegments(new T.EdgesGeometry(o.geometry, 30), new T.LineBasicMaterial({ color: ORANGE_70, transparent: true, opacity: 0 }));
    l.position.copy(o.position); l.quaternion.copy(o.quaternion); o.parent!.add(l); edges.push(l);
  } });
  return {
    group, camera, fixture,
    tint(k) {
      for (const m of mats) m.color.set(0xffffff).lerp(SOFT, k);
      for (const e of edges) (e.material as T.LineBasicMaterial).opacity = k;
    },
  };
}

// ── point cloud ──
const CLOUD_VERT = `
uniform float uJit, uTime, uScale, uSize, uLo, uHi;
attribute vec3 aJ; attribute float aS;
varying float vVis; varying float vHot; varying float vS;
void main() {
  vec3 p = position + aJ * uJit * (.6 + .4 * sin(uTime * 1.7 + aS * 40.));
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uScale / -mv.z * (.7 + .6 * aS);
  vVis = step(uLo, position.x) * step(position.x, uHi);
  vHot = 1. - smoothstep(0., .4, min(uHi - position.x, position.x - uLo));
  vS = aS;
}`;
const CLOUD_FRAG = `
uniform vec3 uCol, uHot; uniform float uAlpha;
varying float vVis; varying float vHot; varying float vS;
void main() {
  if (vVis < .5) discard;
  vec2 q = gl_PointCoord * 2. - 1.; float r = dot(q, q);
  if (r > 1.) discard;
  gl_FragColor = vec4(mix(uCol, uHot, vHot), (1. - r * .6) * uAlpha * (.55 + .45 * vS));
}`;

function sampleCloud(roots: T.Object3D[], count: number) {
  type Tri = { a: T.Vector3; b: T.Vector3; c: T.Vector3; area: number };
  const tris: Tri[] = []; let total = 0;
  for (const root of roots) {
    root.updateWorldMatrix(true, true);
    root.traverse(o => {
      const m = o as T.Mesh;
      if (!m.isMesh || !m.visible || m.name.startsWith('illustrative_')) return;
      const pos = m.geometry.getAttribute('position'), idx = m.geometry.index;
      if (!pos) return;
      const n = idx ? idx.count : pos.count;
      const v = (i: number) => new T.Vector3().fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m.matrixWorld);
      for (let i = 0; i + 2 < n; i += 3) {
        const a = v(i), b = v(i + 1), c = v(i + 2);
        const area = new T.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).length() / 2;
        if (area > 1e-8) { tris.push({ a, b, c, area }); total += area; }
      }
    });
  }
  const cum: number[] = []; let s = 0; for (const t of tris) cum.push(s += t.area);
  const pos = new Float32Array(count * 3), aJ = new Float32Array(count * 3), aS = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const r = Math.random() * total; let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid; }
    const t = tris[lo]; let u = Math.random(), w = Math.random(); if (u + w > 1) { u = 1 - u; w = 1 - w; }
    const p = t.a.clone().addScaledVector(t.b.clone().sub(t.a), u).addScaledVector(t.c.clone().sub(t.a), w);
    pos.set([p.x, p.y, p.z], i * 3);
    const j = new T.Vector3(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize().multiplyScalar(Math.random());
    aJ.set([j.x, j.y, j.z], i * 3); aS[i] = Math.random();
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('aJ', new T.BufferAttribute(aJ, 3)); g.setAttribute('aS', new T.BufferAttribute(aS, 1));
  const uniforms = {
    uJit: { value: .03 }, uTime: { value: 0 }, uScale: { value: 1800 }, uSize: { value: .011 }, uLo: { value: -1e3 }, uHi: { value: -1e3 },
    uCol: { value: new T.Color(0x45443f) }, uHot: { value: new T.Color(ORANGE) }, uAlpha: { value: 1 },
  };
  const mat = new T.ShaderMaterial({ uniforms, vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, transparent: true, depthWrite: false });
  const points = new T.Points(g, mat); points.frustumCulled = false; points.renderOrder = 6;
  return { points, uniforms };
}

// ── crate ──
function buildCrate() {
  const a = asset('fixtures', 'crate');
  let lid: T.Object3D | null = null;
  const group = new T.Group();
  if (a) {
    a.traverse(o => { if (!lid && /^crate_lid(_\d+)?$/.test(o.name)) lid = o; });
    group.add(a);
  } else {
    const w = 1.0, h = .72, d = .8, t = .03;
    const floor = box(w, t, d, MAT.white, .004); floor.position.y = t / 2; group.add(shadows(floor));
    for (const [x, z, ww, dd] of [[0, d / 2 - t / 2, w, t], [0, -d / 2 + t / 2, w, t], [w / 2 - t / 2, 0, t, d], [-w / 2 + t / 2, 0, t, d]] as const) {
      const wall = box(ww, h, dd, MAT.white, .004); wall.position.set(x, h / 2, z); group.add(shadows(wall));
    }
    const pivot = new T.Group(); pivot.position.set(0, h, -d / 2);          // hinge on the back edge
    const l = box(w, t, d, MAT.light, .004); l.position.set(0, t / 2, d / 2); pivot.add(shadows(l)); group.add(pivot);
    lid = pivot;
  }
  const lidNode = lid as T.Object3D | null;
  const rest = lidNode ? lidNode.rotation.x : 0;
  // The library crate is sized for a Flex 2 with forearm: scale it up for Synca and lay it lengthwise along x.
  const outer = new T.Group(); outer.add(group);
  if (a) { group.scale.setScalar(1.5); group.rotation.y = Math.PI / 2; }
  outer.updateWorldMatrix(true, true);
  const bb = new T.Box3().setFromObject(outer);
  // Both lids open by a negative turn about local X (the asset: -110°; the fallback pivot hinges on its back edge).
  return { group: outer, bb, open(k: number) { if (lidNode) lidNode.rotation.x = rest - k * (110 * Math.PI / 180); } };
}

// ── the finished row ──
/** A static copy of the station (and its extras and a posed Synca) at slot k. Page-owned; k = 0 is the station itself. */
export function p12Replica(c: Ctx, st: Station, ex: P12Extras | null, k: number, poseT: number) {
  const s = c.a.synca, g = new T.Group(); g.name = 'replica' + k;
  g.position.x = slotX(k) - slotX(0);
  // Object3D.clone() JSON-copies userData, which holds the Station (circular): clone without it.
  const ud = st.group.userData; st.group.userData = {};
  const copy = st.group.clone(true); st.group.userData = ud;
  g.add(copy); if (ex) g.add(ex.group.clone(true));
  const keepT = s.t; s.t = poseT; s.update(0); s.t = keepT;
  const arm = cloneSkinned(s.rig.mount); arm.position.copy(st.syncaPos); arm.rotation.y = st.syncaYaw;
  g.add(arm);
  if (k >= 2) {
    // Performance: the hand is ~280k triangles per Synca; from the second copy on it is too small to see, so it is left out.
    const hand = new Set<T.Object3D>(s.handMeshes), src: T.Object3D[] = [], dst: T.Object3D[] = [];
    s.rig.mount.traverse(o => src.push(o)); arm.traverse(o => dst.push(o));
    src.forEach((o, i) => { if (hand.has(o) && dst[i]) dst[i].visible = false; });
  }
  c.add(g);
  return g;
}
/** The whole row at once (slots 1…count-1), Synca posed differently in each. */
export function p12Row(c: Ctx, st: Station, ex: P12Extras | null, count = ROW) {
  c.a.synca.update(.8);                  // finish the blend into the work clip so poses can be sampled
  const out: T.Group[] = [];
  for (let k = 1; k < count; k++) out.push(p12Replica(c, st, ex, k, .5 + k * .83));
  return out;
}

/** Station state a page starts from: working, lit, locked. */
export function p12StationWorking(c: Ctx, st: Station) {
  st.rise(1); st.lock(1); st.light(1); st.cable(1);
  c.cast({ synca: { pos: st.syncaPos.toArray() as [number, number, number], yaw: st.syncaYaw } }, 0);
  p11SyncaWork(c);
}

// ── page ──

export const p12: Page = {
  id: 'i12', chapter: '', title: '从一个工位开始', beats: 3,
  notes: '四块地砖，一步一拍（→ 走下一步）。\n1 调研：一道扫描光扫过工位，工位变成点云，五个图标是现场要问清楚的：工件、公差、节拍、班次、环境。\n2 评估：点云重新凝成工位。白色的是能直接做的，浅橙描边的（相机、工装）需要配合。重点放在这里："能不能做，我们先说清楚，再让您投入。"\n3 验证：包装箱落下打开，Synca 装到工位上开始干活（呼应工厂页的装箱）。\n4 部署：这个工位沿着地坪线一个接一个复制成一排，镜头拉高。\n不讲价格，不讲回本，不讲节拍；复制的数量只是示意。',
  html: () => `<div class="col">
      <p class="kicker"><i></i>12<span>/</span>路径</p>
      <h1 data-at="0">从一个工位开始</h1>
      <div data-beat="1"><p class="say" data-at="0">能不能做，先说清楚</p></div>
    </div>
    <p class="src"><span>动作与数量均为示意 · 不代表节拍</span><em>示意</em></p>`,
  enter(c) {
    p11Reach(c);
    const fromP11 = performance.now() - p11State.leftAt < 400;
    const st = keepStation(c);
    const fl: FloorLines = floorLines(c, 1);
    const s = c.a.synca;
    const syncaPos = st.syncaPos.toArray() as [number, number, number];

    // ── state ──
    let step = 0; const t0 = [fromP11 ? 1.8 : .7, 0, 0, 0];
    const U = (k: number) => k < step ? 99 : k === step ? c.t - t0[k] : -1;
    ctl = {
      go(n: number) { for (let k = step + 1; k <= n; k++) t0[k] = c.t; step = n; c.look(CAMS[Math.min(n, 3)], n === 3 ? 3.6 : 2.2); },
    };

    // ── floor tiles ──
    const tiles = TILE_X.map((x, i) => {
      const mat = new T.MeshStandardMaterial({ color: 0xcfcdc8, roughness: .7, emissive: 0xffffff, emissiveIntensity: 0 });
      const m = c.add(shadows(box(.8, .014, .8, mat, .004))); m.position.set(x, .007, 0);
      const edge = c.add(new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(.8, .014, .8)), new T.LineBasicMaterial({ color: 0x8f8e89 })));
      edge.position.copy(m.position);
      const a = c.add(new T.Object3D()); a.position.set(x, .03, 0);
      const el = c.label(a, `<small>0${i + 1}</small>${WORDS[i]}`, 'tile');
      return { mat, el, lit: 0 };
    });

    // ── what the station looks like + the extras ──
    const ex = p12Extras(st); c.add(ex.group);
    ex.camera.visible = ex.fixture.visible = false;
    const bb = new T.Box3().setFromObject(st.group).union(new T.Box3().setFromObject(ex.group));
    const xMin = bb.min.x - .2, xMax = bb.max.x + .2;
    const cloud = sampleCloud([st.group, ex.group], 9000); c.add(cloud.points);
    // clipping: the solid station dissolves behind the scan bar and comes back behind the second one
    const plane = new T.Plane(new T.Vector3(1, 0, 0), 1e3);
    const rend = c.stage.renderer, wasLocal = rend.localClippingEnabled;
    const clipMats: T.Material[] = [];
    for (const root of [st.group, ex.group]) root.traverse(o => {
      const m = (o as T.Mesh).material; if (!m) return;
      for (const x of Array.isArray(m) ? m : [m]) if (!clipMats.includes(x)) clipMats.push(x);
    });
    let clipOn = false;
    const setClip = (on: boolean) => {
      if (on === clipOn) return; clipOn = on; rend.localClippingEnabled = on || wasLocal;
      for (const m of clipMats) { m.clippingPlanes = on ? [plane] : null; m.needsUpdate = true; }
    };
    const bar = c.add(new T.Group()); bar.position.set(0, .7, .1);
    bar.add(new T.Mesh(new T.PlaneGeometry(1.7, 1.5).rotateY(Math.PI / 2), new T.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: .2, side: T.DoubleSide, depthWrite: false })));
    bar.add(new T.LineSegments(new T.EdgesGeometry(new T.PlaneGeometry(1.7, 1.5).rotateY(Math.PI / 2)), new T.LineBasicMaterial({ color: ORANGE })));
    bar.visible = false;

    // ── survey icons + extra tags ──
    const icoAt: [number, number, number][] = [[.3, .55, -1.5], [.3, 1.2, -.85], [.3, 1.55, 0], [.3, 1.2, .85], [.3, .55, 1.5]];
    const icons = ICONS.map(([w, svg], i) => {
      const a = c.add(new T.Object3D()); a.position.set(...icoAt[i]);
      return c.label(a, `<svg viewBox="0 0 24 24">${svg}</svg>${w}`, 'ico');
    });
    const tag = (o: T.Object3D, txt: string) => { const a = c.add(new T.Object3D()); const b = new T.Box3().setFromObject(o); b.getCenter(a.position); a.position.y = b.max.y + .12; return c.label(a, txt, 'shake'); };
    const tagCam = tag(ex.camera, '相机'), tagFix = tag(ex.fixture, '工装');
    for (const t of [tagCam, tagFix]) t.style.opacity = '0';

    // ── crate, Synca arrival ──
    const crate = buildCrate(); c.add(crate.group); crate.group.visible = false;
    let appeared = false, flew = false, working = false;
    const place = (o: T.Object3D, v: T.Vector3) => o.position.copy(v);
    // ── pulses along the lane + replicas ──
    const pulses = Array.from({ length: SLOTS }, () => { const m = c.add(new T.Mesh(new T.BoxGeometry(.6, .012, .035), new T.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: 0, depthWrite: false }))); m.position.y = .014; return m; });
    const replicas = new Map<number, T.Group>();
    const spawn = (k: number) => 1.1 + (k - 1) * .75;

    // ── P11 collapse (only when we come from P11) ──
    const fades: { mats: T.Material[]; g: T.Object3D; from: T.Vector3 }[] = [];
    if (fromP11) {
      const { lit, pos } = p11Layout(customer);
      for (const sdef of customer.stations) {
        const m = p11Module(sdef.module), from = pos(sdef.at);
        const mats: T.Material[] = [];
        if (sdef === lit) {
          m.group.traverse(o => { const mm = o as T.Mesh; if (mm.isMesh) { mm.material = (mm.material as T.Material).clone(); (mm.material as T.Material).transparent = true; mats.push(mm.material as T.Material); } });
        } else for (const w of p11Wire(m.group)) { w.opacity = .85; mats.push(w); }
        c.add(m.group); m.group.position.copy(from);
        fades.push({ mats, g: m.group, from });
      }
    }
    // Synca: from P11 it is working at the module's mount; it leaves while the module collapses.
    if (fromP11) {
      const lit = p11Layout(customer).lit, mod = p11Module(lit.module);
      c.cast({ synca: { pos: mod.mount.toArray() as [number, number, number], yaw: p11Aim(s.rig, mod.mount, mod.work) } }, 0);
      c.at(.1, () => c.cast({}, 1.2));
    } else c.cast({}, 0);
    st.light(0); st.lock(0);
    fl.highlightSlot(0, 1);

    c.look(CAMS[0], fromP11 ? 2.6 : 0);
    c.exit(() => { setClip(false); rend.localClippingEnabled = wasLocal; st.light(1); st.lock(1); s.frozen = false; ctl = null; });

    // ── per frame ──
    c.every(dt => {
      const u0 = U(0), u1 = U(1), u2 = U(2), u3 = U(3);
      // collapse
      for (const f of fades) {
        const k = sstep(c.t, 0, 1.3);
        f.g.position.lerpVectors(f.from, new T.Vector3(), ease(k) * .7); f.g.position.y = -.25 * k;
        for (const m of f.mats) { m.opacity = (m instanceof T.LineBasicMaterial ? .85 : 1) * (1 - k); m.transparent = true; }
        f.g.visible = k < 1;
      }
      // tiles
      tiles.forEach((t, i) => {
        t.lit = lerp(t.lit, step >= i && c.t > t0[0] - .3 ? 1 : 0, 1 - Math.exp(-6 * dt));
        t.mat.color.set(0xcfcdc8).lerp(new T.Color(0xffffff), t.lit); t.mat.emissiveIntensity = .3 * t.lit;
        t.el.classList.toggle('on', t.lit > .5);
      });
      fl.highlightSlot(0, 1);
      // scan 1 / condense 2
      const sweep1 = u0 < 0 ? 0 : u0 >= 99 ? 1 : sstep((u0 - .5) / 2.6, 0, 1);
      const sweep2 = u1 < 0 ? 0 : u1 >= 99 ? 1 : sstep((u1 - .3) / 2.6, 0, 1);
      const A = lerp(xMin, xMax, sweep1), B = lerp(xMin, xMax, sweep2);
      const cu = cloud.uniforms; cu.uTime.value = c.t; cu.uScale.value = 1080 / (2 * Math.tan(c.stage.camera.fov * Math.PI / 360)) * rend.getPixelRatio();
      const phase2 = step >= 1;
      cu.uHi.value = phase2 ? 1e3 : (sweep1 <= 0 ? -1e3 : A);
      cu.uLo.value = phase2 ? (sweep2 >= 1 ? 1e3 : B) : -1e3;
      cu.uJit.value = phase2 ? .03 * (1 - sstep(u1, 0, 1.6)) : .03;
      cloud.points.visible = step < 2 && !(phase2 && sweep2 >= 1);
      if (step < 2) {
        setClip(true);
        if (!phase2) plane.set(new T.Vector3(1, 0, 0), -A); else plane.set(new T.Vector3(-1, 0, 0), B);
      } else setClip(false);
      bar.visible = step < 2 && ((!phase2 && sweep1 > 0 && sweep1 < 1) || (phase2 && sweep2 > 0 && sweep2 < 1));
      bar.position.x = phase2 ? B : A;
      // extras: appear with the condense sweep, orange-outlined
      ex.camera.visible = ex.fixture.visible = phase2;
      ex.tint(sstep(u1, 2.2, 3.2));
      tagCam.style.opacity = tagFix.style.opacity = String(u1 > 2.8 && step < 3 ? 1 : 0);
      // icons
      icons.forEach((el, i) => el.classList.toggle('on', u0 > 3.2 + i * .25 && !(u1 > .2)));
      // crate + Synca arrival
      if (step >= 2) {
        const k = step > 2 ? 99 : u2;
        crate.group.visible = k < 5.6;
        const drop = k >= 99 ? 1 : sstep(k, 0, 1.0);
        const fall = k >= 99 ? 0 : (1 - ease(drop)) * 3.2 + (drop >= 1 ? Math.max(0, .06 * Math.sin((k - 1) * 14) * Math.exp(-(k - 1) * 5)) : 0);
        place(crate.group, new T.Vector3(CRATE_AT.x, fall, CRATE_AT.z));
        crate.open(k >= 99 ? 0 : sstep(k, 1.1, 2.0));
        const out = k >= 99 ? 1 : sstep(k, 4.5, 5.5);
        crate.group.scale.setScalar(Math.max(.001, 1 - out));
        if (k >= 99) { if (!working) { working = true; appeared = flew = true; p12StationWorking(c, st); } }
        else {
          if (!appeared && k >= 1.8) {
            appeared = true;
            const h = crate.bb.max.y - crate.bb.min.y, w = Math.min(crate.bb.max.x - crate.bb.min.x, crate.bb.max.z - crate.bb.min.z);
            const fit = Math.min(1, h * .8 / .85, w * .8 / .7);
            c.cast({ synca: { pos: [CRATE_AT.x, crate.bb.min.y + .05, CRATE_AT.z], yaw: st.syncaYaw, scale: fit } }, 0);
            s.set({}); s.hold('reach_grasp_place', 0);
          }
          if (!flew && k >= 2.4) {
            flew = true;
            s.flyTo(new T.Vector3(...syncaPos), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), st.syncaYaw), 1.5);
          }
          if (flew && !working && k >= 4.0) { working = true; p11SyncaWork(c); st.light(1); }
          st.lock(sstep(k, 3.7, 4.4));
          if (!working) st.light(0);
        }
      }
      // deploy
      const slotsLit: number[] = [];
      for (let k = 1; k < ROW; k++) {
        const kk = step >= 3 ? (u3 >= 99 ? 99 : u3 - spawn(k)) : -1;
        const pulse = pulses[k];
        if (kk >= -.5) {
          const pu = kk >= 99 ? 1 : sstep(kk, -.5, 0);
          pulse.position.x = lerp(slotX(k - 1), slotX(k), pu);
          (pulse.material as T.MeshBasicMaterial).opacity = kk >= 99 ? 0 : Math.sin(Math.PI * Math.min(1, Math.max(0, (kk + .5) / .5))) * .9;
        } else (pulse.material as T.MeshBasicMaterial).opacity = 0;
        if (kk >= 0) {
          let g = replicas.get(k);
          if (!g) { g = p12Replica(c, st, ex, k, .6 + k * .9); replicas.set(k, g); }
          const grow = kk >= 99 ? 1 : sstep(kk, 0, .6);
          g.scale.set(1, Math.max(.001, grow), 1); g.visible = grow > 0;
          slotsLit.push(k);
        }
      }
      for (let k = 1; k < SLOTS; k++) fl.highlightSlot(k, slotsLit.includes(k) ? 1 : 0);
    });
  },
  beat(c, n) { ctl?.go(n); void c; },
};
let ctl: { go(n: number): void } | null = null;
