import { Shots, type Context } from './chapter';
import { personas } from '../personas';
export class Identity extends Shots {
  constructor(ctx: Context) {
    super(ctx, [12]);
  }
  shot() {
    document.body.dataset.blur = '';
    this.cleanup.push(() => delete document.body.dataset.blur);
    for (const h of [this.s.flex, this.s.prima]) h.pose('point', true);
    this.ui
      .show(`<section class="identity"><div class="kicker">客户身份</div><h1>从您的应用出发</h1><div class="choices">
    ${[1, 2, 3, 4, 5, 0].map((i) => `<button data-persona="${i}"><small>${i ? '0' + i : '→'}</small>${i ? personas[i].name : '通用演示'}</button>`).join('')}</div><span class="hint">点击选择身份，或翻页进入通用演示。</span></section>`, '皮肤结构示意');
    for (const b of this.ui.root.querySelectorAll<HTMLButtonElement>('[data-persona]'))
      b.onclick = () => this.choose(Number(b.dataset.persona));
  }
  choose(i: number) {
    if (i !== this.ctx.session.persona) this.ctx.session.answers = [];
    this.ctx.session.persona = i;
    this.ctx.go(personas[i].order[0]);
  }
  next() {
    this.choose(0);
    return true;
  }
  key(k: string) {
    if (/^[1-5]$/.test(k)) {
      this.choose(Number(k));
      return true;
    }
    return false;
  }
  animate() {
    this.s.pair(this.time);
    this.ui.root
      .querySelectorAll('[data-persona]')
      .forEach((b, i) => b.classList.toggle('selected', this.auto && i === Math.floor(this.time / 2) % 6));
  }
}
