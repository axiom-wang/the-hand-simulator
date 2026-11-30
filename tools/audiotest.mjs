import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
await page.goto('http://127.0.0.1:5173/lab.html', { waitUntil: 'load' }); await page.waitForTimeout(1500);
const r = await page.evaluate(async () => {
  const { audio } = await import('/src/audio/audio.ts');
  await audio.unlock();
  const out = { ready: audio.ready };
  const t0 = performance.now();
  for (const h of ['pincer', 'soft', 'bionic', 'tendon']) for (let i = 0; i < 30; i++) audio.servo(h, i / 20, 0.5);
  audio.servoStop();
  for (const m of ['shell', 'ceramic', 'wood', 'peanut', 'pen', 'orange', 'plastic', 'metal', 'peel']) { audio.contact(m, 0.5); audio.impact(m, 1.2); }
  audio.crack(0.6); audio.splat(); audio.squirt(); for (let i = 0; i < 20; i++) audio.peel(i / 20); audio.peel(0); audio.rip(); audio.juice();
  for (const tone of ['normal', 'muted', 'metal']) for (const f of [82.4, 110, 146.8, 196, 246.9, 329.6]) audio.pluck(f, 0.8, tone);
  audio.stringSnap(); audio.metronome(true); audio.metronome(false);
  for (const k of ['tick', 'hover', 'select', 'confirm', 'back', 'swap', 'shutter']) audio.ui(k);
  audio.success(); audio.fail(); audio.toolChange();
  out.stream = !!audio.stream();
  out.ms = (performance.now() - t0).toFixed(1);
  await new Promise((r) => setTimeout(r, 1500));
  return out;
});
console.log(JSON.stringify(r), logs.join('\n'));
await browser.close();
