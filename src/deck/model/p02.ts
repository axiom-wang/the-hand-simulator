// 公司 · 核心件自研；三只手，三种用途. Design: 01_产品/模型公司客户介绍PPT_3D设计方案.md 第五节 P2.
// From P1: its Prima 1 is still standing at the centre and recedes there as the parts come in.
// Beat 0: the five core-part categories (the general deck's generic part shapes) float with their 自研 tags and
// stay until the presenter advances. Beat 1: the parts drift outward and fade while one Prima 1 grows in the
// centre; the camera pulls back and the hand repeats into a row while the company cards come up.
// Beat 2: the row folds back into the hand, Prima 1 / Flex 2 / Synca XFS step
// onto pedestals and each does one representative motion, one caption line under each.
// The parts are a symbol of what the company makes; they are not put into the hand's real positions.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Page } from '../pages';
import { type Actor, type Cam, ORANGE, ease, smooth } from '../engine';
import { leaveStill } from './handoff';
import './p02.css';

type V3 = [number, number, number];

const CORES: { name: string; label: string; at: V3; side: 'l' | 'r' }[] = [
  { name: 'motor_electronics', label: '电机与电控', at: [-.15, .21, .02], side: 'l' },
  { name: 'joint_module', label: '减速器 / 关节模组', at: [.15, .23, -.02], side: 'r' },
  { name: 'lead_screw', label: '丝杠', at: [-.17, .07, .03], side: 'l' },
  { name: 'linear_actuator', label: '微型电缸', at: [.16, .08, 0], side: 'r' },
  { name: 'motion_control', label: '运动控制算法', at: [.01, .32, -.03], side: 'r' },
];
const CENTRE = new T.Vector3(0, .1, 0);
const CORE_SCALE = 1.55;
// beat-1 timeline (seconds after the presenter advances to beat 1; same spacing as the old automatic run)
const T_FLY = .2, T_HAND = 1.15, T_ROW = 2.8;
/** Page time over which the Prima 1 left by P1 recedes (ends before beat 1 can bring the hand back). */
const T_LEAVE = [.1, 1.05];
/** Row of copies beside the hand (the hand itself stays at the origin). */
const ROW: V3[] = [1, 2, 3, 4, 5, 6].map(i => [i * .15, 0, -i * .12] as V3);

const CAM_PARTS: Cam = { target: [0, .18, 0], az: .28, el: .1, dist: 1.0, shift: 340 };
const CAM_FORM: Cam = { target: [0, .13, 0], az: .34, el: .12, dist: .82, shift: 300 };
const CAM_ROW: Cam = { target: [.45, .07, -.36], az: .35, el: .2, dist: 2.3, shift: 355 };
// Beat 1: three pedestals. Prima 1 (≈0.2 m) and Flex 2 stand on plinths so the three read at one height.
type Line = 'prima1' | 'flex2' | 'synca';
const PLINTH: Record<Line, number> = { prima1: .21, flex2: .07, synca: 0 };
const LINE: Record<Line, { pos: V3; yaw?: number }> = {
  prima1: { pos: [-.42, PLINTH.prima1, .22], yaw: .35 }, flex2: { pos: [0, PLINTH.flex2, .14] }, synca: { pos: [.48, 0, -.1] },
};
const CAM_LINE: Cam = { target: [.04, .29, 0], az: 0, el: .05, dist: 2.3, shift: 300 };
const CAPTIONS: Record<Line, [string, string]> = {
  prima1: ['Prima 1', '训练和部署的主力<br>全直驱，仿真好迁移'],
  flex2: ['Flex 2', '多模态数采<br>看、靠近、摸，一只手全有'],
  synca: ['Synca XFS', '还没有臂？<br>臂、腕、手一套直接开工'],
};
const plinthMat = new T.MeshStandardMaterial({ color: 0xe6e5e1, roughness: .7 });
const plinthGeo = new T.CylinderGeometry(.15, .15, 1, 96).translate(0, .5, 0);

