// Which page set this window shows. The general customer deck is the default;
// `?v=industrial` opens the industrial-customer deck on the same stage.
import { pages as general, type Page } from './pages';
import { industrialPages, prepareIndustrial } from './industrial/pages';
import type { Stage } from './engine';

export const variant: 'general' | 'industrial' = new URLSearchParams(location.search).get('v') === 'industrial' ? 'industrial' : 'general';
export const pages: Page[] = variant === 'industrial' ? industrialPages : general;
/** Query suffix that keeps the variant when opening the speaker view. */
export const variantQuery = variant === 'industrial' ? '&v=industrial' : '';
export const deckTitle = variant === 'industrial' ? '曦诺未来 · 工业客户介绍' : '曦诺未来 · 客户介绍';
/** Extra loading after the three rigs (industrial assets and clips). */
export const prepare = (stage: Stage) => variant === 'industrial' ? prepareIndustrial(stage) : Promise.resolve();
/** Number keys → first page of each chapter. */
export const chapterIndex = (key: string) => pages.findIndex(p => p.chapter === key);
