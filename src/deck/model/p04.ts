// 判断 · 选一只手，要过五关 (P4). Design: 01_产品/模型公司客户介绍PPT_3D设计方案.md 第五节 P4.
// To P5: the last frame and where the 动作空间 mini hand stands are handed over, so P5 can dive into it.
//
// Prima 1 on a turntable in the middle; five small floating "devices" on an oval ring around it, each with
// its own micro-motion: 动作空间 (mini ghost + mini Prima 1 overlapped, flexing together), 仿真迁移 (mini
// wireframe twin and mini solid hand splitting and merging over a grid), 触觉 (a fingertip pressing, an orange
// contact glow), 数据采集 (thin data slices streaming into a data block), 长期稳定 (a tiny open/close
// mechanism with a ticking counter). The turntable turns the palm to each device in turn; the device lights
// up (its base ring darkens, it grows a little) and its name floats in beside it.
import * as T from 'three';
import type { Page, Ctx } from '../pages';
import type { Actor } from '../engine';
import { ORANGE } from '../engine';
import { FONT_EN } from '../../brand/tokens';
import {
  GATES, dataBlock, glowDot, gridFloor, lineMaterial, mixPose, overlayGhost, polyline, preloadModelKit, retarget,
  retargetReady, robotHandFrame, useGhosts, useHands, useTwins, whenLoaded, type HumanPose, type Twin,
} from './kit';
import { leaveStill } from './handoff';
import './p04.css';

/** The 动作空间 device as P5 receives it: world transform of its mini Prima 1. */
export interface RingDevice { pos: T.Vector3; quat: T.Quaternion; scale: number }

const CAM_AZ = .25;
const CAM = { target: [0, .105, 0] as [number, number, number], az: CAM_AZ, el: .3, dist: 1.02, shift: 335 };
/** Gate directions around the hand, relative to the camera direction (rad): left, front-left, front-right, right, back. */
const GATE_DIR = [-108, -36, 36, 108, 180].map(d => d * Math.PI / 180);
const RX = .3, RZ = .2, GY = .115;   // oval ring radii and glyph height
const MINI = .3;                      // scale of the mini hands
const START = 1.9, STEP = 2.3, TURN = 1.1;  // turntable timing

const gatePos = (k: number) => {
  const a = GATE_DIR[k] + CAM_AZ; // world azimuth
  return new T.Vector3(Math.sin(a) * RX, GY + (k === 4 ? .085 : 0), Math.cos(a) * RZ); // the back one floats above the hand
};
/** Palm-normal azimuth of an actor (world). */
function palmAz(a: Actor) {
  a.holder.updateMatrixWorld(true);
  const z = new T.Vector3().setFromMatrixColumn(robotHandFrame(a), 2);
  return Math.atan2(z.x, z.z);
}

const FIST: HumanPose = { th_opp: .95, th_abd: -.15, th_mcp: .75, th_ip: .55, ix_mcp: 1.42, ix_pip: 1.72, ix_dip: .92, md_mcp: 1.48, md_pip: 1.74, md_dip: .94, rg_mcp: 1.5, rg_pip: 1.72, rg_dip: .9, pk_mcp: 1.52, pk_pip: 1.66, pk_dip: .86, arch: .3 };
const OPEN: HumanPose = { th_opp: .15, th_abd: .05, th_mcp: .12, th_ip: .18, ix_abd: .04, ix_mcp: .12, ix_pip: .18, ix_dip: .08, md_mcp: .16, md_pip: .22, md_dip: .1, rg_abd: -.04, rg_mcp: .2, rg_pip: .28, rg_dip: .12, pk_abd: -.1, pk_mcp: .26, pk_pip: .32, pk_dip: .14, arch: .04 };

