import { chromium } from 'playwright-core';
const [hand = 'prima1', gripTo = '0.6', gy = '0.03', out = '/tmp/probe'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load' });
if (process.env.NOCOLL) await page.evaluate(() => (window.NOCOLL = 1));
await page.waitForFunction(() => window.__app, null, { timeout: 15000 });
await page.waitForTimeout(600);
await page.evaluate(([hand, gy]) => {
  const app = window.__app; app.startMouse(); app.taskId = 'egg'; app.handId = hand; app.startTask();
  const g = app.game; g.input.override = g.hp.rootPos.clone().set(-0.125, 0.15, 0);
  setTimeout(() => g.input.override.set(-0.125, +gy, 0), 900);
  if (window.NOCOLL) setTimeout(() => g.hp.linkBodies.forEach((b) => b.collider(0).setCollisionGroups(0)), 500);
}, [hand, gy]);
await page.waitForTimeout(2200);
await page.screenshot({ path: out + '-0.png' });
for (let i = 0; i <= 12; i++) {
  const s = await page.evaluate((v) => {
    const g = window.__app.game; g.input.mouse.grip = v;
    const egg = g.pw.props.find((p) => p.name === 'egg');
    const t = egg?.body.translation();
    const cs = g.hp.contacts.map((c) => `${c.chain}:${c.force.toFixed(1)}@${c.normal.toArray().map((x) => x.toFixed(1)).join(',')}`);
    const gr = g.hp.grasps.map((x) => `cap ${x.capacity.toFixed(2)} req ${x.required.toFixed(2)} sq ${x.squeeze.toFixed(2)} src ${x.sources}`);
    return `gp ${g.hp.graspPoint().toArray().map((x)=>x.toFixed(3))} tgt ${g.hp.targetPoint.toArray().map((x)=>x.toFixed(3))} press ${g.hp.pressForce.toFixed(1)} opp ${g.hand.joints[0]?.q.toFixed(2)} grip ${v.toFixed(2)} egg ${t ? [t.x, t.y, t.z].map((x) => x.toFixed(3)).join(',') : '-'} held ${egg?.held} | ${cs.join(' ')} | ${gr.join(' ')} | def ${g.hand.chains.map((c) => c.deficit.toFixed(2)).join(',')}`;
  }, (i / 12) * +gripTo);
  console.log(s);
  await page.waitForTimeout(160);
}
await page.screenshot({ path: out + '-1.png' });
await page.evaluate(() => window.__app.game.input.override.set(-0.125, 0.14, 0));
await page.waitForTimeout(1000);
console.log(await page.evaluate(() => { const g = window.__app.game; const egg = g.pw.props.find((p) => p.name === 'egg'); const t = egg?.body.translation(); return `after lift egg ${t ? [t.x, t.y, t.z].map((x) => x.toFixed(3)).join(',') : '-'} held ${egg?.held} broken ${g.task.broken}`; }));
await page.screenshot({ path: out + '-2.png' });
console.log(logs.join('\n'));
await browser.close();
