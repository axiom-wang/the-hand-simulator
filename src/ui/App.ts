import * as THREE from 'three';
import { Game } from '../app/Game';
import { h, icon, mount, unmount } from './dom';
import { Callouts, type CalloutSpec } from './callouts';
import { drawPreview } from './preview';
import { ABOUT, CONTROL_HINT, HUMAN_REF, MOUSE_LEGEND, SENSING_LABEL } from './content';
import { HAND_SPECS } from '../hands/specs';
import { HAND_ORDER, type HandId } from '../hands/types';
import type { RobotHand } from '../hands/RobotHand';
import { TASKS, loadRecords, saveRecord, taskById } from '../tasks/registry';
import type { GaugeModel, HudModel, TaskId, TaskResult } from '../tasks/Task';
import { audio } from '../audio/audio';
import { clamp } from '../core/math';
import { makePoster, makeReportPoster } from './poster';
import { Recorder } from './recorder';

type Screen = 'title' | 'calibrate' | 'menu' | 'play' | 'result';

const _v = new THREE.Vector3();

function handPoint(hand: RobotHand, kind: 'tip' | 'palm' | 'wrist' | 'grasp') {
  return () => {
    hand.root.updateMatrixWorld(true);
    if (kind === 'wrist') {
      const a = hand.anchors.get('cable');
      return a ? _v.setFromMatrixPosition(a.matrixWorld).clone() : null;
    }
    if (kind === 'grasp') {
      const a = hand.anchors.get('grasp');
      return a ? _v.setFromMatrixPosition(a.matrixWorld).clone() : null;
    }
    const link = kind === 'tip' ? hand.links.filter((l) => l.tip).slice(-1)[0] ?? hand.links.find((l) => l.tip) : hand.links.find((l) => l.palm);
    if (!link) return null;
    const s = link.spheres[Math.floor(link.spheres.length / 2)];
    return s.c.clone().applyMatrix4(link.node.matrixWorld);
  };
}

const SHOWCASE_NOTES: Record<HandId, [string, string][]> = {
  pincer: [['铝制夹爪', 'μ 0.35 · 无触觉'], ['伺服电机 · 丝杠', '120 N'], ['1 DOF', '一个念头：夹']],
  soft: [['硅胶气腔', 'μ 1.1 · 柔顺'], ['气压驱动', '0–60 kPa'], ['1 DOF', '三指共用一条气路']],
  bionic: [['橡胶指垫', 'μ 0.72'], ['6 个微型电机', '连杆耦合 12 关节'], ['6 DOF', '每指一个电机']],
  tendon: [['指尖触觉', '0.05 N 分辨率'], ['腱绳传动', '20 个电机'], ['20 DOF', '最接近人手']],
};

export class App {
  readonly game: Game;
  private root: HTMLElement;
  private screen: Screen | null = null;
  private el: HTMLElement | null = null;
  private overlay: HTMLElement | null = null;
  private callouts: Callouts;
  private taskId: TaskId = 'egg';
  private handId: HandId = 'bionic';
  private hudRefs: Record<string, HTMLElement> = {};
  private lastHud = '';
  private toastTimer = 0;
  private sensorShown = 0;
  private sensorT = 0;
  private recorder: Recorder;
  private resultData: TaskResult | null = null;
  private calib = { seen: 0, fist: false, open: false, done: false };

  constructor(canvas: HTMLCanvasElement, root: HTMLElement) {
    this.root = root;
    this.game = new Game(canvas);
    this.callouts = new Callouts(this.game.stage.camera);
    root.append(this.callouts.el);
    this.recorder = new Recorder(canvas, this.game.input.camera.video);
    this.game.onFrame = (dt) => this.frame(dt);
    this.game.onAfterRender = () => this.recorder.frame();
    this.game.onToast = (t, tone) => this.toast(t, tone);
    this.game.onResult = (r) => this.showResult(r);
    window.addEventListener('keydown', (e) => this.key(e));
    canvas.addEventListener('pointermove', (e) => {
      if (this.screen === 'title' || this.screen === 'menu') {
        this.game.stage.parallax.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
      }
    });
    document.addEventListener('pointerdown', () => audio.unlock(), { once: false });
  }

  start() {
    this.go('title');
  }

  /* ───────────────────────── routing ───────────────────────── */
  private go(s: Screen) {
    unmount(this.el);
    this.callouts.visible = true;
    this.closeOverlay();
    this.screen = s;
    this.callouts.set([]);
    this.game.stage.parallax.set(0, 0);
    if (s === 'title') this.el = this.buildTitle();
    if (s === 'calibrate') this.el = this.buildCalibrate();
    if (s === 'menu') this.el = this.buildMenu();
    if (s === 'play') this.el = this.buildHud();
    if (s === 'result') return;
    mount(this.root, this.el!);
  }

