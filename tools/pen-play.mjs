// Pen-spin play-test.
// node tools/pen-play.mjs <hand> <actions> [outprefix]
//   actions: comma list, e.g. "wait:1500,shot:seat,tap3:90,trace:900,shot:after"
//   tap3:<ms>   press the real Digit3 key for ms (keyboard events → MouseDriver)
//   grip:<v>    set mouse grip;  gripPulse:<to>:<ms>  set grip then restore
//   lmb:<ms>    hold Space (close) for ms
//   rmb:<ms>    hold KeyZ (open) for ms
//   move:x:y:z  steer grasp point;  wait:<ms>;  shot:<name>;  trace:<ms> (sample state every ~40 ms)
//   cfg:key:val set a model constant
import { chromium } from 'playwright-core';
const [hand = 'tendon', actions = 'wait:1500,shot:seat', prefix = '/tmp/pen'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
let navs = 0;
page.on('framenavigated', (f) => { if (f === page.mainFrame()) navs++; });
async function run() {
await page.goto(process.env.PEN_URL || 'http://127.0.0.1:5177/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__app, null, { timeout: 15000 });
  await page.waitForTimeout(700);
  await page.evaluate((hand) => {
    const app = window.__app; app.startMouse(); app.taskId = 'pen'; app.handId = hand; app.startTask();
    const g = app.game;
    g.input.override = g.hp.rootPos.clone().set(-0.01, 0.13, 0.02);
    window.__res = null;
    g.onResult = ((orig) => (r) => { window.__res = r; orig?.(r); })(g.onResult);
    window.__st = () => {
      const t = g.task; const f = (x, n = 2) => (typeof x === 'number' ? +x.toFixed(n) : x);
      const p = t.penMesh.position;
      return { armed: t.armed, ph: t.phase, th: f(t.theta * 57.3, 0), w: f(t.omega, 1), w0: f(t.omega0, 1), vTip: f(t.vTip), vPk: f(t.vPeak), c: f(t.cMid), cR: f(t.cRate, 1), reach: f(t.seat.reach, 3), dc: f(t.seat.dc, 3), valid: t.seat.valid, pen: [f(p.x, 3), f(p.y, 3), f(p.z, 3)], att: t.attempts, combo: t.combo, best: t.best, last: t.lastDeg, fail: t.lastFail, grip: f(g.input.mouse.grip), f3: f(g.input.mouse.fingers[2]), acc: f(t.pivAcc.length(), 1), accMax: f(t.pivAccMax, 1), done: t.done };
    };
  }, hand);
  for (const a of actions.split(',')) {
    const [k, ...v] = a.split(':');
    if (k === 'wait') await page.waitForTimeout(+v[0]);
    else if (k === 'shot') { await page.screenshot({ path: `${prefix}-${hand}-${v[0]}.png` }); console.log('shot', v[0], JSON.stringify(await page.evaluate(() => window.__st()))); }
    else if (k === 'tap3') { await page.keyboard.down('Digit3'); await page.waitForTimeout(+v[0]); await page.keyboard.up('Digit3'); }
    else if (k === 'lmb') { await page.keyboard.down('Space'); await page.waitForTimeout(+v[0]); await page.keyboard.up('Space'); }
    else if (k === 'rmb') { await page.keyboard.down('KeyZ'); await page.waitForTimeout(+v[0]); await page.keyboard.up('KeyZ'); }
    else if (k === 'grip') await page.evaluate((x) => (window.__app.game.input.mouse.grip = x), +v[0]);
    else if (k === 'gripPulse') { const g0 = await page.evaluate(() => window.__app.game.input.mouse.grip); await page.evaluate((x) => (window.__app.game.input.mouse.grip = x), +v[0]); await page.waitForTimeout(+v[1]); await page.evaluate((x) => (window.__app.game.input.mouse.grip = x), g0); }
    else if (k === 'move') await page.evaluate(([x, y, z]) => window.__app.game.input.override.set(x, y, z), v.map(Number));
    else if (k === 'slow') await page.evaluate((x) => { const g = window.__app.game; g.slowmoScale = x; g.slowmoLeft = x >= 1 ? 0 : 1e9; }, +v[0]);
    else if (k === 'shots') { // shots:<name>:<count>:<ms between>
      for (let i = 0; i < +v[1]; i++) { await page.screenshot({ path: `${prefix}-${hand}-${v[0]}${i}.png` }); console.log('shot', v[0] + i, JSON.stringify(await page.evaluate(() => window.__st()))); await page.waitForTimeout(+v[2]); }
    }
    else if (k === 'shotcfg') await page.evaluate(([t, d, yaw, pitch]) => window.__app.game.stage.setShot({ target: window.__app.game.stage.camera.position.clone().set(...t.split('/').map(Number)), distance: d, yaw, pitch }, true), [v[0], +v[1], +v[2], +v[3]]);
    else if (k === 'taps') { // taps:<ms>:<count>[:key] — wait until armed+seated, tap, wait for the outcome
    const key = v[2] || 'Digit3';
    const stats = {};
    for (let i = 0; i < +v[1]; i++) {
      await page.waitForFunction(() => { const t = window.__app.game.task; return t.phase === 'seated' && t.armed && t.catchBlend >= 1; }, null, { timeout: 8000 }).catch(() => {});
      const before = await page.evaluate(() => ({ att: window.__app.game.task.attempts, combo: window.__app.game.task.combo }));
      await page.keyboard.down(key); await page.waitForTimeout(+v[0]); await page.keyboard.up(key);
      await page.waitForFunction((b) => { const t = window.__app.game.task; return t.attempts > b.att && (t.phase === 'free' || t.phase === 'sag' || t.combo > b.combo || t.phase === 'empty' || t.done); }, before, { timeout: 4000 }).catch(() => {});
      const s = await page.evaluate(() => window.__st());
      const out = s.combo > before.combo ? 'CATCH' : s.att === before.att ? 'none' : s.fail;
      stats[out] = (stats[out] || 0) + 1;
      console.log(`tap ${v[0]}ms #${i}: ${out} w0=${s.w0} vPk=${s.vPk} last=${s.last} combo=${s.combo}`);
      if (s.done) break;
      await page.waitForTimeout(300);
    }
    console.log('STATS', v[0], JSON.stringify(stats));
  }
  else if (k === 'resetmax') await page.evaluate(() => (window.__app.game.task.pivAccMax = 0));
  else if (k === 'ready') await page.waitForFunction(() => { const t = window.__app.game.task; return t.phase === 'seated' && t.armed && t.catchBlend >= 1; }, null, { timeout: 8000 });
  else if (k === 'keydown') await page.keyboard.down(v[0]);
  else if (k === 'keyup') await page.keyboard.up(v[0]);
  else if (k === 'eval') console.log('eval', await page.evaluate(v.join(':')));
  else if (k === 'cfg') await page.evaluate(([key, val]) => (window.__app.game.task.cfg[key] = val), [v[0], +v[1]]);
    else if (k === 'trace') {
      const end = Date.now() + +v[0];
      let prev = '';
      while (Date.now() < end) {
        const s = await page.evaluate(() => window.__st());
        const line = JSON.stringify(s);
        if (line !== prev) console.log(line);
        prev = line;
        await page.waitForTimeout(35);
      }
    }
  }
  
}
for (let attempt = 0; attempt < 4; attempt++) {
  const n0 = navs;
  try {
    await run();
    break;
  } catch (e) {
    if (navs === n0 + 1 && attempt === 0) throw e;
    if (!/__st|__app|Execution context|navigation|null/i.test(String(e)) && navs === n0 + 1) throw e;
    console.log('-- page reloaded (HMR), retrying --');
  }
}
const res = await page.evaluate(() => window.__res);
if (res) console.log('RESULT', JSON.stringify(res));
console.log(logs.slice(-20).join('\n'));
await browser.close();
