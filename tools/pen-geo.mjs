// Geometry probe for the pen task: prints anchor/tip positions (root-local + world) per hand.
// node tools/pen-geo.mjs [hand] [outprefix]
import { chromium } from 'playwright-core';
const [hand = 'tendon', prefix = '/tmp/pengeo'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
page.on('console', (m) => { if (m.type() === 'error') logs.push(`[console] ${m.text()}`); });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 15000 });
await page.waitForTimeout(600);
await page.evaluate((hand) => {
  const app = window.__app; app.startMouse(); app.taskId = 'pen'; app.handId = hand; app.startTask();
  const g = app.game; g.input.override = g.hp.rootPos.clone().set(0, 0.13, 0.0);
}, hand);
await page.waitForTimeout(2000);
const out = await page.evaluate(() => {
  const g = window.__app.game; const hand = g.hand;
  hand.root.updateMatrixWorld(true);
  const inv = hand.root.matrixWorld.clone().invert();
  const f = (v) => v.toArray().map((x) => +x.toFixed(4));
  const res = { chir: hand.chirality, root: f(g.hp.rootPos), grasp: f(g.hp.graspPoint()), anchors: {}, tips: [], chains: [] };
  for (const [k, a] of hand.anchors) {
    const w = a.getWorldPosition(new a.position.constructor());
    res.anchors[k] = { w: f(w), l: f(w.clone().applyMatrix4(inv)) };
  }
  hand.chains.forEach((c, ci) => {
    const tip = c.links.map((li) => hand.links[li]).find((l) => l.tip);
    let w = null;
    if (tip) { const s = tip.spheres[tip.spheres.length - 1]; w = s.c.clone().applyMatrix4(tip.node.matrixWorld); }
    res.chains.push({ ci, name: c.name, finger: c.finger, joints: c.joints.map((j) => +hand.joints[j].q.toFixed(3)), tipW: w && f(w), tipL: w && f(w.clone().applyMatrix4(inv)) });
  });
  const e = new hand.root.quaternion.constructor();
  return JSON.stringify(res, null, 1);
});
console.log(out);
await page.screenshot({ path: `${prefix}-${hand}.png` });
console.log(logs.join('\n'));
await browser.close();
