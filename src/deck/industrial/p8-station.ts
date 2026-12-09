// P8 装上就是一个工位. The station builds itself in front of the customer: the
// bench rises out of its floor outline, the two totes are set on the shelf, Flex 2
// flies onto the five-axis arm (as in the general deck's Synca page), the whole
// Synca lands on the deck and is locked (generic collar: the mounting method is
// not confirmed, so no bolt pattern), the base cable plugs in and the status light
// turns from grey to white. A translucent dome over both totes sketches the
// reach (示意), then Synca sorts three different parts left → right.
import * as T from 'three';
import type { Ctx, Page } from '../pages';
import { type Actor } from '../engine';
import { sample } from '../../xynova/studio-rig';
import { MAT, plinth, sstep, lerp } from './kit';

/** P7's plinth top (its tote stands on it at the stage centre). */
const P7_TOP = .2;
import { keepStation, type Station } from './station';
import { runSort, resetSort, sortStartPose, canSort } from './station-sort';

export const p8: Page = {
  id: 'i8', chapter: '8', title: '臂、腕、手，装上就是一个工位',
  notes: '工位在客户眼前搭起来：工作台升起，料盒上台，Flex 2 装上五轴臂，整条 Synca 落到台上锁定，插上线，状态灯变白。\n已经有工作台、或者整机平台上要加一条上肢，直接看它，省掉臂和手的选型、对接和联调。\n穹顶只是示意工作范围，不代表精确工作空间；安装方式以研发确认的法兰图为准（画面里不画螺栓）。分料动作时长不代表节拍。',
  html: () => `<div class="col">
      <p class="kicker"><i></i>08<span>/</span>工位</p>
      <h1 data-at="0">臂、腕、手<br>装上就是一个工位</h1>
      <div class="big" data-at=".5"><b>7</b><small>轴</small></div>
      <p class="desc" data-at=".8">臂 5 轴 + 腕 2 轴</p>
    </div>
    <p class="src"><span>≤11kg 本体 ｜ 3kg 最大负载 ｜ 686.5mm 臂展（J2 中心至腕轴中心）</span><em>示意</em></p>`,
  enter(c) { build(c); },
};

/** Synca pose the station shows when it is not sorting (no bin_sort clips yet). */
export function idlePose(s: Actor) {
  return sample(s.rig.data.clips.workspace_sweep, 0);
}
export function setPose(a: Actor, pose: Record<string, number>) {
  const ctl = a.rig.control;
  ctl.setPose(pose); Object.assign(ctl.values, ctl.targets); ctl.update(0);
}
/** The station's working pose: start of the next sorting cycle, or the idle pose. */
export function stationPose(st: Station, s: Actor) { return sortStartPose(st, s.rig) ?? idlePose(s); }

