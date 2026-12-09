// The Synca work station: a stepped bench (low deck for the Synca base, upper
// shelf for the two totes), the totes with their parts, a cable socket next to
// the base and a status light. Built once and kept across P8 → P10 and P12 (see
// persist.ts). Synca itself is an Actor: pages place it with
//   c.cast({ synca: { pos: st.syncaPos.toArray(), yaw: st.syncaYaw } })
// with `group` at the stage origin (or wherever the page puts it).
//
// Geometry follows synca-industrial.json `bins` (tote poses in Synca's base
// frame, tote size): the bench is built around them, so the bin_sort clips land
// exactly in the totes. workbench.glb / bins.glb replace the stand-ins when they
// load (aligned on `mount_synca`); otherwise everything here is procedural.
import * as T from 'three';
import type { Ctx } from '../pages';
import { MAT, box, shadows } from './kit';
import { bins, asset, type Bins } from './assets';
import { keep } from './persist';

export const STATION_KEY = 'station';
/** Synca's base frame sits this far above its holder (Actor mount offset). */
const MOUNT_Y = .004;
/** Default deck height (floor → Synca base) when workbench.glb is not there. */
const DECK = .36;

export type ToteKey = 'pick' | 'place';
export interface Station {
  group: T.Group;
  /** Synca holder position / yaw in `group` coordinates. */
  syncaPos: T.Vector3; syncaYaw: number;
  /** Pick (left) and place (right) totes, children of `group`. */
  totes: { pick: T.Object3D; place: T.Object3D };
  /** Status light on top of the station: false = grey, true = white. */
  setLight(on: boolean): void;
  /** 0 = grey … 1 = white. */
  light(k: number): void;
  /** Deck height (Synca base) and tote shelf height, group coordinates. */
  deckY: number; shelfY: number;
  /** Outer tote size, metres (w, h, d); wall and floor thickness. */
  tote: { size: [number, number, number]; wall: number; floor: number };
  /** Tote home poses in group coordinates. */
  toteHome: Record<ToteKey, T.Matrix4>;
  /** Group → Synca base frame (the frame `bins` and clip props are given in). */
  baseFrame: T.Matrix4;
  /** The bench (stand-in or workbench.glb), scaled in y by rise(). */
  bench: T.Object3D;
  /** Bench growth 0 (flat on the floor) … 1 (standing). */
  rise(k: number): void;
  /** Cable socket next to the Synca base (group coordinates) and the base-cable growth 0 … 1. */
  socket: T.Vector3; cable(k: number): void;
  /** Lock collar round the Synca base: 0 = raised and open, 1 = down and locked. */
  lock(k: number): void;
  /** Riser (support) at the centre of each tote; driven by station-sort.ts. */
  risers: Record<ToteKey, T.Mesh>;
  /** Parts shown in the totes, by workpiece name; created on demand. */
  part(name: string): T.Object3D;
  /** Footprint (x/z bounds, group coordinates) for pages that place things around it. */
  footprint: T.Box2;
}

/** Tote poses when synca-industrial.json has no `bins` yet: binsort.py's bearings, radius 0.5 m, floor 0.44 m. */
function defaultBins(): Bins {
  const pose = (b: number) => ({
    position: [.5 * Math.cos(b), .44, -.5 * Math.sin(b)] as [number, number, number],
    rotation: [0, Math.sin(b / 2), 0, Math.cos(b / 2)] as [number, number, number, number],
  });
  return {
    frame: 'default', note: 'stand-in until synca-industrial.json arrives',
    tote: { outerSizeMm: [220, 90, 220], wallMm: 3, floorMm: 3, note: '' },
    pick: pose(Math.atan2(.3133, -.4385)), place: pose(Math.atan2(-.2723, -.4651)),
  };
}

