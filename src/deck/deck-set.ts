// Which page set this window shows. The general customer deck is the default;
// `?v=industrial` opens the industrial-customer deck and `?v=model` the
// model-company deck, all on the same stage.
import { pages as general, type Page } from './pages';
import { industrialPages, prepareIndustrial } from './industrial/pages';
import { modelPages } from './model/pages';
import { devPage } from './model/dev';
import type { Stage } from './engine';

type Variant = 'general' | 'industrial' | 'model';
const query = new URLSearchParams(location.search);
// The offline package of a variant sets window.__XYNOVA_VARIANT__ (file:// can't carry a query).
const requested = query.get('v') ?? (window as unknown as { __XYNOVA_VARIANT__?: string }).__XYNOVA_VARIANT__ ?? null;
export const variant: Variant = requested === 'industrial' || requested === 'model' ? requested : 'general';
// `?v=model&dev` shows only the kit sandbox page (src/deck/model/dev.ts).
export const pages: Page[] =
  variant === 'industrial' ? industrialPages
  : variant === 'model' ? (query.has('dev') ? [devPage] : modelPages)
  : general;
/** Query suffix that keeps the variant when opening the speaker view. */
export const variantQuery = variant === 'general' ? '' : '&v=' + variant;
export const deckTitle =
  variant === 'industrial' ? '曦诺未来 · 工业客户介绍'
  : variant === 'model' ? '曦诺未来 · 模型公司客户介绍'
  : '曦诺未来 · 客户介绍';
/** Extra loading after the three rigs (industrial assets and clips). */
export const prepare = (stage: Stage) => variant === 'industrial' ? prepareIndustrial(stage) : Promise.resolve();
/** Number keys → first page of each chapter. */
export const chapterIndex = (key: string) => pages.findIndex(p => p.chapter === key);
