import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 15000 });
await page.waitForTimeout(800);
await page.evaluate(() => { const a = window.__app; a.startMouse(); a.taskId = 'egg'; a.handId = 'pincer'; a.startTask(); const g = a.game; g.input.override = g.hp.rootPos.clone().set(-0.125, 0.15, 0); setTimeout(() => g.input.override.set(-0.125, 0.03, 0), 600); setTimeout(() => (g.input.mouse.grip = 0.95), 1800); });
await page.waitForFunction(() => window.__app.game.task.broken > 0, null, { timeout: 8000 });
for (const [i, ms] of [[1, 250], [2, 700], [3, 1500]]) { await page.waitForTimeout(ms - (i > 1 ? [0, 250, 700][i - 1] : 0)); await page.screenshot({ path: `/tmp/break-${i}.png` }); }
console.log(logs.join('\n'));
await browser.close();
