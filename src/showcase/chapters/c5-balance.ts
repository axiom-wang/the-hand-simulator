import * as T from 'three';
import { Shots, type Context } from './chapter';
import { rod, lines } from '../stage/diagrams';
import { prima } from '../facts';
const questions = [
  ['主要用途是什么？', '做研究、训练算法', '装到机器人上干活'],
  ['更需要哪种能力？', '力透明、极致力控', '多种感知集成'],
  ['要集成到整机或机械臂末端吗？', '无需集成', '需要集成'],
  ['特别在意末端重量吗？', '常规考虑', '特别在意'],
];
export class Balance extends Shots {
  private tilt = 0;
  private beam!: T.Group;
  private trays: T.Group[] = [];
  constructor(ctx: Context) {
    super(ctx, [4, 4, 4, 4, 7]);
  }
  enter(last = false) {
    this.tilt = 0;
    super.enter(last && this.ctx.session.answers.length === questions.length);
  }
  shot() {
    const i = this.step,
      s = this.ctx.session;
    if (i < 4) {
      const [q, a, b] = questions[i];
      this.ui.show(
        this.ui.copy(
          '产品选型　/　' + String(i + 1).padStart(2, '0') + ' — 04',
          q,
          '',
          `<div class="options"><button data-answer="-1"><small>A</small>${a}</button><button data-answer="1"><small>D</small>${b}</button></div>`,
        ),
        '皮肤结构示意',
      );
      this.ui.root.querySelectorAll<HTMLButtonElement>('[data-answer]').forEach((b) => {
        b.onclick = () => this.answer(Number(b.dataset.answer));
      });
    } else {
      const result = s.result;
      const copy =
        result === 'Prima 1'
          ? '做研究、训练算法、要极致力控，选 Prima 1。'
          : result === 'Flex 2'
            ? '要装到机器人上干活、要多种感知、要轻，选 Flex 2。'
            : '研发用 Prima 1，部署用 Flex 2。两款都支持 ' + prima.software.value + '。';
      this.ui.show(this.ui.copy('产品选型　/　天平', result || '两条产品路线', copy), '皮肤结构示意');
    }
    this.ui
      .el('#content')
      .insertAdjacentHTML(
        'beforeend',
        '<span class="tray-label" id="left-tray">Prima 1</span><span class="tray-label" id="right-tray">Flex 2</span>',
      );
    const pivot = new T.Vector3(this.s.aspect * 0.195, -0.14, 0);
    this.own(rod(pivot.clone().add(new T.Vector3(0, -0.16, 0)), pivot, 0.012, 0xa6a8aa));
    this.own(
      rod(
        pivot.clone().add(new T.Vector3(-0.085, -0.16, 0)),
        pivot.clone().add(new T.Vector3(0.085, -0.16, 0)),
        0.014,
        0xafb0b1,
      ),
    );
    this.beam = this.own(new T.Group());
    this.beam.position.copy(pivot);
    this.beam.add(rod(new T.Vector3(-0.245, 0, 0), new T.Vector3(0.245, 0, 0), 0.007, 0xc4c6c7));
    this.trays = [-1, 1].map((sign) => {
      const g = this.own(new T.Group());
      const disc = new T.Mesh(
        new T.CylinderGeometry(0.107, 0.087, 0.012, 48),
        new T.MeshStandardMaterial({ color: 0x999b9d, metalness: 0.78, roughness: 0.34 }),
      );
      g.add(
        disc,
        lines(
          [
            new T.Vector3(-0.08, 0, 0),
            new T.Vector3(0, -0.045, 0),
            new T.Vector3(0.08, 0, 0),
            new T.Vector3(0, -0.045, 0),
          ],
          0xd5d5d5,
        ),
      );
      g.userData.side = sign;
      return g;
    });
    this.animate(0);
  }
  answer(value: number) {
    const session = this.ctx.session;
    if (session.answers[this.step] !== value) session.answers.length = this.step;
    session.answers[this.step] = value;
    session.demoAnswers = this.auto;
    this.open(this.step + 1);
  }
  key(k: string) {
    if (this.step < 4 && ['a', 'd'].includes(k.toLowerCase())) {
      this.answer(k.toLowerCase() === 'a' ? -1 : 1);
      return true;
    }
    return false;
  }
  next() {
    if (this.step < 4) {
      const previous = this.ctx.session.answers[this.step];
      if (previous) this.open(this.step + 1);
      else this.ui.el('.options button').focus();
      return true;
    }
    return false;
  }
  setAutoplay(on: boolean) {
    super.setAutoplay(on);
    if (on) {
      this.ctx.session.answers = [];
      this.open(0);
    }
  }
  update(dt: number) {
    if (this.auto && this.step < 4 && this.time + dt >= this.durations[this.step]) {
      this.answer([-1, 1, 1, 1][this.step]);
      return;
    }
    super.update(dt);
  }
  animate(dt: number) {
    const score = this.ctx.session.answers.slice(0, this.step).reduce((a, b) => a + b, 0);
    this.tilt = T.MathUtils.lerp(this.tilt, -score * 0.042, 1 - Math.exp(-dt * 3));
    this.beam.rotation.z = this.tilt;
    this.trays.forEach((g, i) => {
      const sign = g.userData.side;
      const end = this.beam.localToWorld(new T.Vector3(sign * 0.245, 0, 0));
      g.position.copy(end);
      g.position.y += 0.045;
      const point = this.s.screen(end.clone().add(new T.Vector3(0, -0.025, 0)));
      const label = this.ui.el(i === 0 ? '#left-tray' : '#right-tray');
      label.style.left = point.x + 'px';
      label.style.top = point.y + 'px';
      const hand = i === 0 ? this.s.prima : this.s.flex;
      hand.pose('point');
      hand.place(
        new T.Vector3(),
        end.x,
        end.y + 0.055,
        i === 0 ? 1.4 : 0.76,
        sign * 0.15,
        i === 0 ? 1.27 : -1.18,
      );
    });
  }
}