/** Counter texture (canvas), redrawn only when the value changes. */
function counterTexture() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
  const g = cv.getContext('2d')!;
  const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
  let last = -1;
  const draw = (n: number) => {
    if (n === last) return; last = n;
    g.clearRect(0, 0, 256, 64);
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(0, 0, 256, 64);
    g.strokeStyle = '#161616'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, 253, 61);
    g.fillStyle = '#161616'; g.font = `500 40px ${FONT_EN}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(n).padStart(7, '0').replace(/\B(?=(\d{3})+(?!\d))/g, ','), 128, 34);
    tex.needsUpdate = true;
  };
  draw(0);
  return { tex, draw };
}

export const p04: Page = {
  id: 'm-p04', chapter: '3', title: '判断 · 选一只手，要过五关',
  notes: [
    '0:35 ｜ → 1 次｜很多模型团队选手最常问五个问题：动作够不够、仿真能不能迁过去、有没有触觉、数据好不好采、能不能长期稳定地跑。',
    '转台转到哪个装置，点一下名字，不展开。口头说"第几个问题"，不说"关"。',
    '可选提问（可删）：您这边现在最头疼哪一个？对方答了，讲到那页多停一会儿。',
    '过渡："后面一个一个说。"',
  ].join('\n'),
  html: () => `<div class="col">
      <p class="kicker"><i></i>04<span>/</span>判断</p>
      <h1 data-at="0">选一只手，<br>要过五关</h1>
      <p class="desc" data-at=".5">动作空间 · 仿真迁移 · 触觉<br>数据采集 · 长期稳定</p></div>`,
  enter(c) {
    const p = c.a.prima1;
    // the 动作空间 device's hands, once loaded (registered first: it must run before they are reset)
    let device: { hand: Actor; ghost: T.Object3D } | undefined;
    leaveStill<RingDevice>(c, 'm-p04', {
      hide: () => device ? [device.ghost] : [], // P5 grows this ghost live; the rest fades out
      data: () => device && device.hand.holder.visible
        ? { pos: device.hand.holder.position.clone(), quat: device.hand.holder.quaternion.clone(), scale: device.hand.holder.scale.x } : undefined,
    });
    c.cast({ prima1: { pos: [0, 0, 0] } }, 0);
    p.set({}); p.play([], 'idle_breath'); p.update(1);
    p.disc.visible = true;
    const az0 = palmAz(p) - p.spin;
    // spin that turns the palm to a world azimuth (continuous: never jumps by 2π)
    const spinFor = (az: number) => az - az0;
    const facing = [CAM_AZ, ...GATE_DIR.map(d => d + CAM_AZ), CAM_AZ + 2 * Math.PI];
    // unwrap so the turntable only ever turns one way after the first move
    for (let i = 2; i < facing.length; i++) while (facing[i] < facing[i - 1]) facing[i] += 2 * Math.PI;
    p.spin = spinFor(facing[0]);
    c.look({ ...CAM, dist: 1.2, el: .22 }, 0);
    c.look(CAM, 2.6);

    // ── glyph groups, base rings and labels ──
    const glyphs = GATE_DIR.map((_, k) => {
      const g = c.add(new T.Group());
      g.position.copy(gatePos(k)); g.rotation.y = CAM_AZ; g.scale.setScalar(.0001);
      const pts = Array.from({ length: 49 }, (_, i) => { const a = i / 48 * Math.PI * 2; return new T.Vector3(Math.cos(a) * .046, -.052, Math.sin(a) * .046); });
      const mat = lineMaterial({ width: 1.3, opacity: .22 });
      const ring = polyline(pts, mat); g.add(ring);
      c.exit(() => { mat.dispose(); ring.geometry.dispose(); });
      const anchor = new T.Object3D(); anchor.position.set(0, .06, 0); g.add(anchor);
      const label = c.label(anchor, `<b>0${k + 1}</b>${GATES[k]}`, 'm4-gate');
      return { g, mat, label, content: new T.Group() as T.Object3D, emph: 1 };
    });
    glyphs.forEach(x => x.g.add(x.content));

    // which gate is lit (-1 none), computed from the turntable clock
    let lit = -1;
    const gateAt = (t: number) => { for (let k = 4; k >= 0; k--) if (t >= START + k * STEP + TURN * .8) return k; return -1; };
    const ENDT = START + 5 * STEP;
    c.every(dt => {
      const t = c.t;
      // turntable
      let az = facing[0];
      for (let k = 0; k <= 5; k++) {
        const t0 = START + k * STEP;
        if (t >= t0) az = T.MathUtils.lerp(facing[k], facing[k + 1], T.MathUtils.smootherstep(t, t0, t0 + TURN));
      }
      p.spin = spinFor(az);
      // glyph pop-in, lighting and labels
      lit = t >= ENDT + TURN * .8 ? 5 : gateAt(t);
      glyphs.forEach((x, k) => {
        const appear = T.MathUtils.smoothstep(t, .25 + k * .22, .85 + k * .22);
        const on = lit === k || lit === 5;
        x.emph = T.MathUtils.damp(x.emph, on ? 1.14 : 1, 6, dt);
        x.g.scale.setScalar(Math.max(1e-4, appear * x.emph));
        x.mat.opacity = T.MathUtils.damp(x.mat.opacity, on ? .9 : .22, 6, dt);
        x.label.classList.toggle('on', on);
        x.label.classList.toggle('seen', !on && lit > k);
      });
    });

    whenLoaded(c, [retargetReady('prima1') ? true : undefined], () => preloadModelKit().then(() => [true]), () => {
      useHands(c, [{ model: 'prima1', slot: 0 }, { model: 'prima1', slot: 1 }], ([m1, m2]) => {
        buildMotion(c, glyphs[0].content, m1, ghost => { device = { hand: m1, ghost }; });
        useTwins(c, [{ model: 'prima1' }], ([tw]) => buildSim(c, glyphs[1].content, m2, tw));
      });
    });
    buildTouch(c, glyphs[2].content);
    buildData(c, glyphs[3].content);
    buildCounter(c, glyphs[4].content);
  },
};

/** Place a mini hand in a glyph (palm toward the camera), wrist base at local y. */
function placeMini(glyph: T.Object3D, a: Actor, x: number) {
  glyph.updateWorldMatrix(true, false);
  const w = new T.Vector3(x, -.046, 0).applyMatrix4(glyph.matrixWorld);
  a.place({ pos: w.toArray() as [number, number, number], scale: MINI }, 0);
  const yaw = CAM_AZ + .25 - palmAz(a);
  a.place({ pos: w.toArray() as [number, number, number], scale: MINI, yaw }, 0);
  a.update(0);
}

// 1 · 动作空间: a mini ghost overlapping a mini Prima 1, flexing together (retargeted).
function buildMotion(c: Ctx, glyph: T.Object3D, a: Actor, ready: (ghost: T.Object3D) => void) {
  placeMini(glyph, a, 0);
  a.frozen = true;
  useGhosts(c, [{ side: 'right' }], ([g]) => {
    ready(g.holder);
    g.skin = .6; g.lineWidth = .8;
    const pose: HumanPose = {};
    c.every(() => {
      const w = .5 - .5 * Math.cos(c.t * Math.PI * 2 / 3.2);
      mixPose(OPEN, FIST, w * .85, pose);
      g.setPose(pose);
      const res = retarget(pose, 'prima1', 'right');
      a.holder.position.copy(glyph.localToWorld(new T.Vector3(0, -.046, 0)));
      a.holder.scale.setScalar(MINI * glyph.scale.x);
      a.rig.control.setPose(res.targets);
      Object.assign(a.rig.control.values, a.rig.control.targets); a.rig.control.update(0);
      overlayGhost(g, a);
      g.holder.visible = glyph.scale.x > .05;
    });
  });
}

// 2 · 仿真迁移: wireframe twin and solid mini hand split apart and merge, over a small grid.
function buildSim(c: Ctx, glyph: T.Object3D, a: Actor, tw: Twin) {
  placeMini(glyph, a, 0);
  a.play([], 'idle_breath');
  const grid = gridFloor(.13, { minor: .005, major: .025 });
  grid.position.y = -.05; glyph.add(grid);
  c.exit(() => { grid.removeFromParent(); grid.geometry.dispose(); (grid.material as T.Material).dispose(); });
  // stronger twin lines for this small size (restored on exit: the twin is pooled)
  let lineMat: T.LineBasicMaterial | undefined;
  tw.holder.traverse(o => { if (!lineMat && o instanceof T.LineSegments) lineMat = o.material as T.LineBasicMaterial; });
  const old = lineMat?.color.getHex();
  lineMat?.color.setHex(0x5f5f5c);
  c.exit(() => { if (lineMat && old !== undefined) lineMat.color.setHex(old); });
  const v = new T.Vector3();
  c.every(() => {
    const split = .5 - .5 * Math.cos(c.t * Math.PI * 2 / 3.6);
    const dx = .036 * T.MathUtils.smootherstep(split, .1, .9);
    const s = MINI * glyph.scale.x;
    a.holder.position.copy(glyph.localToWorld(v.set(dx, -.046, 0)));
    a.holder.scale.setScalar(s);
    tw.holder.position.copy(glyph.localToWorld(v.set(-dx, -.046, 0)));
    tw.holder.quaternion.copy(a.holder.quaternion);
    tw.holder.scale.setScalar(s);
    tw.copy(a);
    tw.holder.visible = glyph.scale.x > .05;
  });
}

// 3 · 触觉: a stylised fingertip pressing on a small plate; orange contact glow while it touches.
const tipGeo = new T.CapsuleGeometry(.0085, .032, 6, 16);
const plateGeo = new T.BoxGeometry(.06, .004, .045);
const heatGeo = new T.CircleGeometry(.014, 40);
function buildTouch(c: Ctx, glyph: T.Object3D) {
  const finger = new T.Mesh(tipGeo, new T.MeshStandardMaterial({ color: 0x3a3c40, roughness: .55 }));
  finger.castShadow = true;
  const plate = new T.Mesh(plateGeo, new T.MeshStandardMaterial({ color: 0xe8e7e3, roughness: .7 }));
  plate.position.y = -.03; plate.castShadow = plate.receiveShadow = true;
  const heatMat = new T.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: 0, depthWrite: false });
  const heat = new T.Mesh(heatGeo, heatMat); heat.rotation.x = -Math.PI / 2; heat.position.y = -.0278; heat.renderOrder = 6;
  const dot = glowDot(.0032); dot.position.set(0, -.026, 0);
  const tilt = new T.Group(); tilt.rotation.z = .5; tilt.add(finger); // finger pad end at its local -y
  glyph.add(plate, heat, tilt, dot);
  c.exit(() => { (finger.material as T.Material).dispose(); (plate.material as T.Material).dispose(); heatMat.dispose(); });
  c.every(() => {
    const ph = (c.t % 2.2) / 2.2;
    const press = T.MathUtils.smoothstep(ph, .1, .35) * (1 - T.MathUtils.smoothstep(ph, .7, .92));
    // capsule half length .0245: its pad touches the plate (y -.028) when the tilted finger centre sits here
    const lift = .012 * (1 - press);
    tilt.position.set(.012, -.0255 + Math.cos(.5) * .0245 + lift, 0);
    finger.position.set(0, 0, 0);
    heatMat.opacity = .45 * press * (.85 + .15 * Math.sin(c.t * 9));
    heat.scale.setScalar(.6 + .5 * press);
    dot.scale.setScalar(Math.max(1e-4, press));
  });
}

// 4 · 数据采集: thin translucent slices stream along a short time axis into a data block.
const sliceGeo = new T.PlaneGeometry(.017, .024);
const sliceEdge = new T.EdgesGeometry(sliceGeo);
function buildData(c: Ctx, glyph: T.Object3D) {
  const mat = new T.MeshBasicMaterial({ color: 0xd8d6d1, transparent: true, opacity: .55, depthWrite: false, side: T.DoubleSide });
  const lmat = new T.LineBasicMaterial({ color: 0x3a3a38, transparent: true, opacity: .6, depthWrite: false });
  const bar = new T.MeshBasicMaterial({ color: 0x555450, transparent: true, depthWrite: false });
  const barGeo = new T.PlaneGeometry(.003, 1);
  const N = 9;
  const slices = Array.from({ length: N }, () => {
    const s = new T.Group();
    const face = new T.Mesh(sliceGeo, mat), edge = new T.LineSegments(sliceEdge, lmat);
    const b = new T.Mesh(barGeo, bar); b.position.set(-.004, 0, .0005);
    face.renderOrder = edge.renderOrder = b.renderOrder = 6;
    s.add(face, edge, b); s.rotation.y = .9; glyph.add(s);
    return { s, b };
  });
  const block = dataBlock(.03); block.position.set(.045, -.005, 0); block.rotation.y = .5; glyph.add(block);
  c.exit(() => { mat.dispose(); lmat.dispose(); bar.dispose(); barGeo.dispose(); });
  c.every(() => {
    slices.forEach(({ s, b }, i) => {
      const u = ((c.t * .32 + i / N) % 1);
      const x = -.05 + u * .085;
      const k = T.MathUtils.smoothstep(u, 0, .12) * (1 - T.MathUtils.smoothstep(u, .78, 1));
      s.position.set(x, -.005 + .002 * Math.sin(c.t * 2 + i), 0);
      s.scale.setScalar(Math.max(1e-4, k));
      b.scale.y = .006 + .014 * (.5 + .5 * Math.sin(i * 1.7 + Math.floor(c.t * .32 + i / N) * 2.3)); // a joint-angle bar per frame
    });
    block.scale.setScalar(.03 * (1 + .06 * Math.sin(c.t * 2.5)));
  });
}

// 5 · 长期稳定: a tiny two-jaw open/close mechanism and a counter that ticks once per cycle.
const jawGeo = new T.CapsuleGeometry(.0045, .03, 4, 12);
const hubGeo = new T.CylinderGeometry(.009, .009, .012, 24);
const counterGeo = new T.PlaneGeometry(.068, .017);
function buildCounter(c: Ctx, glyph: T.Object3D) {
  const graphite = new T.MeshStandardMaterial({ color: 0x3a3c40, roughness: .55 });
  const hub = new T.Mesh(hubGeo, graphite); hub.rotation.x = Math.PI / 2; hub.position.y = -.03;
  const jaws = [-1, 1].map(sgn => {
    const pivot = new T.Group(); pivot.position.y = -.03;
    const j = new T.Mesh(jawGeo, graphite); j.position.y = .019; j.castShadow = true;
    pivot.add(j); pivot.userData.sgn = sgn; return pivot;
  });
  const { tex, draw } = counterTexture();
  const cmat = new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  const counter = new T.Mesh(counterGeo, cmat); counter.position.set(0, .03, 0); counter.renderOrder = 6;
  glyph.add(hub, ...jaws, counter);
  c.exit(() => { graphite.dispose(); cmat.dispose(); tex.dispose(); });
  const PERIOD = .55;
  c.every(() => {
    const ph = (c.t % PERIOD) / PERIOD;
    const open = .5 + .5 * Math.cos(ph * Math.PI * 2);
    for (const j of jaws) j.rotation.z = j.userData.sgn * (.06 + .42 * open);
    draw(Math.floor(c.t / PERIOD) * 1);
  });
}
