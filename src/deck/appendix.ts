import type { Competitors } from './pages';

const tabs = ['A1 完整竞品对比', 'A2 数据来源', 'A3 Synca XFS 对比 Sharpa Droid D01'];
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function renderAppendix(c: Competitors, tab: number) {
  const head = `<header><p class="kicker"><i></i>附录<span>/</span>APPENDIX</p>
    <nav>${tabs.map((t, i) => `<button data-tab="${i}" class="${i === tab ? 'on' : ''}">${t}</button>`).join('')}</nav>
    <button class="close" aria-label="关闭附录">A · 关闭</button></header>`;
  let body = '';
  if (tab === 0) {
    body = `<table class="full"><thead><tr><th></th>${c.columns.map(col => `<th class="${col.ours ? 'ours' : ''}"><small>${col.maker}</small>${col.name}</th>`).join('')}</tr></thead>
      <tbody>${c.rows.map(r => `<tr><th>${r.label}</th>${r.values.map((v, j) => `<td class="${c.columns[j].ours ? 'ours' : ''}">${esc(v)}</td>`).join('')}</tr>`).join('')}
      <tr class="best"><th>${c.bestFor.label}</th>${c.bestFor.values.map((v, j) => `<td class="${c.columns[j].ours ? 'ours' : ''}">${esc(v)}</td>`).join('')}</tr></tbody></table>
      <p class="note">${esc(c.footnote.replace('，完整对比与来源见附录（按 A 键）', ''))}。重量按部件范围报，负载按工况报：口径不同的数字不直接横比。</p>`;
  } else if (tab === 1) {
    body = `<div class="sources">${c.sources.map(s => `<section><h3>${s.product}</h3><ul>${s.items.map(i => `<li><b>${esc(i.label)}</b><span>${esc(i.url)}</span></li>`).join('')}</ul></section>`).join('')}</div>
      <p class="note">网页资料获取日期：${c.sourcesRetrieved}。曦诺产品参数以最新版产品手册为准。</p>`;
  } else {
    body = `<table class="full two"><thead><tr><th></th>${c.synca.columns.map((col, i) => `<th class="${i === 0 ? 'ours' : ''}">${col}</th>`).join('')}</tr></thead>
      <tbody>${c.synca.rows.map(r => `<tr><th>${r.label}</th>${r.values.map((v, j) => `<td class="${j === 0 ? 'ours' : ''}">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
      <p class="note">来源：Synca XFS 用户手册 V1.3；Sharpa D01 官网规格与用户手册（获取于 ${c.sourcesRetrieved}）。</p>`;
  }
  return `<div class="sheet">${head}<div class="body">${body}</div><footer>← → 切换　·　A 关闭</footer></div>`;
}
