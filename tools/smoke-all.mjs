// Smoke test: every task × every hand, random motion + grip, collect page errors and screenshots.
import { chromium } from 'playwright-core';
const base = process.env.BASE || 'http://127.0.0.1:5180/';
const tasks = (process.env.TASKS || 'free,egg,chopsticks,pen,orange,guitar').split(',');
const hands = ['pincer', 'soft', 'bionic', 'tendon'];
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message} :: ${(e.stack || '').split('\n').slice(1, 3).join(' | ')}`));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(`[console] ${m.text()}`); });
await page.goto(base, { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 20000 });
await page.waitForTimeout(800);
await page.evaluate(() => window.__app.startMouse());
for (const task of tasks) {
  for (const hand of hands) {
    const before = errors.length;
    await page.evaluate(([task, hand]) => {
      const a = window.__app; a.taskId = task; a.handId = hand; a.startTask();
      const g = a.game; const b = g.input.ws.bounds;
      g.input.override = g.hp.rootPos.clone();
      let k = 0;
      window.__smoke = setInterval(() => {
        k++;
        const r = (lo, hi) => lo + Math.random() * (hi - lo);
        g.input.override.set(r(b.min.x, b.max.x), r(b.min.y, b.max.y), r(b.min.z, b.max.z));
        g.input.mouse.grip = (k % 4) / 3;
        g.input.mouse.fingers[2] = k % 3 === 0 ? 1 : 0;
      }, 400);
    }, [task, hand]);
    await page.waitForTimeout(4200);
    const st = await page.evaluate(() => { clearInterval(window.__smoke); const g = window.__app.game; const bad = g.pw.props.filter((p) => { const t = p.body.translation(); return !isFinite(t.x + t.y + t.z); }).length; return { nanProps: bad, hud: g.task.hud().objective, fps: 0 }; });
    await page.screenshot({ path: `/tmp/smoke-${task}-${hand}.png`, scale: 'css' });
    console.log(task.padEnd(11), hand.padEnd(7), errors.length - before ? `ERR ${errors.length - before}` : 'ok', JSON.stringify(st));
  }
}
console.log(errors.slice(0, 12).join('\n'));
await browser.close();
