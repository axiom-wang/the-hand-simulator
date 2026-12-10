// 第五关 · 长期稳定 — 几十只手，一样稳. Design: 01_产品/模型公司客户介绍PPT_3D设计方案.md 第五节 P9.
// One Flex 2 on a data-collection station does a grasp cycle; the camera pulls back without a cut:
// one hand → a row → a field → a top-down hall of 48 stations, every hand in the same synchronized
// grasp. Near hands are real rigs (stage Flex 2 + 3 pooled) in the frosted power-zone view (steady
// glow, no light path); the rest are instanced stand-ins that copy the stage hand's pose each frame.
import * as T from 'three';
import type { Page, Ctx } from '../pages';
import type { Actor } from '../engine';
import { ease, smooth } from '../engine';
import { gateBadge, gateDone, getHand, useHands } from './kit';
import {
  HAND_MOUNT, StandIns, Stations, driveCamera, gridSlots, hallFloor, loadProp, propNow, stationMatrix, type CamKey,
} from './hall';
import './p09.css';

export const HALL = { cols: 7, rows: 6, dx: 1.2, dz: 1.15 };
const SLOTS = gridSlots(HALL.cols, HALL.rows, HALL.dx, HALL.dz);
/** Stations 1…3 get real pooled Flex 2 hands (slots 0…2); station 0 the stage Flex 2. */
const REAL = [1, 2, 3];
const HAND_YAW = -Math.PI * .48; // Actor's mount yaw (engine.ts)

// Grasp cycle (Flex 2 `grasp_power` closed pose, studio clip key 1.35 s), synchronized for every hand.
const CLOSED: Record<string, number> = {
  TH4: .4667, TH3: .28, TH2: .3733, TH1: .4199, FF3: .6483, FF2: .6483, MF3: .7345, MF2: .7345,
  RF3: .651, RF2: .651, LF3: .3758, LF2: .3758,
};
export const CYCLE = 3.2;
/** 0 = open, 1 = closed; close .9 s · hold .8 s · open .8 s · rest .7 s. */
export function graspAmount(t: number) {
  if (t < 0) return 0;
  const p = t % CYCLE;
  if (p < .9) return ease(p / .9);
  if (p < 1.7) return 1;
  if (p < 2.5) return 1 - ease((p - 1.7) / .8);
  return 0;
}
const pose: Record<string, number> = {};
function poseHand(a: Actor, k: number) {
  for (const j of Object.keys(a.rig.control.targets)) pose[j] = (CLOSED[j] ?? 0) * k;
  a.rig.control.setPose(pose);
  Object.assign(a.rig.control.values, a.rig.control.targets);
  a.rig.control.update(0);
}
/** Freeze an actor for direct posing with the standard upright mount. */
function freeze(a: Actor) {
  a.frozen = true;
  a.rig.mount.quaternion.setFromAxisAngle(new T.Vector3(0, 1, 0), HAND_YAW);
  a.rig.mount.position.y = .004;
}
/**
 * Frosted view with the forearm power zone glowing at a constant level (means "working", not
 * temperature) and without the light path. Undone on exit (the wrapper is an own property).
 */
function steadyZone(c: Ctx, a: Actor) {
  a.set({ glass: true });
  const rig = a.rig as unknown as { animate(s: number, dt: number): void; zone: T.Mesh[]; pulse?: T.Mesh };
  const base = Object.getPrototypeOf(rig).animate as (s: number, dt: number) => void;
  // Orange means force / touch only in this deck: the "working" glow is a neutral warm white.
  const saved = rig.zone.map(z => { const m = z.material as T.MeshStandardMaterial; return { m, color: m.color.getHex(), emissive: m.emissive.getHex() }; });
  for (const { m } of saved) { m.color.set(0xfff6ea); m.emissive.set(0xfff1e0); }
  rig.animate = (s, dt) => {
    base.call(rig, s, dt);
    for (const z of rig.zone) {
      if (z.name.includes('drive_path')) z.visible = false;
      else (z.material as T.MeshStandardMaterial).emissiveIntensity = .55;
    }
    if (rig.pulse) rig.pulse.visible = false;
  };
  c.exit(() => {
    delete (rig as { animate?: unknown }).animate;
    for (const s of saved) { s.m.color.setHex(s.color); s.m.emissive.setHex(s.emissive); }
  });
}

/** Reveal time of each station: 0 first, the rest of row 0 one by one, then the field. */
function appearAt(i: number) {
  const s = SLOTS[i];
  if (i === 0) return -1;
  if (s.row === 0) return 2.4 + .32 * (s.col - 1);
  return 5.0 + .06 * (s.rank - HALL.cols);
}
const handPos = (i: number, k: number, out = new T.Vector3()) => out.copy(HAND_MOUNT).multiplyScalar(k).add(SLOTS[i].pos);

const P0 = handPos(0, 1);
const HALL_C: [number, number, number] = [(HALL.cols - 1) * HALL.dx / 2, .5, -(HALL.rows - 1) * HALL.dz / 2];
const KEYS: CamKey[] = [
  { t: 1.6, target: [P0.x, P0.y + .2, P0.z], az: .38, el: .12, dist: 1.05, shift: 300 },
  { t: 2.4, target: [P0.x + .02, P0.y + .19, P0.z], az: .4, el: .13, dist: 1.25, shift: 300 },
  { t: 5.6, target: [2.9, .95, -.1], az: .6, el: .2, dist: 5.6, shift: 320 },
  { t: 9.2, target: [HALL_C[0] - .2, .7, HALL_C[2] + .6], az: .42, el: .58, dist: 11.5, shift: 370 },
  { t: 13, target: HALL_C, az: .2, el: 1.0, dist: 18.5, shift: 400 },
];
const START = KEYS[0];

