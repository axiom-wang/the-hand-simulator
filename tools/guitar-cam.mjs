// node tools/guitar-cam.mjs <hand> <outprefix> '<json array of shots>' [x y z]
import { chromium } from 'playwright-core';
const [hand = 'tendon', prefix = '/tmp/gtr/cam', shots = '[]', x = '-0.03', y = '0.2', z = '0.02'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto(`http://127.0.0.1:${process.env.PORT || 5175}/`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__app && window.__app.game && window.__app.screen === 'title', null, { timeout: 15000 });
await page.waitForTimeout(1200);
await page.evaluate(([hand, x, y, z]) => {
  const app = window.__app; app.startMouse(); app.taskId = 'guitar'; app.handId = hand; app.startTask();
  const g = app.game; g.input.override = g.hp.rootPos.clone().set(x, y, z);
}, [hand, +x, +y, +z]);
await page.waitForFunction(() => window.__app.game.task, null, { timeout: 5000 });
const list = JSON.parse(shots);
let i = 0;
for (const s of list) {
  await page.evaluate((s) => { const g = window.__app.game; const T = g.hp.rootPos.constructor; g.stage.setShot({ ...s, target: new T(...s.target) }, true); }, s);
  await page.waitForTimeout(i === 0 ? 2200 : 700);
  await page.screenshot({ path: `${prefix}-${i}.png` });
  i++;
}
console.log(logs.join('\n'));
await browser.close();
