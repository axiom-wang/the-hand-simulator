// Placeholder for a page that is not built yet: title only, the stage stays empty.
import type { Page } from '../pages';

export function stub(id: string, chapter: string, n: string, kicker: string, title: string): Page {
  return {
    id, chapter, title, notes: '（这一页还在制作）',
    html: () => `<div class="col"><p class="kicker"><i></i>${n}<span>/</span>${kicker}</p><h1 data-at="0">${title}</h1></div>
      <p class="src"><span>页面制作中</span><em>示意</em></p>`,
    enter(c) { c.cast({}); },
  };
}
