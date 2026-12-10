// P4 自研自产，能稳定交付. P3's ring is gone; a white architectural-model factory
// rises (translucent roof, a 1.75 m figure for scale). Beat 1: the camera dives in
// through the roof. Five small feeder lines each carry one generic core part (the
// general deck's five core-part shapes, one per class, never inside the hand), each
// start tagged 自研; they merge into one assembly line. At its end a complete Flex 2
// forms (shell wraps up from the bottom), runs through a test rig (fingers open and
// close, the test light turns white), is packed into a white crate, and crates
// stack into a small pile. Everything is abstract and labelled 示意; the pile size
// is imagery only (no output or lead-time figure on this page).
import * as T from 'three';
import type { Ctx, Page } from '../pages';
import { type Actor, ORANGE, ease } from '../engine';
import { asset } from './assets';
import { MAT, box, conveyor, shadows, glowRing, sstep, lerp, clamp01 } from './kit';

// ── layout (hall coordinates, metres at stage scale; y is measured from the floor slab) ──
const HALL_W = 3.4, HALL_D = 2.44, WALL_H = .27, WALL_T = .02;
const Y0 = .02;                          // top of the model's base plate
const BELT = .07;                        // belt top
const LINE_Z = .05;
const J = new T.Vector3(-.55, 0, LINE_Z);// where the five feeders merge
const FEEDER_R = .9;
const FEEDER_ANGLES = [-62, -31, 0, 31, 62].map(d => T.MathUtils.degToRad(d));
const V = .36;                           // belt speed (visual only)
const SPACING = .3;                      // seconds between parts entering the line
const X_HOOD = .1, X_IN = .07, X_FORM = .5, X_TEST = .98, X_END = 1.42;
const PILE = new T.Vector3(1.08, 0, -.62);
const RIG_Z = LINE_Z - .32;               // the test rig stands behind the belt
const HAND_SCALE = .5;
// Flex 2 lying: extents measured on the rig (idle, yaw 0): x -.07…158, y 0…406, z -.044…118 (× scale).

const CORES = ['motor_electronics', 'joint_module', 'lead_screw', 'linear_actuator', 'motion_control'] as const;
const CORE_LABEL: Record<typeof CORES[number], string> = { motor_electronics: '电机与电控', joint_module: '减速器 / 关节模组', lead_screw: '丝杠', linear_actuator: '微型电缸', motion_control: '运动控制算法' };
const LONG = new Set<string>(['lead_screw', 'linear_actuator']); // lie along the belt

// ── timeline after beat 1 (seconds) ──
const T_FORM = 5.2, FORM_DUR = 3, T_MOVE1 = 9.2, MOVE1 = 1.5;
const T_XFER1 = T_MOVE1 + MOVE1 + .1, XFER = 1.0, T_TEST = T_XFER1 + XFER + .3, CYCLE = 1.25, N_CYCLE = 3, T_PASS = T_TEST + CYCLE * N_CYCLE;
const T_XFER2 = T_PASS + .7, T_MOVE2 = T_XFER2 + XFER + .1, MOVE2 = 1.3, T_LIE = T_MOVE2 + MOVE2 + .2, LIE = 1, T_DROP = T_LIE + LIE, DROP = .6;
const T_LID = T_DROP + DROP + .2, LID = .7, T_PILE = T_LID + LID + .2, PILE_DUR = 1.1, T_NEXT = T_PILE + PILE_DUR - .2, NEXT_GAP = .75, N_NEXT = 5;

