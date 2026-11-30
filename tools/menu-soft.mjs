import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto(process.env.BASE || 'http://127.0.0.1:4173/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 15000 });
await page.evaluate(() => localStorage.setItem('ths.hand', 'soft'));
await page.reload({ waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 15000 });
await page.waitForTimeout(800);
await page.evaluate(() => window.__app.startMouse());
await page.waitForTimeout(4000);
for (const id of ['pincer', 'bionic', 'tendon', 'soft']) { await page.evaluate((id) => { const a = window.__app; a.handId = id; a.game.setHand(id, false); }, id); await page.waitForTimeout(1200); }
await page.screenshot({ path: '/tmp/menu-soft.png' });
console.log(logs.slice(0, 3).join('\n') || 'no errors');
await browser.close();
