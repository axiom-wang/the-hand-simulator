// Scripted play-test: node tools/play.mjs <task> <hand> <script.json|inline> <outprefix>
import { chromium } from 'playwright-core';
const [task = 'egg', hand = 'bionic', prefix = '/tmp/play', scriptName = 'egg'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('console', (m) => { if (!/vite/.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto(process.env.BASE || 'http://127.0.0.1:5180/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 15000 });
await page.waitForTimeout(800);
await page.evaluate(([task, hand]) => {
  const app = window.__app;
  app.startMouse();
  app.taskId = task; app.handId = hand;
  app.startTask();
  const g = app.game;
  window.__moveTo = (x, y, z = 0) => {
    g.input.override = g.hp.rootPos.clone().set(x, y, z);
  };
  window.__state = () => {
    const egg = g.pw.props.find((p) => p.name === 'egg');
    const t = egg?.body.translation();
    return { egg: egg ? { held: egg.held, y: +t.y.toFixed(3), x: +t.x.toFixed(3), sq: +egg.squeeze.toFixed(2), cc: egg.contactCount } : null, grasp: g.hp.graspPoint().toArray().map((v) => +v.toFixed(3)), grip: +g.input.mouse.grip.toFixed(2), forces: g.hand.chains.map((c) => +c.force.toFixed(1)), broken: g.task.broken, done: g.task.done };
  };
}, [task, hand]);
const steps = {
  egg: [
    ['move', -0.125, 0.16], ['wait', 900], ['shot', 'a'],
    ['move', -0.125, 0.03], ['wait', 1200], ['shot', 'b'],
    ['grip', +(process.env.GRIP || 0.7)], ['wait', 1500], ['shot', 'c'],
    ['move', -0.125, 0.14], ['wait', 900], ['shot', 'd'],
    ['move', 0.125, 0.14], ['wait', 1200],
    ['move', 0.125, 0.085], ['wait', 900], ['shot', 'e'],
    ['grip', 0.0], ['wait', 1600], ['shot', 'f'],
  ],
};
for (const s of steps[scriptName]) {
  if (s[0] === 'move') await page.evaluate(([x, y]) => window.__moveTo(x, y), [s[1], s[2]]);
  if (s[0] === 'grip') await page.evaluate((g) => (window.__app.game.input.mouse.grip = g), s[1]);
  if (s[0] === 'wait') await page.waitForTimeout(s[1]);
  if (s[0] === 'shot') { await page.screenshot({ path: `${prefix}-${s[1]}.png` }); console.log(s[1], JSON.stringify(await page.evaluate(() => window.__state()))); }
}
console.log(logs.slice(-25).join('\n'));
await browser.close();
