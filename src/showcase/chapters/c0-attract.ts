import { brandName } from '../ui/view';
import { Shots } from './chapter';
import type { Context } from './chapter';
export class Attract extends Shots {
  constructor(ctx: Context) {
    super(ctx, [Infinity]);
  }
  shot() {
    for (const h of [this.s.flex, this.s.prima]) h.pose('point', true);
    this.ui.show(
      `<div class="hero"><div class="kicker">FLEX 2 × PRIMA 1</div><h1>皮与骨</h1><p id="line"></p></div>
    <div class="caption left"><b>Prima 1</b>全关节直驱</div><div class="caption right"><b>Flex 2</b>仿生感知</div>`,
      '皮肤结构示意',
    );
    this.animate();
  }
  animate() {
    this.s.pair(this.time + 3.8);
    const lines = [
      '一只穿上了皮肤，去感受世界。',
      '一只脱掉了皮肤，让世界看清它。',
      brandName + '　Flex 2 × Prima 1',
    ];
    const line = this.ui.el('#line');
    line.textContent = lines[Math.floor(this.time / 5) % 3];
    line.style.opacity = String(
      Math.min(1, (5 - (this.time % 5)) * 2, this.time < 0.6 ? 1 : (this.time % 5) * 2),
    );
  }
}