  private showcase(target: { x: number; y: number }, dist: number, handX = 0.0) {
    const g = this.game;
    if (g.mode === 'task') g.stopTask();
    g.setHand(this.handId, false);
    g.showcase.x = handX;
    g.showcase.y = 0.1;
    g.showcase.auto = true;
    g.stage.setShot({ target: new THREE.Vector3(target.x, target.y, 0), distance: dist, yaw: 0, pitch: 0.2, fov: 30 });
    g.stage.drift = 1;
    g.stage.focusShadow(new THREE.Vector3(handX, 0, 0), 0.4);
  }

  private setShowcaseCallouts() {
    const hand = this.game.hand;
    const notes = SHOWCASE_NOTES[this.handId];
    const kinds: ('tip' | 'palm' | 'wrist')[] = ['tip', 'palm', 'wrist'];
    const specs: CalloutSpec[] = notes.map(([t, s], i) => ({
      anchor: handPoint(hand, kinds[i]),
      text: t,
      sub: s,
      dx: i === 1 ? -150 : 150,
      dy: i === 0 ? -50 : i === 1 ? 10 : 40,
    }));
    this.callouts.set(specs);
  }

  /* ───────────────────────── title ───────────────────────── */
  private buildTitle() {
    this.handId = 'tendon';
    const wide = window.innerWidth > 860;
    this.showcase({ x: wide ? -0.13 : -0.05, y: wide ? 0.17 : 0.33 }, wide ? 0.78 : 1.25, 0);
    this.game.showcase.spin = 0.22;
    if (wide) setTimeout(() => this.screen === 'title' && this.setShowcaseCallouts(), 900);
    const camBtn = h('button.btn.primary.hit', { onclick: () => this.startCamera() }, h('span', '开启摄像头'), h('span.k', 'CAMERA'), h('span.arrow', '→'));
    const mouseBtn = h('button.btn.ghost.hit', { onclick: () => this.startMouse() }, h('span', '用鼠标玩'), h('span.k', 'MOUSE'));
    const supported = !!navigator.mediaDevices?.getUserMedia;
    if (!supported) camBtn.setAttribute('disabled', '');
    return h(
      'div.screen.title',
      h('div.corner.tl', h('span', h('b', 'THE HAND SIMULATOR')), h('span', '一个关于手的实验')),
      h('div.corner.tr.hit', h('a.chip', { href: './xynova.html' }, '灵巧手资产库 ↗'), h('button.chip', { onclick: () => this.showAbout() }, '关于 ABOUT'), this.soundChip()),
      h(
        'div.left',
        h('div.label.rv', 'N°00 — 给人类的灵巧手测验'),
        h('h1.rv.d1', '给你一只', h('br'), '机械手'),
        h('div.en.rv.d2', 'THE HAND SIMULATOR'),
        h('p.lead.rv.d3', '用你的手，操控一只机械手。去做那些你三岁就会、机器人却仍在学习的小事。'),
        h('div.actions.hit.rv.d4', camBtn, mouseBtn),
        h('div.note.rv.d5', h('span.dot'), supported ? '摄像头画面只在你的设备上处理，不会上传。' : '当前浏览器不支持摄像头，请使用鼠标模式。'),
      ),
      h('div.toc.rv.d6', ...TASKS.map((t) => h('div', h('span', t.meta.index + ' ' + t.meta.titleEn), t.meta.title))),
      h('div.corner.bl', h('span', '用 WebGL · MediaPipe · Rapier 构建')),
      h('div.corner.br', h('span', '2026')),
    );
  }

  private soundChip() {
    const chip = h('button.chip', { onclick: () => {
      audio.setMuted(!audio.muted);
      chip.innerHTML = audio.muted ? '声音 OFF' : '声音 ON';
    } }, audio.muted ? '声音 OFF' : '声音 ON');
    return chip;
  }

  private async startCamera() {
    await audio.unlock();
    audio.ui('confirm');
    this.game.input.setMode('camera');
    this.go('calibrate');
    try {
      await this.game.input.camera.start();
    } catch {
      const msg = this.game.input.camera.state === 'denied' ? '没有获得摄像头权限。你可以在浏览器地址栏重新授权，或先用鼠标玩。' : '摄像头或手部模型加载失败。你可以先用鼠标玩。';
      const p = this.el?.querySelector('.calib p');
      if (p) p.textContent = msg;
      const h2 = this.el?.querySelector('.calib h2');
      if (h2) h2.textContent = '摄像头不可用';
    }
  }

  private startMouse() {
    audio.unlock();
    audio.ui('confirm');
    this.game.input.setMode('mouse');
    this.go('menu');
  }

