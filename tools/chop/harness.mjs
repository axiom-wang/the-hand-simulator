// Shared headless-Chrome harness for the chopsticks task tests.
import { chromium } from 'playwright-core';

export async function open({ task = 'chopsticks', hand = 'bionic', w = 1440, h = 900 } = {}) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const logs = [];
  page.on('console', (m) => { if (!/vite|Download the React/.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__app && window.__app.screen === 'title', null, { timeout: 20000 });
  await page.waitForTimeout(300);
  await page.evaluate(([task, hand]) => {
    const app = window.__app;
    app.startMouse();
    app.taskId = task;
    app.handId = hand;
    app.startTask();
  }, [task, hand]);
  await page.waitForTimeout(300);
  return { browser, page, logs };
}