/** The parts' orange accents become graphite here: orange means force and touch only in this deck. */
const NEUTRAL = new T.MeshStandardMaterial({ color: 0x3a3c40, roughness: .45, metalness: .3 });
function cloneCores(f: Actor) {
  return CORES.map(c => {
    const src = f.rig.overlay.getObjectByName(c.name);
    if (!src) throw Error('缺少核心件 ' + c.name);
    const g = src.clone(true);
    g.traverse(o => {
      if (!(o instanceof T.Mesh)) return;
      const m = o.material as T.MeshStandardMaterial;
      if (m.color?.getHex() === ORANGE) o.material = NEUTRAL;
      o.castShadow = true;
    });
    g.visible = false; g.scale.setScalar(.0001);
    return g;
  });
}

/** Prima 1 baked into one merged geometry per look (static copy, a few draw calls for the whole row). */
let baked: { geo: T.BufferGeometry; mat: T.Material }[] | undefined;
function bakePrima(a: Actor) {
  if (baked) return baked;
  a.holder.updateWorldMatrix(true, true);
  const inv = a.holder.matrixWorld.clone().invert();
  const groups = new Map<string, { mat: T.Material; geos: T.BufferGeometry[] }>();
  a.rig.mount.traverseVisible(o => {
    if (!(o instanceof T.Mesh) || Array.isArray(o.material) || o.name.startsWith('marker_')) return;
    const m = o.material as T.MeshStandardMaterial;
    if (m.transparent) return;
    const key = [m.color?.getHexString(), m.roughness, m.metalness].join();
    let g = groups.get(key);
    if (!g) groups.set(key, g = { mat: m.clone(), geos: [] });
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', o.geometry.attributes.position);
    if (o.geometry.attributes.normal) geo.setAttribute('normal', o.geometry.attributes.normal);
    if (o.geometry.index) geo.setIndex(o.geometry.index);
    const flat = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!flat.attributes.normal) flat.computeVertexNormals();
    flat.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    g.geos.push(flat);
  });
  baked = [...groups.values()].map(g => {
    const geo = mergeGeometries(g.geos)!;
    g.geos.forEach(x => x.dispose());
    return { geo, mat: g.mat };
  });
  return baked;
}

/** a1: page time beat 1 started (Infinity before); t1: page time beat 2 started. */
interface State { cores: T.Object3D[]; row: T.InstancedMesh[]; rowAt: number; foldAt: number; a1: number; t1: number; tags: HTMLElement[] }
let st: State | null = null;

const SCRATCH = { m: new T.Matrix4(), q: new T.Quaternion(), p: new T.Vector3(), s: new T.Vector3(), v: new T.Vector3() };
function placeRow(s: State, t: number) {
  if (!s.row.length) return;
  const { m, q, p, v } = SCRATCH;
  const fold = s.foldAt >= 0 ? 1 - ease(smooth(t, s.foldAt, s.foldAt + .8)) : 1;
  let any = false;
  ROW.forEach((slot, i) => {
    const k = ease(smooth(t, s.rowAt + .25 + i * .14, s.rowAt + 1.35 + i * .14)) * fold;
    const sc = k > .002 ? .92 + .08 * k : .0001;
    if (k > .002) any = true;
    p.set(...slot).multiplyScalar(k);
    m.compose(p, q.identity(), v.setScalar(sc));
    for (const r of s.row) r.setMatrixAt(i, m);
  });
  for (const r of s.row) { r.instanceMatrix.needsUpdate = true; r.visible = any; }
}

