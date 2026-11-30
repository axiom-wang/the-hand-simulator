// Visual check: node tools/chop/look.mjs <hand> <grip> <out-prefix> [x y z]
// Takes the in-game shot plus close-ups of the hand holding the sticks.
import { open } from './harness.mjs';
const [hand = 'bionic', grip = '0.3', out = '/tmp/cs/look', x, y, z] = process.argv.slice(2);
const { browser, page, logs } = await open({ hand });
await page.evaluate(([g, x, y, z]) => {
  const G = window.__app.game;
  G.input.mouse.grip = +g;
  if (x !== undefined) {
    const t = G.hp.rootPos.clone().set(+x, +y, +z);
    G.input.override = t;
  }
}, [grip, x, y, z]);
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}-game.png` });
const st = await page.evaluate(() => {
  const G = window.__app.game, T = G.task;
  const r = (v) => v.toArray().map((x) => +x.toFixed(3));
  return { gp: r(G.hp.graspPoint()), tipA: r(T.pose.A.tip), tipB: r(T.pose.B.tip), gCmd: +T.gCmd.toFixed(4), gVis: +T.gVis.toFixed(4), bounds: [r(G.hp.bounds.min), r(G.hp.bounds.max)] };
});
console.log(JSON.stringify(st));
// close-ups around the hand
const shots = [['front', 0.0, 0.15], ['side', 1.4, 0.2], ['thumb', -0.9, 0.3], ['top', 0.3, 1.2]];
for (const [name, yaw, pitch] of shots) {
  await page.evaluate(([yaw, pitch]) => {
    const G = window.__app.game, T = G.task;
    const c = T.pose.A.tip.clone().lerp(G.hp.rootPos, 0.55);
    G.stage.setShot({ target: c, distance: 0.42, yaw, pitch, fov: 30 }, true);
  }, [yaw, pitch]);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${out}-${name}.png` });
}
console.log(logs.slice(-20).join('\n'));
await browser.close();
