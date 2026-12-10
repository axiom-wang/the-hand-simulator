// 验证 · 用您的基准，测我们的手. Design: 01_产品/模型公司客户介绍PPT_3D设计方案.md 第五节 P10.
// Two identical workstations: left a neutral grey mannequin hand ("您现在的手"), right Prima 1.
// A task card drops from above (keys 1–4 pick 抓取 / 精细操作 / 双手协作 / 工具使用 while this page is
// active; default 抓取), the matching prop appears in both stations, both hands move to the task's
// *starting* pose and freeze, and the scoreboard between them shows "?" for both. Never scored,
// never completed.
import * as T from 'three';
import type { Page } from '../pages';
import { ease, smooth } from '../engine';
import {
  HAND_MOUNT, TABLE_TOP, CN, MONO, canvasPanel, drawScoreboard, loadProp, propNow, roundRect, type Draw,
} from './hall';
import './p10.css';

export const TASKS = [
  { name: '抓取', prop: 'prop_grasp', lean: .38 },
  { name: '精细操作', prop: 'prop_precision', lean: .5 },
  { name: '双手协作', prop: 'prop_bimanual', lean: .3 },
  { name: '工具使用', prop: 'prop_tool', lean: .45 },
] as const;
/** Prima 1 starting poses per task (approach / preshape only). */
const PRESHAPE: Record<string, number>[] = [
  fill({ X4: .42, X2: .5, X1: .3 }, { TH5: .9, TH3: .3, TH1: .25 }),
  { ...fill({ X4: .95, X2: 1.05, X1: .8 }, { TH5: 1.0, TH3: .5, TH1: .45 }), FF4: .6, FF2: .45, FF1: .35 },
  fill({ X4: .15, X2: .12, X1: .08 }, { TH5: .3, TH3: .1 }),
  fill({ X4: .75, X2: .85, X1: .55 }, { TH5: .75, TH3: .4, TH1: .3 }),
];
function fill(f: { X4: number; X2: number; X1: number }, th: Record<string, number>) {
  const o: Record<string, number> = { ...th };
  for (const x of ['FF', 'MF', 'RF', 'LF']) { o[x + '4'] = f.X4; o[x + '2'] = f.X2; o[x + '1'] = f.X1; }
  return o;
}

const HAND_X = .48;                      // hands at ∓HAND_X
const ST_L = new T.Vector3(-HAND_X - HAND_MOUNT.x, 0, 0), ST_R = new T.Vector3(HAND_X - HAND_MOUNT.x, 0, 0);
const HAND_YAW = -Math.PI * .48;
const CARD_Y = 1.42, CARD_FROM = 2.6;

const drawCard = (n: number): Draw => (g, w, h) => {
  const u = h / 100;
  g.fillStyle = '#fff'; roundRect(g, 0, 0, w, h, 4 * u); g.fill();
  g.strokeStyle = '#161616'; g.lineWidth = .7 * u; roundRect(g, .4 * u, .4 * u, w - .8 * u, h - .8 * u, 4 * u); g.stroke();
  g.fillStyle = '#888888'; g.font = `500 ${6.5 * u}px ${MONO}`; g.textBaseline = 'middle'; g.textAlign = 'left';
  g.fillText('TASK  ' + String(n + 1).padStart(2, '0'), 7 * u, 12 * u);
  g.fillStyle = '#161616'; g.font = `600 ${27 * u}px ${CN}`; g.textAlign = 'center';
  g.fillText(TASKS[n].name, w / 2, 48 * u);
  g.font = `500 ${7 * u}px ${CN}`;
  const xs = [.14, .38, .62, .86];
  TASKS.forEach((t, i) => {
    g.fillStyle = i === n ? '#161616' : '#b4b4b4';
    g.fillText(t.name, w * xs[i], 84 * u);
  });
  g.fillStyle = '#161616'; g.fillRect(w * xs[n] - 9 * u, 90 * u, 18 * u, .9 * u);
};

