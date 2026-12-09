// P9 标准接口，接进您自己的控制器. A control cabinet rises beside the station
// (generic, blank nameplate), two cables lay out along the floor to the Synca
// base (EtherCAT, CAN FD). The cabinet sends pulse trains: each runs along the
// EtherCAT cable and up the arm, and the hand changes gesture when it arrives.
// The same pulses also run to a wireframe twin built from the same model file,
// which moves with it ("same model", never "identical to the real thing").
// Three translucent plates above the cabinet stand for the software stack.
import * as T from 'three';
import type { Ctx, Page } from '../pages';
import { type Actor, ORANGE } from '../engine';
import { sample } from '../../xynova/studio-rig';
import { MAT, box, shadows, sstep } from './kit';
import { asset } from './assets';
import { keep } from './persist';
import { keepStation, type Station } from './station';
import { showLayout } from './station-sort';
import { setPose, stationPose } from './p8-station';
import './station-ui.css';

export const CABINET_KEY = 'cabinet';
/** Cabinet position (station group coordinates). */
const CAB = new T.Vector3(-.98, 0, -.12);
/** Twin position: right of the station, same deck height. */
const TWIN_X = 1.06;

export const p9: Page = {
  id: 'i9', chapter: '9', title: '标准接口，接进您自己的控制器',
  notes: '控制柜发一串脉冲，沿 EtherCAT 跑到手上，手就换一个手势：控制器发什么，手就做什么。同一串脉冲也送到旁边的线框分身，它用的是同一套模型，所以一起动。\n上方三层：SDK、ROS 1/2、URDF · MuJoCo · Isaac Lab。\n最后一句："您刚才看到的这只手，就是您拿到 SDK 后在仿真里跑的那只手。"\n注意：线框分身只表示用同一套模型，不说"仿真和真机完全一致"；"主流运动控制器可以按标准伺服接入"待确认，确认前不说。铭牌为客户定制时可写客户的叫法（如云尖的"控制大脑"）。',
  html: () => `<div class="col">
      <p class="kicker"><i></i>09<span>/</span>接口</p>
      <h1 data-at="0">标准接口<br>接进您自己的控制器</h1>
    </div>
    <p class="src"><span>Flex 2 的 EtherCAT 走 CiA 402 标准协议</span><em>示意</em></p>`,
  enter(c) { build(c); },
};

export interface Cabinet {
  group: T.Group; body: T.Object3D;
  cables: { ethercat: T.CatmullRomCurve3; canfd: T.CatmullRomCurve3 };
  /** Cabinet growth 0 … 1, cable lay-out 0 … 1. */
  rise(k: number): void; lay(k: number): void;
  /** Top of the cabinet (group coordinates). */
  top: T.Vector3;
}

function cabinetBody(): T.Object3D {
  const a = asset('cabinet', 'cabinet');
  if (a) return a;
  const g = new T.Group(); g.name = 'cabinet';
  const base = box(.48, .05, .33, MAT.graphite, .004); base.position.y = .025; g.add(base);
  const body = box(.5, .85, .35, MAT.white, .008); body.position.y = .475; g.add(body);
  const seam = box(.004, .78, .004, MAT.light); seam.position.set(.0, .49, .176); g.add(seam);
  const plate = box(.236, .076, .004, MAT.paper, .002); plate.position.set(-.12, .74, .177); plate.name = 'cabinet_plate'; g.add(plate);
  const handle = box(.016, .12, .02, MAT.steel, .004); handle.position.set(.03, .5, .185); g.add(handle);
  for (let i = 0; i < 3; i++) { const v = box(.16, .008, .004, MAT.light); v.position.set(-.12, .16 + i * .025, .177); g.add(v); }
  for (const [n, y] of [['port_ethercat', .185], ['port_canfd', .125]] as const) {
    const p = new T.Mesh(new T.CylinderGeometry(.014, .014, .02, 20).rotateZ(Math.PI / 2), MAT.steel); p.position.set(.26, y, 0); g.add(p);
    const o = new T.Object3D(); o.name = n; o.position.set(.284, y, 0); g.add(o);
  }
  return shadows(g);
}

function cableRoute(st: Station, port: T.Vector3, xr: number, endDz: number) {
  const zb = st.footprint.min.y - .03, d = st.deckY, s = st.socket;
  return new T.CatmullRomCurve3([
    port.clone(), port.clone().add(new T.Vector3(.05, 0, 0)), new T.Vector3(port.x + .1, .05, port.z),
    new T.Vector3(port.x + .16, .008, port.z - .04), new T.Vector3(-.56, .008, zb - .08), new T.Vector3(xr - .06, .008, zb - .03),
    new T.Vector3(xr, .03, zb), new T.Vector3(xr, .14, zb), new T.Vector3(xr, d - .06, zb), new T.Vector3(xr, d + .028, zb + .03),
    new T.Vector3(xr, d + .01, zb + .09), new T.Vector3(xr, d + .01, s.z + endDz - .04), new T.Vector3(-.05, s.y, s.z + endDz), new T.Vector3(-.035, s.y, s.z + endDz),
  ], false, 'catmullrom', .25);
}