export const p02: Page = {
  id: 'm-p02', chapter: '2', title: '公司 · 核心件自研；三只手，三种用途', beats: 2,
  notes: [
    '0:45 ｜ 按 3 次：核心件 → 公司卡片 → 三款产品 → 下一页。',
    '核心件：做灵巧手的；电机和电控、减速器和关节模组、丝杠、微型电缸、运动控制算法都自己做。只讲类别。',
    '好处：改版不用等供应商，跟得上您模型迭代的节奏；量上来供货有保障。',
    '（按一次）卡片：杭州工厂、9 月量产；研发 300 多人；股东主要是宁德时代、京东、小米这样的产业方。其他数字不念。',
    '（再按一次）三款：Prima 1 训练和部署，全关节直驱；Flex 2 多模态数采，相机、接近觉、触觉集成在一只手上。',
    '可删：Synca XFS 臂、腕、手一体，适合还没有机械臂的团队。',
    '过渡："下面说说，我们为什么觉得手对模型公司特别重要。"',
    '"只做手、不做大模型"待潘总确认，确认前不讲。',
  ].join('\n'),
  html: () => `<div class="col">
      <p class="kicker"><i></i>02<span>/</span>公司</p>
      <div data-beat-hide="2"><h1 data-at="0">核心件<br>自己做</h1>
        <p class="desc" data-at=".5">迭代快、供货稳：<br>手的迭代，跟得上模型的迭代。</p></div>
      <div data-beat="2"><h1 data-at="0">三只手<br>三种用途</h1></div>
    </div>
    <div data-beat="1"><div class="cards" data-beat-hide="2">
      <div data-at=".6"><b>5,400㎡</b><span>杭州工厂 · 2026.9 量产</span></div>
      <div data-at=".9"><b>近 500 人</b><span>研发 300+</span></div>
      <div data-at="1.2"><b>近 15 亿元</b><span>累计融资</span></div>
    </div>
    <div class="investors" data-beat-hide="2" data-at="1.8"><span>投资方</span>宁德时代<i></i>京东<i></i>小米<i></i>美团<i></i>理想<i></i>蔚来<i></i>滴滴</div></div>
    <div data-beat-hide="2"><p class="src"><span data-at="1">五类核心件为公司自研范围的通用造型示意</span><em data-at="1">不对应任何一款产品的内部构成、数量与位置</em></p></div>`,

  enter(c) {
    const { prima1: p, flex2: f, synca: y } = c.a;
    // P3 fades this page's last frame out; Prima 1 itself is left out of it, it carries over live
    leaveStill(c, 'm-p02', { hide: () => [p.holder] });
    // clear at once (an exit tween slid the previous page's hand across the new view), except a Prima 1
    // standing at the centre, as P1 leaves it
    const carry = p.holder.visible && p.holder.position.lengthSq() < 1e-4 && Math.abs(p.holder.scale.x - 1) < .01;
    for (const a of [f, y]) { a.place(null, 0); a.disc.visible = false; }
    p.disc.visible = false;
    if (!carry) p.place(null, 0);
    let receded = !carry;
    c.look(CAM_PARTS, 1.6);
    const s: State = st = { cores: cloneCores(f), row: [], rowAt: Infinity, foldAt: -1, a1: Infinity, t1: 0, tags: [] };
    const at0 = (t: number, fn: () => void) => c.at(t, () => { if (c.beat === 0) fn(); });

    // five parts, each with a 自研 tag on its outer side; they stay until beat 1
    s.cores.forEach((g, i) => {
      g.position.set(...CORES[i].at);
      c.add(g);
      const el = c.label(g, `<b>自研</b>${CORES[i].label}`, 'm2core ' + CORES[i].side);
      el.style.opacity = '0';
      at0(1 + i * .22, () => { el.style.opacity = '1'; });
      s.tags.push(el);
    });

    const tmp = new T.Vector3(), slot = new T.Vector3();
    c.every(() => {
      const t = c.t, u = t - s.a1; // u: seconds into beat 1 (-Infinity before)
      if (!receded) {
        // the carried hand shrinks into the centre point (the reverse of how it grows in beat 1)
        const k = 1 - ease(smooth(t, T_LEAVE[0], T_LEAVE[1]));
        if (k > .001) { p.holder.scale.setScalar(k); p.holder.position.copy(CENTRE).multiplyScalar(1 - k); }
        else { receded = true; p.place(null, 0); p.holder.scale.setScalar(1); }
      }
      if (c.beat <= 1) {
        s.cores.forEach((g, i) => {
          const show = ease(smooth(t, .2 + i * .14, 1 + i * .14));
          const fly = ease(smooth(u, T_FLY + i * .07, T_FLY + .85 + i * .07));
          slot.set(...CORES[i].at);
          // Boundary (general deck): parts never go into the hand. They drift outward and fade
          // while the hand grows in the middle — "made in-house", not "this is what's inside".
          tmp.copy(slot).sub(CENTRE).multiplyScalar(1 + .55 * fly).add(CENTRE);
          tmp.y += .006 * Math.sin(t * 1.3 + i * 1.7) * (1 - fly);
          g.position.copy(tmp);
          g.scale.setScalar(Math.max(.0001, CORE_SCALE * show * (1 - fly)));
          g.rotation.set(.5 + .35 * Math.sin(i * 1.7), t * .45 + .8 * Math.max(0, u - T_FLY) * fly + i * 1.3, .3 * Math.cos(i * 2.1));
          g.visible = show > .001 && u < T_HAND + .12;
        });
        if (c.beat === 1 && u >= T_HAND && p.visible) p.holder.scale.setScalar(.5 + .5 * ease(smooth(u, T_HAND, T_HAND + .9)));
      } else for (const g of s.cores) g.visible = false;
      placeRow(s, t);
    });

    // beat 2: representative motions, repeated
    let nextP = Infinity, nextF = Infinity;
    c.every(() => {
      if (c.beat !== 2) return;
      const t = c.t - s.t1;
      if (nextP === Infinity && t > 2.2) { nextP = t; nextF = t + .6; }
      if (t >= nextP) { p.play([{ name: 'fast_fist', rate: .05 }], 'idle_breath'); nextP = t + 4.6; }
      if (t >= nextF) { f.play(['gestures'], 'idle_breath'); nextF = t + 7.2; }
    });

    c.exit(() => {
      for (const r of s.row) r.dispose();
      if (!receded) p.holder.position.set(0, 0, 0);
      p.holder.scale.setScalar(1);
      for (const a of Object.values(c.a)) a.disc.visible = false;
      if (st === s) st = null;
    });
  },

  beat(c, n) {
    const s = st;
    if (!s) return;
    const { prima1: p, flex2: f, synca: y } = c.a;
    if (n === 1) {
      // the presenter's cue: the parts drift away, the hand grows, the row comes up
      s.a1 = c.t;
      const at1 = (u: number, fn: () => void) => c.at(s.a1 + u, () => { if (c.beat === 1) fn(); });
      for (const el of s.tags) el.style.opacity = '0';
      c.stage.look(CAM_FORM, 1.5);
      at1(T_HAND, () => {
        p.place({ pos: [0, 0, 0] }, 0);
        p.set({}); p.play([], 'idle_breath');
        p.holder.scale.setScalar(.5);
      });
      at1(T_ROW, () => {
        const parts = bakePrima(p);
        s.row = parts.map(({ geo, mat }) => {
          const r = c.add(new T.InstancedMesh(geo, mat, ROW.length));
          r.castShadow = true; r.frustumCulled = false; r.visible = false;
          return r;
        });
        s.rowAt = c.t;
        placeRow(s, c.t);
        c.stage.look(CAM_ROW, 2.6);
      });
      return;
    }
    if (n !== 2) return;
    s.t1 = c.t;
    if (s.row.length) s.foldAt = c.t; // the row folds back into the hand
    p.holder.scale.setScalar(Math.max(p.holder.scale.x, .5));
    c.at(c.t + (s.row.length ? .7 : 0), () => {
      if (c.beat !== 2) return;
      c.cast(LINE, 1.7);
      for (const a of [p, f, y]) { a.set({}); a.disc.visible = true; }
      p.play([], 'idle_breath'); f.play([], 'idle_breath');
      y.play([], { name: 'workspace_sweep', rate: .55 });
      c.stage.look(CAM_LINE, 2.1);
    });
    const t0 = c.t;
    (['prima1', 'flex2', 'synca'] as const).forEach((m, i) => {
      const [name, line] = CAPTIONS[m], at = LINE[m].pos;
      // plinth rising under the hand as it steps over
      if (PLINTH[m] > 0) {
        const pl = c.add(new T.Mesh(plinthGeo, plinthMat));
        pl.position.set(at[0], 0, at[2]); pl.castShadow = pl.receiveShadow = true;
        pl.scale.set(1, .0001, 1);
        c.every(() => { pl.scale.y = Math.max(.0001, PLINTH[m] * ease(smooth(c.t, t0 + .6, t0 + 2.2))); });
      }
      const v = new T.Vector3(at[0], 0, at[2] + (m === 'synca' ? .2 : .15));
      const el = c.label(() => c.beat === 2 ? v : null, `<b>${name}</b><span>${line}</span>`, 'm2cap');
      el.style.opacity = '0';
      c.at(c.t + 1.9 + i * .35, () => { el.style.opacity = '1'; });
    });
  },
};
