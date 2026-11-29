// Usage: node tools/shot.mjs <url> <out.png> [waitMs] [w] [h] [jsBefore]
import { chromium } from 'playwright-core';
const [url, out, wait = '2500', w = '1440', h = '900', js] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto(url, { waitUntil: 'load' });
if (js) { await page.waitForTimeout(800); try { console.log('js->', await page.evaluate(js)); } catch (e) { console.log('js error', e.message); } }
await page.waitForTimeout(+wait);
await page.screenshot({ path: out });
console.log(logs.slice(-40).join('\n'));
await browser.close();
