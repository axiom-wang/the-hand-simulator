// node tools/guitar-probe.mjs <hand> <out.png> [x y z grip wait]
import { chromium } from 'playwright-core';
const [hand = 'bionic', out = '/tmp/gtr/p.png', x = '0', y = '0.2', z = '0.02', grip = '0', wait = '2500'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('console', (m) => { if (!/vite|Download the React/.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto(`http://127.0.0.1:${process.env.PORT || 5175}/`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__app && window.__app.screen === 'title', null, { timeout: 15000 });
await page.waitForTimeout(800);
await page.evaluate(([hand, x, y, z, grip]) => {
  const app = window.__app; app.startMouse(); app.taskId = 'guitar'; app.handId = hand; app.startTask();
  const g = app.game; g.input.override = g.hp.rootPos.clone().set(x, y, z); g.input.mouse.grip = grip;
}, [hand, +x, +y, +z, +grip]);
await page.waitForTimeout(+wait);
const info = await page.evaluate(() => {
  const g = window.__app.game; const gp = g.hp.graspPoint();
  let minY = 9, lo = null, minX = 9, maxX = -9;
  for (const l of g.hand.links) l.spheres.forEach((s, i) => { const w = l.world[i]; if (w.y - s.r < minY) { minY = w.y - s.r; lo = [l.name, w.x.toFixed(3), w.z.toFixed(3)]; } minX = Math.min(minX, w.x - s.r); maxX = Math.max(maxX, w.x + s.r); });
  return { grasp: gp.toArray().map((v) => +v.toFixed(4)), lowest: +minY.toFixed(4), lo, reach: +(gp.y - minY).toFixed(4), xspan: [+minX.toFixed(3), +maxX.toFixed(3)], press: g.hp.pressForce.toFixed(2), fps: 0 };
});
console.log(JSON.stringify(info));
await page.screenshot({ path: out });
console.log(logs.slice(-20).join('\n'));
await browser.close();
