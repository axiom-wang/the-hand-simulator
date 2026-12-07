import * as T from 'three';
import { Shots, type Context } from './chapter';
import { flex, units } from '../facts';
import { fingers } from '../hands/rig';
import { ReplaySource, WebcamSource } from '../sources/motion';

export class Teleop extends Shots {
  private replay: ReplaySource;
  private camera?: WebcamSource;
  private lastLive = -Infinity;
  private status = '';
  private get episode() {
    return this.ctx.session.episode;
  }
  private columns: string[][] = [];
  private rows: HTMLDivElement[] = [];
  constructor(ctx: Context) {
    super(ctx, [9, 5]);
    this.replay = new ReplaySource(this.s.flex.cfg);
    const names = Object.keys(this.s.flex.control.targets);
    this.columns = fingers.map((f) => names.filter((n) => n.startsWith(f)));
    this.columns[0].unshift(...names.filter((n) => n.startsWith('WR')));
  }
  enter(last = false) {
    super.enter(last && this.episode.frames > 0);
  }
  setAutoplay(on: boolean) {
    super.setAutoplay(on);
    if (this.step === 0) {
      if (on) {
        this.camera?.stop();
        this.camera = undefined;
        this.lastLive = -Infinity;
        this.status = '内置手势回放';
      } else if (!this.camera) this.startCamera();
    }
  }
  startCamera() {
    const camera = new WebcamSource(this.s.flex.cfg);
    this.camera = camera;
    this.status = '等待摄像头 · 先播放内置手势';
    const unsub = camera.subscribe((j) => this.s.flex.control.setPose(j));
    this.cleanup.push(() => {
      unsub();
      camera.stop();
      if (this.camera === camera) this.camera = undefined;
    });
    void camera
      .start(() => {
        this.lastLive = performance.now();
        this.status = '摄像头手势';
      })
      .then(() => {
        if (this.camera === camera && this.lastLive === -Infinity) this.status = '举起一只手 · 内置手势回放';
      })
      .catch(() => {
        if (this.camera === camera) this.status = '内置手势回放';
      });
  }
  shot() {
    if (this.step === 0) {
      this.episode.frames = 0;
      this.episode.elapsed = 0;
      this.lastLive = -Infinity;
      this.rows = [];
      this.status = '内置手势回放';
      this.ui.show(
        this.ui.copy(
          '遥操作　/　训练数据',
          '动作成为数据',
          '人戴上手套做一遍，机器手同步执行，动作就成了训练数据。',
          '<span id="source" class="hint"></span>',
        ) +
          `<aside class="panel stream"><div class="kicker">关节轨迹</div><div class="stream-head">时间 (${units.milliseconds})　 腕 / 拇 · 食 · 中 · 无名 · 小　 触觉 (${units.force})</div><div class="waterfall"></div></aside>`,
        '原理示意 · 触觉模拟。现场实际数据采集使用数据手套和 SDK 录制。',
      );
      this.cleanup.push(this.replay.subscribe((j) => this.s.flex.control.setPose(j)));
      if (!this.auto) this.startCamera();
    } else {
      const previous = this.ui.root.querySelector('.stream')?.cloneNode(true) as HTMLElement | undefined;
      this.ui.show(
        this.ui.copy('遥操作　/　EPISODE', '一条操作数据', '人手的一次操作，成为一条训练样本。') +
          `<aside class="panel episode"><div class="kicker">操作记录</div><div><b>${this.episode.elapsed.toFixed(1)}</b> ${units.seconds}</div><div><b>${this.episode.frames}</b> 帧</div><span>关节 ${flex.active.value} 维 · 触觉（模拟）</span></aside>`,
        '原理示意 · 现场实际数据采集使用数据手套和 SDK 录制。',
      );
      if (previous) {
        this.ui.el('#content').append(previous);
        const fold = previous.animate(
          [
            { opacity: 1, transform: 'scaleY(1)' },
            { opacity: 0, transform: 'scaleY(.04)' },
          ],
          { duration: 520, fill: 'forwards' },
        );
        fold.onfinish = () => previous.remove();
        this.cleanup.push(() => {
          fold.cancel();
          previous.remove();
        });
        this.ui
          .el('.episode')
          .animate([{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 1 }], { duration: 740 });
      }
    }
  }
  animate(dt: number) {
    const h = this.s.flex;
    this.s.single(
      h,
      this.time,
      this.step === 0 ? 1.65 : 1.74,
      new T.Vector3(0.005, 0.208, -0.015),
      0.015,
      -0.18,
      -1.18,
    );
    if (this.step === 1) {
      h.pose('curl');
      return;
    }
    const live = performance.now() - this.lastLive < 750;
    if (!live) this.replay.tick(this.time * 1000);
    this.ui.el('#source').textContent = live
      ? this.status
      : this.status === '摄像头手势'
        ? '未见手部 · 内置手势回放'
        : this.status;
  }
  afterPose(dt: number) {
    if (this.step !== 0) return;
    const h = this.s.flex;
    this.episode.elapsed += dt;
    this.episode.frames++;
    const box = this.ui.el('.waterfall');
    let row = this.rows.length >= 20 ? this.rows.pop()! : undefined;
    if (!row) {
      row = document.createElement('div');
      for (let i = 0; i < 7; i++) row.append(document.createElement('span'));
    }
    const j = h.control.values,
      fields = [
        Math.round(this.episode.elapsed * 1000).toString(),
        ...this.columns.map((group) => group.map((n) => j[n].toFixed(1)).join(' ')),
        (Math.abs(j.FF2 + j.MF2) * 0.6).toFixed(1),
      ];
    fields.forEach((value, i) => (row.children[i].textContent = value));
    box.prepend(row);
    this.rows.unshift(row);
  }
}
