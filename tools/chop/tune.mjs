// Anthro grip tuning: node tools/chop/tune.mjs <hand> <grip> <out> '<json cfg overrides>'
// Renders hand-frame views (thumb side, palm side, back) and dumps hand-local points (mm).
import { open } from './harness.mjs';
const [hand = 'prima1', grip = '0.3', out = '/tmp/cs/tune', cfg = '{}'] = process.argv.slice(2);
const { browser, page, logs } = await open({ hand });
await page.evaluate(([g, cfg]) => {
  const G = window.__app.game;
  Object.assign(G.task.rig.cfg, JSON.parse(cfg));
  G.input.mouse.grip = +g;
  G.hp.bounds.max.y = 0.6; G.input.ws.bounds.max.y = 0.6;
  G.input.override = G.hp.rootPos.clone().set(-0.05, 0.45, -0.04);
  document.getElementById('ui').style.display = 'none';
}, [grip, cfg]);
await page.waitForTimeout(2600);
const dump = await page.evaluate(() => {
  const G = window.__app.game, T = G.task, hand = G.hand;
  hand.root.updateMatrixWorld(true);
  const inv = hand.mirror.matrixWorld.clone().invert();
  const mm = (v) => v.clone().applyMatrix4(inv).toArray().map((x) => Math.round(x * 1000));
  const o = {};
  for (const k of ['tip0', 'tip1', 'tip2', 'tip3', 'tip4']) o[k] = mm(hand.anchors.get(k).getWorldPosition(G.hp.rootPos.clone()));
  for (const l of hand.links) if (/thumb|index|middle/.test(l.name)) o[l.name] = [mm(l.collider.a.clone().applyMatrix4(l.node.matrixWorld)), mm(l.collider.b.clone().applyMatrix4(l.node.matrixWorld)), Math.round(l.collider.r * 1000)];
  o.A = [mm(T.pose.A.back), mm(T.pose.A.tip)];
  o.B = [mm(T.pose.B.back), mm(T.pose.B.tip)];
  o.g = [+T.gCmd.toFixed(4), +T.gVis.toFixed(4), +T.rig.t?.toFixed(3)];
  return o;
});
for (const [k, v] of Object.entries(dump)) console.log(k, JSON.stringify(v));
// views in the hand frame: camera along +X (thumb side), +Z (palm), -Z (back), +Y (fingertips)
const views = { thumb: [1, 0, 0], palm: [0.2, 0, 1], pinky: [-1, 0, 0.1], tips: [0.3, 1, 0.4] };
for (const [name, d] of Object.entries(views)) {
  await page.evaluate((d) => {
    const G = window.__app.game, hand = G.hand, T = G.task;
    G.paused = true;
    hand.root.updateMatrixWorld(true);
    const M = hand.mirror.matrixWorld;
    const c = new hand.root.position.constructor(0.035, 0.12, 0.06).applyMatrix4(M);
    const dir = new hand.root.position.constructor(...d).normalize();
    const dw = dir.clone().applyMatrix4(M).sub(new hand.root.position.constructor(0, 0, 0).applyMatrix4(M)).normalize();
    const cam = G.stage.camera;
    G.stage.setShot({ target: c, distance: 0.0001, yaw: 0, pitch: 0 }, true);
    G.__look = { c, dw };
    const prev = G.stage.update.bind(G.stage);
    const upw = new hand.root.position.constructor(0, 1, 0).applyMatrix4(M).sub(new hand.root.position.constructor(0, 0, 0).applyMatrix4(M)).normalize();
    G.stage.update = (dt) => { prev(dt); cam.position.copy(c).addScaledVector(dw, 0.42); cam.up.copy(upw); cam.lookAt(c); };
  }, d);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}-${name}.png`, clip: { x: 320, y: 100, width: 800, height: 700 } });
}
console.log(logs.slice(-10).join('\n'));
await browser.close();