function build(c: Ctx) {
  const { synca: s, flex2: f } = c.a;
  const st = keepStation(c);
  st.group.position.set(0, 0, 0);
  // Opening state of this page (also when coming back from P9 or jumping here).
  st.rise(0); st.cable(0); st.lock(0); st.light(0);
  if (canSort(s.rig)) resetSort(st, s.rig);
  const homes = { pick: st.toteHome.pick, place: st.toteHome.place };
  // The left tote starts where P7 left its tote (on a low plinth at the stage centre); the
  // right one waits on the floor. Both arc onto the shelf while the bench rises.
  const floorAt = { pick: new T.Vector3(.08, P7_TOP, 0), place: new T.Vector3(.95, 0, .95) };
  const via = { pick: new T.Vector3(-.05, 1.25, .95), place: new T.Vector3(.55, 1.2, 1.0) };
  const span = { pick: [.3, 2.2], place: [1.6, 3.1] };
  for (const k of ['pick', 'place'] as const) { st.totes[k].position.copy(floorAt[k]); st.totes[k].quaternion.identity(); }
  const p7Plinth = c.add(plinth(.62, .34, P7_TOP, MAT.white)); p7Plinth.position.set(-.04, 0, .03);

  // Sorting starts once the station is built.
  const SORT = 9.4;
  const sorter = runSort(c, st, s, SORT, .6);
  // Synca arm (no hand yet) hovers above the deck in its working pose.
  s.frozen = true; s.set({});
  const pose = stationPose(st, s);
  setPose(s, pose);
  s.showHand(false);
  const hover = st.syncaPos.clone().add(new T.Vector3(0, .5, 0));
  c.cast({ flex2: { pos: [-.78, .98, .22] } }, 1.4);
  // The arm comes in once P7's tote has left the middle of the stage.
  if (s.visible) s.place({ pos: hover.toArray() as [number, number, number], yaw: st.syncaYaw }, 1.4);
  else c.at(1.2, () => s.place({ pos: hover.toArray() as [number, number, number], yaw: st.syncaYaw }, 1.4));
  if (!sorter) c.exit(() => { s.frozen = false; });
  // Flex 2 waits in the same hand pose (so the hand-over is seamless).
  const handPose: Record<string, number> = {};
  for (const [k, v] of Object.entries(pose)) if (k.startsWith('R_') && !/joint\d/.test(k)) handPose[k.slice(2)] = v;
  f.set({}); f.play([], null); f.hold('idle_breath', 0);
  c.at(.2, () => { f.frozen = true; setPose(f, handPose); });

  // ── floor outline the bench rises from ──
  const fp = st.footprint;
  const outline = new T.LineLoop(new T.BufferGeometry().setFromPoints([
    new T.Vector3(fp.min.x - .02, .002, fp.min.y - .02), new T.Vector3(fp.max.x + .02, .002, fp.min.y - .02),
    new T.Vector3(fp.max.x + .02, .002, fp.max.y + .02), new T.Vector3(fp.min.x - .02, .002, fp.max.y + .02)]),
  new T.LineBasicMaterial({ color: 0x8f8e89, transparent: true, opacity: 0 }));
  c.add(outline, st.group);

  // ── lock flash and dome ──
  const flash = new T.Mesh(new T.RingGeometry(.1, .14, 64).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
  flash.position.copy(st.syncaPos).add(new T.Vector3(0, .003, 0)); c.add(flash, st.group);
  const dome = c.add(reachDome(st), st.group);

  // From wherever P7 left the camera, out to the whole station.
  c.look({ target: [0, .7, .25], az: .38, el: .3, dist: 3.7, shift: 330 }, 2.4);
  c.at(2.4, () => c.look({ target: [0, .76, .2], az: .32, el: .3, dist: 3.3, shift: 330 }, 3));
  c.at(9.6, () => c.look({ target: [-.02, .8, .24], az: .26, el: .42, dist: 2.35, shift: 300 }, 2.4));
  c.textStart = .8;

  // Flex 2 onto the arm flange.
  c.at(3.1, () => {
    s.holder.updateMatrixWorld(true); f.holder.updateMatrixWorld(true);
    const flange = s.rig.root.getObjectByName('R_base_link')!;
    const inner = f.holder.matrixWorld.clone().invert().multiply(f.rig.root.getObjectByName('base_link')!.matrixWorld);
    const target = flange.matrixWorld.clone().multiply(inner.invert());
    const pos = new T.Vector3(), quat = new T.Quaternion();
    target.decompose(pos, quat, new T.Vector3());
    f.flyTo(pos, quat, 1.6);
  });
  c.at(4.75, () => { s.copyHandPose(f); s.showHand(true); f.place(null, 0); f.holder.visible = false; f.frozen = false; });
  c.at(4.85, () => s.place({ pos: st.syncaPos.toArray() as [number, number, number], yaw: st.syncaYaw }, 1.1));

  const bez = new T.QuadraticBezierCurve3(new T.Vector3(), new T.Vector3(), new T.Vector3());
  const q = new T.Quaternion(), p = new T.Vector3(), hq = new T.Quaternion(), hp = new T.Vector3(), sc = new T.Vector3();
  c.every(() => {
    const t = c.t;
    (outline.material as T.LineBasicMaterial).opacity = .9 * sstep(t, 0, .5) * (1 - sstep(t, 2.2, 3));
    st.rise(sstep(t, .7, 2.1));
    // Totes: lift off the floor, arc onto the shelf.
    for (const k of ['pick', 'place'] as const) {
      const u = sstep(t, span[k][0], span[k][1]);
      homes[k].decompose(hp, hq, sc);
      bez.v0.copy(floorAt[k]); bez.v1.copy(via[k]); bez.v2.copy(hp); bez.getPoint(u, p);
      q.identity().slerp(hq, u);
      st.totes[k].position.copy(p); st.totes[k].quaternion.copy(q);
    }
    p7Plinth.scale.y = Math.max(.001, 1 - sstep(t, .5, 1.1)); p7Plinth.visible = t < 1.1;
    st.lock(sstep(t, 5.95, 6.7));
    const fl = sstep(t, 6.35, 6.5) * (1 - sstep(t, 6.6, 7.3));
    (flash.material as T.MeshBasicMaterial).opacity = .85 * fl; flash.scale.setScalar(1 + 1.4 * sstep(t, 6.4, 7.3));
    st.cable(sstep(t, 6.6, 7.7));
    st.light(sstep(t, 7.8, 8.2));
    const d = sstep(t, 8.3, 9.6);
    dome.visible = d > 0;
    dome.scale.set(lerp(.25, 1, d), lerp(.05, 1, sstep(t, 8.6, 9.8)), lerp(.25, 1, d));
    dome.userData.fade(d * (1 - .6 * sstep(t, 10.6, 12)));
  });
}

/** A translucent cap over the shelf: reach sketch (示意), not the real work envelope. */
export function reachDome(st: Station) {
  const g = new T.Group();
  const r = .86, h = st.shelfY - st.deckY;
  const theta = Math.acos(Math.min(.95, h / r));
  const shell = new T.Mesh(new T.SphereGeometry(r, 72, 24, 0, Math.PI * 2, 0, theta),
    new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .16, depthWrite: false, side: T.DoubleSide }));
  const lines = new T.LineSegments(new T.WireframeGeometry(new T.SphereGeometry(r, 24, 7, 0, Math.PI * 2, 0, theta)),
    new T.LineBasicMaterial({ color: 0xb9b8b3, transparent: true, opacity: .35, depthWrite: false }));
  const rim = new T.Mesh(new T.TorusGeometry(r * Math.sin(theta), .003, 8, 128).rotateX(Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .9 }));
  rim.position.y = h;
  shell.renderOrder = lines.renderOrder = 3;
  g.add(shell, lines, rim);
  g.position.copy(st.syncaPos);
  g.userData.fade = (k: number) => {
    (shell.material as T.MeshBasicMaterial).opacity = .16 * k;
    (lines.material as T.LineBasicMaterial).opacity = .35 * k;
    (rim.material as T.MeshBasicMaterial).opacity = .9 * k;
  };
  return g;
}
