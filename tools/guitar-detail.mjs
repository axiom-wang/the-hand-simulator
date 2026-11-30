// Close-up visual checks: vibration blur right after a strum, press kink, fret dots.
// node tools/guitar-detail.mjs <hand> <outprefix>
import { chromium } from 'playwright-core';
const [hand = 'tendon', prefix = '/tmp/gtr/detail'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log(`[pageerror] ${e.message}`));
await page.goto(`http://127.0.0.1:${process.env.PORT || 5175}/`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__app && window.__app.screen === 'title', null, { timeout: 15000 });
await page.evaluate((hand) => {
  const app = window.__app; app.startMouse(); app.taskId = 'guitar'; app.handId = hand; app.startTask();
  const g = app.game; const V = g.hp.rootPos.constructor;
  window.__V = V;
  g.input.override = new V(-0.1, 0.3, 0.03);
}, hand);
await page.waitForTimeout(1500);
const reach = await page.evaluate(() => {
  const g = window.__app.game; const gp = g.hp.graspPoint(); let min = 9, mx = 0;
  for (const l of g.hand.links) l.spheres.forEach((s, i) => { const w = l.world[i]; if (w.y - s.r < min) { min = w.y - s.r; mx = w.x; } });
  return { dy: gp.y - min, dx: mx - gp.x };
});
const setShot = (s) => page.evaluate((s) => { const g = window.__app.game; g.stage.setShot({ ...s, target: new window.__V(...s.target) }, true); }, s);
const move = (x, depth) => page.evaluate(([x, y, z]) => window.__app.game.input.override.set(x, y, z), [x - reach.dx, 0.095 + 0.0116 - depth + reach.dy, 0.03]);
await move(-0.07, 0.005);
await page.waitForTimeout(600);
await setShot({ target: [0.0, 0.1, 0.06], distance: 0.6, yaw: 0.3, pitch: 0.82, fov: 30 });
// sweep across and catch the strings ringing
for (let i = 0; i <= 12; i++) { await move(-0.07 + (i / 12) * 0.14, 0.005); await page.waitForTimeout(16); }
await page.waitForTimeout(60);
await page.screenshot({ path: `${prefix}-ring.png` });
// rest the hand on the strings (press kink)
await move(0.0, 0.007);
await page.waitForTimeout(500);
await page.screenshot({ path: `${prefix}-press.png` });
console.log(JSON.stringify(await page.evaluate(() => { const t = window.__app.game.task; return { press: Array.from(t.press).map((v) => +(v * 1000).toFixed(1)), gauge: t.gaugeValue.toFixed(2), broken: t.broken, amp: t.g.strings.map((s) => +(s.amp * 1000).toFixed(2)) }; })));
// fret dots close-up
await move(-0.1, -0.03);
await setShot({ target: [0.0, 0.1, -0.42], distance: 0.32, yaw: 0.3, pitch: 0.95, fov: 30 });
await page.waitForTimeout(700);
await page.screenshot({ path: `${prefix}-dots.png` });
await browser.close();
