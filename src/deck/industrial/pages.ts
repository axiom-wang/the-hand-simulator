// Industrial-customer deck (deck.html?v=industrial). Design:
// 01_产品/工业客户介绍PPT_3D设计方案.md. One line per page: a page still under
// construction is a stub(); replace that line with the page's import when built.
import './industrial.css';
import { pages as general, type Page } from '../pages';
import { persistent } from './persist';
import { stub } from './stub';
import { p2 } from './p2-line';
import { p3 } from './p3-ring';
import { p4 } from './p4-factory';
import { p5 } from './p5-lineup';
import { p1 } from './p1-open';
import { p11 } from './p11-customer';
import { p12 } from './p12-roadmap';
import { p13 } from './p13-close';
import { p8 } from './p8-station';
import { p9 } from './p9-interface';
import { p10 } from './p10-showroom';
import { p7 } from './p7-sense';

export { prepareIndustrial } from './assets';

export const industrialPages: Page[] = [
  p1,
  p2,
  p3,
  p4,
  p5,
  stub('i6', '6', '06', '性能', '手轻、扛得住、用得久'),
  p7,
  p8,
  p9,
  p10,
  p11,
  p12,
  p13,
  // Appendix A2: Prima 1, the general deck's two Prima 1 pages as they are (after the closing page).
  ...appendixPrima(),
].map(persistent);

function appendixPrima(): Page[] {
  return general.filter(p => p.id === 'p8' || p.id === 'p9')
    .map(p => ({
      ...p, chapter: '', title: '附录 A2 · ' + p.title, // ids kept: page CSS keys on them
      // On screen too: the kicker's page number (08 / 09 of the general deck) becomes 附录 A2.
      html: c => p.html(c).replace(/(<p class="kicker"><i><\/i>)\d+(<span>)/, '$1附录 A2$2'),
    }));
}
