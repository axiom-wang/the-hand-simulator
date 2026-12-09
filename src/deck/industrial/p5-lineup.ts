// P5 工业场景用哪款. The three products stand on turntables in a row (as on the
// general deck's product-family page). Beat 1: each "walks" into its scene:
// Flex 2 flies onto the end of a generic six-axis arm above a short conveyor (产线),
// Synca XFS lands on a work bench with two totes (工位), Prima 1 retreats to a lab
// bench at the back and the light there drops one step (研发验证). The camera
// pushes in on the first two; Prima 1 stays in the background. Everything is a
// neutral, brand-free stand-in and labelled 示意.
import * as T from 'three';
import type { Ctx, Page } from '../pages';
import { type Actor, type Model, ease } from '../engine';
import { asset } from './assets';
import { MAT, box, tote, conveyor, workpiece, shadows, sstep, lerp, clamp01, type Work } from './kit';

// General deck, product-family page: placement and camera of the lineup.
const LINEUP = { target: [.04, .2, 0] as [number, number, number], az: .05, el: .08, dist: 2.6, shift: 300 };
const LINEUP_PLACES = { flex2: { pos: [-.52, 0, .3] as [number, number, number] }, prima1: { pos: [-.12, 0, .38] as [number, number, number] }, synca: { pos: [.42, 0, -.3] as [number, number, number] } };

// Scenes, real size (the hand is ~0.4 m, the bench 0.82 m high).
const A_Z = -.5, A_X0 = -1.0, A_LEN = 1.45, BELT_TOP = .3, ARM_BASE = new T.Vector3(-.4, 0, -1.0);
const B_POS = new T.Vector3(1.5, 0, -.1);
const C_POS = new T.Vector3(.55, 0, -1.8);
const WORKS: Work[] = ['block', 'cylinder', 'lbracket', 'box', 'pouch'];

export const p5: Page = {
  id: 'i5', chapter: '5', title: '工业场景用哪款', beats: 1,
  notes: '先是三款产品在转台上一字排开。\n按一下：三款各自走进自己的场景。Flex 2 飞到机械臂末端，下面是一小段传送带：产线。Synca XFS 落到工作台上，台上两个料盒：工位。Prima 1 退到后面的实验台，灯光暗一档：研发验证。镜头推近前两个场景，Prima 1 留在背景里。\n讲稿："今天主要讲前两款。Prima 1 适合研发部门做力控研究，需要的话会后单独讲。"\n注意：机械臂、传送带、工作台、实验台都是通用示意造型，不对应具体品牌或产线。',
  html: () => `<div class="col narrow">
      <p class="kicker"><i></i>05<span>/</span>产品</p>
      <h1 data-at="0">工业场景<br>用哪款</h1>
      <div data-beat-hide="1"><p class="desc" data-at=".6">三款产品，三种位置。</p></div>
      <div data-beat="1"><p class="desc" data-at="1.6">今天主要看<br><b class="hl">Flex 2</b> 和 <b class="hl">Synca XFS</b></p></div>
    </div>
    <p class="src"><span>机械臂、传送带、工作台、实验台均为通用示意造型，不对应具体产线或品牌</span><em>示意</em></p>`,
  enter(c) { build(c); },
  beat(c, n) { if (n === 1) go?.(); },
};
let go: (() => void) | null = null;

// ── soft light pool on the floor ──
function pool(r: number, color: string, opacity: number) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d')!, grd = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  grd.addColorStop(0, color); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
  const m = new T.Mesh(new T.CircleGeometry(r, 48).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false }));
  m.position.y = .004; m.renderOrder = -1; return m;
}

