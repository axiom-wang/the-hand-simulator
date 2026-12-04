// Shared headless-Chrome harness for the chopsticks task tests.
import { chromium } from 'playwright-core';

export async function open({ task = 'chopsticks', hand = 'prima1', w = 1440, h = 900 } = {}) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const logs = [];
  page.on('console', (m) => { if (!/vite|Download the React/.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt === 0) await page.goto(process.env.CHOP_URL || 'http://127.0.0.1:5178/', { waitUntil: 'load' });
    else await page.reload({ waitUntil: 'load' });
    try {
      await page.waitForFunction(() => window.__app && window.__app.screen === 'title', null, { timeout: 20000 });
      await page.waitForTimeout(300);
      const ok = await page.evaluate(([task, hand]) => {
        const app = window.__app;
        if (!app) return false;
        app.startMouse();
        app.taskId = task;
        app.handId = hand;
        app.startTask();
        return !!app.game.task;
      }, [task, hand]);
      await page.waitForTimeout(400);
      const still = await page.evaluate((task) => !!(window.__app && window.__app.game.task && window.__app.game.task.meta.id === task), task);
      if (ok && still) return { browser, page, logs };
    } catch (e) {
      logs.push(`[harness] retry: ${e.message.split('\n')[0]}`);
    }
  }
  throw new Error('could not start task\n' + logs.join('\n'));
}
