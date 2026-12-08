// Which page set this window shows. The general customer deck is the default;
// `?v=industrial` opens the industrial-customer deck and `?v=model` the
// model-company deck, all on the same stage.
import { pages as general, type Page, type Competitors } from './pages';
import { modelPages } from './model/pages';
import { devPage } from './model/dev';
import { renderAppendix } from './appendix';
import { renderModelAppendix, modelTabs } from './model/appendix';

type Variant = 'general' | 'industrial' | 'model';
const query = new URLSearchParams(location.search);
// The offline package of a variant sets window.__XYNOVA_VARIANT__ (file:// can't carry a query).
const requested = query.get('v') ?? (window as unknown as { __XYNOVA_VARIANT__?: string }).__XYNOVA_VARIANT__ ?? null;
export const variant: Variant = requested === 'model' ? 'model' : 'general';
// `?v=model&dev` shows only the kit sandbox page (src/deck/model/dev.ts).
export const pages: Page[] = variant === 'model' ? (query.has('dev') ? [devPage] : modelPages) : general;
/** Query suffix that keeps the variant when opening the speaker view. */
export const variantQuery = variant === 'general' ? '' : '&v=' + variant;
export const deckTitle = variant === 'model' ? '曦诺未来 · 模型公司客户介绍' : '曦诺未来 · 客户介绍';
/** Appendix (A key) of this variant: renderer and number of tabs. */
export const appendix: { render: (c: Competitors, tab: number) => string; tabs: number } =
  variant === 'model' ? { render: renderModelAppendix, tabs: modelTabs.length } : { render: renderAppendix, tabs: 3 };
/** Number keys → first page of each chapter. */
export const chapterIndex = (key: string) => pages.findIndex(p => p.chapter === key);
