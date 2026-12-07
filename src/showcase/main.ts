import './ui/style.css';
import { Studio } from './stage/studio';
import { loadRig } from './hands/rig';
import { View } from './ui/view';
import { Session } from './state';
import { Attract } from './chapters/c0-attract';
import { Identity } from './chapters/c1-persona';
import { FlexChapter } from './chapters/c2-flex';
import { PrimaChapter } from './chapters/c3-prima';
import { Teleop } from './chapters/c4-teleop';
import { Balance } from './chapters/c5-balance';
import { Finale } from './chapters/c6-finale';
import type { Context, Shots } from './chapters/chapter';

async function start() {
  const [flex, prima] = await Promise.all([loadRig(true), loadRig(false)]);
  const stage = new Studio(document.querySelector('#stage')!, flex, prima);
  const ui = new View(),
    session = new Session();
  const ctx: Context = { stage, ui, session, go };
  const chapters: Shots[] = [
    new Attract(ctx),
    new Identity(ctx),
    new FlexChapter(ctx),
    new PrimaChapter(ctx),
    new Teleop(ctx),
    new Balance(ctx),
    new Finale(ctx),
  ];
  let id = -1,
    auto = false;
  function go(n: number, last = false) {
    if (id >= 0) chapters[id].exit();
    if (n === 0) session.reset();
    id = n;
    auto = n === 0;
    session.visited.add(id);
    ui.page(id, session, auto);
    chapters[id].enter(last);
    chapters[id].setAutoplay(auto);
    stage.canvas.animate([{ opacity: 0.24 }, { opacity: 1 }], { duration: 500 });
  }
  function move(direction: number) {
    const current = chapters[id];
    if (direction > 0 ? current.next() : current.prev()) return;
    if (id === 0) {
      go(1);
      return;
    }
    const route = session.route;
    const nearby = direction > 0 ? route.find((n) => n > id) : [...route].reverse().find((n) => n < id);
    const index = route.indexOf(id);
    const dest = index < 0 ? nearby : route[index + direction];
    go(dest ?? 0, direction < 0);
  }
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key,
      lower = key.toLowerCase();
    if (e.repeat && !['+', '-', '='].includes(key)) return;
    if (lower === 'b') {
      document.body.classList.toggle('black');
      return;
    }
    if (key === 'Escape') {
      if (ui.el<HTMLDialogElement>('#help').open) ui.help();
      document.body.classList.remove('clean', 'black');
      go(0);
      e.preventDefault();
      return;
    }
    if (document.body.classList.contains('black')) return;
    if (key === '?') {
      ui.help();
      e.preventDefault();
      return;
    }
    if (ui.el<HTMLDialogElement>('#help').open) return;
    if (chapters[id].key(key)) {
      e.preventDefault();
      return;
    }
    if (e.target instanceof HTMLInputElement && ['ArrowLeft', 'ArrowRight'].includes(key)) return;
    if (['ArrowRight', ' ', 'PageDown'].includes(key)) {
      e.preventDefault();
      move(1);
    } else if (['ArrowLeft', 'PageUp'].includes(key)) {
      e.preventDefault();
      move(-1);
    } else if (/^[1-7]$/.test(key)) go(Number(key) - 1);
    else if (lower === 'p') go(1);
    else if (lower === 'r') {
      auto = !auto;
      chapters[id].setAutoplay(auto);
      ui.page(id, session, auto);
    } else if (lower === 'h') document.body.classList.toggle('clean');
    else if (lower === 'f')
      void (
        document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
      ).catch(() => {});
    else if (lower === 's' && id === 6) ui.print(session);
  });
  go(0);
  document.querySelector<HTMLElement>('#loading')!.hidden = true;
  let previous = performance.now();
  stage.renderer.setAnimationLoop((now: number) => {
    const dt = Math.max(0, Math.min(0.1, (now - previous) / 1000));
    previous = now;
    if (
      document.hidden ||
      document.body.classList.contains('black') ||
      ui.el<HTMLDialogElement>('#help').open
    )
      return;
    chapters[id].update(dt);
    stage.render(dt);
    chapters[id].afterPose(dt);
  });
}
void start().catch((error) => {
  document.querySelector('#loading')!.textContent =
    '无法打开展示。请检查本地模型与浏览器图形加速，然后刷新。';
  console.error(error);
});
