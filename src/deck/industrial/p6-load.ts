// P6 手轻、扛得住、用得久. Three beats, all 原理示意:
// 1 重量放在哪里 — Synca's arm held level; an orange counterweight hangs at the fingertip:
//   force halos at the arm joints (larger near the root, orange = the extra load of having
//   the weight far out), the arm droops a little; the weight slides back to the forearm:
//   halos shrink and turn white, the arm levels; then Flex 2 in the frosted view shows the
//   power zone in the forearm and the light path to the fingers. 400g 手掌 + 整手含小臂 ≤2kg.
// 2 扛得住 — Flex 2 on a stand does the three load grasps; identical 1 kg plates
//   (90×90×16 mm steel ≈ 1 kg) stack to 4 / 8 / 10.
// 3 用得久 — the hand keeps opening and closing; one thin ring per 10,000 cycles grows
//   from the floor beside it, faster and faster, 100 rings ≈ the hand's height.
// Halo sizes are relative only (no numbers on screen).
import * as T from 'three';
import type { Ctx, Page } from '../pages';
import { ORANGE, ease } from '../engine';
import { MAT, box, shadows } from './kit';
import { freeze, poseAt, handFrame, orient, inner, ss } from './p7-rig';

type X = Ctx & { p6Beat?: (n: number) => void };
const UP = new T.Vector3(0, 1, 0);
const PED = .36;                                   // Synca pedestal height
const SYNCA_AT = new T.Vector3(-.42, PED, 0);
const STAND = new T.Vector3(-.12, .42, 0);         // Flex 2 forearm end on the load stand
const HEAD = new T.Vector3(1, 0, .25).normalize();  // fingers point this way on the stand
const PLATE = { w: .09, d: .09, h: .016 };          // 1 kg steel plate (≈1.02 kg)
const LOADS = [
  { clip: 'grasp_power', kg: 4, bar: [.127, -.029, 0], r: .012, palmUp: false },
  { clip: 'grasp_hook', kg: 8, bar: [.148, -.039, 0], r: .008, palmUp: false },
  { clip: 'grasp_palm_up', kg: 10, bar: [.095, -.028, -.006], r: 0, palmUp: true },
] as const;
const SLOT = 5.8, FIRST = 1.9;                     // beat 2 schedule (visual rhythm only)

export const p6: Page = {
  id: 'i6', chapter: '6', title: '手轻、扛得住、用得久', beats: 2,
  notes: '三拍，每按一次进下一拍。\n第一拍：同一个配重，挂在指尖时机械臂各关节的受力光环又大又橙、臂往下垂；滑回小臂，光环缩小变白、臂抬平。Flex 2 的动力放在小臂里，手掌只有 400g；一定连着说"整手含小臂 ≤2kg"。光环只表示大小关系，不标数值。\n第二拍：三种抓法，每块配重 1kg：包络握额定 4kg，钩握 8kg，手掌向上 10kg，短时最大 12kg。都是单手、不借助手臂的口径。\n第三拍：一片薄环是 1 万次开合，叠满 100 片就是 100 万次开合验证。\n不讲连续运行时长和发热（待研发数据），不说 Flex 2 有力控。',
  html: () => `<style>
      .i6 .big b { font-size: 150px }
      .label.i6kg .in { left: 14px; top: 0; transform: translateY(-50%); font: 500 30px var(--num); color: var(--ink); background: rgba(255,255,255,.82); padding: 2px 10px; border-left: 3px solid var(--orange) }
      .label.i6cnt .in { left: 0; top: 0; transform: translate(-50%, -130%); font: 500 26px var(--num); color: var(--ink); white-space: nowrap; font-variant-numeric: tabular-nums }
      .label.i6cnt .in small { font: 400 17px var(--cn); color: var(--ink2); margin-left: 4px }
    </style>
    <div class="col">
      <p class="kicker"><i></i>06<span>/</span>性能</p>
      <h1 data-at="0">手轻、扛得住<br>用得久</h1>
      <div data-beat-hide="1">
        <div class="big" data-at=".6"><b>400</b><small>g 手掌</small></div>
        <p class="desc strong" data-at=".6">整手含小臂 ≤2kg</p>
      </div>
      <div data-beat="1" data-beat-hide="2">
        <div class="big" data-at="0"><b>4</b><small>kg 额定负载</small></div>
        <p class="desc small" data-at=".3">钩握 8kg ｜ 手掌向上 10kg ｜ 短时最大 12kg</p>
      </div>
      <div data-beat="2">
        <div class="big" data-at="0"><b>100</b><small>万次开合验证</small></div>
      </div>
    </div>
    <p class="src"><span>受力光环、配重块与薄环柱为原理示意，不标数值 ｜ 负载为单手口径，不借助手臂</span><em>原理示意</em></p>`,
  enter(c) { build(c); },
  beat(c, n) { (c as X).p6Beat?.(n); },
};

