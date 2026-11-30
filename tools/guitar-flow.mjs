// Flow test: hand swap mid-song, then restartTask(), then start again.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack?.split('\n').slice(0, 3).join('\n')}`));
await page.goto(`http://127.0.0.1:${process.env.PORT || 5175}/`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__app && window.__app.screen === 'title', null, { timeout: 15000 });
await page.evaluate(async () => {
  const { audio } = await import('/src/audio/audio.ts');
  await audio.unlock();
  const tones = (window.__tones = {});
  const f = audio.pluck.bind(audio);
  audio.pluck = (...a) => { tones[a[2]] = (tones[a[2]] || 0) + 1; return f(...a); };
  const app = window.__app; app.startMouse(); app.taskId = 'guitar'; app.handId = 'tendon'; app.startTask();
  const g = app.game; const V = g.hp.rootPos.constructor;
  g.input.override = new V(-0.06, 0.3, 0.02);
  const BEAT = 60 / 82, A = 0.052, TOPS = 0.095 + 0.0116;
  let reach = null, handAt = 0, lastHand = null, t0 = performance.now(), startT = -1;
  window.__mode = 'play';
  const step = () => {
    const task = g.task; if (!task) return requestAnimationFrame(step);
    const el = (performance.now() - t0) / 1000;
    if (g.hand !== lastHand) { lastHand = g.hand; handAt = el; reach = null; }
    if (!reach && el - handAt > 1.3) {
      const gp = g.hp.graspPoint(); let min = 9, mx = 0;
      for (const l of g.hand.links) l.spheres.forEach((s, i) => { const w = l.world[i]; if (w.y - s.r < min) { min = w.y - s.r; mx = w.x; } });
      reach = { dy: gp.y - min, dx: mx - gp.x };
    }
    if (reach) {
      let xc = -A;
      if (task.phase === 'idle') { if (window.__mode === 'play') { if (startT < 0) startT = el; xc = Math.min(A, -A + ((el - startT) / 0.3) * 2 * A); } }
      else { const b = (task.clock - task.songStart) / BEAT; xc = b < -1.25 ? -A : A * Math.sin(2 * Math.PI * b); }
      g.input.override.set(xc - reach.dx, TOPS - 0.005 + reach.dy, 0.02);
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
});
const st = () => page.evaluate(() => { const t = window.__app.game.task; return { hand: window.__app.game.handId, phase: t.phase, beat: +((t.clock - t.songStart) / (60 / 82)).toFixed(2), p: t.perfect, g: t.good, m: t.miss, broken: t.broken, plucks: t.plucks, judged: t.targets.filter((x) => x.judge).length, strings: t.g.strings.map((s) => (s.broken ? 'x' : '|')).join(''), curls: t.curls.length, tones: { ...window.__tones } }; });
await page.waitForFunction(() => { const t = window.__app.game.task; return t.phase === 'play' && (t.clock - t.songStart) / (60 / 82) > 6; }, null, { timeout: 20000 });
console.log('before swap', JSON.stringify(await st()));
await page.evaluate(() => window.__app.swapHand('pincer'));
await page.waitForTimeout(4500);
console.log('after swap ', JSON.stringify(await st()));
await page.screenshot({ path: '/tmp/gtr/flow-swap.png' });
// force a snap to check reset restores strings
await page.evaluate(() => window.__app.game.task.snap(2, 0.25));
await page.waitForTimeout(600);
console.log('after snap ', JSON.stringify(await st()));
await page.evaluate(() => { window.__mode = 'hold'; window.__app.game.restartTask(); });
await page.waitForTimeout(800);
console.log('after reset', JSON.stringify(await st()));
await page.screenshot({ path: '/tmp/gtr/flow-reset.png' });
await page.evaluate(() => { window.__mode = 'play'; });
await page.waitForTimeout(3000);
console.log('restarted  ', JSON.stringify(await st()));
console.log(logs.join('\n'));
await browser.close();