export const p4: Page = {
  id: 'i4', chapter: '4', title: '自研自产，能稳定交付', beats: 1,
  notes: '第一下之前：白色的厂房模型从地面升起，屋顶半透明，旁边的小人是比例尺，让客户感到厂房有多大。5,400㎡、杭州工厂、2026.9 量产。\n第一下（进到厂房里）：五条支线各送来一类核心件，起点都有"自研"的小标：电机与电控、减速器 / 关节模组、丝杠、微型电缸、运动控制算法。五条汇进一条总装线，末端一只完整的 Flex 2 成形，进测试架开合几下、测试灯变白，装箱，箱子码成一小堆。\n讲稿重点：核心件自己做、自己工厂生产，交付和返修不依赖外协。成立时间和融资额口头带过，投资方看底部一行。\n注意：厂房、支线、测试架都是抽象示意，不对应真实布局；每类核心件只出一件，不进入手的内部；码箱的数量只是画面，不表示产量。产能和交付周期没有确认，不讲数字。',
  html: () => `<div class="col">
      <p class="kicker"><i></i>04<span>/</span>工厂</p>
      <h1 data-at="0">自研自产<br>能稳定交付</h1>
      <div class="big" data-at=".8"><b>5,400</b><small>㎡</small></div>
      <p class="desc strong" data-at="1.1">杭州工厂</p>
      <p class="desc small" data-at="1.5">2026.9 量产 ｜ 近 500 人，研发 300+<br>200+ 项产品测试与验证</p>
    </div>
    <div data-beat="1"><div class="investors" style="display:flex" data-at="9"><span>投资方</span>宁德时代<i></i>京东<i></i>小米<i></i>美团<i></i>理想<i></i>蔚来<i></i>滴滴</div></div>
    <p class="src"><span>厂房、产线、测试架均为抽象示意，不对应真实布局 · 装箱数量只是画面，不代表产量</span><em>示意</em></p>`,
  enter(c) { build(c); },
  beat(c, n) { if (n === 1) p4Go?.(); },
};
let p4Go: (() => void) | null = null;

// ── hall ──
interface Hall { group: T.Group; roofMats: { m: T.Material; o: number }[]; model: boolean }
function p4Hall(): Hall {
  const group = new T.Group();
  const roofMats: Hall['roofMats'] = [];
  const base = box(4.04, Y0, 3.04, MAT.paper, .006); base.position.y = Y0 / 2; group.add(shadows(base));
  const roofify = (root: T.Object3D) => {
    root.traverse(o => {
      if (!(o instanceof T.Mesh)) return;
      const m = (o.material as T.MeshStandardMaterial).clone();
      m.transparent = true; m.depthWrite = false; m.opacity = .3; m.side = T.DoubleSide;
      o.material = m; o.castShadow = false; o.receiveShadow = false;
      roofMats.push({ m, o: .3 });
    });
  };
  const f = asset('factory', 'factory');
  if (f) {
    // Modelled hall (96 × 69 m class): scale the long side to the stage, centre on the plan, floor at the base plate.
    const hall = f.getObjectByName('factory_hall') ?? f;
    const bb = new T.Box3().setFromObject(hall), size = bb.getSize(new T.Vector3()), ctr = bb.getCenter(new T.Vector3());
    const s = HALL_W / size.x;
    const model = new T.Group(); model.add(f);
    model.scale.setScalar(s); model.position.set(-ctr.x * s, Y0, -ctr.z * s);
    const roof = f.getObjectByName('factory_roof');
    if (roof) roofify(roof);
    const fig = asset('factory', 'scale_figure');
    if (fig) { fig.position.set(-10, 0, 34.5); fig.rotation.y = Math.PI; model.add(fig); }
    group.add(model);
    return { group, roofMats, model: true };
  }
  // Procedural stand-in: long low white hall, big door in the front wall, translucent roof.
  const wall = (w: number, d: number, x: number, z: number) => { const m = box(w, WALL_H, d, MAT.white); m.position.set(x, Y0 + WALL_H / 2, z); group.add(shadows(m)); };
  wall(HALL_W, WALL_T, 0, -HALL_D / 2 + WALL_T / 2);
  wall(WALL_T, HALL_D, -HALL_W / 2 + WALL_T / 2, 0); wall(WALL_T, HALL_D, HALL_W / 2 - WALL_T / 2, 0);
  const door = .56, zf = HALL_D / 2 - WALL_T / 2;
  wall(HALL_W / 2 - door / 2, WALL_T, -(HALL_W / 4 + door / 4), zf); wall(HALL_W / 2 - door / 2, WALL_T, HALL_W / 4 + door / 4, zf);
  const lintel = box(door, WALL_H - .19, WALL_T, MAT.white); lintel.position.set(0, Y0 + .19 + (WALL_H - .19) / 2, zf); group.add(shadows(lintel));
  const roof = new T.Group();
  const slab = new T.Mesh(new T.BoxGeometry(HALL_W + .04, .014, HALL_D + .04), MAT.white.clone());
  slab.position.y = Y0 + WALL_H + .012; roof.add(slab);
  for (let i = -6; i <= 6; i++) { const rib = new T.Mesh(new T.BoxGeometry(.012, .012, HALL_D + .04), MAT.white.clone()); rib.position.set(i * .26, Y0 + WALL_H + .026, 0); roof.add(rib); }
  roofify(roof); group.add(roof);
  return { group, roofMats, model: false };
}

