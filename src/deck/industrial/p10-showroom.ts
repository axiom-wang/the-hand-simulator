// P10 一套设备，三种用途. Three beats around the same station:
//  0 生产验证: the camera pulls back, the station keeps sorting.
//  1 对外展示: a light floor grows round it, a ring of light strips comes on,
//    white low-poly visitors walk in and stand round it, two turntables rise
//    with Flex 2 and Prima 1.
//  2 示教和数据采集: the camera goes close to Flex 2; a translucent human hand
//    drives it (the built-in gesture recording, no camera tele-op) and every
//    recorded frame leaves as a thin orange data ribbon that drops into a
//    growing stack of translucent cubes.
import * as T from 'three';
import type { Ctx, Page } from '../pages';
import { type Actor, ORANGE } from '../engine';
import recording from '../../showcase/recordings/teleop-demo.json';
import { MAT, box, shadows, sstep, lerp, clamp01 } from './kit';
import { visitor } from './assets';
import { keepStation } from './station';
import { runSort } from './station-sort';
import { keepCabinet } from './p9-interface';
import { setPose } from './p8-station';
import { HumanHand } from './p10-hand';
import './station-ui.css';

type V3 = [number, number, number];
const FLEX_AT: V3 = [-1.25, 0, 1.1], PRIMA_AT: V3 = [1.15, 0, .95];
const PLINTH = .74;
const FLOOR_R = 2.7, RING_R = 2.25, RING_Y = 2.15;
/** Where visitors stop (x, z); each faces the station. */
// Behind and beside the station, clear of the lines of sight to the station and the turntables.
const SPOTS: [number, number][] = [[-1.65, -.85], [-.45, -1.6], [.7, -1.5], [-1.0, -1.9], [.15, -2.05]];

export const p10: Page = {
  id: 'i10', chapter: '', title: '一套设备，三种用途', beats: 2,
  notes: '第一拍：生产验证，工位照常分料。\n第二拍（按一次）：对外展示，工位四周长出展厅，访客围过来，旁边两个转台升起 Flex 2 和 Prima 1。\n第三拍（再按一次）：示教和数据采集，人手带着 Flex 2 动，每一帧动作变成一条数据带，落进旁边越摞越高的方块里，表示采到的数据在积累。\n讲到第三拍，如果带了样机，切到真机演示。注意：画面里是内置手势回放，不说"我们的产品可以用摄像头遥操作"；真机遥操作目前适配的是 Manus 手套。',
  html: () => `<div class="col">
      <p class="kicker"><i></i>10<span>/</span>用途</p>
      <h1 data-at="0">一套设备<br>三种用途</h1>
      <ol class="uses" data-at=".4"><li><b>01</b>生产验证</li><li><b>02</b>对外展示</li><li><b>03</b>示教和数据采集</li></ol>
      <div data-beat="2"><p class="desc small" data-at=".4">真机用遥操作手套，上位机实时显示触觉数值和热力图</p></div>
    </div>
    <p class="src"><span>访客剪影、数据带与方块为示意 · 手部动作为内置手势回放</span><em>示意</em></p>`,
  enter(c) { build(c); },
  beat(c, n) { (c as Ctx & { p10Beat?: (n: number) => void }).p10Beat?.(n); },
};

function plinth() {
  const g = new T.Group();
  const body = box(.34, PLINTH, .34, MAT.white, .01); body.position.y = PLINTH / 2;
  const top = new T.Mesh(new T.CylinderGeometry(.165, .165, .012, 64), MAT.light); top.position.y = PLINTH + .006;
  g.add(body, top);
  return shadows(g);
}

/** Simple white low-poly figure when visitors.glb is missing. */
function fallbackVisitor(h: number) {
  const g = new T.Group(), m = new T.MeshStandardMaterial({ color: 0xf4f3f0, roughness: .7, flatShading: true });
  const torso = new T.Mesh(new T.CylinderGeometry(.15, .12, h * .34, 7), m); torso.position.y = h * .62;
  const head = new T.Mesh(new T.IcosahedronGeometry(h * .065, 0), m); head.position.y = h * .87;
  const legs = [-1, 1].map(s => { const l = new T.Mesh(new T.CylinderGeometry(.055, .045, h * .46, 6), m); l.geometry.translate(0, -h * .23, 0); l.position.set(s * .07, h * .46, 0); return l; });
  const arms = [-1, 1].map(s => { const a = new T.Mesh(new T.CylinderGeometry(.04, .035, h * .33, 6), m); a.geometry.translate(0, -h * .165, 0); a.position.set(s * .18, h * .77, 0); return a; });
  g.add(torso, head, ...legs, ...arms);
  g.userData.step = (phase: number, amp: number) => {
    legs.forEach((l, i) => { l.rotation.x = Math.sin(phase + i * Math.PI) * .45 * amp; });
    arms.forEach((a, i) => { a.rotation.x = -Math.sin(phase + i * Math.PI) * .35 * amp; });
  };
  return shadows(g);
}