/** An open tote, origin at the outer bottom centre. */
function makeTote(w: number, h: number, d: number, wall: number, floor: number) {
  const named = asset('bins', 'bin_tote');
  if (named) return named;
  const g = new T.Group(), mat = MAT.light;
  const f = box(w, floor, d, mat); f.position.y = floor / 2; g.add(f);
  for (const [x, z, ww, dd] of [[0, d / 2 - wall / 2, w, wall], [0, -d / 2 + wall / 2, w, wall], [w / 2 - wall / 2, 0, wall, d - 2 * wall], [-w / 2 + wall / 2, 0, wall, d - 2 * wall]] as const) {
    const s = box(ww, h, dd, mat); s.position.set(x, h / 2, z); g.add(s);
  }
  // A rolled rim makes the thin walls read at a distance.
  const rimMat = MAT.white;
  for (const [x, z, ww, dd] of [[0, d / 2 - .004, w + .004, .008], [0, -d / 2 + .004, w + .004, .008], [w / 2 - .004, 0, .008, d], [-w / 2 + .004, 0, .008, d]] as const) {
    const r = box(ww, .006, dd, rimMat, .002); r.position.set(x, h - .003, z); g.add(r);
  }
  return shadows(g);
}

export function buildStation(): Station {
  const group = new T.Group();
  group.name = 'station';
  const B = bins ?? defaultBins();
  const [tw, th, td] = B.tote.outerSizeMm.map(v => v / 1000) as [number, number, number];
  const wall = B.tote.wallMm / 1000, floorT = B.tote.floorMm / 1000;
  const syncaYaw = Math.PI / 2;

  // ── bench: workbench.glb aligned on mount_synca, else a stepped steel-and-white stand-in ──
  const wb = asset('workbench', 'workbench');
  const mountNode = wb?.getObjectByName('mount_synca');
  let deckY = DECK;
  if (wb && mountNode) { wb.updateMatrixWorld(true); deckY = mountNode.getWorldPosition(new T.Vector3()).y; }
  const syncaPos = new T.Vector3(0, deckY, 0);
  const baseFrame = new T.Matrix4().compose(syncaPos, new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), syncaYaw), new T.Vector3(1, 1, 1))
    .multiply(new T.Matrix4().makeTranslation(0, MOUNT_Y, 0));
  const homeOf = (p: Bins['pick']) => baseFrame.clone().multiply(new T.Matrix4().compose(new T.Vector3(...p.position), new T.Quaternion(...p.rotation), new T.Vector3(1, 1, 1)));
  const toteHome = { pick: homeOf(B.pick), place: homeOf(B.place) };
  const shelfY = new T.Vector3().setFromMatrixPosition(toteHome.pick).y;

  // Tote footprints → shelf extent.
  const fp = new T.Box2();
  for (const m of Object.values(toteHome)) for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const v = new T.Vector3(x * tw / 2, 0, z * td / 2).applyMatrix4(m);
    fp.expandByPoint(new T.Vector2(v.x, v.z));
  }
  const shelf = fp.clone(); shelf.min.subScalar(.05); shelf.max.addScalar(.05);
  const bench = new T.Group(); bench.name = 'bench';
  if (wb && mountNode) {
    // Put mount_synca on the Synca holder (position and yaw).
    const mw = mountNode.matrixWorld.clone();
    const target = new T.Matrix4().compose(syncaPos, new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), syncaYaw), new T.Vector3(1, 1, 1));
    target.multiply(mw.invert()).decompose(wb.position, wb.quaternion, wb.scale);
    bench.add(wb);
  } else {
    const top = .03, tube = .036, steel = MAT.steel;
    const sw = shelf.max.x - shelf.min.x, sd = shelf.max.y - shelf.min.y, sx = (shelf.max.x + shelf.min.x) / 2, sz = (shelf.max.y + shelf.min.y) / 2;
    const s = box(sw, top, sd, MAT.white, .006); s.position.set(sx, shelfY - top / 2, sz); bench.add(s);
    const apron = box(sw - .04, .05, sd - .04, steel); apron.position.set(sx, shelfY - top - .025, sz); bench.add(apron);
    // Low deck behind the shelf, for the Synca base.
    const dz0 = -.36, dz1 = shelf.min.y, dw = .4;
    const deck = box(dw, top, dz1 - dz0, MAT.white, .006); deck.position.set(0, deckY - top / 2, (dz0 + dz1) / 2); bench.add(deck);
    const dApron = box(dw - .04, .05, dz1 - dz0 - .04, steel); dApron.position.set(0, deckY - top - .025, (dz0 + dz1) / 2); bench.add(dApron);
    const leg = (x: number, z: number, h: number) => { const l = box(tube, h, tube, steel); l.position.set(x, h / 2, z); bench.add(l); };
    const ins = tube / 2 + .01;
    for (const x of [shelf.min.x + ins, shelf.max.x - ins]) for (const z of [shelf.min.y + ins, shelf.max.y - ins]) leg(x, z, shelfY - top);
    for (const x of [-dw / 2 + ins, dw / 2 - ins]) { leg(x, dz0 + ins, deckY - top); leg(x, dz1 - ins, deckY - top); }
    // Lower shelf board (搁板) and floor rails.
    const low = box(sw - .06, .02, sd - .06, MAT.light, .004); low.position.set(sx, .14, sz); bench.add(low);
    for (const z of [shelf.min.y + ins, shelf.max.y - ins]) { const r = box(sw - .06, .03, .03, steel); r.position.set(sx, .05, z); bench.add(r); }
    // Mount plate on the deck (mount_synca).
    const plate = new T.Mesh(new T.CylinderGeometry(.1, .1, .008, 64), MAT.light); plate.position.set(0, deckY + .004 - .008, 0); bench.add(plate);
    shadows(bench);
  }
  group.add(bench);

  // ── totes ──
  const mk = (k: ToteKey) => { const t = makeTote(tw, th, td, wall, floorT); t.name = 'tote_' + k; toteHome[k].decompose(t.position, t.quaternion, t.scale); group.add(t); return t; };
  const totes = { pick: mk('pick'), place: mk('place') };
  const riserGeo = new T.BoxGeometry(1, 1, 1).translate(0, -.5, 0);
  const mkRiser = (k: ToteKey) => { const r = new T.Mesh(riserGeo, MAT.white); r.name = 'riser_' + k; r.visible = false; shadows(r); totes[k].add(r); return r; };
  const risers = { pick: mkRiser('pick'), place: mkRiser('place') };

  // ── lock collar round the base (generic: drops and turns, no bolt pattern) ──
  // Synca's base is ≈ 0.056 m in radius and 0.1 m tall; the collar slides down round it.
  const collar = new T.Mesh(new T.CylinderGeometry(.066, .07, .02, 64, 1, true), MAT.steel);
  const collarCap = new T.Mesh(new T.RingGeometry(.058, .068, 64).rotateX(-Math.PI / 2), MAT.light);
  const collarG = new T.Group(); collarG.add(collar, collarCap); collarCap.position.y = .01;
  const ticks = new T.Group();
  for (let i = 0; i < 3; i++) { const tk = box(.012, .022, .006, MAT.graphite); const a = i / 3 * Math.PI * 2; tk.position.set(Math.cos(a) * .07, 0, Math.sin(a) * .07); tk.rotation.y = -a + Math.PI / 2; ticks.add(tk); }
  collarG.add(ticks);
  collarG.position.set(0, deckY + .01, 0);
  group.add(shadows(collarG));
  const lock = (k: number) => {
    collarG.position.y = deckY + .01 + .07 * (1 - Math.min(1, k * 1.6));
    collarG.rotation.y = -.5 * T.MathUtils.smoothstep(k, .6, 1);
    collarG.visible = k > 0;
  };
  lock(1);

  // ── cable socket and base cable (from the floor behind the bench up to the socket) ──
  const socket = new T.Vector3(.0, deckY + .022, -.14);
  const sockBox = box(.07, .04, .04, MAT.light, .004); sockBox.position.copy(socket).setY(deckY + .02); bench.add(shadows(sockBox));
  // Up the back of the bench, over the deck edge, into the socket's back face.
  bench.updateMatrixWorld(true);
  const bb = new T.Box3().setFromObject(bench);
  const zb = bb.min.z - .03;
  const path = new T.CatmullRomCurve3([
    new T.Vector3(-.08, .009, zb - .7), new T.Vector3(-.03, .009, zb - .25), new T.Vector3(0, .012, zb - .02), new T.Vector3(0, .12, zb),
    new T.Vector3(0, deckY - .06, zb), new T.Vector3(0, deckY + .03, zb + .03), new T.Vector3(0, deckY + .016, zb + .09),
    new T.Vector3(0, socket.y, socket.z - .06), new T.Vector3(0, socket.y, socket.z - .022),
  ], false, 'catmullrom', .3);
  const segs = 120, radial = 10;
  const cableGeo = new T.TubeGeometry(path, segs, .009, radial, false);
  const cableMesh = new T.Mesh(cableGeo, MAT.graphite); cableMesh.castShadow = true; cableMesh.name = 'base_cable';
  const plug = box(.028, .028, .03, MAT.graphite, .004);
  group.add(cableMesh, plug);
  const cable = (k: number) => {
    k = T.MathUtils.clamp(k, 0, 1);
    cableGeo.setDrawRange(0, Math.floor(segs * k) * radial * 6);
    cableMesh.visible = plug.visible = k > 0;
    // The plug rides the cable end and pushes the last centimetres into the socket.
    const u = Math.min(k, .999);
    plug.position.copy(path.getPointAt(u)); plug.lookAt(path.getPointAt(Math.min(1, u + .001)));
  };
  cable(1);

  // ── status light on a post at the back of the deck ──
  const postH = deckY + .78;
  const LX = .16, LZ = -.29;   // well outside the arm's swept radius (≈ 0.2 m at the shoulder)
  const post = box(.03, .78, .03, MAT.steel); post.position.set(LX, deckY + .39, LZ); bench.add(shadows(post));
  const foot = box(.07, .012, .07, MAT.steel, .003); foot.position.set(LX, deckY + .006, LZ); bench.add(shadows(foot));
  const head = new T.Mesh(new T.CylinderGeometry(.03, .03, .07, 32), new T.MeshStandardMaterial({ color: 0x9a9994, roughness: .35, emissive: 0xffffff, emissiveIntensity: 0, transparent: true, opacity: .95 }));
  head.position.set(LX, postH + .035, LZ); head.name = 'status_light';
  const cap = new T.Mesh(new T.CylinderGeometry(.033, .033, .012, 32), MAT.light); cap.position.set(LX, postH + .076, LZ);
  bench.add(head, shadows(cap));
  const grey = new T.Color(0x9a9994), white = new T.Color(0xffffff);
  const light = (k: number) => {
    const m = head.material as T.MeshStandardMaterial;
    m.color.copy(grey).lerp(white, k); m.emissiveIntensity = 1.1 * k;
  };
  light(1);
  const setLight = (on: boolean) => light(on ? 1 : 0);

  const rise = (k: number) => {
    const e = T.MathUtils.clamp(k, 0, 1);
    bench.scale.y = Math.max(.001, e); bench.visible = k > 0;
  };

  const parts = new Map<string, T.Object3D>();
  const part = (name: string) => {
    let p = parts.get(name);
    if (!p) {
      p = asset('workpieces', name) ?? shadows(box(.03, .03, .03, MAT.light, .003).translateY(.015));
      p.name = 'part_' + name;
      parts.set(name, p);
      totes.pick.add(p);
    }
    return p;
  };

  const footprint = new T.Box2(new T.Vector2(bb.min.x, bb.min.z), new T.Vector2(bb.max.x, bb.max.z));
  const st: Station = {
    group, syncaPos, syncaYaw, totes, setLight, light, deckY, shelfY,
    tote: { size: [tw, th, td], wall, floor: floorT }, toteHome, baseFrame, bench, rise,
    socket, cable, lock, risers, part, footprint,
  };
  group.userData.station = st;
  return st;
}

/** The persistent station for this page (built on first use). */
export function keepStation(c: Ctx): Station {
  const g = keep(c, STATION_KEY, () => buildStation().group);
  return g.userData.station as Station;
}
