// 合作 · 从一对手，到一个数采车间. Design: 01_产品/模型公司客户介绍PPT_3D设计方案.md 第五节 P12.
// The scene grows one step per key press (4 beats):
//   0 评测样机      a pair of Prima 1 on a workstation
//   1 联合对测      P10's task props appear on the table + the "您的基准" scoreboard (always "?")
//   2 批量数采/部署  a row of stations, each with a pair of hands; data blocks fly onto a shelf
//   3 联合研究      pull back to a P9-like hall; a blank "paper" page and a two-blank-logo badge float above
// Stations / stand-in hands come from hall.ts (shared with P9).
import * as T from 'three';
import type { Page } from '../pages';
import type { Actor, Cam } from '../engine';
import { ease, smooth } from '../engine';
import { dataBlock, useHands } from './kit';
import {
  StandIns, Stations, TABLE_TOP, canvasPanel, drawScoreboard, gridSlots, hallFloor, loadProp, propNow,
  roundRect, stationMatrix, wideCamera, type Draw,
} from './hall';
import './p12.css';

const COLS = 6, ROWS = 6, DX = 1.2, DZ = 1.15, GAP = .9; // extra gap behind row 0 for the data shelf
const SLOTS = gridSlots(COLS, ROWS, DX, DZ, new T.Vector3(), [GAP]);
const PAIR = { R: new T.Vector3(-.25, TABLE_TOP, .05), L: new T.Vector3(.09, TABLE_TOP, .05) }; // right hand on the viewer's left: thumbs inward
const HAND_YAW = -Math.PI * .48;
const SHELF = { x0: -.45, x1: (COLS - 1) * DX + .45, z: -.78, tiers: [.42, .86, 1.3], step: .3 };
const PER_TIER = Math.floor((SHELF.x1 - SHELF.x0 - .2) / SHELF.step);
const BLOCKS = PER_TIER * SHELF.tiers.length;
const BLOCK_EVERY = .42, BLOCK_FLY = 1.1, BLOCK_SIZE = .16;

const HALL_C: [number, number, number] = [(COLS - 1) * DX / 2, .5, -((ROWS - 1) * DZ + GAP) / 2];
const CAMS: Cam[] = [
  { target: [-.08, .9, .05], az: .28, el: .15, dist: 1.25, shift: 300 },
  { target: [.12, .95, 0], az: .24, el: .18, dist: 1.75, shift: 310 },
  { target: [2.7, .95, -.35], az: .42, el: .24, dist: 6.6, shift: 330 },
  { target: HALL_C, az: .2, el: 1.0, dist: 18.5, shift: 400 },
];
const STEPS = ['评测样机', '联合对测', '批量数采 / 部署', '联合研究'];

let warm = false;
function preload() { if (warm) return; warm = true; void loadProp('workstation'); void loadProp('task_props'); }
setTimeout(preload, 8000);