function build(c: Ctx) {
  const { synca: s, flex2: f, prima1: p } = c.a;
  const st = keepStation(c);
  st.group.position.set(0, 0, 0);
  st.rise(1); st.cable(1); st.lock(1); st.light(1);
  for (const k of ['pick', 'place'] as const) st.toteHome[k].decompose(st.totes[k].position, st.totes[k].quaternion, st.totes[k].scale);
  const cab = keepCabinet(c, st);
  cab.rise(1); cab.lay(1);
  c.cast({ synca: { pos: st.syncaPos.toArray() as V3, yaw: st.syncaYaw } }, 0);
  s.set({});
  const sorter = runSort(c, st, s, 0, .9);
  if (!sorter) { s.frozen = false; s.play([], { name: 'workspace_sweep', rate: .5 }); }
  const lis = [...c.layer.querySelectorAll<HTMLElement>('.uses li')];
  const mark = (n: number) => lis.forEach((li, i) => { li.classList.toggle('on', i === n); li.classList.toggle('done', i < n); });
  mark(0);

  c.look({ target: [0, .72, .05], az: .3, el: .3, dist: 4.4, shift: 300 }, 1.8);
  c.textStart = .4;

  // ── showroom (beat 1) ──
  const room = c.add(new T.Group()); room.name = 'showroom';
  const floor = new T.Mesh(new T.CircleGeometry(FLOOR_R, 96).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: 0xf7f6f3, roughness: .85, transparent: true, opacity: 0 }));
  floor.position.y = .0015; floor.receiveShadow = true;
  const edge = new T.Mesh(new T.RingGeometry(FLOOR_R - .012, FLOOR_R, 128).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xc9c7c1, transparent: true, opacity: 0 }));
  edge.position.y = .003;
  room.add(floor, edge);
  const strips: T.Mesh[] = [];
  const N = 32;
  for (let i = 0; i < N; i++) {
    const a = i / N * Math.PI * 2;
    const m = new T.Mesh(new T.BoxGeometry(.32, .025, .05), new T.MeshStandardMaterial({ color: 0xd6d4ce, emissive: 0xffffff, emissiveIntensity: 0, roughness: .4 }));
    m.position.set(Math.sin(a) * RING_R, RING_Y, Math.cos(a) * RING_R); m.rotation.y = a + Math.PI / 2;
    room.add(m); strips.push(m);
  }
  const ringFrame = new T.Mesh(new T.TorusGeometry(RING_R, .006, 6, 160).rotateX(Math.PI / 2), MAT.steel); ringFrame.position.y = RING_Y + .02; room.add(ringFrame);
  room.visible = false;
  const plinths = [FLEX_AT, PRIMA_AT].map(at => { const g = plinth(); g.position.set(at[0], 0, at[2]); g.visible = false; room.add(g); return g; });

  // Visitors walk in from outside the floor.
  const kinds = ['a', 'b', 'c', 'a', 'b'] as const;
  const people = SPOTS.map(([x, z], i) => {
    const v = visitor(kinds[i]);
    const obj = v?.group ?? fallbackVisitor([1.75, 1.62, 1.84][i % 3]);
    const mixer = v?.walk ? new T.AnimationMixer(v.group) : null;
    const action = mixer && v?.walk ? mixer.clipAction(v.walk) : null;
    action?.play();
    const end = new T.Vector3(x, 0, z), dir = end.clone().normalize();
    const start = end.clone().add(dir.clone().multiplyScalar(2.6)).add(new T.Vector3(dir.z, 0, -dir.x).multiplyScalar(.5 * (i % 2 ? 1 : -1)));
    obj.visible = false; room.add(obj);
    return { obj, mixer, action, start, end, delay: .3 + i * .45, dur: 3.2 + (i % 3) * .3 };
  });

  // Flex 2 and Prima 1 on their turntables.
  let showAt = Infinity, teachAt = Infinity;
  const rise = (a: Actor, at: V3) => {
    a.set({}); a.play([], 'idle_breath'); a.spin = 0;
    a.place({ pos: [at[0], .02, at[2]], scale: .01 }, 0);
    a.place({ pos: [at[0], PLINTH + .012, at[2]], scale: 1 }, 1.6);
  };

  // ── teach and collect (beat 2) ──
  const human = new HumanHand();
  human.group.visible = false; human.group.name = 'human'; c.add(human.group);
  const ribbons = c.add(new T.Group()); ribbons.name = 'ribbons';
  const cubes = c.add(new T.Group()); cubes.name = 'cubes';
  const cubeMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: .3, transparent: true, opacity: .42, depthWrite: false });
  const cubeEdge = new T.LineBasicMaterial({ color: ORANGE, transparent: true, opacity: .55 });
  const CUBE = .036, PER = 4, COLS = 2, ROWS = 9;
  const cubeGeo = new T.BoxGeometry(CUBE, CUBE, CUBE), cubeEdges = new T.EdgesGeometry(cubeGeo);
  const cubeList: T.Mesh[] = [];
  for (let i = 0; i < COLS * ROWS; i++) {
    const m = new T.Mesh(cubeGeo, cubeMat.clone()); m.renderOrder = 5;
    m.add(new T.LineSegments(cubeEdges, cubeEdge));
    const col = Math.floor(i / ROWS), row = i % ROWS;
    m.position.set(col * (CUBE + .008), CUBE / 2 + row * (CUBE + .006), 0);
    m.visible = false; cubes.add(m); cubeList.push(m);
  }
  let arrived = 0;
  const RIB_LEN = 24;
  const ribbonMat = new T.LineBasicMaterial({ color: ORANGE, transparent: true, opacity: .85 });
  const live: { line: T.Line; t0: number; wiggle: number }[] = [];
  let lastFrame = -1;
  // Hand frame of Flex 2 in its holder (wrist, along fingers, towards the palm, towards the thumb);
  // read once Flex 2 has been on stage for a moment (its mount turn is applied by the actor).
  let frame: ReturnType<typeof handFrame> | null = null;

  (c as Ctx & { p10Beat?: (n: number) => void }).p10Beat = (n: number) => {
    mark(n);
    if (n === 1) {
      showAt = c.t;
      room.visible = true;
      c.at(c.t + .9, () => { plinths.forEach(g => { g.visible = true; }); rise(f, FLEX_AT); rise(p, PRIMA_AT); f.disc.visible = p.disc.visible = true; });
      c.look({ target: [0, .78, .1], az: .42, el: .3, dist: 6.6, shift: 360 }, 2.4);
    }
    if (n === 2) {
      teachAt = c.t;
      f.play([], null); f.hold('idle_breath', 0);
      c.at(c.t + .1, () => { f.frozen = true; });
      c.look({ target: [FLEX_AT[0] + .05, PLINTH + .22, FLEX_AT[2]], az: .8, el: .16, dist: 1.5, shift: 400 }, 2);
    }
  };

  const cam = new T.Vector3(), right = new T.Vector3(), up = new T.Vector3(0, 1, 0);
  const hw = new T.Matrix4(), hp = new T.Vector3(), hq = new T.Quaternion(), hs = new T.Vector3();
  c.every(dt => {
    const t = c.t;
    // Showroom growth.
    if (showAt < Infinity) {
      const u = t - showAt;
      const g = sstep(u, 0, 1.6);
      floor.scale.setScalar(Math.max(.01, g)); (floor.material as T.MeshStandardMaterial).opacity = g;
      (edge.material as T.MeshBasicMaterial).opacity = .9 * g; edge.scale.setScalar(Math.max(.01, g));
      strips.forEach((m, i) => {
        const k = sstep(u, 1 + i * .035, 1.4 + i * .035);
        (m.material as T.MeshStandardMaterial).emissiveIntensity = .9 * k;
        m.visible = u > .6;
      });
      ringFrame.visible = u > .6;
      plinths.forEach(pl => { pl.scale.y = Math.max(.001, sstep(u, .9, 2.5)); });
      for (const v of people) {
        const k = clamp01((u - v.delay) / v.dur);
        v.obj.visible = u > v.delay;
        const e = sstep(k, 0, 1);
        v.obj.position.lerpVectors(v.start, v.end, e);
        v.obj.rotation.y = Math.atan2(v.end.x - v.start.x, v.end.z - v.start.z);
        const walking = k > 0 && k < 1;
        // The walk slows to a stop with the steps (the clip is an in-place cycle).
        if (v.mixer) v.mixer.update(dt * (1 - sstep(k, .85, 1)));
        else v.obj.userData.step?.((u - v.delay) * 7, walking ? 1 : 0);
      }
      if (teachAt === Infinity) { f.spin += dt * .25; p.spin += dt * .25; }
      else p.spin += dt * .25;
    }
    // Teach and collect.
    if (teachAt < Infinity) {
      const u = t - teachAt;
      // Bring the turntable back to the front and hold.
      const goal = Math.round(f.spin / (Math.PI * 2)) * Math.PI * 2;
      f.spin = T.MathUtils.damp(f.spin, goal, 3, dt);
      const ms = (u * 1000 * .9) % recording.durationMs;
      const ph = ms / recording.intervalMs, i = Math.floor(ph), a = recording.frames[i], b = recording.frames[(i + 1) % recording.frames.length];
      const ang: Record<string, number> = {};
      recording.channels.forEach((n, k) => { ang[n] = a[k] + (b[k] - a[k]) * (ph - i); });
      const on = sstep(u, .6, 1.4);
      if (!frame) { if (u < .3) return; frame = handFrame(f); }
      if (u > .6) setPose(f, Object.fromEntries(Object.entries(ang).map(([k, v]) => [k, v * on])));
      human.set(ang);
      // The human hand floats beside Flex 2, on the camera's left, same orientation.
      f.holder.updateMatrixWorld(true);
      hw.multiplyMatrices(f.holder.matrixWorld, frame.m);
      hw.decompose(hp, hq, hs);
      c.stage.camera.getWorldDirection(cam); right.crossVectors(cam, up).normalize();
      human.group.position.copy(hp).addScaledVector(right, -.3).add(new T.Vector3(0, .02, 0));
      human.group.quaternion.copy(hq); human.group.scale.set(frame.mirror ? -1 : 1, 1, 1);
      human.group.visible = u > .4;
      human.mat.opacity = .38 * sstep(u, .4, 1.2);
      // Cubes stand on the other side of Flex 2.
      cubes.position.copy(f.holder.position).addScaledVector(right, .3).setY(PLINTH - .02);
      cubes.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), right);
      // One ribbon per recorded frame, from the human wrist into the stack.
      const frameNo = Math.floor(ms / recording.intervalMs) + Math.floor(u * 1000 * .9 / recording.durationMs) * recording.frames.length;
      if (u > 1.4 && frameNo !== lastFrame) {
        lastFrame = frameNo;
        const geo = new T.BufferGeometry().setFromPoints(Array.from({ length: RIB_LEN }, () => new T.Vector3()));
        const line = new T.Line(geo, ribbonMat); line.frustumCulled = false; line.renderOrder = 6;
        ribbons.add(line); live.push({ line, t0: t, wiggle: Math.random() * 6 });
      }
      const top = topOfStack();
      const wrist = human.group.position.clone();
      for (const r of [...live]) {
        const k = (t - r.t0) / 1.3;
        if (k >= 1) { r.line.removeFromParent(); r.line.geometry.dispose(); live.splice(live.indexOf(r), 1); arrived++; continue; }
        const mid = wrist.clone().lerp(top, .5).add(new T.Vector3(0, .22 + .03 * Math.sin(r.wiggle), 0));
        const curve = new T.QuadraticBezierCurve3(wrist, mid, top);
        const pos = r.line.geometry.attributes.position as T.BufferAttribute;
        for (let j = 0; j < RIB_LEN; j++) {
          const w = clamp01(k * 1.25 - .25 + j / RIB_LEN * .25);
          const q = curve.getPoint(w);
          q.x += .006 * Math.sin(r.wiggle + w * 9); q.z += .006 * Math.cos(r.wiggle + w * 7);
          pos.setXYZ(j, q.x, q.y, q.z);
        }
        pos.needsUpdate = true;
      }
      cubeList.forEach((m, i2) => {
        const fill = clamp01(arrived / PER - i2);
        m.visible = fill > 0;
        (m.material as T.MeshStandardMaterial).opacity = .15 + .3 * fill;
        m.scale.setScalar(lerp(.6, 1, sstep(fill, 0, .5)));
      });
    }
  });
  function topOfStack() {
    const i = Math.min(Math.floor(arrived / PER), COLS * ROWS - 1);
    const m = cubeList[i];
    cubes.updateMatrixWorld(true);
    return m.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, CUBE * .2, 0));
  }
  c.exit(() => { f.frozen = false; for (const a of [f, p]) a.disc.visible = false; });
}

/** Flex 2 hand frame in its holder: wrist origin, +y along the fingers, +z to the palm side, +x to the thumb. */
function handFrame(f: Actor) {
  const rig = f.rig, root = rig.root, cfg = rig.control.config;
  const save = { ...rig.control.targets };
  const P = (n: string) => f.holder.worldToLocal(root.getObjectByName(n)!.getWorldPosition(new T.Vector3()));
  const zero = Object.fromEntries(Object.keys(save).map(k => [k, 0]));
  setPose(f, zero); f.holder.updateMatrixWorld(true);
  const wrist = P('WR2_Link'), mf = P('MF1_tip'), ff = P('FF1_tip'), lf = P('LF1_tip');
  setPose(f, { ...zero, ...cfg.presets.curl }); f.holder.updateMatrixWorld(true);
  const mfc = P('MF1_tip');
  setPose(f, save);
  const y = mf.clone().sub(wrist).normalize();
  const z = mfc.clone().sub(mf); z.addScaledVector(y, -z.dot(y)).normalize();
  const x = new T.Vector3().crossVectors(y, z);
  const mirror = x.dot(ff.clone().sub(lf)) < 0;
  const m = new T.Matrix4().makeBasis(x, y, z).setPosition(wrist);
  return { m, mirror };
}
