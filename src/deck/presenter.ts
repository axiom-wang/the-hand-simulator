// Speaker view (S): notes, timer, next page. Synced with the deck window over BroadcastChannel.
import { pages } from './deck-set';

const BUDGET = 15 * 60;

export function presenter() {
  document.title = '演讲者视图 · 曦诺客户介绍';
  document.body.className = 'presenter';
  document.body.innerHTML = `<main>
    <header><b class="clock">00:00</b><span class="budget">/ 15:00</span><span class="pos"></span><button class="reset">计时归零</button></header>
    <section class="now"><p class="tag">当前</p><h1></h1><div class="notes"></div></section>
    <section class="next"><p class="tag">下一页</p><h2></h2><p class="nnotes"></p></section>
    <nav><button data-cmd="prev">← 上一页</button><button data-cmd="next">下一页 →</button></nav>
    <ol class="toc">${pages.map((p, i) => `<li data-i="${i}"><span>${String(i + 1).padStart(2, '0')}</span>${p.title}</li>`).join('')}</ol>
  </main>`;
  const $ = (s: string) => document.querySelector<HTMLElement>(s)!;
  const ch = new BroadcastChannel('xynova-deck');
  let t0 = Date.now(), index = 0, beat = 0;
  ch.onmessage = e => {
    if (e.data.type !== 'state') return;
    ({ index, beat } = e.data);
    const p = pages[index], n = pages[index + 1];
    $('h1').textContent = p.title + (p.beats ? `（第 ${beat + 1} / ${p.beats + 1} 拍）` : '');
    $('.notes').innerHTML = p.notes.split('\n').map(s => `<p>${s}</p>`).join('');
    $('h2').textContent = n ? n.title : '（最后一页）';
    $('.nnotes').textContent = n ? n.notes.split('\n')[0] : '';
    $('.pos').textContent = `${index + 1} / ${pages.length}`;
    document.querySelectorAll('.toc li').forEach((li, i) => li.classList.toggle('on', i === index));
  };
  ch.postMessage({ type: 'hello' });
  $('.reset').onclick = () => { t0 = Date.now(); };
  document.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach(b => b.onclick = () => ch.postMessage({ type: b.dataset.cmd }));
  document.querySelectorAll<HTMLElement>('.toc li').forEach(li => li.onclick = () => ch.postMessage({ type: 'go', index: Number(li.dataset.i) }));
  addEventListener('keydown', (e: KeyboardEvent) => {
    if (['ArrowRight', 'PageDown', ' '].includes(e.key)) ch.postMessage({ type: 'next' });
    else if (['ArrowLeft', 'PageUp'].includes(e.key)) ch.postMessage({ type: 'prev' });
    else return;
    e.preventDefault();
  });
  setInterval(() => {
    const s = Math.floor((Date.now() - t0) / 1000);
    $('.clock').textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    $('.clock').classList.toggle('over', s > BUDGET);
  }, 500);
}