/** A 1.75 m figure at the model's scale (procedural, used when the modelled one is missing). */
function p4Figure() {
  const h = 1.75 * HALL_W / 96, g = new T.Group();
  const mat = new T.MeshStandardMaterial({ color: 0x77787b, roughness: .7 });
  const body = new T.Mesh(new T.CapsuleGeometry(h * .13, h * .5, 4, 10), mat); body.position.y = h * .52;
  const head = new T.Mesh(new T.SphereGeometry(h * .1, 14, 10), mat); head.position.y = h * .9;
  g.add(shadows(body), shadows(head)); return g;
}

// ── crate and test rig (modelled at real size: the stage hand is HAND_SCALE of it, so are these) ──
// crate.glb: outer 0.30 × 0.32 × 0.65 m (x, y, z), floor top 0.05, hand lies along z; crate_lid hinge at
// (0, 0.30, -0.325), opens by rotation about local X of -110 degrees, closed = identity.
const CRATE_LEN = .65 * HAND_SCALE, CRATE_WID = .3 * HAND_SCALE, CRATE_H = .32 * HAND_SCALE;
const CRATE_FLOOR = .05 * HAND_SCALE;
const LID_OPEN = -1.92;
interface Crate { group: T.Group; lid: T.Object3D }
/** A crate lying along the belt (+x); the lid hinges on its upstream end and opens upwards. */
function p4Crate(): Crate {
  const body = new T.Group();
  const c = asset('fixtures', 'crate');
  let lid: T.Object3D;
  if (c) {
    c.scale.setScalar(HAND_SCALE);
    lid = c.getObjectByName('crate_lid') ?? new T.Group();
    body.add(c);
  } else {
    const w = CRATE_WID, d = CRATE_LEN, h = CRATE_H, t = .008;
    const floor = box(w, CRATE_FLOOR, d, MAT.white, .004); floor.position.y = CRATE_FLOOR / 2; body.add(shadows(floor));
    for (const [x, z, ww, dd] of [[0, d / 2 - t / 2, w, t], [0, -d / 2 + t / 2, w, t], [w / 2 - t / 2, 0, t, d], [-w / 2 + t / 2, 0, t, d]] as const) {
      const wall = box(ww, h, dd, MAT.white, .003); wall.position.set(x, h / 2, z); body.add(shadows(wall));
    }
    const strip = box(w * .5, .006, .004, MAT.graphite); strip.position.set(0, h * .55, d / 2 + .003); body.add(strip);
    lid = new T.Group(); lid.position.set(0, h, -d / 2);
    const plate = box(w + .008, .012, d + .008, MAT.paper, .003); plate.position.set(0, .006, d / 2); lid.add(shadows(plate));
    body.add(lid);
  }
  body.rotation.y = Math.PI / 2;                                   // local +z (the hand's axis) → world +x
  const g = new T.Group(); g.add(body);
  return { group: g, lid };
}

