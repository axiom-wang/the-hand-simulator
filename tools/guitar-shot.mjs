// Usage: node tools/guitar-shot.mjs <task> <hand> <out.png> [x y z] [grip] [waitMs]
import { chromium } from 'playwright-core';
const [task = 'guitar', hand = 'bionic', out = '/tmp/gtr/shot.png', x = '0', y = '0.12', z = '0', grip = '0', wait = '2500'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('console', (m) => { if (!/vite/.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 15000 });
await page.waitForTimeout(800);
await page.evaluate(([task, hand, x, y, z, grip]) => {
  const app = window.__app; app.startMouse(); app.taskId = task; app.handId = hand; app.startTask();
  const g = app.game; g.input.override = g.hp.rootPos.clone().set(x, y, z); g.input.mouse.grip = grip;
}, [task, hand, +x, +y, +z, +grip]);
await page.waitForTimeout(+wait);
await page.screenshot({ path: out });
console.log(logs.slice(-20).join('\n'));
await browser.close();