let warm = false;
function preload() {
  if (warm) return; warm = true;
  for (const n of ['workstation', 'task_props', 'mannequin_hand'] as const) void loadProp(n);
}
setTimeout(preload, 7000);

export const p10: Page = {
  id: 'm-p10', chapter: '9', title: '验证 · 用您的基准来测',
  notes: [
    '老板最信自己的基准。我们提供评测样机，在您的平台上跑您的任务，结果您自己看。',
    '左边代表您现在用的手，右边是 Prima 1。两边只摆到任务的起始姿态就停住——测什么、怎么算分，由您定，我们不替您下结论。',
    '操作：本页按数字键 1–4 切换任务卡（1 抓取 · 2 精细操作 · 3 双手协作 · 4 工具使用），这时数字键不跳章；离开本页后恢复跳章。',
    '对方问竞品，按 A 调附录竞品对比，正文不点名。评测样机怎么给（借测、送测还是付费试用）还在确认，先不承诺。',
  ].join('\n'),
  html: () => `<div class="col">
      <p class="kicker"><i></i>10<span>/</span>验证</p>
      <h1 data-at="0">用您的基准，<br>测我们的手</h1>
      <p class="desc strong" data-at="2.6">测什么、怎么算分，由您定</p></div>
      <p class="src">示意：只演示任务的起始姿态，不代表任何测试结果</p>`,
  enter(c) {
    preload();
    const p = c.a.prima1;
    // cut, don't tween: a 1.2 s cast plus a 1.5 s camera move slid P9's Flex 2 off across the left of the
    // frame and carried Prima 1 from the centre to its mount on the right
    c.cast({ prima1: { pos: [HAND_X, HAND_MOUNT.y, HAND_MOUNT.z] } }, 0);
    p.play([], 'idle_breath');
    c.look({ target: [.02, 1.06, .05], az: .05, el: .17, dist: 2.05, shift: 400 }, 0);
    c.textStart = .6;

    let task = 0, taskAt = .8;  // current task and when it was chosen (page time)
    let prevTask = -1, prevAt = -10;
    const card = canvasPanel(c, .32, .2, drawCard(0));
    c.add(card.mesh); card.mesh.position.set(0, CARD_FROM, .1);
    const old = canvasPanel(c, .32, .2, drawCard(0));
    c.add(old.mesh); old.mesh.visible = false;
    const board = canvasPanel(c, .36, .27, drawScoreboard('您现在的手', 'Prima 1'));
    c.add(board.mesh); board.mesh.position.set(0, 1.1, .02);

    // number keys 1–4 pick the task while this page is active (capture: before the deck's chapter jump)
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !/^[1-4]$/.test(e.key)) return;
      if (!(document.querySelector('.appendix') as HTMLElement | null)?.hidden) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const n = Number(e.key) - 1;
      if (n === task) return;
      prevTask = task; prevAt = c.t;
      old.redraw(drawCard(task));
      task = n; taskAt = c.t + .35;
      card.redraw(drawCard(n));
    };
    window.addEventListener('keydown', onKey, true);
    c.exit(() => window.removeEventListener('keydown', onKey, true));

    const lean = { L: 0, R: 0 };
    let from: Record<string, number> = {}, fromLean = 0, poseTask = -1;
    const q = new T.Quaternion(), qy = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), HAND_YAW), ax = new T.Vector3(1, 0, 0);
    const setPrima = (pose: Record<string, number>, l: number) => {
      p.frozen = true;
      p.rig.control.setPose(pose);
      Object.assign(p.rig.control.values, p.rig.control.targets); p.rig.control.update(0);
      p.rig.mount.quaternion.copy(q.setFromAxisAngle(ax, l)).multiply(qy); p.rig.mount.position.y = .004;
    };
    setPrima({}, 0);

    let mannequin: T.Object3D | undefined;
    const propsL: T.Object3D[] = [], propsR: T.Object3D[] = [];
    const ready = (st: T.Object3D, tp: T.Object3D, mq: T.Object3D) => {
      for (const s of [ST_L, ST_R]) { const w = c.add(st.clone(true)); w.position.copy(s); }
      const m = mannequin = c.add(new T.Group());
      m.add(mq.clone(true)); m.position.set(-HAND_X, HAND_MOUNT.y, HAND_MOUNT.z);
      for (const [x, list] of [[-HAND_X, propsL], [HAND_X, propsR]] as const) {
        for (const t of TASKS) {
          const o = c.add(tp.getObjectByName(t.prop)!.clone(true));
          o.position.set(x + (t.prop === 'prop_tool' ? .0 : .01), TABLE_TOP, .2);
          o.scale.setScalar(1e-4); o.visible = false;
          list.push(o);
        }
      }
      const ml = c.label(() => m.position.clone().add(new T.Vector3(0, .27, 0)), '您现在的手', 'm10-tag');
      ml.style.opacity = c.t > 1.2 ? '1' : '0'; c.at(1.2, () => { ml.style.opacity = '1'; });
    };
    const now = [propNow('workstation'), propNow('task_props'), propNow('mannequin_hand')];
    if (now.every(Boolean)) ready(now[0]!, now[1]!, now[2]!);
    else {
      let alive = true; c.exit(() => { alive = false; });
      void Promise.all([loadProp('workstation'), loadProp('task_props'), loadProp('mannequin_hand')]).then(([a, b, m]) => { if (alive) ready(a, b, m); });
    }
    const pl = c.label(() => p.holder.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, .27, 0)), 'Prima 1', 'm10-tag');
    pl.style.opacity = '0'; c.at(1.2, () => { pl.style.opacity = '1'; });

    c.every(() => {
      const t = c.t;
      // card: the old one flies up, the new one drops in with a small settle
      const k = smooth(t, taskAt, taskAt + .9);
      const settle = Math.sin(Math.min(1, Math.max(0, (t - taskAt - .9) / .7)) * Math.PI) * .012;
      card.mesh.position.y = T.MathUtils.lerp(CARD_FROM, CARD_Y, 1 - Math.pow(1 - k, 3)) - settle;
      card.mesh.rotation.z = (1 - k) * .12;
      const ko = smooth(t, prevAt, prevAt + .6);
      old.mesh.visible = prevTask >= 0 && ko < 1;
      old.mesh.position.set(0,T.MathUtils.lerp(CARD_Y, CARD_FROM + .3, ko * ko), .1);
      // props: current task's prop grows in both stations once the card has landed
      const kp = ease(smooth(t, taskAt + .7, taskAt + 1.2));
      for (const list of [propsL, propsR]) list.forEach((o, i) => {
        const s = i === task ? kp : (i === prevTask ? 1 - ease(smooth(t, prevAt, prevAt + .35)) : 0);
        o.visible = s > .001; o.scale.setScalar(Math.max(s, 1e-4));
      });
      // hands: move to the task's starting pose, then freeze
      if (poseTask !== task) { poseTask = task; from = { ...p.rig.control.targets }; fromLean = lean.R; }
      const kh = ease(smooth(t, taskAt + 1.1, taskAt + 2.3));
      const target = PRESHAPE[task], pose: Record<string, number> = {};
      for (const j of Object.keys(p.rig.control.targets)) pose[j] = T.MathUtils.lerp(from[j] ?? 0, target[j] ?? 0, kh);
      lean.R = lean.L = T.MathUtils.lerp(fromLean, TASKS[task].lean, kh);
      setPrima(pose, lean.R);
      if (mannequin) mannequin.rotation.x = lean.L;
      // scoreboard: "?" for both, once the hands have stopped
      const kb = smooth(t, 3.3, 3.9);
      board.material.opacity = kb; board.mesh.visible = kb > .001;
    });
    c.exit(() => { p.frozen = false; });
  },
};