// test_rig.glb: origin on the floor at the stand foot, mount_flex2 at (0, 0.45, 0) (Flex 2 rear end of the forearm,
// hand toward +Y), test_lamp a small flat lamp on the front face (+Z).
const RIG_MOUNT_Y = .45 * HAND_SCALE;
interface Rig { group: T.Group; lamp: T.Mesh; glow: T.Mesh; lampMat: T.MeshStandardMaterial }
function p4Rig(): Rig {
  const group = new T.Group();
  const lampMat = new T.MeshStandardMaterial({ color: 0x3a3c40, roughness: .4, emissive: 0x000000 });
  const m = asset('fixtures', 'test_rig');
  let lamp: T.Mesh | undefined;
  if (m) {
    m.scale.setScalar(HAND_SCALE); group.add(m);
    const l = m.getObjectByName('test_lamp') ?? m.parent?.getObjectByName('test_lamp');
    if (l instanceof T.Mesh) { l.material = lampMat; lamp = l; }
  }
  if (!m || !lamp) {
    if (!m) {
      const foot = box(.18, .02, .15, MAT.white, .004); foot.position.y = .01; group.add(shadows(foot));
      const col = box(.04, RIG_MOUNT_Y + .06, .04, MAT.white, .004); col.position.set(0, (RIG_MOUNT_Y + .06) / 2, -.045); group.add(shadows(col));
      const collar = box(.07, .035, .09, MAT.graphite, .006); collar.position.set(0, RIG_MOUNT_Y, -.0); group.add(shadows(collar));
    }
    lamp = new T.Mesh(new T.CylinderGeometry(.016, .016, .006, 24).rotateX(Math.PI / 2), lampMat);
    lamp.position.set(.002, .15, .08); lamp.castShadow = false; group.add(lamp);
  }
  const glow = new T.Mesh(new T.SphereGeometry(.05, 20, 14), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
  group.add(glow);
  group.updateMatrixWorld(true);
  glow.position.copy(group.worldToLocal(lamp.getWorldPosition(new T.Vector3()))).add(new T.Vector3(0, 0, .02));
  return { group, lamp, glow, lampMat };
}

// ── generic core part (clone of the general deck's overlay group), resting on a belt ──
function p4Part(src: T.Object3D, name: string) {
  const inner = src.clone(true);
  inner.position.set(0, 0, 0); inner.rotation.set(0, 0, 0); inner.scale.setScalar(1.7); inner.visible = true;
  if (LONG.has(name)) inner.rotation.z = Math.PI / 2;
  inner.traverse(o => { if (o instanceof T.Mesh) { o.castShadow = true; o.receiveShadow = true; o.visible = true; } });
  inner.updateMatrixWorld(true);
  inner.position.y = -new T.Box3().setFromObject(inner).min.y;
  const wrap = new T.Group(); wrap.add(inner);
  return wrap;
}

const e01 = (u: number, t0: number, dur: number) => ease(clamp01((u - t0) / dur));

function build(c: Ctx) {
  const f = c.a.flex2;
  const stage = c.stage;
  // P3 hand-off: the ring is page-owned and already gone; Flex 2 leaves with it (a hard cut:
  // sliding it off would float a lone hand across the empty floor), the camera starts where P3 ended and rises.
  c.cast({}, 0);
  c.look({ target: [0, 0, 0], az: -.35, el: 1.1, dist: 4.6, shift: 330 }, 0);
  c.look({ target: [0, .1, 0], az: .45, el: .5, dist: 7.6, shift: 330 }, 3.2);
  c.textStart = 1.4;

  // The key light's shadow box only covers the usual small stage.
  const sc = stage.key.shadow.camera, oldBox = [sc.left, sc.right, sc.top, sc.bottom, sc.far];
  Object.assign(sc, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, far: 9 }); sc.updateProjectionMatrix();
  stage.renderer.localClippingEnabled = true;

  const root = c.add(new T.Group());
  const hall = p4Hall();
  root.add(hall.group);
  if (!hall.model) { const fig = p4Figure(); fig.position.set(-.35, Y0, 1.34); hall.group.add(fig); }
  // interior: rises with the hall
  const inner = new T.Group(); inner.position.y = Y0; hall.group.add(inner);
  // live things (parts, hand, crates) share the floor level but do not scale with the rise
  const live = new T.Group(); live.position.y = Y0; root.add(live);

  // belts
  const feeders = FEEDER_ANGLES.map((a, i) => {
    const S = new T.Vector3(J.x + FEEDER_R * Math.sin(a), 0, J.z - FEEDER_R * Math.cos(a));
    const dir = J.clone().sub(S).setY(0).normalize();
    const belt = conveyor(0, FEEDER_R - .1, BELT, .07);
    belt.group.position.copy(S); belt.group.rotation.y = Math.atan2(dir.x, dir.z);
    inner.add(belt.group);
    return { S, dir, belt, heading: Math.atan2(dir.x, dir.z), name: CORES[i] };
  });
  const line = conveyor(0, 1.55 - J.x, BELT, .14);
  line.group.position.set(J.x, 0, LINE_Z); line.group.rotation.y = Math.PI / 2; inner.add(line.group);
  const hub = box(.22, .008, .22, MAT.belt, .004); hub.position.set(J.x, BELT - .004, LINE_Z); inner.add(shadows(hub));
  // assembly hood (parts go in, a finished hand comes out)
  const hood = new T.Group(); hood.position.set(X_HOOD, 0, LINE_Z); inner.add(hood);
  for (const sz of [-1, 1]) { const w = box(.22, .16, .03, MAT.white, .006); w.position.set(0, BELT + .05, sz * .105); hood.add(shadows(w)); }
  const topP = box(.24, .03, .26, MAT.white, .006); topP.position.set(0, BELT + .145, 0); hood.add(shadows(topP));
  const mouth = box(.004, .1, .13, MAT.graphite); mouth.position.set(.121, BELT + .055, 0); hood.add(mouth);
  // pack station platform
  const plat = box(.37, .012, .2, MAT.light, .004); plat.position.set(X_END, BELT - .006, LINE_Z); inner.add(shadows(plat));
  // test rig
  const rig = p4Rig(); rig.group.position.set(X_TEST, 0, RIG_Z); inner.add(rig.group);

  // parts
  const overlay = f.rig.overlay.children;
  const partsRoot = new T.Group(); live.add(partsRoot);
  const POOL = 25, pool = Array.from({ length: POOL }, (_, k) => {
    const name = CORES[k % 5], src = overlay.find(g => g.name === name)!;
    const obj = p4Part(src, name); partsRoot.add(obj);
    return { obj, fi: k % 5 };
  });

  // pallet + hand
  const pallet = shadows(new T.Mesh(new T.CylinderGeometry(.075, .078, .008, 48), MAT.light)); pallet.visible = false; live.add(pallet);
  const plane = new T.Plane(new T.Vector3(0, -1, 0), 10);
  const clipped: T.Material[] = [];
  const mats = new Set<T.Material>();
  f.rig.root.traverse(o => { if (o instanceof T.Mesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => mats.add(m)); });
  for (const m of mats) { m.clippingPlanes = [plane]; m.needsUpdate = true; clipped.push(m); }
  const scan = glowRing(.07, 0xffffff, .9); scan.visible = false; live.add(scan);
  c.exit(() => {
    for (const m of clipped) { m.clippingPlanes = null; m.needsUpdate = true; }
    stage.renderer.localClippingEnabled = false;
    Object.assign(sc, { left: oldBox[0], right: oldBox[1], top: oldBox[2], bottom: oldBox[3], far: oldBox[4] }); sc.updateProjectionMatrix();
    f.holder.visible = false; f.holder.quaternion.identity(); f.holder.scale.setScalar(1); f.frozen = false;
  });

  // crates
  const hero = p4Crate(); hero.group.visible = false; live.add(hero.group);
  const extra = Array.from({ length: N_NEXT }, () => { const k = p4Crate(); k.lid.rotation.x = 0; k.group.visible = false; live.add(k.group); return k; });
  const cw = CRATE_LEN, ch = CRATE_H;
  const slotOf = (i: number) => {
    const gx = cw + .02, gy = ch + .01;
    const rows: [number, number][] = [[gx, 0], [0, 0], [-gx, 0], [gx / 2, 1], [-gx / 2, 1], [0, 2]];
    const [dx, r] = rows[i];
    return new T.Vector3(PILE.x + dx, r * gy, PILE.z);
  };

  // labels
  const tag = (el: HTMLElement, on: boolean) => { el.style.opacity = on ? '1' : '0'; };
  const mkTag = (anchor: T.Object3D, html: string) => {
    const el = c.label(anchor, html, 'tiny');
    el.style.opacity = '0'; return el;
  };
  const sty = 'style="display:inline-flex;gap:8px;align-items:center;font:600 17px var(--cn);color:var(--ink);background:rgba(255,255,255,.88);padding:5px 10px 5px 6px"';
  const sty2 = 'style="font:600 13px var(--cn);border:1.5px solid var(--accent);padding:1px 6px"';
  const feederTags = feeders.map((fd, i) => {
    const a = new T.Object3D(); a.position.set(fd.S.x, BELT + (i % 2 ? .17 : .3), fd.S.z); inner.add(a);
    return mkTag(a, `<span ${sty}><b ${sty2}>自研</b>${CORE_LABEL[fd.name]}</span>`);
  });
  const stageTag = (txt: string, x: number, y: number, z = LINE_Z) => {
    const a = new T.Object3D(); a.position.set(x, y, z); inner.add(a);
    return mkTag(a, `<span ${sty}>${txt}</span>`);
  };
  const tagAsm = stageTag('总装', X_HOOD, BELT + .26), tagTest = stageTag('测试', X_TEST, RIG_MOUNT_Y + .36, RIG_Z), tagPack = stageTag('装箱', X_END, BELT + .28);

  // state
  let t1 = Infinity;
  const stateHand = { shown: false, hold: false, idle: false };
  const camAt = (u: number, cam: Parameters<Ctx['look']>[0], dur: number) => c.at(t1 + u, () => c.look(cam, dur));
  p4Go = () => {
    t1 = c.t;
    camAt(0, { target: [-.1, .08, -.1], az: .25, el: .95, dist: 2.9, shift: 300 }, 2.6);
    camAt(3.4, { target: [.25, .1, .0], az: .3, el: .6, dist: 1.6, shift: 300 }, 2.2);
    camAt(T_FORM - .3, { target: [X_FORM, .13, LINE_Z], az: .32, el: .4, dist: 1.05, shift: 300 }, 1.8);
    camAt(T_MOVE1, { target: [X_TEST, .2, LINE_Z - .14], az: .3, el: .42, dist: 1.25, shift: 300 }, 1.6);
    camAt(T_PASS + .6, { target: [1.2, .12, -.05], az: .22, el: .55, dist: 1.5, shift: 300 }, 1.8);
    camAt(T_LID + .3, { target: [1.1, .14, -.28], az: .16, el: .6, dist: 1.55, shift: 300 }, 2.0);
  };

  const holderPos = new T.Vector3();
  const standY = Y0 + BELT + .008;
  c.every(() => {
    const t = c.t, u = t - t1;
    // rise of the hall
    const rise = e01(t, .9, 1.7);
    hall.group.scale.y = Math.max(rise, .001);
    // Squashed flat, every face of the hall lies in the floor plane: z-fighting and
    // shadow acne made the whole screen shimmer before the rise. Show it once it has height.
    hall.group.visible = rise > .06;
    inner.visible = rise > .3;
    partsRoot.visible = live.visible = true;
    // roof fades once the camera dives in
    const roofA = Number.isFinite(t1) ? 1 - sstep(u, .5, 1.7) : 1;
    for (const r of hall.roofMats) { r.m.opacity = r.o * roofA; r.m.visible = roofA > .01; }
    // belts and parts
    for (const fd of feeders) fd.belt.setAdvance(V * t);
    line.setAdvance(V * t);
    const tau = t + 5, L = FEEDER_R, sIn = L + (X_IN - J.x);
    pool.forEach((p, k) => {
      const n = k + POOL * Math.floor((tau / SPACING - k) / POOL), age = tau - n * SPACING, s = V * age;
      const fd = feeders[p.fi];
      const show = rise >= 1 && s >= 0 && s < sIn;
      p.obj.visible = show;
      if (!show) return;
      let x: number, z: number;
      if (s <= L) { x = fd.S.x + fd.dir.x * s; z = fd.S.z + fd.dir.z * s; }
      else { x = J.x + (s - L); z = LINE_Z; }
      const k2 = sstep(s, L - .12, L + .08);
      let d = Math.PI / 2 - fd.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
      p.obj.position.set(x, BELT, z); p.obj.rotation.y = fd.heading + d * k2;
    });
    // labels
    feederTags.forEach(el => tag(el, u > 1.6 && u < T_FORM + .2));
    tag(tagAsm, u > T_FORM - 1.5 && u < T_FORM + FORM_DUR); tag(tagTest, u > T_MOVE1 + .6 && u < T_PASS + 1.5); tag(tagPack, u > T_MOVE2 + .3 && u < T_LIE + .4);

    // ── hand ──
    const f2 = f as Actor;
    const forming = u >= T_FORM - 1.2;
    if (!forming) { pallet.visible = false; scan.visible = false; return; }
    if (!stateHand.shown) {
      stateHand.shown = true;
      c.cast({ flex2: { pos: [X_FORM, Y0, LINE_Z], scale: HAND_SCALE } }, 0);
      f2.set({}); f2.play([]); f2.disc.visible = false;
    }
    // pallet comes out of the hood, the hand is revealed on it
    const palX0 = lerp(X_HOOD + .12, X_FORM, e01(u, T_FORM - 1.2, 1.2));
    let x = lerp(palX0, X_TEST, e01(u, T_MOVE1, MOVE1));
    x = lerp(x, X_END, e01(u, T_MOVE2, MOVE2));
    pallet.visible = u < T_LIE;
    pallet.position.set(x, Y0 + BELT + .004, LINE_Z);
    const reveal = e01(u, T_FORM, FORM_DUR);
    const hh = .42 * HAND_SCALE;
    plane.constant = Y0 + BELT + .008 + lerp(-.01, hh + .02, reveal) ;
    f2.holder.visible = u >= T_FORM && u < T_LID + LID;
    scan.visible = u >= T_FORM && reveal < 1;
    scan.position.set(x, plane.constant - .005, LINE_Z);
    scan.scale.setScalar(Math.max(.2, .9 + .1 * Math.sin(u * 9)));
    (scan.material as T.MeshBasicMaterial).opacity = .9 * (1 - sstep(reveal, .85, 1));

    // openness cycles during the test (open_sequence: t = 0 fist … 2.54 open)
    const testing = u >= T_TEST && u < T_PASS;
    if (testing && !stateHand.hold) { stateHand.hold = true; stateHand.idle = false; f2.hold('open_sequence', 2.54); }
    if (testing) { const o = .5 + .5 * Math.cos(((u - T_TEST) / CYCLE) * Math.PI * 2); f2.t = 2.54 * o; f2.rate = 0; }
    if (u >= T_PASS && !stateHand.idle) { stateHand.idle = true; f2.play([]); }

    // transfer to the test rig behind the belt and back, then lie into the crate
    const xf1 = e01(u, T_XFER1, XFER), xf2 = e01(u, T_XFER2, XFER), onRig = xf1 * (1 - xf2);
    const mountY = Y0 + RIG_MOUNT_Y;
    const hop = Math.sin(xf1 * Math.PI) * .07 + Math.sin(xf2 * Math.PI) * .07;
    const yBase = lerp(standY, mountY, onRig) + hop;
    const lie = e01(u, T_LIE, LIE), drop = e01(u, T_DROP, DROP);
    const hx = x - .1 * lie, hz = lerp(LINE_Z, RIG_Z, onRig) - .0185 * lie;
    const yLie = Y0 + BELT + CRATE_FLOOR + .079 + .005;
    const y = lerp(yBase + .17 * lie, yLie, drop);
    holderPos.set(hx, y, hz);
    f2.holder.position.copy(holderPos);
    f2.holder.quaternion.setFromAxisAngle(new T.Vector3(0, 0, 1), -Math.PI / 2 * lie);
    f2.holder.scale.setScalar(HAND_SCALE);

    // test lamp
    const pass = u >= T_PASS, run = u >= T_TEST && !pass;
    const lm = rig.lampMat;
    if (pass) { lm.color.set(0xffffff); lm.emissive.set(0xffffff); lm.emissiveIntensity = 1.4; }
    else if (run) { lm.color.set(ORANGE); lm.emissive.set(ORANGE); lm.emissiveIntensity = .7 + .5 * Math.sin(u * 8); }
    else { lm.color.set(0x3a3c40); lm.emissive.set(0x000000); lm.emissiveIntensity = 0; }
    (rig.glow.material as T.MeshBasicMaterial).opacity = pass ? .45 * (1 - sstep(u, T_PASS + .2, T_PASS + 2.2)) + .12 : 0;

    // hero crate
    const crateX = X_END;
    const heroIn = e01(u, T_MOVE2 - .8, .6);
    const toPile = e01(u, T_PILE, PILE_DUR);
    hero.group.visible = heroIn > 0 && u < T_LIE + 99;
    const slot0 = slotOf(0), arc = Math.sin(toPile * Math.PI) * .18;
    hero.group.position.set(lerp(crateX, slot0.x, toPile), Y0 + lerp(BELT, slot0.y, toPile) + arc, lerp(LINE_Z, slot0.z, toPile));
    hero.group.scale.set(1, Math.max(heroIn, .001), 1);
    hero.lid.rotation.x = lerp(LID_OPEN, 0, e01(u, T_LID, LID));
    // the rest of the pile
    extra.forEach((k, i) => {
      const t0 = T_NEXT + i * NEXT_GAP, a = e01(u, t0, .35), m = e01(u, t0 + .3, PILE_DUR * .8);
      k.group.visible = a > 0;
      const s = slotOf(i + 1);
      k.group.scale.setScalar(Math.max(a, .001));
      k.group.position.set(lerp(X_END, s.x, m), Y0 + lerp(BELT, s.y, m) + Math.sin(m * Math.PI) * .16, lerp(LINE_Z, s.z, m));
    });
  });
}
