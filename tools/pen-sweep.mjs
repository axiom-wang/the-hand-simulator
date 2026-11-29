import { chromium } from 'playwright-core';
const [hand = 'tendon'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__app, null, { timeout: 15000 });
await page.waitForTimeout(600);
await page.evaluate((hand) => {
  const app = window.__app; app.startMouse(); app.taskId = 'pen'; app.handId = hand; app.startTask();
  const g = app.game; g.input.override = g.hp.rootPos.clone().set(0, 0.13, 0.0);
}, hand);
await page.waitForTimeout(1500);
for (const grip of [0, 0.1, 0.2, 0.3, 0.4]) {
  await page.evaluate((v) => (window.__app.game.input.mouse.grip = v), grip);
  await page.waitForTimeout(900);
  console.log(grip, await page.evaluate(() => {
    const g = window.__app.game; const hand = g.hand; hand.root.updateMatrixWorld(true);
    const inv = hand.root.matrixWorld.clone().invert();
    const L = (k) => hand.anchors.get(k).getWorldPosition(new hand.root.position.constructor()).applyMatrix4(inv);
    const f = (v) => v.toArray().map((x) => x.toFixed(3)).join(',');
    const t0 = L('tip0'), t1 = L('tip1'), t2 = L('tip2');
    // index middle phalanx centre
    const lk = hand.links.filter((l) => l.name.startsWith('index-') || l.name.startsWith('middle-') || l.name.startsWith('thumb-'));
    const mids = lk.map((l) => { const s = l.spheres[Math.floor(l.spheres.length/2)]; return l.name + ':' + f(s.c.clone().applyMatrix4(l.node.matrixWorld).applyMatrix4(inv)); });
    return `t0 ${f(t0)} t1 ${f(t1)} t2 ${f(t2)} d01 ${t0.distanceTo(t1).toFixed(3)} d02 ${t0.distanceTo(t2).toFixed(3)}\n   ${mids.join('\n   ')}`;
  }));
}
await browser.close();
