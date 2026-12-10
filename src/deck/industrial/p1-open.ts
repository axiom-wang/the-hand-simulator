// P1 开场. The general deck's opening as it is (Flex 2 opens from a fist, palm
// forward, three claim lines, logo, fingertip dot), plus: when the second line
// "入生产之精微" appears, light-grey production floor lines spread out from under
// the hand like ink (floor-lines.ts). They stay on the stage until P12.
import { pages } from '../pages';
import type { Page } from '../pages';
import { smooth } from '../engine';
import { floorLines } from './floor-lines';

const general = pages.find(p => p.id === 'p1')!;
const SECOND_LINE = .8;     // data-at of the second claim line
const SPREAD = 2.8;         // seconds for the ink to spread out

export const p1: Page = {
  ...general,
  id: 'i1', chapter: '1', title: '开场 · 品牌主张',
  // No brand gradient here: the production floor lines spread over the stage, and the VI keeps the logo off busy backgrounds.
  theme: undefined,
  notes: '不说话，等三行品牌主张出完。第一行出现时指尖亮起橙色：之后整场橙色都代表力和感知。\n第二行"入生产之精微"出现时，手下面的地面浮出浅灰的产线地坪线，像墨水晕开。这些线一直留到"从一个工位开始"，是整场搭产线的地基。\n开口第一句："今天主要讲第二句：灵巧手怎么进产线。"',
  html: c => general.html(c) + '<p class="src"><span></span><em>示意</em></p>',
  enter(c) {
    general.enter(c);
    const fl = floorLines(c, 0);
    // The camera settles a little higher and further back so the floor is readable.
    const base = { target: [0, .17, 0] as [number, number, number], az: .16, shift: 300 };
    c.look({ ...base, el: .13, dist: 1.02 }, 3.4);
    c.at(c.textStart + SECOND_LINE, () => c.look({ ...base, el: .28, dist: 1.5 }, 3.2));
    // The ink follows the second line; → pressed mid-reveal (revealAll) finishes it at once.
    c.every(() => {
      // First the part the camera sees (about 3 m round the hand), then the rest out of view.
      const u = (c.t - c.textStart - SECOND_LINE) / SPREAD;
      fl.setReveal(smooth(u, 0, 1) * .17 + smooth(u, 1, 3.5) * .83);
    });
  },
};
