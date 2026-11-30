// Scripted strumming play-test for task 05.
// node tools/guitar-play.mjs <hand> <mode> <depthMm> <outprefix>
//   mode: clean | sloppy | high | deep | idle
//   depthMm: how far the hand's lowest point goes below the top of the strings
import { chromium } from 'playwright-core';
const [hand = 'tendon', mode = 'clean', depthMm = '5', prefix = '/tmp/gtr/play'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto(`http://127.0.0.1:${process.env.PORT || 5175}/`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__app && window.__app.game && window.__app.screen === 'title', null, { timeout: 15000 });
await page.waitForTimeout(1200);
await page.evaluate(async ([hand, mode, depthMm]) => {
  const { audio } = await import('/src/audio/audio.ts');
  try { await audio.unlock(); } catch (e) { /* headless */ }
  const calls = (window.__calls = { pluck: 0, stringSnap: 0, metronome: 0, impact: 0, errors: 0, tones: {}, vel: [], ready: audio.ready });
  for (const k of ['pluck', 'stringSnap', 'metronome', 'impact']) {
    const f = audio[k].bind(audio);
    audio[k] = (...a) => {
      calls[k]++;
      if (k === 'pluck') { calls.tones[a[2]] = (calls.tones[a[2]] || 0) + 1; if (calls.vel.length < 400) calls.vel.push(+a[1].toFixed(2)); if (!(a[0] > 20 && a[1] >= 0 && a[1] <= 1)) calls.errors++; }
      try { return f(...a); } catch (e) { calls.errors++; }
    };
  }
  const app = window.__app; app.startMouse(); app.taskId = 'guitar'; app.handId = hand; app.startTask();
  const g = app.game;
  const st = g.stopTask.bind(g); g.stopTask = () => { window.__stopStack = new Error().stack; return st(); };
  const orig = g.onResult;
  g.onResult = (r) => { window.__result = r; orig?.(r); };
  const V = g.hp.rootPos.constructor;
  g.input.override = new V(-0.06, 0.3, 0.02);
  const BEAT = 60 / 82;
  const STRING_TOP = 0.095 + 0.0104 + 0.0012;
  const depth = depthMm / 1000;
  const A = 0.052;
  let reach = null;
  const t0 = performance.now();
  let startStrum = -1;
  const jitter = new Map();
  const step = () => {
    const task = g.task;
    if (!task) return;
    const el = (performance.now() - t0) / 1000;
    const gp = g.hp.graspPoint();
    if (el > 1.4 && !reach) {
      let min = 9, mx = 0;
      for (const l of g.hand.links) l.spheres.forEach((s, i) => { const w = l.world[i]; if (w.y - s.r < min) { min = w.y - s.r; mx = w.x; } });
      reach = { dy: gp.y - min, dx: mx - gp.x };
      window.__reach = reach;
    }
    if (reach) {
      const y = STRING_TOP - depth + reach.dy;
      let xc = -A;
      if (task.phase === 'idle') {
        if (el > 2.4) { if (startStrum < 0) startStrum = el; xc = Math.min(A, -A + ((el - startStrum) / 0.3) * 2 * A); }
      } else if (mode !== 'idle') {
        let b = (task.clock - task.songStart) / BEAT + 1 / 60 / BEAT;
        if (mode === 'sloppy') {
          const k = Math.round(b * 2);
          if (!jitter.has(k)) jitter.set(k, (Math.random() - 0.5) * 2 * 0.13 / BEAT);
          b -= jitter.get(k);
        }
        xc = b < -1.25 ? -A : A * Math.sin(2 * Math.PI * b);
        if (task.phase === 'outro' || task.phase === 'done') xc = A;
      }
      g.input.override.set(xc - reach.dx, y, 0.02);
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}, [hand, mode, +depthMm]);
const snap = async (name) => { await page.screenshot({ path: `${prefix}-${name}.png` }); };
const state = () => page.evaluate(() => { const t = window.__app.game.task; if (!t) return { gone: true, screen: window.__app.screen, stack: window.__stopStack }; const b = (t.clock - t.songStart) / (60 / 82); return { phase: t.phase, beat: +b.toFixed(2), perfect: t.perfect, good: t.good, miss: t.miss, broken: t.broken, plucks: t.plucks, strums: t.strums, gauge: +t.gaugeValue.toFixed(2), press: window.__app.game.hp.pressForce.toFixed(1), hud: t.hud().hint, obj: t.hud().objective }; });
await page.waitForTimeout(3500);
console.log('start', JSON.stringify(await state()), JSON.stringify(await page.evaluate(() => window.__reach)));
await page.waitForFunction(() => { const t = window.__app.game.task; return !t || t.done || (t.phase === 'play' && (t.clock - t.songStart) / (60 / 82) > 9.9); }, null, { timeout: 30000 }).catch(() => console.log('never reached bar 3'));
await snap('bar3');
console.log('bar3', JSON.stringify(await state()));
await page.waitForFunction(() => { const t = window.__app.game.task; return !t || t.done || (t.phase === 'play' && (t.clock - t.songStart) / (60 / 82) > 18.1); }, null, { timeout: 30000 }).catch(() => {});
await snap('bar5');
console.log('bar5', JSON.stringify(await state()));
await page.waitForFunction(() => window.__result, null, { timeout: 40000 }).catch(() => console.log('no result'));
await page.waitForTimeout(1500);
await snap('result');
console.log('end', JSON.stringify(await state()));
console.log('result', JSON.stringify(await page.evaluate(() => window.__result)));
console.log('audio', JSON.stringify(await page.evaluate(() => { const c = window.__calls; return { ...c, vel: c.vel.slice(0, 24) }; })));
const judg = await page.evaluate(() => window.__app.game.task?.targets.map((t) => (t.judge ? t.judge[0] : '-') + (t.judge && t.judge !== 'miss' ? Math.round(t.err * 1000) : '')).join(' '));
console.log('targets', judg);
console.log(logs.slice(-15).join('\n'));
await browser.close();