  /* ───────────────────────── calibrate ───────────────────────── */
  private buildCalibrate() {
    this.calib = { seen: 0, fist: false, open: false, done: false };
    this.handId = 'tendon';
    const wide = window.innerWidth > 860;
    this.showcase({ x: wide ? -0.14 : 0, y: wide ? 0.17 : 0.3 }, wide ? 0.72 : 1.1, 0);
    const canvas = h('canvas') as HTMLCanvasElement;
    this.hudRefs = { calibCanvas: canvas };
    const steps = h('div.steps', h('div', h('i'), '看见手'), h('div', h('i'), '握拳'), h('div', h('i'), '张开'));
    this.hudRefs.steps = steps;
    const title = h('h2', '举起一只手');
    const p = h('p', '掌心朝向屏幕，离摄像头大约一臂远。');
    this.hudRefs.calibTitle = title;
    this.hudRefs.calibText = p;
    return h(
      'div.screen.calib',
      h(
        'div.box',
        h('div.label', '校准 CALIBRATION'),
        h('div.cam', canvas),
        title,
        p,
        steps,
        h('div.skip.hit', h('button.chip', { onclick: () => this.go('menu') }, '跳过 SKIP'), ' ', h('button.chip', { onclick: () => { this.game.input.camera.stop(); this.startMouse(); } }, '改用鼠标')),
      ),
    );
  }

  private frameCalibrate(dt: number) {
    const cam = this.game.input.camera;
    const c = this.hudRefs.calibCanvas as HTMLCanvasElement;
    if (c) drawPreview(c, cam, { dim: 0.1 });
    const st = this.hudRefs.steps?.children;
    if (!st) return;
    if (cam.state === 'requesting') this.hudRefs.calibText.textContent = '请允许浏览器使用摄像头。';
    else if (cam.state === 'loading') this.hudRefs.calibText.textContent = '正在加载手部模型…';
    if (cam.state !== 'running') return;
    if (this.calib.seen === 0 && !cam.present) this.hudRefs.calibText.textContent = '掌心朝向屏幕，离摄像头大约一臂远。';
    const m = cam.measurement;
    if (cam.present && m) {
      this.calib.seen += dt;
      // mirror the player's real hand on the showcase robot
      this.game.setShowcasePose((p) => {
        p.flex.set(m.pose.flex);
        p.abd.set(m.pose.abd);
        p.curl.set(m.pose.curl);
        p.thumbOpp = m.pose.thumbOpp;
        p.pinchDist = m.pose.pinchDist;
        p.grip = m.pose.grip;
      });
      if (this.game.hand.chirality !== m.chirality) this.game.hand.setChirality(m.chirality);
      this.game.showcase.spin = 0;
      this.game.showcase.yaw *= 0.95;
    }
    const ok = (i: number, v: boolean) => st[i].classList.toggle('ok', v);
    ok(0, this.calib.seen > 0.4);
    if (this.calib.seen > 0.4 && m) {
      if (!this.calib.fist) {
        this.hudRefs.calibTitle.textContent = '很好。现在握拳。';
        this.hudRefs.calibText.textContent = '看看那只机械手——它正在模仿你。';
        if (m.pose.grip > 0.62) {
          this.calib.fist = true;
          audio.ui('tick');
        }
      } else if (!this.calib.open) {
        this.hudRefs.calibTitle.textContent = '再张开。';
        if (m.pose.grip < 0.22) {
          this.calib.open = true;
          audio.ui('tick');
        }
      } else if (!this.calib.done) {
        this.calib.done = true;
        this.hudRefs.calibTitle.textContent = '已连接。';
        this.hudRefs.calibText.textContent = '上下左右移动手 = 移动机械手；靠近或远离屏幕 = 前后。';
        audio.success();
        this.game.input.recalibrate();
        setTimeout(() => this.screen === 'calibrate' && this.go('menu'), 1500);
      }
    }
    ok(1, this.calib.fist);
    ok(2, this.calib.open);
  }

