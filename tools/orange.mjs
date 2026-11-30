// Orange task play-tests: node tools/orange.mjs <hand> <scenario> [outprefix]
import { chromium } from 'playwright-core';
const [hand = 'tendon', scenario = 'look', prefix = '/tmp/orange/o'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('console', (m) => { if (!/vite|Download the React/.test(m.text())) logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto(`http://127.0.0.1:${process.env.PORT || 5174}/`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 15000 });
await page.waitForTimeout(800);
await page.evaluate(([hand]) => {
  const app = window.__app;
  app.startMouse();
  app.taskId = 'orange'; app.handId = hand;
  app.startTask();
  const g = app.game;
  window.__g = g;
  window.__moveTo = (x, y, z = 0) => { g.input.override = g.hp.rootPos.clone().set(x, y, z); };
  window.__moveTo(0, 0.15, 0);
  window.__st = () => {
    const s = g.task.debugState();
    const gp = g.hp.graspPoint().toArray().map((v) => +v.toFixed(3));
    const tips = g.hand.links.map((l, i) => (l.tip ? i : -1)).filter((i) => i >= 0);
    const cs = g.hp.contacts.map((c) => `${c.prop.name}:${c.chain}:${c.force.toFixed(1)}`);
    return { ...s, gp, forces: g.hand.chains.map((c) => +c.force.toFixed(1)), cs: [...new Set(cs)].slice(0, 12).join(' '), grasps: g.hp.grasps.map((x) => `${x.prop.name} cap${x.capacity.toFixed(2)} sq${x.squeeze.toFixed(2)} src${x.sources}`).join(' | ') };
  };
}, [hand]);
await page.waitForTimeout(1200);

const S = (o) => JSON.stringify(o);
async function step(s) {
  const [op, a, b, c] = s;
  if (op === 'move') await page.evaluate(([x, y, z]) => window.__moveTo(x, y, z), [a, b, c ?? 0]);
  if (op === 'grip') await page.evaluate((v) => (window.__g.input.mouse.grip = v), a);
  if (op === 'finger') await page.evaluate(([i, v]) => (window.__g.input.mouse.fingers[i] = v), [a, b]);
  if (op === 'key') await page.evaluate(([k, v]) => { window.__g.input.mouse[k] = v; }, [a, b]);
  if (op === 'wait') await page.waitForTimeout(a);
  if (op === 'shot') await page.screenshot({ path: `${prefix}-${a}.png` });
  if (op === 'state') {
    const st = await page.evaluate(() => window.__st());
    const short = { ...st };
    if (!b) delete short.petals;
    console.log(a ?? '', S(short));
    if (b) console.log('   petals', S(st.petals));
  }
  if (op === 'eval') console.log('eval', S(await page.evaluate(a)));
  if (op === 'glide') {
    // move from current override to target over n steps
    const [x0, y0, z0] = await page.evaluate(() => window.__g.input.override ? window.__g.input.override.toArray() : window.__g.hp.graspPoint().toArray());
    const [x1, y1, z1] = a; const n = b ?? 20; const dt = c ?? 40;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      await page.evaluate(([x, y, z]) => window.__moveTo(x, y, z), [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t]);
      await page.waitForTimeout(dt);
    }
  }
  if (op === 'watch') {
    for (let i = 0; i < a; i++) { await page.waitForTimeout(b); const st = await page.evaluate(() => window.__st()); delete st.petals; console.log('  ', S(st)); }
  }
}

const claw = hand === 'pincer' || hand === 'soft';
const scenarios = {
  look: [['move', 0, 0.16], ['wait', 1500], ['shot', 'look'], ['state', 'look', 1]],
  press: [
    ['move', 0, 0.14], ['wait', 1200], ['grip', claw ? 0.0 : +(process.env.GRIP || 0.6)], ['wait', 900],
    ['move', 0, 0.09], ['wait', 900], ['state', 'above'], ['shot', 'above'],
    ['glide', [0, 0.06, 0], 20, 60], ['wait', 400], ['state', 'touch'],
    ['glide', [0, 0.04, 0], 20, 60], ['wait', 600], ['state', 'press'], ['shot', 'press'],
    ['glide', [0, 0.02, 0], 20, 60], ['wait', 600], ['state', 'press2', 1], ['shot', 'press2'],
    ['move', 0, 0.12], ['wait', 1200], ['state', 'after', 1], ['shot', 'after'],
  ],
};
try {
  for (const s of scenarios[scenario] ?? JSON.parse(scenario)) await step(s);
} catch (e) {
  console.log('STEP ERROR', e.message.split('\n')[0]);
}
console.log(logs.slice(-30).join('\n'));
await browser.close();
