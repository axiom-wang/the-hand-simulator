import { chapters } from '../personas';
import { type Fact } from '../facts';
import { type Session } from '../state';
import { config } from '../config';

export const brandName = 'XYNOVA';
export const brand = () => '<span class="brand">' + brandName + '</span>';
export const metrics = (facts: Fact[]) =>
  '<div class="metrics">' +
  facts
    .map((f) => `<div title="${f.source}"><strong>${f.value}</strong><span>${f.label}</span></div>`)
    .join('') +
  '</div>';
export const keys = [
  ['→ / Space / PageDown', '下一步'],
  ['← / PageUp', '上一步'],
  ['1–7', '跳到章节'],
  ['P', '选择客户身份'],
  ['R', '本章循环播放'],
  ['B', '黑屏 / 恢复'],
  ['H', '隐藏 / 显示界面'],
  ['F', '全屏'],
  ['?', '按键帮助'],
  ['Esc', '回到待机'],
  ['+ / −', '添加 / 取下砝码'],
  ['S', '打印收尾总结'],
];
export class View {
  root = document.querySelector<HTMLElement>('#overlay')!;
  constructor() {
    document.documentElement.style.setProperty('--accent', config.accent);
    this.root.innerHTML = `<header>${brand()}<span class="brand-cn">曦诺未来</span><span class="edition">灵巧手产品展示</span></header>
    <section id="content"></section><aside id="value"></aside><small id="tag"></small>
    <footer><span id="page"></span><div id="track"></div><span id="auto"></span><button id="help-btn" aria-label="按键帮助">?</button></footer>
    <dialog id="help"><h2>讲解员按键</h2><dl>${keys.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl><button>关闭</button></dialog>`;
    this.el('#help-btn').onclick = () => this.help();
    this.el('#help button').onclick = () => this.help();
  }
  el<E extends HTMLElement = HTMLElement>(s: string) {
    return this.root.querySelector<E>(s)!;
  }
  help() {
    const d = this.el<HTMLDialogElement>('#help');
    if (d.open) d.close();
    else d.showModal();
  }
  page(id: number, session: Session, auto: boolean) {
    this.root.dataset.chapter = String(id);
    this.el('#page').innerHTML = `<b>${String(id + 1).padStart(2, '0')}</b> / 07 <i></i> ${chapters[id]}`;
    this.el('#track').innerHTML = chapters
      .map((_, i) => '<i class="' + (i === id ? 'current' : '') + '"></i>')
      .join('');
    this.el('#auto').textContent = auto ? '循环播放' : '';
    this.el('#value').textContent =
      id >= 2 && session.profile.values[id - 2] ? '对您的价值　' + session.profile.values[id - 2] : '';
  }
  show(html: string, tag = '') {
    this.el('#content').innerHTML = html;
    this.el('#tag').textContent = config.illustrationLabels ? tag : '';
    this.el('#content').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: 'ease-out' });
  }
  copy(kicker: string, title: string, body = '', extra = '') {
    return `<article class="copy"><div class="kicker">${kicker}</div><h1>${title}</h1>${body ? '<p>' + body + '</p>' : ''}${extra}</article>`;
  }
  print(s: Session) {
    document.querySelector('#print-sheet')!.innerHTML =
      `${brand()}<h1>灵巧手选型摘要</h1><h2>${s.profile.name}</h2>
    <p>已看章节　${[...s.visited].map((i) => chapters[i]).join(' · ')}</p><p>天平推荐　${s.result || '尚未完成选型'}${s.demoAnswers && s.result ? '（自动演示）' : ''}</p>
    ${metrics(s.profile.facts)}<p>联系人　________________</p><div class="qr">二维码待提供</div>`;
    window.print();
  }
}