  /* ───────────────────────── menu ───────────────────────── */
  private buildMenu() {
    if (this.handId === 'tendon' && !localStorage.getItem('ths.hand')) this.handId = 'bionic';
    const stored = localStorage.getItem('ths.hand') as HandId | null;
    if (stored && HAND_ORDER.includes(stored)) this.handId = stored;
    const wide = window.innerWidth > 860;
    this.showcase({ x: 0, y: wide ? 0.17 : 0.22 }, wide ? 0.8 : 1.05, 0);
    this.game.showcase.spin = 0.35;
    this.game.showcase.auto = true;
    const tasks = h('div.tasks.hit');
    const hands = h('div.hands.hit');
    const go = h('div.go.hit');
    const matrix = h('table.matrix');
    const render = () => {
      tasks.replaceChildren(
        h('h3.label', '任务 TASK'),
        ...TASKS.map((t) => {
          const rec = loadRecords()[`${t.meta.id}:${this.handId}`];
          const row = h(
            `button.row${t.meta.id === this.taskId ? '.on' : ''}`,
            {
              onclick: () => {
                if (this.taskId === t.meta.id) return this.startTask();
                this.taskId = t.meta.id;
                audio.ui('select');
                render();
              },
              onmouseenter: () => audio.ui('hover'),
            },
            h('span.i', t.meta.index),
            h('span.t', t.meta.title, h('small', t.meta.titleEn)),
            h('span.r', rec ? rec.record : '—'),
            h('div.d', h('p', t.meta.goal), h('p', h('span', '人类'), t.meta.human), h('p', h('span', '机器'), t.meta.robot)),
          );
          return row;
        }),
      );
      const s = HAND_SPECS[this.handId];
      const ctrl = CONTROL_HINT[this.handId][this.game.input.mode];
      hands.replaceChildren(
        h('h3.label', '机械手 HAND'),
        h(
          'div.hand-tabs',
          ...HAND_ORDER.map((id) =>
            h(
              `button${id === this.handId ? '.on' : ''}`,
              {
                onclick: () => {
                  if (id === this.handId) return;
                  this.handId = id;
                  localStorage.setItem('ths.hand', id);
                  audio.ui('swap');
                  this.game.setHand(id, false);
                  if (window.innerWidth > 860) this.setShowcaseCallouts();
                  render();
                },
              },
              h('b', HAND_SPECS[id].name),
              h('span', HAND_SPECS[id].code),
            ),
          ),
        ),
        h(
          'div.spec',
          h('div.head', h('div', h('div.code', `${s.code} · ${s.nameEn}`), h('div.kind', s.kind)), h('div.dof', h('div.big', String(s.dof)), h('div.label', '自由度 DOF'))),
          h(
            'table',
            h('tr', h('td', '驱动'), h('td', s.drive)),
            h('tr', h('td', '握力'), h('td', `${s.gripN} N${s.form === 'anthro' ? ' / 指' : ''}`, bar(Math.log10(s.gripN + 1) / Math.log10(121)))),
            h('tr', h('td', '响应'), h('td', `${s.responseMs} ms`, bar(1 - s.responseMs / 700))),
            h('tr', h('td', '感知'), h('td', s.sensingLabel)),
            h('tr', h('td', '摩擦'), h('td', `μ ${s.friction}`, bar(s.friction / 1.2))),
          ),
          h('blockquote', s.quote),
          h('div.control', ctrl),
          h('div.human', h('b', HUMAN_REF.title), h('br'), HUMAN_REF.line),
        ),
      );
      const t = taskById(this.taskId);
      const anyRecord = Object.keys(loadRecords()).length > 0;
      go.replaceChildren(
        h('button.btn.ghost.small', { onclick: () => this.go('title') }, '← 返回'),
        ...(anyRecord ? [h('button.btn.ghost.small', { onclick: () => this.openReport() }, '能力矩阵海报')] : []),
        h('button.btn.primary', { onclick: () => this.startTask() }, h('span', `开始 ${t.meta.index} ${t.meta.title}`), h('span.k', s.code), h('span.arrow', '→')),
      );
      // capability matrix
      const recs = loadRecords();
      const scored = TASKS.filter((t) => t.meta.id !== 'free');
      matrix.replaceChildren(
        h('tr', h('th', '能力矩阵'), ...scored.map((t) => h('th', t.meta.index))),
        ...HAND_ORDER.map((id) =>
          h('tr', h('th', HAND_SPECS[id].code), ...scored.map((t) => {
            const r = recs[`${t.meta.id}:${id}`];
            return h(`td${r?.success ? '.has' : ''}${id === this.handId && t.meta.id === this.taskId ? '.cur' : ''}`, r ? (r.success ? '●' : '○') : '·');
          })),
        ),
      );
    };
    render();
    if (wide) setTimeout(() => this.screen === 'menu' && this.setShowcaseCallouts(), 700);
    return h(
      'div.screen.menu',
      h('div.corner.tl', h('span', h('b', '工作台')), h('span', 'WORKBENCH')),
      h('div.corner.tr.hit', h('span', this.game.input.mode === 'camera' ? '● 摄像头' : '○ 鼠标'), this.soundChip()),
      tasks,
      hands,
      matrix,
      go,
    );
  }

  /* ───────────────────────── play ───────────────────────── */
  private startTask() {
    audio.ui('confirm');
    localStorage.setItem('ths.hand', this.handId);
    const entry = taskById(this.taskId);
    this.game.setHand(this.handId, false);
    this.game.startTask(entry.create());
    this.lastHud = '';
    this.go('play');
  }