/** The persistent control cabinet with its two cables (P9 → P10). */
export function keepCabinet(c: Ctx, st: Station): Cabinet {
  const g = keep(c, CABINET_KEY, () => {
    const group = new T.Group(); group.name = 'cabinet_set';
    const body = cabinetBody(); body.position.copy(CAB); group.add(body);
    body.updateMatrixWorld(true);
    const portOf = (n: string, y: number) => { const p = body.getObjectByName(n); return p ? p.getWorldPosition(new T.Vector3()) : CAB.clone().add(new T.Vector3(.284, y, 0)); };
    const cables = { ethercat: cableRoute(st, portOf('port_ethercat', .185), -.062, -.011), canfd: cableRoute(st, portOf('port_canfd', .125), -.088, .011) };
    const tubes = Object.values(cables).map(curve => {
      const geo = new T.TubeGeometry(curve, 220, .0065, 8, false);
      const m = new T.Mesh(geo, MAT.graphite); m.castShadow = true; group.add(m); return m;
    });
    const rise = (k: number) => { body.scale.y = Math.max(.001, k); body.visible = k > 0; };
    const lay = (k: number) => { for (const m of tubes) { m.geometry.setDrawRange(0, Math.floor(220 * T.MathUtils.clamp(k, 0, 1)) * 8 * 6); m.visible = k > 0; } };
    const top = CAB.clone().setY(.9);
    group.userData.cabinet = { group, body, cables, rise, lay, top } satisfies Cabinet;
    return group;
  });
  return g.userData.cabinet as Cabinet;
}

// ── wireframe twin: the same Synca model file drawn as edges ──
let twinCache: { root: T.Object3D; pairs: [T.Object3D, T.Object3D][] } | null = null;
function makeTwin(s: Actor) {
  if (twinCache) return twinCache;
  const src = s.rig.root;
  const clone = src.clone(true);
  // Pair every non-mesh node (links, joint origins) so the twin can copy the pose.
  const a: T.Object3D[] = [], b: T.Object3D[] = [];
  src.traverse(o => a.push(o)); clone.traverse(o => b.push(o));
  const pairs: [T.Object3D, T.Object3D][] = [];
  a.forEach((o, i) => { if (!(o instanceof T.Mesh) && !(o instanceof T.Line)) pairs.push([o, b[i]]); });
  const drop: T.Object3D[] = [];
  const mat = new T.LineBasicMaterial({ color: 0x8a8984, transparent: true, opacity: .75 });
  const meshes: T.Mesh[] = [];
  clone.traverse(o => {
    if (/^wp_|^part_/.test(o.name)) { drop.push(o); return; }
    if (o instanceof T.Line || o instanceof T.Points) { drop.push(o); return; }
    if (o instanceof T.Mesh) {
      const orig = a[b.indexOf(o)] as T.Mesh;
      if (!orig.visible || /^(marker_|abstract_|illustrative_)/.test(o.name) || (orig.material as T.Material).transparent && (orig.material as T.Material).opacity < .5) drop.push(o);
      else meshes.push(o);
    }
  });
  drop.forEach(o => o.removeFromParent());
  for (const m of meshes) {
    const lines = new T.LineSegments(new T.EdgesGeometry(m.geometry, 30), mat);
    lines.position.copy(m.position); lines.quaternion.copy(m.quaternion); lines.scale.copy(m.scale);
    m.parent?.add(lines); m.removeFromParent();
  }
  twinCache = { root: clone, pairs: pairs.filter(([, d]) => !!d) };
  return twinCache;
}

function glowDot(r: number) {
  const g = new T.Group();
  const core = new T.Mesh(new T.SphereGeometry(r, 16, 10), new T.MeshBasicMaterial({ color: ORANGE, transparent: true, depthWrite: false }));
  const halo = new T.Mesh(new T.SphereGeometry(r * 2.6, 16, 10), new T.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: .25, depthWrite: false }));
  core.renderOrder = halo.renderOrder = 6;
  g.add(halo, core); return g;
}
/** Points along a polyline by arc length. */
class Poly {
  private pts: T.Vector3[] = []; private cum: number[] = [];
  set(pts: T.Vector3[]) { this.pts = pts; this.cum = [0]; for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + pts[i].distanceTo(pts[i - 1])); }
  at(u: number, out: T.Vector3) {
    const L = this.cum.at(-1)! * T.MathUtils.clamp(u, 0, 1);
    let i = this.cum.findIndex(x => x >= L); if (i <= 0) i = 1;
    const a = this.cum[i - 1], b = this.cum[i];
    return out.lerpVectors(this.pts[i - 1], this.pts[i], (L - a) / (b - a || 1));
  }
}
const ARM_NODES = ['R_base_Link', 'R_joint1_Link', 'R_joint2_Link', 'R_joint3_Link', 'R_joint4_Link', 'R_joint5_Link', 'R_base_link', 'R_WR2_Link'];

