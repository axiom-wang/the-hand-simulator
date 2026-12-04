import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const logs = [];
page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message} ${e.stack}`));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 15000 });
await page.waitForTimeout(800);
const r = await page.evaluate(async () => {
  const a = window.__app; a.startMouse(); a.taskId = 'egg'; a.handId = 'prima1'; a.startTask();
  await new Promise((r) => setTimeout(r, 800));
  const ok = a.recorder.start(null, 'test');
  await new Promise((r) => setTimeout(r, 2000));
  const url = await a.recorder.stop();
  const blob = url ? await (await fetch(url)).blob() : null;
  return { ok, ext: a.recorder.ext, size: blob?.size, type: blob?.type };
});
console.log(JSON.stringify(r), logs.join('\n'));
await browser.close();
