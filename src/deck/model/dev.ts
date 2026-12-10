// Dev sandbox for the model-deck kit: deck.html?v=model&dev (replaces the page list).
// Beat 0 ghost clips · 1 ghost on Prima 1 with retargeting + mapping lines · 2 left hands ·
// 3 wireframe twin on a grid · 4 gate badge + data block. Debug handles on window.__kit.
// With peek, the first spec loads the assets (e.g. `1:0.1`); later specs then build synchronously.
import * as T from 'three';
import type { Page, Ctx } from '../pages';
import type { Actor } from '../engine';
import {
  GhostHand, MappingLines, dataBlock, gateBadge, gateDone, gridFloor, overlayGhost, preloadModelKit,
  retarget, retargetReady, useGhosts, useHands, useTwins, whenLoaded, type Twin,
} from './kit';
import * as kit from './kit';

const CLIPS = ['relaxed', 'fist_open', 'twist_cap', 'cylinder_wrap', 'thumb_little_pinch', 'pick_flip_place', 'fingertip_reach'];
const OVERLAY_CLIPS = ['twist_cap', 'cylinder_wrap', 'thumb_little_pinch', 'fist_open'];
interface Dev { kit: typeof kit; fps: number; groups: T.Group[]; ghost?: GhostHand; ghostO?: GhostHand; twin?: Twin; left?: Actor[]; res?: unknown; clipIndex: number }
const dev = (): Dev => (window as unknown as { __kit: Dev }).__kit;

function setBeat(c: Ctx, n: number) {
  const d = dev();
  d.groups.forEach((g, i) => g.visible = i === n);
  const cap = c.layer.querySelector<HTMLElement>('.dev-clip');
  const say = (s: string) => { if (cap) cap.textContent = s; };
  const left = d.left ?? [];
  for (const a of left) a.holder.visible = false;
  c.a.prima1.frozen = false;
  if (n === 0) {
    c.cast({}, 0);
    c.look({ target: [0, .11, 0], az: 0, el: .12, dist: .62, shift: 200 }, 0);
  }
  if (n === 1) {
    c.cast({ prima1: { pos: [0, 0, 0] } }, 0);
    c.a.prima1.play([]);
    c.look({ target: [0, .1, 0], az: .2, el: .16, dist: .56, shift: 200 }, 0);
    say('叠加 + 实时映射 + 映射线');
  }
  if (n === 2) {
    c.cast({ prima1: { pos: [.11, 0, .05] }, flex2: { pos: [.36, 0, -.05] } }, 0);
    c.a.prima1.play([]); c.a.flex2.play([]);
    const [pl, fl] = left;
    pl?.place({ pos: [-.11, 0, .05] }, 0); fl?.place({ pos: [-.36, 0, -.05] }, 0);
    pl?.play(['fast_fist']);
    c.look({ target: [0, .18, 0], az: 0, el: .1, dist: 1.6, shift: 0 }, 0);
    say('左手：Prima 1 左 / Flex 2 左（右手资产镜像）');
  }
  if (n === 3) {
    c.cast({ prima1: { pos: [.12, 0, 0] } }, 0);
    c.a.prima1.play(['fast_fist'], { name: 'idle_breath' });
    c.look({ target: [0, .08, 0], az: 0, el: .35, dist: .8, shift: 0 }, 0);
    say('线框孪生 + 网格地面，同一姿态');
  }
  if (n === 4) {
    c.cast({}, 0);
    const el = gateBadge(c, 3);
    c.at(c.t + 2, () => gateDone(el));
    c.look({ target: [0, .1, 0], az: .3, el: .3, dist: .3, shift: 0 }, 0);
    say('五关徽标（第 3 关）+ 数据块');
  }
}

export const devPage: Page = {
  id: 'm-dev', chapter: '0', title: 'kit 沙盒', beats: 4,
  notes: '开发用：kit 演示页。→ 依次：人手虚影动作片段 / 叠在 Prima 1 上实时映射 / 左手 / 线框孪生 / 五关徽标与数据块。',
  html: () => `<div class="col"><h1 data-at="0" style="font-size:40px">kit 沙盒</h1><p class="desc dev-clip" data-at=".2"></p></div>`,
  enter(c) {
    const d: Dev = { kit, fps: 0, groups: [], clipIndex: 0 };
    (window as unknown as { __kit: Dev }).__kit = d;
    d.groups = [0, 1, 2, 3, 4].map(() => c.add(new T.Group()));
    let frames = 0, acc = 0;
    c.every(dt => { frames++; acc += dt; if (acc > 1) { d.fps = frames / acc; frames = 0; acc = 0; } });
    setBeat(c, 0);

    whenLoaded(c, [retargetReady('prima1') && retargetReady('flex2') ? true : undefined], () => preloadModelKit().then(() => [true]), () => {
      useGhosts(c, [{ side: 'right' }, { side: 'right' }], ([g, o]) => {
        // beat 0: the ghost alone, cycling every clip
        d.ghost = g; d.groups[0].add(g.holder); g.holder.position.set(0, .02, 0);
        const cap = () => c.layer.querySelector<HTMLElement>('.dev-clip');
        const next = () => { const n = CLIPS[d.clipIndex++ % CLIPS.length]; g.play(n, { idle: null }); const el = cap(); if (el && c.beat === 0) el.textContent = n; };
        g.player.onEnd.push(() => c.at(c.t + .4, next));
        next();
        // beat 1: the ghost on the stage Prima 1
        d.ghostO = o; d.groups[1].add(o.holder);
        let j = 0;
        o.player.onEnd.push(() => c.at(c.t + .5, () => o.play(OVERLAY_CLIPS[++j % OVERLAY_CLIPS.length], { idle: null })));
        o.play(OVERLAY_CLIPS[0], { idle: null });
        const lines = new MappingLines(32);
        d.groups[1].add(lines.object);
        c.exit(() => lines.dispose());
        c.every(dt => {
          if (c.beat === 0) g.update(dt);
          if (c.beat !== 1) return;
          const p = c.a.prima1;
          o.update(dt);
          const res = retarget(o.pose, 'prima1', 'right');
          p.frozen = true;
          p.rig.control.setPose(res.targets);
          Object.assign(p.rig.control.values, p.rig.control.targets); p.rig.control.update(0);
          overlayGhost(o, p);
          lines.update(o, p, res);
          d.res = res;
        });
      });
    });
    useHands(c, [{ model: 'prima1', side: 'left' }, { model: 'flex2', side: 'left' }], a => {
      d.left = a; a.forEach(x => d.groups[2].add(x.holder));
      if (c.beat === 2) setBeat(c, 2);
    });
    useTwins(c, [{ model: 'prima1' }], ([t]) => {
      d.twin = t; d.groups[3].add(t.holder); t.holder.position.set(-.12, 0, 0);
      const grid = gridFloor(.4); grid.position.x = -.12; d.groups[3].add(grid);
      c.every(() => { if (c.beat === 3) t.copy(c.a.prima1); });
    });
    const blk = dataBlock(.036);
    blk.position.set(0, .1, 0); d.groups[4].add(blk);
    c.every(dt => { blk.rotation.y += dt * .5; });
    c.exit(() => { c.a.prima1.frozen = false; });
  },
  beat(c, n) { setBeat(c, n); },
};
