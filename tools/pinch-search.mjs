import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 15000 });
const res = await page.evaluate(() => {
  const out = {};
  for (const id of ['bionic', 'tendon']) {
    const h = window.__app.game.getHand(id);
    const tip0 = h.anchors.get('tip0'), tip1 = h.anchors.get('tip1');
    const V = tip0.position.constructor;
    const a = new V(), b = new V();
    const n = h.actuators.length;
    const names = h.actuators.map((x) => x.name);
    // actuators involved: thumb + index
    const idx = names.map((nm, i) => (/thumb|index/.test(nm) && !/abd/.test(nm) ? i : -1)).filter((i) => i >= 0);
    const apply = (cmd) => {
      for (let i = 0; i < n; i++) h.actuators[i].pos = cmd[i];
      h.computeTargets();
      for (let j = 0; j < h.joints.length; j++) h.setJoint(j, h.qTarget[j]);
      h.root.updateMatrixWorld(true);
      a.setFromMatrixPosition(tip0.matrixWorld);
      b.setFromMatrixPosition(tip1.matrixWorld);
      return a.distanceTo(b);
    };
    const base = h.actuators.map((x) => (/abd/.test(x.name) ? 0.5 : 0.05));
    let best = base.slice(), bestD = 1e9;
    // cost: tip distance + small preference for moderate index curl
    const cost = (c) => apply(c) + 0.004 * Math.abs(c[names.indexOf(names.find((x) => /index/.test(x) && !/abd/.test(x)))] - 0.45);
    for (let it = 0; it < 4000; it++) {
      const c = (it < 400 ? base : best).slice();
      for (const i of idx) c[i] = it < 400 ? Math.random() : Math.min(1, Math.max(0, c[i] + (Math.random() - 0.5) * 0.2 * (1 - it / 4000)));
      const d = cost(c);
      if (d < bestD) { bestD = d; best = c; }
    }
    out[id] = { dist: apply(best).toFixed(4), cmd: Object.fromEntries(idx.map((i) => [names[i], +best[i].toFixed(3)])) };
  }
  return out;
});
console.log(JSON.stringify(res, null, 1));
await browser.close();
