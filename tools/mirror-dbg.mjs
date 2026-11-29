import { chromium } from 'playwright-core';
const hand = process.argv[2] || 'tendon';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 15000 });
await page.waitForTimeout(500);
await page.evaluate((hand) => { const a = window.__app; a.startMouse(); a.taskId = 'free'; a.handId = hand; a.startTask(); const g = a.game; g.input.override = g.hp.rootPos.clone().set(0, 0.18, 0.02); window.__toasts = []; const t = a.toast.bind(a); a.toast = (x, tone) => { window.__toasts.push(x); t(x, tone); }; }, hand);
await page.waitForTimeout(1200);
for (let i = 0; i < 1; i++) {
  await page.evaluate((i) => window.__app.game.task.attempt(i), i);
  for (let k=0;k<8;k++){ await page.waitForTimeout(200); console.log(await page.evaluate(() => { const t = window.__app.game.task; const h = window.__app.game.hand; return t.debug() + " | cmd " + h.actuators.map(a=>a.cmd.toFixed(2)).join(",") + " | hold " + t.holdHuman.toFixed(2); })); }
  if (i === 0) await page.screenshot({ path: `/tmp/mirror-${hand}.png` });
}
console.log(hand, JSON.stringify(await page.evaluate(() => window.__toasts)));
console.log(logs.join('\n'));
await browser.close();
