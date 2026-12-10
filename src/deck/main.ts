import './deck.css';
import * as T from 'three';
import { Stage, W, H, MODELS, type Model } from './engine';
import { type Ctx, type Competitors, type Contact } from './pages';
import { pages, chapterIndex, variantQuery, deckTitle, prepare, variant } from './deck-set';
import { renderAppendix, appendixTabs } from './appendix';
import { renderModelAppendix, modelTabs } from './model/appendix';
import { presenter } from './presenter';
import { logoSvg, markDataUrl } from '../brand/logo';

/** Appendix (A key) of this variant: renderer and number of tabs. */
const appendixSet: { render: (c: Competitors, tab: number) => string; tabs: number } =
  variant === 'model' ? { render: renderModelAppendix, tabs: modelTabs.length } : { render: renderAppendix, tabs: appendixTabs };

const params = new URLSearchParams(location.search);
if (params.has('presenter')) {
  presenter();
} else {
  void boot();
}

async function boot() {
  document.title = deckTitle;
  setFavicon();
  document.body.innerHTML = `<div class="frame"><div class="deck">
    <canvas aria-label="三维舞台：拖动旋转，滚轮缩放"></canvas>
    <div class="labels"></div><div class="layer"></div>
    <video class="fallback" muted playsinline></video>
    <div class="appendix" hidden></div>
    <div class="pager"></div>
    <div class="loading">${logoSvg()}<span>正在载入三维舞台…</span><i><em></em></i></div>
  </div></div>`;
  const $ = <E extends HTMLElement = HTMLElement>(s: string) => document.querySelector<E>(s)!;
  const deck = $('.deck'), layer = $('.layer'), labelsEl = $('.labels'), pager = $('.pager');
  const stage = new Stage($<HTMLCanvasElement>('canvas'));
  const fit = () => {
    const s = Math.min(innerWidth / W, innerHeight / H);
    deck.style.transform = `translate(-50%,-50%) scale(${s})`;
    stage.setPixelRatio(s);
  };
  addEventListener('resize', fit); fit();

  const [comp, contact] = await Promise.all([
    fetch('./deck/competitors.json').then(r => r.json()) as Promise<Competitors>,
    fetch('./deck/contact.json').then(r => r.json()) as Promise<Contact>,
  ]);
  // contact.json gives image paths relative to the deck folder ("media/…"): next to the HTML in the offline
  // package, under ./deck/ when served from public/
  if (!(window as unknown as { __XYNOVA_DATA__?: unknown }).__XYNOVA_DATA__)
    for (const k of ['photo', 'qr'] as const) if (contact[k] && !/^(\.|\/|[a-z]+:)/i.test(contact[k]!)) contact[k] = './deck/' + contact[k];
  // Brand fonts must be ready before canvas textures (model hall, labels) are drawn.
  await Promise.all(['300 20px', '400 20px', '500 20px', '700 20px'].flatMap(w => [document.fonts.load(w + ' "Noto Sans SC"', '曦诺'), document.fonts.load(w + ' "Altone Variable"', 'Xy0')])).catch(() => {});
  await stage.load(n => { $('.loading em').style.width = (n / 3 * 100) + '%'; });
  await prepare(stage);
  $('.loading').classList.add('done');

  // ── page lifecycle ──
  let index = 0, beat = 0, beatStart = 0, pageTime = 0;
  let timers: { time: number; fn: () => void; done?: boolean }[] = [];
  let ticks: ((dt: number) => void)[] = [];
  let labels: { el: HTMLElement; target: T.Object3D | (() => T.Vector3 | null) }[] = [];
  let owned: T.Object3D[] = [];
  let exits: (() => void)[] = [];
  const channel = new BroadcastChannel('xynova-deck');
  const started = Date.now();

  const ctx: Ctx = {
    stage, a: stage.actors, t: 0, beat: 0, layer, comp, contact, textStart: 0,
    at(time, fn) { timers.push({ time, fn }); },
    every(fn) { ticks.push(fn); },
    label(target, html, cls = '') {
      const el = document.createElement('div'); el.className = 'label ' + cls; el.innerHTML = `<div class="in">${html}</div>`;
      labelsEl.append(el); labels.push({ el, target }); return el;
    },
    add(obj, parent) { (parent ?? stage.fx).add(obj); owned.push(obj); return obj; },
    exit(fn) { exits.push(fn); },
    revealAll() { ctx.textStart = Math.min(ctx.textStart, pageTime - 60); },
    cast(places, dur = 1.4) {
      for (const m of MODELS) {
        const a = stage.actors[m];
        a.place(places[m] ?? null, dur);
        if (!places[m]) { a.spin = 0; }
        a.disc.visible = false;
      }
    },
    look(cam, dur = 1.6) { const d = stage.look(cam, dur); ctx.textStart = Math.max(ctx.textStart, d * .85); return d; },
  };

  function clearPage() {
    exits.forEach(f => f()); exits = [];
    timers = []; ticks = []; owned.forEach(o => o.removeFromParent()); owned = [];
    labels.forEach(l => l.el.remove()); labels = [];
    for (const a of Object.values(stage.actors)) { a.spin = 0; a.frozen = false; a.showHand(true); a.set({}); }
  }
  function show(i: number, b = 0) {
    index = Math.max(0, Math.min(pages.length - 1, i));
    clearPage();
    const page = pages[index];
    pageTime = 0; beat = 0; beatStart = 0;
    Object.assign(ctx, { t: 0, beat: 0, textStart: 0 });
    layer.className = 'layer ' + page.id;
    if (page.theme) deck.dataset.theme = page.theme; else delete deck.dataset.theme;
    layer.innerHTML = page.html(ctx);
    page.enter(ctx);
    while (beat < b) advanceBeat();
    pager.innerHTML = `<span>${String(index + 1).padStart(2, '0')}</span> / ${pages.length}`;
    fallback.load();
    broadcast();
  }
  function advanceBeat() {
    beat++; ctx.beat = beat; beatStart = pageTime;
    pages[index].beat?.(ctx, beat);
    broadcast();
  }
  function next() {
    const page = pages[index];
    const textClock = pageTime - ctx.textStart;
    if (page.revealEnd && textClock >= 0 && textClock < page.revealEnd) { ctx.revealAll(); return; }
    if (beat < (page.beats ?? 0)) { advanceBeat(); return; }
    if (index < pages.length - 1) show(index + 1);
  }
  function prev() { if (beat > 0) show(index, beat - 1); else if (index > 0) show(index - 1); }
  function broadcast() { channel.postMessage({ type: 'state', index, beat, started }); }
  channel.onmessage = e => {
    const m = e.data;
    if (m.type === 'hello') broadcast();
    if (m.type === 'next') next();
    if (m.type === 'prev') prev();
    if (m.type === 'go') show(m.index);
  };

  // ── text timing: [data-at] / [data-until] / [data-beat] / [data-beat-hide] ──
  function updateText() {
    layer.querySelectorAll<HTMLElement>('[data-beat]').forEach(el => el.classList.toggle('on', beat >= Number(el.dataset.beat)));
    layer.querySelectorAll<HTMLElement>('[data-beat-hide]').forEach(el => el.classList.toggle('off', beat >= Number(el.dataset.beatHide)));
    layer.querySelectorAll<HTMLElement>('[data-at]').forEach(el => {
      const scope = el.closest<HTMLElement>('[data-beat]');
      const clock = scope ? (beat >= Number(scope.dataset.beat) ? pageTime - beatStart - .6 : -1) : pageTime - ctx.textStart;
      const at = Number(el.dataset.at), until = el.dataset.until ? Number(el.dataset.until) : Infinity;
      el.classList.toggle('in', clock >= at && clock < until);
    });
  }
  const tmp = new T.Vector3();
  function updateLabels() {
    for (const l of labels) {
      let p: T.Vector3 | null; let visible = true;
      if (l.target instanceof T.Object3D) {
        p = l.target.getWorldPosition(tmp);
        l.target.traverseAncestors(o => { if (!o.visible) visible = false; });
        if (!l.target.visible) visible = false;
      } else p = l.target();
      if (!p) { l.el.style.display = 'none'; continue; }
      const s = stage.project(p);
      l.el.style.display = visible && !s.behind ? '' : 'none';
      l.el.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px)`;
    }
  }

  // ── fallback videos (V): media/fallback/pNN.mp4 recorded per page ──
  const fallbackEl = $<HTMLVideoElement>('.fallback');
  const fallback = {
    on: false,
    load() {
      if (!this.on) return;
      fallbackEl.src = `media/fallback/${pages[index].id}.mp4`;
      fallbackEl.currentTime = 0; void fallbackEl.play().catch(() => {});
    },
    toggle() {
      this.on = !this.on; deck.classList.toggle('video-mode', this.on);
      if (this.on) this.load(); else { fallbackEl.pause(); fallbackEl.removeAttribute('src'); }
    },
  };
  fallbackEl.onerror = () => { if (fallback.on) toast('本页没有兜底视频（media/fallback/' + pages[index].id + '.mp4）'); };

  // ── appendix (A) ──
  const appendix = $('.appendix');
  let tab = 0;
  function renderTab() { appendix.innerHTML = appendixSet.render(comp, tab); }
  function toggleAppendix() { appendix.hidden = !appendix.hidden; if (!appendix.hidden) renderTab(); }

  function toast(msg: string) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; deck.append(t);
    setTimeout(() => t.remove(), 2600);
  }

  addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (!appendix.hidden) {
      if (k === 'a' || k === 'A' || k === 'Escape') toggleAppendix();
      else if (k === 'ArrowRight' || k === 'PageDown' || k === ' ') { tab = (tab + 1) % appendixSet.tabs; renderTab(); }
      else if (k === 'ArrowLeft' || k === 'PageUp') { tab = (tab + appendixSet.tabs - 1) % appendixSet.tabs; renderTab(); }
      else if (/^[1-9]$/.test(k) && Number(k) <= appendixSet.tabs) { tab = Number(k) - 1; renderTab(); }
      e.preventDefault(); return;
    }
    if (k === 'ArrowRight' || k === 'PageDown' || k === ' ' || k === 'Enter') next();
    else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'Backspace') prev();
    else if (k === 'r' || k === 'R') show(index, beat);
    else if (k === 'a' || k === 'A') toggleAppendix();
    else if (k === 's' || k === 'S') window.open(location.pathname + '?presenter' + variantQuery,'xynova-presenter', 'width=1180,height=760');
    else if (k === 'v' || k === 'V') { fallback.toggle(); toast(fallback.on ? '兜底视频模式' : '实时 3D 模式'); }
    else if (k === 'f' || k === 'F') { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen(); }
    else if (/^[0-9]$/.test(k)) { const i = chapterIndex(k); if (i >= 0) show(i); }
    else return;
    e.preventDefault();
  });
  appendix.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
    if (b) { tab = Number(b.dataset.tab); renderTab(); }
    if ((e.target as HTMLElement).closest('.close')) toggleAppendix();
  });

  // Debug / recording hooks.
  Object.assign(window, { deck: { show, next, prev, get index() { return index; }, get time() { return pageTime; }, stage, pages } });

  const start = Number(params.get('p') ?? 1) - 1;
  show(Number.isFinite(start) ? start : 0);

  function step(dt: number) {
    pageTime += dt; ctx.t = pageTime;
    for (const tm of timers) if (!tm.done && pageTime >= tm.time) { tm.done = true; tm.fn(); }
    for (const f of ticks) f(dt);
    if (!fallback.on) stage.update(dt);
    updateText(); updateLabels();
  }
  /** Debug / recording: advance the deck by fixed steps, independent of rAF. */
  let paused = false;
  (window as unknown as { deck: Record<string, unknown> }).deck.advance = (seconds: number, fps = 30) => {
    paused = true;
    for (let i = 0; i < Math.round(seconds * fps); i++) step(1 / fps);
    return pageTime;
  };
  (window as unknown as { deck: Record<string, unknown> }).deck.resume = () => { paused = false; };
  (window as unknown as { deck: Record<string, unknown> }).deck.go = async (i: number, t: number, beats = 0) => {
    show(i); paused = true;
    for (let k = 0; k < beats; k++) { for (let j = 0; j < 10; j++) step(.05); next(); }
    for (let j = 0; j < Math.round(t * 20); j++) step(.05);
    await new Promise(r => setTimeout(r, 1200));
    return pageTime;
  };
  let last = performance.now();
  stage.renderer.setAnimationLoop(now => {
    const dt = Math.min(.1, Math.max(0, (now - last) / 1000)); last = now;
    if (!paused) step(dt);
  });
}

function setFavicon() {
  let link = document.querySelector<HTMLLinkElement>('link[rel=icon]');
  if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.append(link); }
  link.href = markDataUrl();
}

export type { Model };