/** Cylinder between two points. */
function between(a: T.Vector3, b: T.Vector3, r: number, mat: T.Material) {
  const d = b.clone().sub(a), m = new T.Mesh(new T.CylinderGeometry(r, r, d.length(), 24), mat);
  m.position.copy(a).add(b).multiplyScalar(.5); m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
  return shadows(m);
}
/** A neutral six-axis arm silhouette (no brand): base column, shoulder, upper arm, elbow, forearm, wrist, flange. Swivels about its vertical axis. */
function genericArm() {
  const root = new T.Group(), swivel = new T.Group(); root.add(swivel);
  const V3 = (y: number, z: number) => new T.Vector3(0, y, z);
  const sh = V3(.34, 0), el = V3(.82, .12), wr = V3(.98, .5), fl = V3(.9, .5);
  const foot = new T.Mesh(new T.CylinderGeometry(.16, .17, .03, 48), MAT.light); foot.position.y = .015;
  const col = new T.Mesh(new T.CylinderGeometry(.105, .12, .24, 40), MAT.white); col.position.y = .15;
  const turret = new T.Mesh(new T.CylinderGeometry(.11, .11, .07, 40), MAT.graphite); turret.position.y = .305;
  swivel.add(shadows(foot), shadows(col), shadows(turret));
  const joint = (p: T.Vector3, r: number, len: number) => { const j = new T.Mesh(new T.CylinderGeometry(r, r, len, 32).rotateZ(Math.PI / 2), MAT.graphite); j.position.copy(p); return shadows(j); };
  swivel.add(joint(sh, .075, .2), between(sh, el, .058, MAT.white), joint(el, .066, .17), between(el, wr, .046, MAT.white), joint(wr, .045, .12), between(wr, fl, .04, MAT.white));
  const plate = new T.Mesh(new T.CylinderGeometry(.052, .052, .014, 32), MAT.steel); plate.position.copy(fl).add(new T.Vector3(0, -.002, 0));
  const flange = new T.Object3D(); flange.position.copy(fl).add(new T.Vector3(0, -.009, 0));
  swivel.add(shadows(plate), flange);
  return { root, swivel, flange };
}