  private buildHud() {
    const meta = this.game.task!.meta;
    const r: Record<string, HTMLElement> = {};
    r.obj = h('div.obj');
    r.hint = h('div.hint');
    r.metrics = h('div.metrics');
    r.gauge = h('div.gauge');
    r.toast = h('div.toast');
    r.actions = h('div.actions.hit');
    r.share = h('button.iconbtn', { title: '生成海报 [P]', html: icon.share, onclick: () => this.openPoster(this.game.task?.shareable ?? undefined) });
    r.share.style.display = 'none';
    const handsel = h(
      'div.handsel',
      ...HAND_ORDER.map((id, i) =>
        h(`button${id === this.game.handId ? '.on' : ''}`, { title: `${HAND_SPECS[id].kind} [${['F1', 'F2', 'F3', 'F4'][i]}]`, onclick: () => this.swapHand(id) }, HAND_SPECS[id].code),
      ),
    );
    r.handsel = handsel;
    const rec = h('button.iconbtn.rec', { title: '录制片段 [R]', html: icon.rec, onclick: () => this.toggleRec() });
    r.rec = rec;
    const tools = h(
      'div.tools.hit',
      handsel,
      r.share,
      rec,
      this.game.input.mode === 'camera' ? h('button.iconbtn', { title: '重新居中 [C]', html: icon.center, onclick: () => this.game.input.recalibrate() }) : null,
      h('button.iconbtn', { title: '暂停 [Esc]', html: icon.pause, onclick: () => this.pause() }),
    );
    let corner: HTMLElement;
    if (this.game.input.mode === 'camera') {
      const c = h('canvas') as HTMLCanvasElement;
      r.preview = c;
      r.lost = h('div.lost', '未检测到手');
      r.camStatus = h('span.label');
      corner = h('div.preview', h('div.frame', c, r.lost), h('div.status', h('span.label', '你'), r.camStatus));
    } else if (matchMedia('(pointer: coarse)').matches) {
      // touch: drag anywhere to move, vertical slider to grip
      const fill = h('i');
      const slider = h('div.touchgrip.hit', h('span.label', '握力'), fill);
      const set = (e: PointerEvent) => {
        const rc = slider.getBoundingClientRect();
        const v = clamp(1 - (e.clientY - rc.top) / rc.height, 0, 1);
        this.game.input.mouse.touchGrip = v;
        fill.style.height = `${v * 100}%`;
      };
      slider.addEventListener('pointerdown', (e) => {
        slider.setPointerCapture(e.pointerId);
        set(e);
      });
      slider.addEventListener('pointermove', (e) => {
        if (slider.hasPointerCapture(e.pointerId)) set(e);
      });
      corner = slider;
    } else {
      corner = h('div.legend', ...MOUSE_LEGEND.map(([a, b]) => h('div', a, h('kbd', b))));
    }
    this.hudRefs = r;
    // live sensor callout attached to the hand
    this.setLiveCallouts();
    return h(
      'div.screen.hud',
      h('div.task', h('div.label', `${meta.index} — ${meta.title} `, h('b', meta.titleEn)), r.obj, r.hint, r.actions),
      tools,
      r.metrics,
      r.gauge,
      corner,
      r.toast,
    );
  }

  private setLiveCallouts() {
    const hand = this.game.hand;
    this.callouts.set([{ anchor: handPoint(hand, 'grasp'), text: '', dx: 120, dy: -70, live: true }]);
  }

  private swapHand(id: HandId) {
    if (id === this.game.handId) return;
    this.handId = id;
    localStorage.setItem('ths.hand', id);
    this.game.setHand(id, true);
    setTimeout(() => this.setLiveCallouts(), 350);
    this.hudRefs.handsel?.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', HAND_ORDER[i] === id));
    this.toast(`${HAND_SPECS[id].code} · ${CONTROL_HINT[id].short}`, 'neutral');
  }

  private framePlay(dt: number) {
    const g = this.game;
    const task = g.task;
    if (!task) return;
    const model = task.hud();
    this.renderHud(model, dt);
    const r = this.hudRefs;
    r.share.style.display = task.shareable ? '' : 'none';
    if (task.actions) {
      const acts = task.actions();
      const sig = acts.map((a) => a.label + (a.key ?? '')).join('|');
      if (r.actions.dataset.sig !== sig) {
        r.actions.dataset.sig = sig;
        r.actions.replaceChildren(...acts.map((a) => h(`button.chip${a.key ? '.on' : ''}`, { onclick: () => a.run() }, a.label, a.key ? h('span', `[${a.key}]`) : null)));
      }
    }
    if (r.preview) {
      drawPreview(r.preview as HTMLCanvasElement, g.input.camera);
      r.lost.classList.toggle('on', !g.input.camera.present);
      r.camStatus.textContent = `${Math.round(g.input.camera.fps)} FPS`;
    }
    // live readout next to the hand
    const hand = g.hand;
    const s = hand.spec;
    let text = '';
    let hot = false;
    if (s.sensing === 'none') {
      const j = hand.joints[0];
      const gap = (0.0435 - j.q) * 2 * 1000 + 3;
      text = `开口 ${gap.toFixed(1)} mm`;
    } else if (s.sensing === 'pressure') {
      text = `气压 ${(hand.actuators[0].pos * 60).toFixed(0)} kPa`;
    } else if (s.sensing === 'current') {
      text = `≈ ${this.sensorShown.toFixed(1)} N`;
      hot = this.sensorShown > 8;
    } else {
      const f = hand.chains.map((c) => c.sensed);
      const max = Math.max(...f);
      text = max > 0.02 ? f.map((x) => x.toFixed(1)).join(' · ') + ' N' : '0.0 N';
      hot = max > 5;
    }
    this.callouts.update(0, text, s.code, hot);
  }