const drawPaper: Draw = (g, w, h) => {
  const u = w / 100;
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#dcdcdc'; g.lineWidth = .4 * u; g.strokeRect(.2 * u, .2 * u, w - .4 * u, h - .4 * u);
  g.fillStyle = '#2a2a2a'; g.fillRect(14 * u, 10 * u, 72 * u, 3.2 * u); g.fillRect(24 * u, 15.5 * u, 52 * u, 3.2 * u); // blank title bars
  g.fillStyle = '#b8b8b8'; g.fillRect(30 * u, 22 * u, 40 * u, 1.6 * u);                                          // blank author line
  g.fillStyle = '#d6d6d6';
  for (const col of [0, 1]) for (let r = 0; r < 26; r++) {
    const x = 10 * u + col * 42 * u, y = 30 * u + r * 3.6 * u;
    if (col === 1 && r >= 4 && r <= 12) continue; // figure
    g.fillRect(x, y, (r % 7 === 6 ? 24 : 38) * u, 1.3 * u);
  }
  g.strokeStyle = '#888888'; g.lineWidth = .5 * u; g.strokeRect(52 * u, 43 * u, 38 * u, 30 * u);
  g.strokeStyle = '#161616'; g.lineWidth = .6 * u; g.beginPath();
  for (let i = 0; i <= 20; i++) { const x = 54 * u + i * 1.7 * u, y = 68 * u - 20 * u * (1 - Math.exp(-i / 6)); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
  g.stroke();
};
const drawBadge: Draw = (g, w, h) => {
  const u = w / 100;
  g.fillStyle = '#fff'; g.beginPath(); g.arc(w / 2, h / 2, 49 * u, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#161616'; g.lineWidth = 1.2 * u; g.beginPath(); g.arc(w / 2, h / 2, 47 * u, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = '#dcdcdc'; g.lineWidth = .6 * u; g.beginPath(); g.arc(w / 2, h / 2, 43 * u, 0, Math.PI * 2); g.stroke();
  g.setLineDash([2.2 * u, 1.6 * u]); g.strokeStyle = '#888888'; g.lineWidth = .7 * u;
  roundRect(g, 17 * u, 37 * u, 26 * u, 26 * u, 4 * u); g.stroke();
  roundRect(g, 57 * u, 37 * u, 26 * u, 26 * u, 4 * u); g.stroke();
  g.setLineDash([]); g.strokeStyle = '#161616'; g.lineWidth = .9 * u; g.beginPath();
  g.moveTo(47.5 * u, 47.5 * u); g.lineTo(52.5 * u, 52.5 * u); g.moveTo(52.5 * u, 47.5 * u); g.lineTo(47.5 * u, 52.5 * u); g.stroke();
};

const shelfMat = new T.MeshStandardMaterial({ color: 0xd2d1cc, roughness: .7 });
const blockMat = new T.MeshStandardMaterial({ color: 0xf7f6f3, roughness: .35, transparent: true, opacity: .8, emissive: 0xffffff, emissiveIntensity: .08 });

export const p12: Page = {
  id: 'm-p12', chapter: '0', title: '合作 · 从一对手到数采车间', beats: 3,
  notes: [
    '合作可以一步一步来，每按一次往前走一步。',
    '第一步，评测样机：先给您一对 Prima 1 放在桌上，在您自己的任务上试。',
    '第二步，联合对测：用您的任务、您的基准，两边一起测，分数您来打。',
    '第三步，批量数采和部署：一排工位、每个工位一对手，数据一块一块攒起来。',
    '第四步，联合研究：到了车间的规模，我们希望不只是卖手，而是和您一起把数据和模型做出来，一起发论文、一起发布。',
    '（只在讲稿里，不上屏）【待确认】客户常担心"现在买，新款出来就过时"。"现在买、新款出来升级"的商务方案还在和潘总、苏总确认，确认前不承诺。论文页和徽章上不写任何真实标题和客户名。',
  ].join('\n'),
  html: () => `<div class="col">
      <p class="kicker"><i></i>12<span>/</span>合作</p>
      <h1 data-at="0">从一对手，<br>到一个数采车间</h1>
      <ol class="m12-steps">${STEPS.map((s, i) => `<li data-beat="${i}"${i ? '' : ' class="cur"'}><b>${String(i + 1).padStart(2, '0')}</b>${s}</li>`).join('')}</ol></div>
      <p class="src">示意：工位、数据块、论文页与徽章均为示意，不代表任何真实项目或客户</p>`,
  enter(c) {
    preload();
    wideCamera(c);
    c.cast({});
    const beatAt = [0, -1, -1, -1];
    const since = (n: number) => (beatAt[n] < 0 ? -1 : c.t - beatAt[n]);
    onBeat = n => { for (let k = 1; k <= n; k++) if (beatAt[k] < 0) beatAt[k] = c.t; };
    c.exit(() => { onBeat = null; });
    c.look(CAMS[0], 1.5);

    // ── hall: stations, floor, shelf, blocks ──
    let stations: Stations | undefined;
    let props: T.Object3D[] = [];
    const ready = (st: T.Object3D, tp: T.Object3D) => {
      stations = new Stations(st, SLOTS.length);
      c.add(stations.object); c.exit(() => stations?.dispose());
      props = ([['prop_grasp', -.08, .21], ['prop_precision', .26, .1]] as const).map(([n, x, z]) => {
        const o = c.add(tp.getObjectByName(n)!.clone(true)); o.position.set(x, TABLE_TOP, z); o.visible = false; return o;
      });
    };
    const now = [propNow('workstation'), propNow('task_props')];
    if (now[0] && now[1]) ready(now[0], now[1]);
    else {
      let alive = true; c.exit(() => { alive = false; });
      void Promise.all([loadProp('workstation'), loadProp('task_props')]).then(([a, b]) => { if (alive) ready(a, b); });
    }
    const zEnd = SLOTS[SLOTS.length - 1].pos.z;
    const floor = c.add(hallFloor(-.9, zEnd - .75, (COLS - 1) * DX + 1.8, -zEnd + 1.5));
    c.exit(() => (floor.userData.dispose as () => void)());
    const floorMat = (floor.children[0] as T.Mesh).material as T.MeshStandardMaterial;
    floorMat.transparent = true; c.exit(() => { floorMat.opacity = 1; floorMat.transparent = false; });

    const shelf = c.add(new T.Group());
    const sw = SHELF.x1 - SHELF.x0, geos: T.BufferGeometry[] = [];
    for (const y of SHELF.tiers) { const g = new T.BoxGeometry(sw, .022, .3); geos.push(g); const m = new T.Mesh(g, shelfMat); m.position.set(SHELF.x0 + sw / 2, y - .03, SHELF.z); shelf.add(m); }
    for (let k = 0; k <= 5; k++) { const g = new T.BoxGeometry(.03, 1.5, .3); geos.push(g); const m = new T.Mesh(g, shelfMat); m.position.set(SHELF.x0 + sw * k / 5, .75, SHELF.z); shelf.add(m); }
    c.exit(() => geos.forEach(g => g.dispose()));

    const shellGeo = (dataBlock().children[0] as T.Mesh).geometry;
    const blocks = c.add(new T.InstancedMesh(shellGeo, blockMat, BLOCKS));
    blocks.frustumCulled = false; c.exit(() => blocks.dispose());

    // ── paper + badge (beat 3) ──
    const paper = canvasPanel(c, 1.3, 1.7, drawPaper, 500);
    const badge = canvasPanel(c, 1.1, 1.1, drawBadge, 600);
    c.add(paper.mesh); c.add(badge.mesh);
    const board = canvasPanel(c, .36, .27, drawScoreboard('您现在的手', 'Prima 1'));
    c.add(board.mesh); board.mesh.position.set(.42, 1.17, -.1); board.mesh.rotation.y = -.15;

    // ── hands: the real pair at station 0, stand-in pairs elsewhere ──
    let stands: StandIns[] = [], pair: Actor[] = [];
    useHands(c, [{ model: 'prima1', side: 'right' }, { model: 'prima1', side: 'left' }], ([hr, hl]) => {
      pair = [hr, hl];
      hr.place({ pos: PAIR.R.toArray() as [number, number, number] }, 0);
      hl.place({ pos: PAIR.L.toArray() as [number, number, number] }, 0);
      for (const a of pair) a.update(0);
      stands = [new StandIns(hr, SLOTS.length, new T.Matrix4().setPosition(PAIR.R)), new StandIns(hl, SLOTS.length, new T.Matrix4().setPosition(PAIR.L))];
      for (const s of stands) { c.add(s.object); c.exit(() => s.dispose()); }
    });
    const curl = (a: Actor, k: number) => {
      const cfg = a.rig.control.config.presets, pose: Record<string, number> = {};
      for (const [j, v] of Object.entries(cfg.curl)) pose[j] = v * k;
      a.frozen = true;
      a.rig.mount.quaternion.setFromAxisAngle(new T.Vector3(0, 1, 0), HAND_YAW); a.rig.mount.position.y = .004;
      a.rig.control.setPose(pose); Object.assign(a.rig.control.values, a.rig.control.targets); a.rig.control.update(0);
    };

    const appear = (i: number) => {
      const s = SLOTS[i];
      if (i === 0) return 1;
      if (s.row === 0) return since(2) < 0 ? 0 : ease(smooth(since(2), .3 + .22 * s.col, .9 + .22 * s.col));
      return since(3) < 0 ? 0 : ease(smooth(since(3), .4 + .05 * (s.rank - COLS), 1.1 + .05 * (s.rank - COLS)));
    };
    const m = new T.Matrix4(), bm = new T.Matrix4(), q = new T.Quaternion(), from = new T.Vector3(), to = new T.Vector3(), p = new T.Vector3();
    const camQ = c.stage.camera.quaternion;
    c.every(() => {
      const t = c.t;
      // stations + stand-ins
      for (const [i, s] of SLOTS.entries()) {
        const k = appear(i), on = k > .002;
        stations?.set(i, on ? stationMatrix(s.pos, k, m) : null);
        for (const st of stands) st.place(i, on && i ? stationMatrix(s.pos, k) : null);
      }
      stations?.commit();
      // hands: idle breathing first; from beat 2 a slow synchronized open/close (data collection)
      if (pair.length && since(2) >= 0) {
        const w = smooth(since(2), 0, 1) * (.32 + .28 * Math.sin((t - beatAt[2]) * 2.1 - Math.PI / 2));
        for (const a of pair) curl(a, w);
      }
      for (const st of stands) st.update();
      // props + scoreboard (beat 1), scoreboard leaves at beat 2
      const kp = since(1) < 0 ? 0 : ease(smooth(since(1), .2, .8));
      props.forEach((o, i) => { const s = since(1) < 0 ? 0 : ease(smooth(since(1), .2 + .2 * i, .8 + .2 * i)); o.visible = s > .001; o.scale.setScalar(Math.max(s, 1e-4)); });
      const kb = kp * (since(2) < 0 ? 1 : 1 - smooth(since(2), 0, .6));
      board.material.opacity = kb; board.mesh.visible = kb > .001;
      // floor + shelf (beat 2)
      const kf = since(2) < 0 ? 0 : smooth(since(2), 0, 1.2);
      floorMat.opacity = kf; floor.visible = kf > .002; c.stage.floor.visible = !floor.visible;
      const ks = since(2) < 0 ? 0 : ease(smooth(since(2), .4, 1.3));
      shelf.visible = ks > .001; shelf.scale.set(1, Math.max(ks, 1e-3), 1);
      // data blocks: one every BLOCK_EVERY s from a station's hands, arcing onto the next shelf slot
      const bt = since(2) < 0 ? -1 : since(2) - 1.2;
      for (let k = 0; k < BLOCKS; k++) {
        const t0 = k * BLOCK_EVERY, f = bt < 0 ? -1 : (bt - t0) / BLOCK_FLY;
        if (f < 0) { blocks.setMatrixAt(k, bm.makeScale(0, 0, 0)); continue; }
        const e = ease(Math.min(1, f)), src = SLOTS[k % COLS].pos;
        from.set(src.x - .08, 1.05, src.z + .05);
        const tier = Math.floor(k / PER_TIER), col = k % PER_TIER;
        to.set(SHELF.x0 + .25 + col * SHELF.step, SHELF.tiers[tier] + BLOCK_SIZE * .31 - .018, SHELF.z);
        p.lerpVectors(from, to, e); p.y += Math.sin(Math.PI * e) * .45;
        const s = BLOCK_SIZE * Math.min(1, .3 + f * 3);
        q.setFromAxisAngle(new T.Vector3(0, 1, 0), (1 - e) * 1.2);
        blocks.setMatrixAt(k, bm.compose(p, q, new T.Vector3(s, s, s)));
      }
      blocks.instanceMatrix.needsUpdate = true;
      // paper + badge float above the hall (beat 3), facing the camera
      const kr = since(3) < 0 ? 0 : ease(smooth(since(3), 1.6, 2.8));
      for (const [o, x, z, y] of [[paper, HALL_C[0] + 1.6, HALL_C[2] - 1.2, 3.4], [badge, HALL_C[0] + 3.4, HALL_C[2] - .2, 3.0]] as const) {
        o.mesh.visible = kr > .001; o.material.opacity = kr;
        o.mesh.position.set(x, y + .4 * (1 - kr) + .06 * Math.sin(t * 1.3 + x), z);
        o.mesh.quaternion.copy(camQ);
      }
    });
    c.exit(() => { for (const a of pair) a.frozen = false; });
  },
  beat(c, n) {
    // Stepping back re-enters the page and replays beats 1…n at once; each beat just records its
    // start time and the scene catches up from there.
    c.layer.querySelectorAll('.m12-steps li').forEach((li, i) => li.classList.toggle('cur', i === n));
    c.look(CAMS[n], n === 3 ? 2.8 : 1.8);
    onBeat?.(n);
  },
};
/** Set by enter (cleared on exit): records a beat's start time. */
let onBeat: ((n: number) => void) | null = null;
