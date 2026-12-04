import { loadXynovaHands } from './hands/xynova';
import './styles/main.css';
import { initPhysics } from './physics/world';
import { h, mount, unmount } from './ui/dom';

async function boot() {
  const ui = document.getElementById('ui')!;
  const bar = h('i');
  const status = h('div.label', '正在准备工作台 — LOADING');
  const bootEl = mount(ui, h('div.screen.boot', h('div.inner', status, h('div.bar', bar))));
  const step = (p: number) => (bar.style.width = `${p * 100}%`);
  try {
    step(0.15);
    await Promise.all([initPhysics(), document.fonts?.ready]);
    step(0.45);
    await loadXynovaHands();
    step(0.75);
    const { App } = await import('./ui/App');
    step(0.9);
    const app = new App(document.getElementById('scene') as HTMLCanvasElement, ui);
    (window as unknown as { __app: unknown }).__app = app;
    step(1);
    setTimeout(() => {
      unmount(bootEl, 700);
      app.start();
    }, 250);
  } catch (e) {
    console.error(e);
    status.textContent = '启动失败：你的浏览器可能不支持 WebGL2 / WebAssembly。';
  }
}

boot();