function build(c: Ctx) {
  const { flex2: f, prima1: p, synca: s } = c.a;
  const actors: [Model, Actor][] = [['flex2', f], ['prima1', p], ['synca', s]];
  c.cast(LINEUP_PLACES);
  for (const [, a] of actors) { a.set({}); a.disc.visible = true; }
  f.play([]); p.play([]); s.play([], { name: 'workspace_sweep', rate: .6 });
  c.look({ ...LINEUP, target: [-.45, .3, 0], dist: 1.6, az: -.25 }, 1.6);
  c.at(1.6, () => c.look({ ...LINEUP }, 4));
  c.textStart = 1.4;
  let t1 = Infinity;
  c.every(dt => { if (!Number.isFinite(t1)) for (const a of [f, p]) a.spin += dt * .25; });

  // names on the turntables
  const names: [Model, string][] = [['flex2', 'Flex 2'], ['prima1', 'Prima 1'], ['synca', 'Synca XFS']];
  const nameTags = names.map(([m, txt]) => {
    const o = c.add(new T.Object3D()); o.position.set(LINEUP_PLACES[m].pos[0], 0, LINEUP_PLACES[m].pos[2] + .26);
    return c.label(o, txt, 'tiny');
  });
  const root = c.add(new T.Group());

  // ── scene A: generic arm over a short conveyor → 产线 ──
  const A = new T.Group(); root.add(A);
  const belt = conveyor(0, A_LEN, BELT_TOP, .26); belt.group.position.set(A_X0, 0, A_Z); belt.group.rotation.y = Math.PI / 2; A.add(belt.group);
  const items = WORKS.map(k => { const w = workpiece(k); w.position.y = BELT_TOP + .018; A.add(w); return w; });
  const arm = genericArm(); arm.root.position.copy(ARM_BASE); A.add(arm.root);
  const poolA = pool(1.25, 'rgba(255,255,255,1)', .55); poolA.position.set(A_X0 + A_LEN / 2, .004, -.7); A.add(poolA);

  // ── scene B: work bench with two totes → 工位 ──
  const B = new T.Group(); B.position.copy(B_POS); root.add(B);
  let mountB = new T.Vector3(.136, .38, 0);
  const wb = asset('workbench', 'workbench');
  const toteAt = (name: string, fallback: [number, number, number], yaw: number) => {
    const t = asset('bins', 'bin_tote') ?? tote(.22, .09, .22);
    const ref = wb?.getObjectByName(name);
    if (ref) { t.position.copy(ref.position); t.quaternion.copy(ref.quaternion); } else { t.position.set(...fallback); t.rotation.y = yaw; }
    B.add(t); return t;
  };
  if (wb) { B.add(wb); const m = wb.getObjectByName('mount_synca'); if (m) mountB = m.position.clone(); }
  else {
    const top = box(1.03, .04, 1.03, MAT.white, .006); top.position.y = .8; B.add(shadows(top));
    for (const [x, z] of [[-.47, -.47], [-.47, .47], [.4, -.47], [.4, .47]]) { const leg = box(.04, .78, .04, MAT.steel); leg.position.set(x, .39, z); B.add(shadows(leg)); }
    const shelf = box(.9, .03, .9, MAT.light); shelf.position.y = .2; B.add(shadows(shelf));
  }
  const toteA = toteAt('tote_pick', [-.2708, .82, -.2907], 2.51); toteAt('tote_place', [-.2955, .82, .2526], -2.6);
  for (const [i, k] of (['block', 'cylinder', 'box'] as Work[]).entries()) { const w = workpiece(k, MAT.wood); w.position.copy(toteA.position).add(new T.Vector3(-.04 + i * .04, .03 + .0, (i % 2) * .04 - .02)); B.add(w); }
  const poolB = pool(1.1, 'rgba(255,255,255,1)', .55); poolB.position.set(0, .004, 0); B.add(poolB);

  // ── scene C: lab bench at the back → 研发验证 ──
  const C = new T.Group(); C.position.copy(C_POS); root.add(C);
  let mountC = new T.Vector3(-.25, .906, .05);
  const lab = asset('lab', 'lab_bench');
  if (lab) { C.add(lab); const m = lab.getObjectByName('mount_prima'); if (m) mountC = m.position.clone(); }
  else {
    const top = box(1.8, .05, .75, MAT.light, .006); top.position.y = .88; C.add(shadows(top));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const leg = box(.05, .86, .05, MAT.steel); leg.position.set(sx * .85, .43, sz * .33); C.add(shadows(leg)); }
    const unit = box(.34, .13, .3, MAT.white, .01); unit.position.set(.52, .965, -.17); C.add(shadows(unit));
    const stand = box(.22, .34, .25, MAT.graphite, .01); stand.position.set(-.7, 1.05, -.15); C.add(shadows(stand));
    const wts = box(.22, .055, .14, MAT.steel, .01); wts.position.set(.12, .93, -.22); C.add(shadows(wts));
  }
  const dark = pool(1.5, 'rgba(70,69,64,1)', .3); dark.position.set(0, .004, 0); C.add(dark);

  // scene labels
  const lab3 = (parent: T.Object3D, y: number, x: number, word: string, who: string) => {
    const o = new T.Object3D(); o.position.set(x, y, 0); parent.add(o);
    const el = c.label(o, `<b>${word}</b><span class="cnt">${who}</span>`, 'station'); el.style.opacity = '0'; return el;
  };
  const labels = [lab3(A, 1.3, A_X0 + A_LEN / 2 - .1, '产线', 'Flex 2'), lab3(B, 1.62, mountB.x, '工位', 'Synca XFS'), lab3(C, 1.7, mountC.x, '研发验证', 'Prima 1')];

  // Prima 1 is tinted one step darker in the lab.
  const tints: { m: T.MeshStandardMaterial; c: T.Color }[] = [];
  p.rig.root.traverse(o => { if (o instanceof T.Mesh && (o.material as T.MeshStandardMaterial).color) { const m = o.material as T.MeshStandardMaterial; if (!tints.some(t => t.m === m)) tints.push({ m, c: m.color.clone() }); } });
  c.exit(() => {
    for (const t of tints) t.m.color.copy(t.c);
    // leave the stage clean: the next page casts the products in from the side
    for (const [, a] of actors) { a.place(null, 0); a.holder.quaternion.identity(); a.holder.scale.setScalar(1); a.spin = 0; }
  });

  // hidden until the walk
  for (const g of [A, B, C]) g.scale.y = .001;
  const GROW: [T.Group, number][] = [[A, .5], [B, .7], [C, .9]];

  // walks
  const start = new Map<Actor, { pos: T.Vector3; quat: T.Quaternion }>();
  const wq = new T.Quaternion();
  const worldMount = (g: T.Object3D, local: T.Vector3, out: T.Vector3) => out.copy(local).applyMatrix4(g.matrixWorld);
  const RDOWN = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), Math.PI);
  const endB = new T.Vector3(), endC = new T.Vector3(), endF = new T.Vector3(), qF = new T.Quaternion(), qI = new T.Quaternion();
  const targets = () => {
    A.updateMatrixWorld(true); B.updateMatrixWorld(true); C.updateMatrixWorld(true);
    arm.flange.getWorldPosition(endF); arm.swivel.getWorldQuaternion(wq); qF.copy(wq).multiply(RDOWN);
    worldMount(B, mountB, endB); worldMount(C, mountC, endC);
  };
  go = () => {
    t1 = c.t;
    for (const [m, a] of actors) {
      if (a.moving) a.place({ pos: LINEUP_PLACES[m].pos }, 0);
      a.spin = 0; start.set(a, { pos: a.holder.position.clone(), quat: a.holder.quaternion.clone() });
    }
    nameTags.forEach(el => { el.style.opacity = '0'; });
    c.look({ target: [.3, .5, -.35], az: .0, el: .38, dist: 6.2, shift: 330 }, 2.2);
    c.at(c.t + 2.4, () => c.look({ target: [.45, .55, -.3], az: .0, el: .28, dist: 4.9, shift: 330 }, 2.6));
    c.at(c.t + 2.6, () => { labels.forEach(l => { l.style.opacity = '1'; }); });
  };

  c.every(() => {
    const t = c.t, u = t - t1;
    belt.setAdvance(.14 * t);
    items.forEach((w, i) => { const x = A_X0 + .1 + ((i / items.length * (A_LEN - .2) + .14 * t) % (A_LEN - .2)); w.position.x = x; w.position.z = A_Z; w.rotation.y = i; });
    for (const [g, t0] of GROW) g.scale.y = Math.max(.001, ease(clamp01((u - t0) / 1.0)));
    for (const [pl, g, o] of [[poolA, A, .55], [poolB, B, .55], [dark, C, .3]] as [T.Mesh, T.Group, number][]) (pl.material as T.MeshBasicMaterial).opacity = o * clamp01((g.scale.y - .01) / .99);
    if (!Number.isFinite(t1)) return;
    arm.swivel.rotation.y = .1 * Math.sin(Math.max(0, u - 2) * .7) * sstep(u, 2, 3);
    targets();
    const walk = (a: Actor, end: T.Vector3, qEnd: T.Quaternion, t0: number, dur: number, lift: number) => {
      const st = start.get(a)!, k = ease(clamp01((u - t0) / dur));
      a.disc.visible = k <= 0;
      a.holder.position.lerpVectors(st.pos, end, k); a.holder.position.y += Math.sin(k * Math.PI) * lift;
      a.holder.quaternion.slerpQuaternions(st.quat, qEnd, k);
    };
    walk(f, endF, qF, .3, 2.0, .35);
    qI.identity();
    walk(s, endB, qI, .4, 2.1, .3);
    walk(p, endC, qI, .5, 2.4, .2);
    // the lab is one step darker
    const dim = sstep(u, 2.2, 3.4);
    for (const tn of tints) tn.m.color.copy(tn.c).multiplyScalar(lerp(1, .72, dim));
  });
}