/** Flex 2 gestures (from its `gestures` clip) for the Synca hand, plus open. */
function gestures(c: Ctx) {
  const clip = c.a.flex2.rig.data.clips.gestures;
  const out = [.5, 3.4, 2.0, 4.8].map(t => sample(clip, t));
  out.push(Object.fromEntries(Object.keys(out[0]).map(k => [k, 0])));
  return out.map(p => Object.fromEntries(Object.entries(p).filter(([k]) => !/^WR/.test(k)).map(([k, v]) => ['R_' + k, v])));
}

function build(c: Ctx) {
  const { synca: s } = c.a;
  const st = keepStation(c);
  st.group.position.set(0, 0, 0);
  st.rise(1); st.cable(1); st.lock(1); st.light(1);
  for (const k of ['pick', 'place'] as const) st.toteHome[k].decompose(st.totes[k].position, st.totes[k].quaternion, st.totes[k].scale);
  showLayout(st, s.rig);
  const cab = keepCabinet(c, st);
  cab.rise(0); cab.lay(0);
  c.cast({ synca: { pos: st.syncaPos.toArray() as [number, number, number], yaw: st.syncaYaw } }, 0);
  s.set({}); s.frozen = true;
  const inner = s.rig as unknown as { props: Map<string, T.Object3D> };
  for (const p of inner.props.values()) p.visible = false;
  c.exit(() => { for (const p of inner.props.values()) p.visible = true; });
  // Arm holds the station's working pose; only the hand changes.
  const from = { ...s.rig.control.targets }, armPose = stationPose(st, s);
  let hand: Record<string, number> = {}, handFrom: Record<string, number> = {}, handT = 1;
  for (const [k, v] of Object.entries(armPose)) if (!/joint\d|WR/.test(k)) hand[k] = v;
  handFrom = { ...hand };
  const G = gestures(c);

  // ── software stack plates above the cabinet ──
  const stack = keep(c, 'stack', () => {
    const g = new T.Group(); g.name = 'stack';
    ['SDK', 'ROS 1/2', 'URDF · MuJoCo · Isaac Lab'].forEach((name, i) => {
      const m = new T.Mesh(new T.BoxGeometry(.5, .014, .36), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .3, transparent: true, opacity: .55, depthWrite: false }));
      m.position.set(CAB.x, 1.02 + i * .13, CAB.z); m.name = name; m.renderOrder = 4;
      const edge = new T.LineSegments(new T.EdgesGeometry(m.geometry), new T.LineBasicMaterial({ color: 0x8f8e89, transparent: true, opacity: .8 }));
      m.add(edge);
      const anchor = new T.Object3D(); anchor.position.set(.25, 0, .18); anchor.name = 'anchor'; m.add(anchor);
      g.add(m);
    });
    return g;
  });
  const plates = stack.children as T.Mesh[];
  const plateLabels = plates.map(p => c.label(p.getObjectByName('anchor')!, p.name, 'swstack fade'));

  // ── twin ──
  const tw = makeTwin(s);
  const twin = keep(c, 'twin', () => {
    const g = new T.Group(); g.name = 'twin';
    const holder = new T.Group(); holder.position.set(TWIN_X, st.deckY + .004, 0); holder.rotation.y = st.syncaYaw;
    holder.add(tw.root); g.add(holder);
    const pad = new T.LineLoop(new T.BufferGeometry().setFromPoints([[-.16, -.16], [.16, -.16], [.16, .16], [-.16, .16]].map(([x, z]) => new T.Vector3(TWIN_X + x, st.deckY, z))),
      new T.LineBasicMaterial({ color: 0xa9a8a3, transparent: true, opacity: .8 }));
    g.add(pad);
    return g;
  });
  const twinMats: T.Material[] = [];
  twin.traverse(o => { const m = (o as T.Mesh).material as T.Material | undefined; if (m && !twinMats.includes(m)) twinMats.push(m); });
  const twinBase = twinMats.map(m => m.opacity);
  const twinTag = new T.Object3D(); twinTag.position.set(TWIN_X, st.deckY - .06, .2); c.add(twinTag);
  const twinLabel = c.label(twinTag, '仿真分身 · 同一套模型', 'twin fade');

  // ── cable tags ──
  const tagAt = (curve: T.CatmullRomCurve3, u: number, dy: number) => { const o = new T.Object3D(); o.position.copy(curve.getPointAt(u)).add(new T.Vector3(0, dy, 0)); return c.add(o); };
  const tags = [c.label(tagAt(cab.cables.ethercat, .3, .06), 'EtherCAT', 'tag fade'), c.label(tagAt(cab.cables.canfd, .6, .06), 'CAN FD', 'tag quiet fade')];

  // ── pulses ──
  const real = new Poly(), virt = new Poly();
  const cablePts = cab.cables.ethercat.getSpacedPoints(90);
  const arc = new T.QuadraticBezierCurve3(new T.Vector3(CAB.x + .2, 1.02 + 2 * .13, CAB.z), new T.Vector3(.1, 1.95, -.45), new T.Vector3(TWIN_X, st.deckY + .06, 0));
  const arcLine = new T.Line(new T.BufferGeometry().setFromPoints(arc.getPoints(80)), new T.LineDashedMaterial({ color: 0xa9a8a3, dashSize: .03, gapSize: .02, transparent: true, opacity: 0 }));
  arcLine.computeLineDistances(); c.add(arcLine);
  const arcPts = arc.getSpacedPoints(60);
  const armPts = (root: T.Object3D) => ARM_NODES.map(n => root.getObjectByName(n)!.getWorldPosition(new T.Vector3()));
  const TRAIN = 4, GAP = .09, TRAVEL = 1.6, PERIOD = 3.4, FIRST = 3.6;
  const dots = Array.from({ length: TRAIN * 2 }, (_, i) => c.add(glowDot(i < TRAIN ? .009 : .007)));

  // ── camera ──
  c.look({ target: [.02, .78, .05], az: .2, el: .26, dist: 4.3, shift: 270 }, 1.8);
  c.textStart = .6;

  let gi = -1;
  c.every(dt => {
    const t = c.t;
    cab.rise(sstep(t, .3, 1.5));
    cab.lay(sstep(t, 1.3, 2.7));
    plates.forEach((p, i) => {
      const k = sstep(t, 2.2 + i * .3, 2.9 + i * .3);
      p.visible = k > 0; p.position.y = 1.02 + i * .13 - .12 * (1 - k);
      (p.material as T.MeshStandardMaterial).opacity = .55 * k;
      plateLabels[i].classList.toggle('in-on', k > .6);
    });
    tags.forEach((el, i) => el.classList.toggle('in-on', t > 2.4 + i * .3));
    const tk = sstep(t, 2.8, 3.8);
    twinMats.forEach((m, i) => { m.opacity = twinBase[i] * tk; });
    twin.visible = tk > 0;
    twinLabel.classList.toggle('in-on', tk > .8);
    (arcLine.material as T.LineDashedMaterial).opacity = .7 * sstep(t, 3.2, 3.8);
    // Arm: settle into the working pose, then hold it; the hand blends between gestures.
    const w = sstep(t, 0, .9);
    if (handT < 1) handT = Math.min(1, handT + dt / .45);
    const pose: Record<string, number> = {};
    for (const k of Object.keys(armPose)) {
      const target = k in hand ? T.MathUtils.lerp(handFrom[k] ?? hand[k], hand[k], sstep(handT, 0, 1)) : armPose[k];
      pose[k] = T.MathUtils.lerp(from[k] ?? target, target, w);
    }
    setPose(s, pose);
    s.holder.updateMatrixWorld(true);
    // Twin copies the real joints.
    for (const [a, b] of tw.pairs) { b.position.copy(a.position); b.quaternion.copy(a.quaternion); }
    twin.updateMatrixWorld(true);
    // Pulse trains.
    real.set([...cablePts, ...armPts(s.rig.root)]);
    virt.set([...arcPts, ...armPts(tw.root)]);
    const n = Math.floor((t - FIRST) / PERIOD), tt = t - FIRST - n * PERIOD;
    dots.forEach((d, i) => {
      const j = i % TRAIN, u = (tt - j * GAP) / TRAVEL;
      d.visible = t >= FIRST && u >= 0 && u <= 1;
      if (d.visible) (i < TRAIN ? real : virt).at(u, d.position);
    });
    // The train's first pulse reaches the hand → next gesture.
    if (t >= FIRST && tt >= TRAVEL && n !== gi) {
      gi = n;
      handFrom = Object.fromEntries(Object.keys(hand).map(k => [k, pose[k]]));
      hand = { ...hand, ...G[n % G.length] }; handT = 0;
    }
  });
}
