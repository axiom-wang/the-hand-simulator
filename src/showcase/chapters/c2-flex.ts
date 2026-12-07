import * as T from 'three';
import { Shots, type Context } from './chapter';
import { flex, demo, numberOf, units } from '../facts';
import { config } from '../config';
import { metrics } from '../ui/view';
import { sensor, tendons, inertia } from '../stage/diagrams';
import { region } from '../hands/rig';
import { PointerTactileSource } from '../sources/tactile';
import type { TactileFrame } from '../sources/types';
import { PresetSource } from '../sources/motion';
const center = new T.Vector3(0.005, 0.216, -0.018),
  palm = new T.Vector3(0, 0.284, -0.018);
export class FlexChapter extends Shots {
  private tickEffect?: (t: number) => void;
  private pointer?: PointerTactileSource;
  private motion: PresetSource;
  private arrows: T.ArrowHelper[] = [];
  private autoPress = false;
  constructor(ctx: Context) {
    super(ctx, [4, 5, 5, 5, 9, 10, 7, 6]);
    this.motion = new PresetSource(this.s.flex.cfg);
  }
  shot() {
    const h = this.s.flex,
      i = this.step;
    this.tickEffect = undefined;
    this.pointer = undefined;
    this.autoPress = false;
    let html = '',
      tag = '皮肤结构示意';
    if (i === 0) html = this.ui.copy('FLEX 2　/　皮', 'Flex 2', '仿生全能　智控稳行');
    if (i >= 1 && i <= 3) {
      const fact = [flex.depth, flex.zones, flex.pitch][i - 1];
      html = this.ui.copy(
        'FLEX 2　/　多模态感知',
        ['看', '靠近', '摸'][i - 1],
        '看、靠近、摸，三种感知集成在一只手上。',
        `<div class="reading">${fact.value}</div><span class="hint">${fact.label}</span>`,
      );
      if (i < 3) {
        const effect = sensor(h, i === 2);
        this.own(effect.group, h.group);
        this.tickEffect = effect.tick;
      } else h.skin.grid.value = 1;
    }
    if (i === 4) {
      html = this.ui.copy(
        'FLEX 2　/　驱动结构',
        '皮下的肌腱',
        '力量来自小臂里的微型电缸，通过腱绳带动手指。',
        `<div class="reading">${flex.palm.value}</div><span class="hint">手掌重量</span>`,
      );
      tag = '结构示意，非实际布局';
      const effect = tendons(h);
      this.own(effect.group, h.group);
      this.tickEffect = effect.tick;
      this.cleanup.push(this.motion.subscribe((j) => h.control.setPose(j)));
    }
    if (i === 5) {
      html =
        this.ui.copy(
          'FLEX 2　/　全掌触觉',
          '会发光的皮肤',
          `最小能感觉到 ${flex.touch.value}，大约 ${demo.lightTouch.value}东西压在手上的感觉。`,
          '<span class="hint">在掌面或手指上按住，拖动以改变受力方向。</span>',
        ) +
        '<div class="tactile-readout"><div class="kicker">模拟接触力</div><div class="reading force" id="force"></div><span id="region">等待接触</span></div>';
      tag = '原理示意 · 鼠标模拟触觉';
      this.pointer = new PointerTactileSource(this.s);
      const source = this.pointer;
      this.cleanup.push(() => source.dispose());
      this.arrows = [0, 1].map(() =>
        this.own(
          new T.ArrowHelper(new T.Vector3(0, 0, 1), new T.Vector3(), 0.07, config.accent, 0.015, 0.009),
        ),
      );
      for (const arrow of this.arrows) {
        for (const part of [arrow.line, arrow.cone]) {
          (part.material as T.Material).depthTest = false;
          part.renderOrder = 5;
        }
      }
      this.cleanup.push(source.subscribe((frame) => this.drawContact(frame)));
    }
    if (i === 6) {
      tag = '原理示意 · I = mr²';
      html = this.ui.copy(
        'FLEX 2　/　惯量杠杆',
        '重量放在哪里？',
        `同样的 ${demo.mass.value}，距肘 ${demo.far.value} 与 ${demo.near.value}，转动惯量相差`,
        `<div class="reading">${demo.ratio.value}</div><span class="hint">Flex 2 把动力放到了小臂。</span>`,
      );
      html += '<span id="near" class="distance"></span><span id="far" class="distance"></span>';
      const arm = this.own(inertia());
      this.tickEffect = () => {
        arm.position.x = this.s.aspect * 0.14;
        for (const [id, x, fact] of [
          ['near', 0.0025, demo.near],
          ['far', 0.31, demo.far],
        ] as const) {
          const point = this.s.screen(new T.Vector3(arm.position.x + x, -0.092, 0));
          const el = this.ui.el('#' + id);
          el.textContent = fact.value;
          el.style.left = point.x + 'px';
          el.style.top = point.y + 'px';
        }
      };
    }
    if (i === 7)
      html = `<section class="deck"><div class="kicker">FLEX 2　/　参数</div><h2>感知与可靠</h2>${metrics([flex.axes, flex.palm, flex.life, flex.touch])}</section>`;
    this.ui.show(html, tag);
    this.animate(0);
  }
  drawContact(frame: TactileFrame) {
    const c = frame.contacts[0],
      h = this.s.flex;
    this.ui.el('#force').textContent = (c?.normalForce ?? 0).toFixed(1) + units.force;
    this.ui.el('#region').textContent = c ? (region(c.link) ?? '') : '等待接触';
    h.skin.strength.value = c ? c.normalForce / numberOf(demo.maxPress) : 0;
    this.arrows.forEach((a) => (a.visible = false));
    if (!c) return;
    const node = h.node(c.link),
      p = node.localToWorld(new T.Vector3(...c.local));
    h.skin.heat.value.copy(p);
    const q = node.getWorldQuaternion(new T.Quaternion());
    const dirs = [new T.Vector3(...c.normal), ...(c.tangent ? [new T.Vector3(...c.tangent)] : [])];
    dirs.forEach((dir, i) => {
      if (dir.lengthSq() < 0.0001) return;
      const magnitude = i === 0 ? c.normalForce : Math.min(c.normalForce, dir.length());
      const arrow = this.arrows[i];
      arrow.visible = true;
      arrow.position.copy(p);
      arrow.setDirection(dir.normalize().applyQuaternion(q));
      arrow.setLength(0.035 + 0.018 * magnitude, 0.014, 0.008);
    });
  }
  animate(dt: number) {
    const i = this.step,
      h = this.s.flex,
      t = this.time;
    if (i <= 4)
      this.s.single(
        h,
        t,
        i === 3 ? 2.85 : 1.88,
        i === 3 ? palm : center,
        0.19,
        -0.19,
        i === 0 ? -1.22 : -0.86,
      );
    if (i === 4) {
      h.finish(Math.max(0, 1 - t / 1.6), true);
      const phase = t % 8;
      const poses = ['neutral', 'curl', 'neutral', 'point', 'neutral'];
      this.motion.blend(
        poses[Math.floor(phase / 2)],
        poses[Math.floor(phase / 2) + 1],
        0.5 - 0.5 * Math.cos((Math.PI * (phase % 2)) / 2),
        t * 1000,
      );
    }
    if (i === 5) {
      this.s.single(h, 0, 2.86, palm, 0.065, -0.12, -1.47);
      const pressing = this.auto && t % 6 < 4.3;
      if (pressing && !this.autoPress) {
        const link = h.node('WR2_Link'),
          sensor = h.world('Proximity_Sensor_Link');
        this.pointer!.begin(link.name, link.worldToLocal(sensor).toArray(), [0, -1, 0]);
      } else if (!pressing && this.autoPress) this.pointer!.release();
      this.autoPress = pressing;
      this.pointer!.tick(dt, t * 1000);
    }
    if (i === 6) h.place(h.localAnchor('base_link'), this.s.aspect * 0.14 + 0.31, -0.04, 0.78, -0.32, -1.2);
    if (i === 7) h.place(center, 0, -0.206, 1.34, 1.39, -1.18);
    this.tickEffect?.(t);
  }
}