  private renderHud(m: HudModel, dt: number) {
    const r = this.hudRefs;
    if (!r.obj) return;
    if (r.obj.textContent !== m.objective) r.obj.textContent = m.objective;
    // for the first seconds, teach this hand's control mapping
    const g = this.game;
    const early = g.task && g.task.elapsed < 7 ? CONTROL_HINT[g.handId][g.input.mode] : '';
    const hint = m.hint ?? early;
    if (r.hint.textContent !== hint) r.hint.textContent = hint;
    const key = JSON.stringify(m.metrics) + JSON.stringify(m.progress);
    if (key !== this.lastHud) {
      this.lastHud = key;
      r.metrics.replaceChildren(
        ...m.metrics.map((x) => h(`div.metric${x.alert ? '.alert' : ''}`, h('div.label', x.label), h('div.v', x.value))),
        ...(m.progress ? [h('div.metric', h('div.label', m.progress.label ?? '进度'), h('div.progress', ...Array.from({ length: m.progress.max }, (_, i) => h(`i${i < m.progress!.value ? '.on' : ''}`))))] : []),
      );
    }
    this.renderGauge(m.gauge ?? null, dt);
  }

  /** Displays what the hand's own sensors would report — not the ground truth. */
  private renderGauge(gm: GaugeModel | null, dt: number) {
    const el = this.hudRefs.gauge;
    if (!gm) {
      el.style.display = 'none';
      return;
    }
    el.style.display = '';
    const hand = this.game.hand;
    const sensing = hand.spec.sensing;
    // sensor model
    this.sensorT += dt;
    let shown = gm.value;
    let unit = gm.unit;
    let blind = false;
    let label = `${gm.label} · ${SENSING_LABEL[sensing]}`;
    if (sensing === 'current') {
      if (this.sensorT > 0.12) {
        this.sensorT = 0;
        const noisy = gm.value + (Math.random() - 0.5) * 1.6 + (gm.value > 0 ? 0.4 : 0);
        this.sensorShown = Math.max(0, Math.round(noisy * 2) / 2);
      }
      shown = this.sensorShown;
    } else if (sensing === 'pressure') {
      shown = hand.actuators[0].pos * 60;
      unit = 'kPa';
    } else if (sensing === 'none') {
      blind = true;
    }
    const max = sensing === 'pressure' ? 60 : gm.max;
    const sig = `${sensing}|${gm.max}|${gm.zones.length}`;
    if (el.dataset.sig !== sig) {
      el.dataset.sig = sig;
      el.className = `gauge${blind ? ' blind' : ''}`;
      const track = h('div.track');
      if (sensing !== 'pressure') for (const z of gm.zones) track.append(h(`div.zone.${z.kind}`, { style: `left:${(z.from / max) * 100}%;width:${((z.to - z.from) / max) * 100}%` }));
      track.append(h('div.fill'), h('div.needle'));
      if (blind) track.append(h('div.nosensor', 'NO FORCE SENSOR — 看不见的力'));
      const ticks = h('div.ticks', ...[0, 0.25, 0.5, 0.75, 1].map((t) => h('span', `${Math.round(t * max)}`)));
      el.replaceChildren(h('div.top', h('span.label'), h('span.val')), track, ticks);
    }
    (el.querySelector('.top .label') as HTMLElement).textContent = label;
    const val = el.querySelector('.top .val') as HTMLElement;
    val.innerHTML = blind ? '—<small>N</small>' : `${shown.toFixed(1)}<small>${unit}</small>`;
    const pct = clamp(shown / max, 0, 1) * 100;
    (el.querySelector('.fill') as HTMLElement).style.width = `${pct}%`;
    (el.querySelector('.needle') as HTMLElement).style.left = `${pct}%`;
  }