function build(c: Ctx) {
  const { flex2: f, synca: s } = c.a;
  const fStart = { pos: f.holder.position.clone(), quat: f.holder.quaternion.clone(), vis: f.visible };
  c.cast({ synca: { pos: SYNCA_AT.toArray() as [number, number, number] } });
  s.set({}); f.set({});
  s.frozen = true; c.exit(() => { s.frozen = false; });
  s.rig.mount.quaternion.identity();
  freeze(c, f);
  if (fStart.vis) { f.holder.position.copy(fStart.pos); f.holder.quaternion.copy(fStart.quat); f.holder.visible = true; }
  const root = c.add(new T.Group());

  // ── beat 1: Synca, counterweight, force halos ──
  const ped = shadows(box(.2, PED, .2, MAT.light, .004)); ped.position.set(SYNCA_AT.x, PED / 2, 0); root.add(ped);
  const sNode = (n: string) => s.rig.root.getObjectByName(n)!;
  const setArm = (j2: number) => {
    const ctl = s.rig.control;
    const q: Record<string, number> = {};
    for (const k of Object.keys(ctl.targets)) q[k] = 0;
    q.R_joint2 = j2;
    ctl.setPose(q); Object.assign(ctl.values, ctl.targets); ctl.update(0);
  };
  setArm(0);
  const joints = ['R_joint2_Link', 'R_joint4_Link', 'R_joint5_Link'].map(sNode);
  const halo = joints.map(j => {
    const g = new T.Group();
    const ringMat = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .95, depthTest: false });
    const glowMat = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .16, depthTest: false, depthWrite: false, side: T.DoubleSide });
    const ring = new T.Mesh(new T.TorusGeometry(1, .06, 12, 96), ringMat);
    const disc = new T.Mesh(new T.CircleGeometry(1, 64), glowMat);
    ring.renderOrder = disc.renderOrder = 8;
    g.add(disc, ring); g.scale.setScalar(.0001);
    c.add(g, j);
    return { g, ringMat, glowMat };
  });
  const ball = new T.Mesh(new T.SphereGeometry(.028, 32, 20), new T.MeshStandardMaterial({ color: ORANGE, emissive: ORANGE, emissiveIntensity: .25, roughness: .45, transparent: true }));
  const string = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]), new T.LineBasicMaterial({ color: 0x55544f, transparent: true }));
  root.add(shadows(ball), string); ball.visible = string.visible = false;
  const W = (n: string) => sNode(n).getWorldPosition(new T.Vector3());
  /** Point along the hand: u = 0 fingertip, 1 middle of the Flex 2 forearm. */
  const along = (u: number) => {
    const tip = W('R_MF1_tip'), wr = W('R_WR2_Link'), fore = W('R_base_link').lerp(wr, .45);
    return u < .5 ? tip.lerp(wr, u / .5) : wr.lerp(fore, (u - .5) / .5);
  };
  const horiz = (a: T.Vector3, b: T.Vector3) => Math.hypot(a.x - b.x, a.z - b.z);
  let mTip: number[] = [], mFore: number[] = [];
  const WHITE = new T.Color(0xffffff), HOT = new T.Color(ORANGE);

  c.look({ target: [SYNCA_AT.x + .5, .62, 0], az: .12, el: .12, dist: 2.3, shift: 220 }, 1.6);
  c.textStart = 1;

  // ── beat 2: stand, plates, bars ──
  const hf = (() => { const p = f.holder.position.clone(), q = f.holder.quaternion.clone(); f.holder.position.set(0, 0, 0); f.holder.quaternion.identity(); const h = handFrame(f); f.holder.position.copy(p); f.holder.quaternion.copy(q); return h; })();
  const Qdown = orient(hf.F, hf.N, HEAD, UP.clone().negate());
  const Qup = orient(hf.F, hf.N, HEAD, UP);
  const Qcam = orient(hf.F, hf.N, HEAD, HEAD.clone().cross(UP).negate());
  const stand = new T.Group(); root.add(stand); stand.visible = false;
  {
    const post = shadows(box(.05, STAND.y, .05, MAT.white, .004)); post.position.copy(STAND).addScaledVector(HEAD, -.035).setY(STAND.y / 2);
    const flange = shadows(new T.Mesh(new T.CylinderGeometry(.045, .045, .012, 48), MAT.light));
    flange.position.copy(STAND).addScaledVector(HEAD, -.008);
    flange.quaternion.setFromUnitVectors(UP, HEAD);
    const foot = shadows(box(.16, .012, .16, MAT.light, .003)); foot.position.copy(post.position).setY(.006);
    stand.add(post, flange, foot);
  }
  const wr2 = f.rig.root.getObjectByName('WR2_Link')!;
  const plateGeo = new RoundedPlate();
  const plateMat = new T.MeshStandardMaterial({ color: 0x8e9094, roughness: .38, metalness: .6 });
  const loads = LOADS.map(L => {
    const g = new T.Group(); g.visible = false;
    let bar: T.Mesh | null = null;
    if (!L.palmUp) {
      bar = new T.Mesh(new T.CylinderGeometry(L.r, L.r, .17, 24).rotateX(Math.PI / 2), MAT.steel);
      bar.position.set(L.bar[0], L.bar[1], L.bar[2]); c.add(shadows(bar), wr2); bar.visible = false;
    }
    const plates: T.Mesh[] = [];
    for (let i = 0; i < L.kg; i++) { const p = shadows(new T.Mesh(plateGeo.g, plateMat)); plates.push(p); }
    const tray = L.palmUp ? null : shadows(box(.2, .008, .11, MAT.steel, .002));
    const straps = L.palmUp ? [] : [0, 1].map(() => shadows(new T.Mesh(new T.CylinderGeometry(.0025, .0025, 1, 8), MAT.steel)));
    if (L.palmUp) plates.forEach(p => c.add(p, wr2)); else { g.add(...plates, tray!, ...straps); }
    root.add(g);
    plates.forEach(p => { p.visible = false; });
    const kg = c.label(() => {
      const top = plates[Math.max(0, count(L) - 1)];
      return top.visible ? top.getWorldPosition(new T.Vector3()).addScaledVector(HEAD, .07).addScaledVector(UP, .01) : null;
    }, '', 'i6kg');
    return { L, g, bar, plates, tray, straps, kg };
  });
  let beatStart = [0, Infinity, Infinity], beat = 0;
  const count = (L: (typeof LOADS)[number]) => loads.find(l => l.L === L)!.plates.filter(p => p.visible).length;
  for (const k of ['grasp_power', 'grasp_hook', 'grasp_palm_up']) {
    const p = inner(f).props.get(k);
    if (p) { p.visible = false; c.exit(() => { p.visible = true; }); }
  }

  // ── beat 3: ring column ──
  const N = 100, colAt = STAND.clone().addScaledVector(HEAD, .62).setY(0), colH = STAND.y + .02;
  const rings = new T.InstancedMesh(new T.TorusGeometry(.055, .0016, 8, 64).rotateX(Math.PI / 2), new T.MeshStandardMaterial({ color: 0xf6f5f2, roughness: .5 }), N);
  rings.count = 0; rings.castShadow = true; root.add(rings);
  const ringT = Array.from({ length: N }, (_, i) => 1.4 + 7.5 * Math.sqrt((i + 1) / N));
  const cnt = c.label(() => beat === 2 ? colAt.clone().setY(Math.max(.03, colH * rings.count / N) + .02) : null, '', 'i6cnt');

  // ── beats ──
  const flyFrom = { pos: new T.Vector3(), quat: new T.Quaternion() };
  (c as X).p6Beat = n => {
    beat = n; beatStart[n] = c.t;
    flyFrom.pos.copy(f.holder.position); flyFrom.quat.copy(f.holder.quaternion);
    if (n === 1) {
      c.cast({ flex2: { pos: f.holder.position.toArray() as [number, number, number] } }, 0);
      f.holder.position.copy(flyFrom.pos); f.holder.quaternion.copy(flyFrom.quat);
      f.set({}); f.holder.visible = true;
      ball.visible = string.visible = ped.visible = false; halo.forEach(h => { h.g.visible = false; });
      c.look({ target: [STAND.x + .2, .3, .05], az: .3, el: .14, dist: 1.25, shift: 260 }, 1.6);
    }
    if (n === 2) c.look({ target: [STAND.x + .32, .27, .05], az: .22, el: .12, dist: 1.35, shift: 250 }, 1.4);
  };

  let swapped = false;
  const m4 = new T.Matrix4(), tmp = new T.Vector3();
  c.every(dt => {
    const t = c.t;
    // ── beat 1 ──
    if (beat === 0) {
      const lower = ease(ss(t, .5, 2.2));
      const ballIn = ss(t, 2.4, 2.8), slide = ease(ss(t, 4.8, 7.2)), gone = ss(t, 7.6, 8);
      s.holder.updateMatrixWorld(true);
      // Moments about each joint from the weight (horizontal lever arm), for tip and forearm positions.
      if (!mTip.length && lower >= 1) {
        setArm(Math.PI / 2); s.holder.updateMatrixWorld(true);
        const pj = joints.map(j => j.getWorldPosition(new T.Vector3()));
        mTip = pj.map(p => horiz(p, along(0))); mFore = pj.map(p => horiz(p, along(1)));
      }
      const load = ballIn * (1 - gone);
      const extra = (i: number, m: number) => mTip.length ? T.MathUtils.clamp((m - mFore[i]) / Math.max(1e-6, mTip[i] - mFore[i]), 0, 1) : 0;
      // Droop from the extra load at the shoulder.
      const bp0 = along(slide);
      const k2 = mTip.length ? extra(0, horiz(joints[0].getWorldPosition(tmp), bp0)) : 0;
      setArm(Math.PI / 2 * lower + .05 * k2 * load);
      s.holder.updateMatrixWorld(true);
      const bp = along(slide);
      ball.visible = string.visible = load > .001;
      ball.position.copy(bp).addScaledVector(UP, -.075); ball.scale.setScalar(Math.max(.001, load));
      (ball.material as T.MeshStandardMaterial).opacity = load;
      string.geometry.setFromPoints([bp, ball.position]);
      halo.forEach((h, i) => {
        const m = horiz(joints[i].getWorldPosition(tmp), bp);
        const rel = mTip.length ? m / mTip[0] : 0, k = extra(i, m);
        const sc = Math.max(.0001, load * (.025 + .07 * rel + .06 * k));
        h.g.scale.setScalar(T.MathUtils.damp(h.g.scale.x, sc, 6, dt));
        h.g.visible = h.g.scale.x > .002;
        h.ringMat.color.copy(WHITE).lerp(HOT, k); h.glowMat.color.copy(WHITE).lerp(HOT, k);
        h.glowMat.opacity = .1 + .18 * k;
      });
      if (t >= 8.2 && !swapped) {
        swapped = true;
        // Flex 2 (frosted) takes the place of Synca's hand: forearm power zone and light path.
        poseAt(f, 'open_sequence', 3);
        f.holder.updateMatrixWorld(true);
        const inr = f.holder.matrixWorld.clone().invert().multiply(f.rig.root.getObjectByName('base_link')!.matrixWorld);
        const target = sNode('R_base_link').matrixWorld.clone().multiply(inr.invert());
        target.decompose(f.holder.position, f.holder.quaternion, tmp.set(1, 1, 1));
        f.holder.visible = true; s.showHand(false); f.set({ glass: true });
        const fore = W('R_base_link').lerp(W('R_WR2_Link'), .5);
        c.look({ target: [fore.x - .14, fore.y - .04, fore.z], az: .3, el: .18, dist: 1.75, shift: 300 }, 1.8);
      }
      if (!swapped && fStart.vis) f.holder.visible = false;
      return;
    }
    // ── beats 2 and 3: Flex 2 on the stand ──
    const tau = t - beatStart[beat];
    let Q = Qdown, clip = 'grasp_power', ct = 0;
    if (beat === 1) {
      stand.visible = true; stand.scale.set(1, Math.max(.001, ease(ss(tau, 0, .8))), 1);
      // Which grasp, its phase, and the pronation before the palm-up one.
      const k = Math.min(2, Math.max(0, Math.floor((tau - FIRST) / SLOT)));
      const u = tau - (FIRST + k * SLOT);
      const L = LOADS[k];
      clip = L.clip;
      ct = u < 0 ? 0 : u < 1.35 ? u : (k < 2 && u > 4.6) ? Math.max(0, 1.35 - (u - 4.6) / .8 * 1.35) : 2.5;
      if (k === 2) Q = new T.Quaternion().slerpQuaternions(Qdown, Qup, ease(ss(tau, FIRST + 2 * SLOT - 1.2, FIRST + 2 * SLOT - .2)));
      else Q = Qdown;
      loads.forEach((ld, j) => {
        const on = j === k && u >= -.2 && (k === 2 || u < 4.7);
        ld.g.visible = on; if (ld.bar) ld.bar.visible = on;
        ld.plates.forEach((p, i) => { const tp = 1.55 + i * .2; p.visible = on && u >= tp; p.userData.drop = 1 - ss(u, tp, tp + .22); });
        ld.kg.innerHTML = `<div class="in">${ld.plates.filter(p => p.visible).length} kg</div>`;
      });
      // Fly in from wherever the hand was.
      const w = ease(ss(tau, 0, 1.6));
      f.holder.quaternion.slerpQuaternions(flyFrom.quat, Q, w);
      f.holder.position.lerpVectors(flyFrom.pos, STAND, w);
      poseAt(f, clip, Math.min(ct, 2.5));
      f.holder.updateMatrixWorld(true);
      // Hanging loads follow the bar; palm-up plates sit on the palm.
      const ld = loads[k];
      if (ld.g.visible || (ld.L.palmUp && ld.plates.some(p => p.visible))) placeLoad(ld);
    } else {
      stand.visible = true; stand.scale.set(1, 1, 1);
      loads.forEach(ld => { ld.g.visible = false; if (ld.bar) ld.bar.visible = false; ld.plates.forEach(p => { p.visible = false; }); ld.kg.innerHTML = ''; });
      const w = ease(ss(tau, 0, 1.2));
      f.holder.quaternion.slerpQuaternions(flyFrom.quat, Qcam, w); f.holder.position.copy(STAND);
      const cyc = tau < 1.2 ? 0 : .5 - .5 * Math.cos((tau - 1.2) * Math.PI * 2 / 1.5);
      poseAt(f, 'grasp_power', 1.35 * cyc);
      const n = ringT.filter(x => tau >= x).length;
      for (let i = 0; i < n; i++) {
        const grow = ss(tau, ringT[i], ringT[i] + .25);
        m4.compose(tmp.copy(colAt).setY(.006 + colH * i / N), new T.Quaternion(), new T.Vector3(grow, 1, grow));
        rings.setMatrixAt(i, m4);
      }
      rings.count = n; rings.instanceMatrix.needsUpdate = true;
      cnt.innerHTML = `<div class="in">${n}<small>万次</small></div>`;
    }
  });

  function placeLoad(ld: (typeof loads)[number]) {
    const L = ld.L;
    if (L.palmUp) {
      // Plates stacked along the palm normal from where the clip's plate sits.
      ld.plates.forEach((p, i) => {
        p.position.set(L.bar[0], L.bar[1] - .001 - (i + .5) * PLATE.h + .007, L.bar[2]);
        p.position.y -= (p.userData.drop as number) * .06;
        p.rotation.set(0, 0, 0);
      });
      return;
    }
    // Bar ends (world), straps straight down to a tray, plates stacked on the tray.
    const e0 = wr2.localToWorld(new T.Vector3(L.bar[0], L.bar[1], L.bar[2] - .072));
    const e1 = wr2.localToWorld(new T.Vector3(L.bar[0], L.bar[1], L.bar[2] + .072));
    const mid = e0.clone().add(e1).multiplyScalar(.5), trayY = mid.y - .27;
    const axis = e1.clone().sub(e0).setY(0).normalize(), yaw = Math.atan2(-axis.z, axis.x);
    ld.tray!.position.set(mid.x, trayY, mid.z); ld.tray!.rotation.set(0, yaw, 0);
    [e0, e1].forEach((e, i) => {
      const st = ld.straps[i], bottom = e.clone().setY(trayY);
      st.position.copy(e).add(bottom).multiplyScalar(.5); st.scale.set(1, e.y - trayY, 1);
    });
    ld.plates.forEach((p, i) => {
      p.position.set(mid.x, trayY + .004 + (i + .5) * PLATE.h + (p.userData.drop as number) * .08, mid.z);
      p.rotation.set(0, yaw, 0);
    });
  }
}

/** A 1 kg plate (90 × 90 × 16 mm), lying flat in its own frame; for palm-up it lies in the WR2 x–z plane. */
class RoundedPlate {
  readonly g = new T.BoxGeometry(PLATE.w, PLATE.h, PLATE.d);
}
