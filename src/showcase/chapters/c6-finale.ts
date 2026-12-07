import { Shots, type Context } from './chapter';
import { company } from '../facts';
import { brand } from '../ui/view';
export class Finale extends Shots {
  constructor(ctx: Context) {
    super(ctx, [15]);
  }
  shot() {
    for (const h of [this.s.flex, this.s.prima]) h.pose('point', true);
    this.ui.show(
      '<div class="center"><div class="kicker">曦诺未来　/　全栈自研自产</div><h2 id="parts"></h2></div><div class="flash"></div><div class="finale-brand">' +
        brand() +
        '</div><span class="print-hint hint">S　打印选型摘要</span>',
      '皮肤结构示意',
    );
    this.animate();
  }
  animate() {
    const t = this.time;
    const a = Math.min(1, t / 3),
      b = Math.min(1, Math.max(0, (8 - t) / 3));
    this.s.pair(Math.max(0, 8 - t), t >= 8);
    for (const h of [this.s.flex, this.s.prima]) {
      const spread = Math.sin((a * b * Math.PI) / 2);
      h.explode(spread * 0.73);
      const framing = 1 - 0.2 * spread;
      h.group.scale.multiplyScalar(framing);
      h.group.position.multiplyScalar(framing);
      h.group.position.y += spread * 0.01;
      h.group.updateMatrixWorld(true);
      h.group.visible = t < 10.8;
    }
    if (t >= 10.8) this.s.spark.visible = false;
    const parts = this.ui.el('#parts');
    parts.textContent = company.value
      .split('、')
      .slice(0, Math.floor(t / 0.68) + 1)
      .join('、');
    this.ui.el('.center').style.opacity = String(Math.min(1, Math.max(0, 8 - t)));
    const flash = this.ui.el('.flash'),
      phase = Math.max(0, t - 8.1);
    flash.style.opacity = String(Math.min(1, phase * 2) * Math.max(0, 1 - (phase - 1.6) / 1.4));
    const radius =
      phase < 1.8
        ? Math.min(2, 0.015 + phase * phase * 0.63)
        : 2 * Math.max(0, 1 - (phase - 1.8) / 1.25) ** 2;
    flash.style.transform = 'scale(' + radius + ')';
    this.ui.el('.finale-brand').style.opacity = String(Math.min(1, Math.max(0, t - 10.4)));
  }
}