let warm = false;
/** Warm the assets (pooled hands + workstation) a few seconds after boot. */
export function preloadP09() {
  if (warm) return; warm = true;
  void loadProp('workstation');
  for (const s of [0, 1, 2]) void getHand('flex2', 'right', s);
}
setTimeout(preloadP09, 6000);

export const p09: Page = {
  id: 'm-p09', chapter: '8', title: '第五关 · 长期稳定',
  notes: [
    '模型公司真正上量的时候，买的不是一只手，是一个车间的手。每只手要一样、要长时间跑、坏了要换得快。',
    '我们的底气是三件事：自己的工厂、200 多项产品测试与验证、自己的可靠性实验室。寿命做过 100 万次开合验证。',
    '画面是示意：工位数量、布局和动作是演示，小臂上的微光只表示"在工作"，不代表温度。',
    '红线：不说"24 小时连续运行"，不报温度，不说"每只手完全一致"。交付周期（45–50 天）、24 小时连续抓握案例、出厂预标定能不能讲成"批量一致"都还在确认，先不讲。',
  ].join('\n'),
  html: () => `<div class="col">
      <p class="kicker"><i></i>09<span>/</span>第五关 · 长期稳定</p>
      <h1 data-at="0">几十只手，一样稳</h1>
      <div class="big" data-at=".5"><b>100</b><small>万次开合验证</small></div>
      <p class="desc" data-at="1">自建工厂 · 自建可靠性实验室<br>200+ 项产品测试与验证</p></div>
      <div class="counter" data-at="1"><b class="m9-count">0</b><span>次开合验证</span></div>
      <p class="src">示意：工位数量、布局与动作为演示；小臂微光表示"在工作"，不代表温度</p>`,
  enter(c) {
    preloadP09();
    const gate = gateBadge(c, 5);
    c.at(12.5, () => gateDone(gate));
    const f = c.a.flex2;
    c.cast({ flex2: { pos: P0.toArray() as [number, number, number] } }, 1.2);
    f.play([], 'idle_breath');
    freeze(f); steadyZone(c, f); poseHand(f, 0);
    c.look(START, 1.4);
    driveCamera(c, KEYS);

    const count = () => c.layer.querySelector<HTMLElement>('.m9-count');
    c.every(() => {
      const k = ease(smooth(c.t, c.textStart + 1, c.textStart + 11.5));
      const e = count(); if (e) e.textContent = Math.round(1e6 * (1 - Math.pow(1 - k, 2))).toLocaleString('en-US');
    });

    const floor = c.add(hallFloor(-.9, -(HALL.rows - 1) * HALL.dz - .75, (HALL.cols - 1) * HALL.dx + 1.8, (HALL.rows - 1) * HALL.dz + 1.5,
      Array.from({ length: HALL.rows - 1 }, (_, r) => -(r + .5) * HALL.dz + .02)));
    c.exit(() => (floor.userData.dispose as () => void)());
    const floorK = () => smooth(c.t, 4.4, 6.4);
    const floorMat = (floor.children[0] as T.Mesh).material as T.MeshStandardMaterial;
    floorMat.transparent = true;
    c.exit(() => { floorMat.opacity = 1; floorMat.transparent = false; });

    const stands = new StandIns(f, SLOTS.length, new T.Matrix4().setPosition(HAND_MOUNT));
    c.add(stands.object); c.exit(() => stands.dispose());
    const real: (Actor | undefined)[] = [];
    useHands(c, REAL.map(s => ({ model: 'flex2' as const, slot: s - 1 })), hands => {
      hands.forEach((a, n) => {
        real[REAL[n]] = a;
        a.place({ pos: handPos(REAL[n], 1).toArray() as [number, number, number] }, 0);
        a.update(0); freeze(a); steadyZone(c, a); poseHand(a, 0);
      });
    });

    const m = new T.Matrix4(), hp = new T.Vector3();
    let stations: Stations | undefined;
    whenProp(c, st => {
      stations = new Stations(st, SLOTS.length);
      c.add(stations.object); c.exit(() => stations?.dispose());
    });
    c.every(() => {
      const g = graspAmount(c.t - 1.6);
      poseHand(f, g);
      for (const [i, s] of SLOTS.entries()) {
        const k = i === 0 ? 1 : ease(smooth(c.t, appearAt(i), appearAt(i) + .7));
        const on = k > .002;
        stations?.set(i, on ? stationMatrix(s.pos, k, m) : null);
        // once the camera is far out, the pooled real hands hand over to stand-ins (saves ~1M triangles)
        const far = c.t > 8.5;
        if (real[i]) real[i]!.holder.visible = !far && on;
        const a = far ? undefined : real[i];
        if (a) {
          a.holder.visible = on;
          a.holder.position.copy(handPos(i, k, hp)); a.holder.scale.setScalar(Math.max(k, 1e-3));
          poseHand(a, g);
        }
        stands.place(i, on && i !== 0 && !a ? stationMatrix(s.pos, k) : null);
      }
      stations?.commit();
      stands.update();
      floorMat.opacity = floorK(); floor.visible = floorMat.opacity > .002;
      c.stage.floor.visible = !floor.visible;
    });
  },
};

/** Run fn with the workstation scene (sync when cached). */
function whenProp(c: Ctx, fn: (scene: T.Object3D) => void) {
  const now = propNow('workstation');
  if (now) { fn(now); return; }
  let alive = true; c.exit(() => { alive = false; });
  void loadProp('workstation').then(s => { if (alive) fn(s); });
}