  private toast(text: string, tone: 'neutral' | 'bad' | 'good' = 'neutral') {
    const t = this.hudRefs.toast;
    if (!t) return;
    t.textContent = text;
    t.className = `toast on ${tone}`;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.remove('on'), 1400);
  }

  /* ───────────────────────── pause / result / overlays ───────────────────────── */
  private pause() {
    if (this.screen !== 'play' || this.overlay) return;
    this.game.paused = true;
    audio.ui('back');
    const t = this.game.task!.meta;
    const legend = this.game.input.mode === 'camera'
      ? [['移动', '移动你的手'], ['前后', '靠近 / 远离屏幕'], ['抓取', CONTROL_HINT[this.game.handId].short], ['重新居中', 'C'], ['换手', 'F1–F4 或右上角'], ['录制', 'R']]
      : [...MOUSE_LEGEND, ['换手', 'F1–F4'], ['录制', 'R']];
    this.openOverlay(
      h(
        'div.screen.sheet.hit',
        h(
          'div.box',
          h('div.label', `已暂停 — ${t.index} ${t.title}`),
          h('h2', t.goal),
          h('div.grid', ...legend.map(([a, b]) => h('div', h('span', a), h('span', b)))),
          h(
            'div.acts',
            h('button.btn.primary', { onclick: () => this.resume() }, '继续', h('span.k', 'ESC')),
            h('button.btn.ghost', { onclick: () => { this.resume(); this.game.restartTask(); } }, '重来'),
            h('button.btn.ghost', { onclick: () => this.go('menu') }, '回到工作台'),
          ),
        ),
      ),
    );
  }

  private resume() {
    this.closeOverlay();
    this.game.paused = false;
  }

  private openOverlay(el: HTMLElement) {
    this.closeOverlay(false);
    this.overlay = mount(this.root, el);
  }

  private closeOverlay(restore = true) {
    if (this.overlay) unmount(this.overlay, 300);
    this.overlay = null;
    if (restore && this.screen === 'play' && this.el?.classList.contains('dim')) {
      this.el.classList.remove('dim');
      this.callouts.visible = true;
      if (this.game.task) this.game.stage.setShot(this.game.task.shot());
    }
  }

  private showResult(r: TaskResult) {
    this.resultData = r;
    const g = this.game;
    const isNew = saveRecord(g.task!.meta.id, g.handId, { score: r.score, record: r.record, success: r.success });
    if (this.recorder.recording) setTimeout(() => this.toggleRec(), 1800);
    setTimeout(() => {
      if (this.screen !== 'play') return;
      this.el?.classList.add('dim');
      this.callouts.visible = false;
      // reframe so the finished scene sits in the left half, beside the card
      if (window.innerWidth > 860) {
        const shot = g.task!.shot();
        const focus = g.hp.graspPoint().clone();
        focus.y = Math.max(0.05, Math.min(focus.y, 0.12));
        const right = new THREE.Vector3(Math.cos(shot.yaw), 0, -Math.sin(shot.yaw));
        g.stage.setShot({ target: focus.addScaledVector(right, shot.distance * 0.2), distance: shot.distance * 0.92 });
      }
      const idx = TASKS.findIndex((t) => t.meta.id === g.task!.meta.id);
      const next = TASKS[(idx + 1) % TASKS.length];
      const card = h(
        'div.card.hit',
        h('div.label', `${g.task!.meta.index} — ${g.task!.meta.title} · ${HAND_SPECS[g.handId].code}${isNew ? ' · 新纪录' : ''}`),
        h('div.grade', r.grade),
        h('div.gradeEn', r.gradeEn),
        h('div.headline', h('span.label', r.headlineLabel), h('span.v', r.headline)),
        h('table', ...r.stats.map(([a, b]) => h('tr', h('td', a), h('td', b)))),
        h('p.insight', r.insight),
        h(
          'div.acts',
          h('button.btn.primary.small', { onclick: () => this.openPoster() }, '生成海报', h('span.k', 'SHARE')),
          h('button.btn.ghost.small', { onclick: () => { this.closeOverlay(); this.game.restartTask(); } }, '再来一次'),
          h('button.btn.ghost.small', { onclick: () => { this.closeOverlay(); const i = HAND_ORDER.indexOf(this.game.handId); this.swapHand(HAND_ORDER[(i + 1) % 4]); this.game.restartTask(); } }, '换一只手'),
          TASKS.length > 1 ? h('button.btn.ghost.small', { onclick: () => { this.taskId = next.meta.id; this.closeOverlay(); this.startTask(); } }, `下一个：${next.meta.title} →`) : null,
          h('button.btn.ghost.small', { onclick: () => this.go('menu') }, '工作台'),
        ),
      );
      this.openOverlay(h('div.screen.result', card));
    }, 900);
  }

  private async openPoster(override?: TaskResult) {
    const r = override ?? this.resultData;
    const g = this.game;
    if (!r || !g.task) return;
    audio.ui('shutter');
    const url = await makePoster({ stage: g.stage, result: r, task: g.task.meta, hand: g.hand.spec, video: g.input.mode === 'camera' ? g.input.camera.video : null });
    const prev = this.overlay;
    prev?.classList.remove('in');
    const back = () => {
      unmount(el, 300);
      if (prev) prev.classList.add('in');
    };
    const el = mount(
      this.root,
      h(
        'div.screen.poster.hit',
        { onclick: (e: Event) => e.target === el && back() },
        h(
          'div.box',
          h('img', { src: url, alt: 'poster' }),
          h(
            'div.side',
            h('div.label', '分享海报 POSTER'),
            h('p', '保存这张图，发给那个觉得“这有什么难的”的朋友。'),
            h('a.btn', { href: url, download: `hand-simulator-${g.task.meta.id}-${g.hand.spec.code}.png` }, '保存图片', h('span.arrow', '↓')),
            h('button.btn', { onclick: back }, '关闭', h('span.k', 'ESC')),
          ),
        ),
      ),
    );
  }

  private async openReport() {
    audio.ui('shutter');
    const scored = TASKS.filter((t) => t.meta.id !== 'free');
    const recs = loadRecords();
    const url = await makeReportPoster({
      stage: this.game.stage,
      tasks: scored.map((t) => ({ index: t.meta.index, title: t.meta.title })),
      hands: HAND_ORDER.map((id) => ({ code: HAND_SPECS[id].code, name: HAND_SPECS[id].kind, dof: HAND_SPECS[id].dof })),
      cell: (hi, ti) => {
        const r = recs[`${scored[ti].meta.id}:${HAND_ORDER[hi]}`];
        return r ? { done: r.success, text: r.record } : null;
      },
    });
    const el = mount(
      this.root,
      h(
        'div.screen.poster.hit',
        { onclick: (e: Event) => e.target === el && unmount(el, 300) },
        h(
          'div.box',
          h('img', { src: url, alt: 'report' }),
          h(
            'div.side',
            h('div.label', '能力矩阵 REPORT'),
            h('p', '四只机械手，五件小事。只有一行是满的。'),
            h('a.btn', { href: url, download: 'hand-simulator-matrix.png' }, '保存图片', h('span.arrow', '↓')),
            h('button.btn', { onclick: () => unmount(el, 300) }, '关闭', h('span.k', 'ESC')),
          ),
        ),
      ),
    );
  }

  private showAbout() {
    audio.ui('select');
    this.openOverlay(
      h(
        'div.screen.sheet.hit',
        h(
          'div.box',
          h('div.label', 'ABOUT'),
          h('h2', ABOUT.title),
          ...ABOUT.body.map((p) => h('p', p)),
          h('div.acts', h('button.btn.primary', { onclick: () => this.closeOverlay() }, '好', h('span.k', 'ESC'))),
        ),
      ),
    );
  }

  private toggleRec() {
    const btn = this.hudRefs.rec;
    if (this.recorder.recording) {
      this.recorder.stop().then((url) => {
        if (!url) return;
        const a = h('a', { href: url, download: `hand-simulator-${Date.now()}.${this.recorder.ext}` }) as HTMLAnchorElement;
        a.click();
        this.toast('片段已保存', 'good');
      });
      btn?.classList.remove('on');
    } else {
      const ok = this.recorder.start(audio.stream(), this.game.task ? `${this.game.task.meta.index} ${this.game.task.meta.title} · ${this.game.hand.spec.code}` : '');
      if (ok) {
        btn?.classList.add('on');
        this.toast('● 录制中', 'bad');
      } else this.toast('此浏览器不支持录制', 'neutral');
    }
  }

  /* ───────────────────────── loop & keys ───────────────────────── */
  private frame(dt: number) {
    if (this.screen === 'calibrate') this.frameCalibrate(dt);
    if (this.screen === 'play') this.framePlay(dt);
    this.callouts.frame();
  }

  private key(e: KeyboardEvent) {
    if (e.code === 'Escape') {
      if (document.querySelector('.poster.in')) {
        (document.querySelector('.poster .side button') as HTMLElement)?.click();
        return;
      }
      if (this.overlay && this.screen === 'play' && this.game.paused) return this.resume();
      if (this.overlay) return this.closeOverlay();
      if (this.screen === 'play') return this.pause();
      if (this.screen === 'menu') return this.go('title');
    }
    if (this.screen !== 'play' || this.overlay) return;
    const fk = ['F1', 'F2', 'F3', 'F4'].indexOf(e.code);
    if (fk >= 0) {
      e.preventDefault();
      this.swapHand(HAND_ORDER[fk]);
    }
    if (e.code === 'KeyC') this.game.input.recalibrate();
    if (e.code === 'KeyP' && this.game.task?.shareable) this.openPoster(this.game.task.shareable);
    if (e.code === 'KeyG' && this.game.task?.actions) {
      const a = this.game.task.actions().find((x) => x.key === 'G');
      a?.run();
    }
    if (e.code === 'KeyR' && !e.metaKey && !e.ctrlKey) this.toggleRec();
    if (e.code === 'Enter' && this.game.task?.done) this.game.restartTask();
  }
}

function bar(v: number) {
  return h('span.bar', h('i', { style: `width:${clamp(v, 0.04, 1) * 100}%` }));
}
