// Chopsticks play-test bot.
//   node tools/chop/bot.mjs <hand> [style] [outPrefix] [maxSimSeconds]
// style: careful | rough | squeeze  (rough = fast moves, squeeze = closes hard)
// The game loop is paused and the bot steps the simulation itself (same order as Game.updateTask),
// steering the *tips* of the chopsticks.
import { open } from './harness.mjs';
const [hand = 'prima1', style = 'careful', out = '/tmp/cs/bot', maxT = '150', shots = '1'] = process.argv.slice(2);
const { browser, page, logs } = await open({ hand });
await page.waitForTimeout(600);
await page.evaluate(([style]) => {
  const G = window.__app.game, T = G.task;
  G.paused = true;
  const V = G.hp.rootPos.constructor;
  const h = G.pw.h;
  const S = (window.__bot = { t: 0, events: [], phase: 'pick', target: null, grip: 0, aim: new V(), style, log: [] });
  G.input.override = G.hp.graspPoint(new V());
  const cfg = {
    careful: { speed: 0.12, force: 1.2, gripRate: 0.5 },
    rough: { speed: 0.6, force: 2.0, gripRate: 1.5 },
    squeeze: { speed: 0.15, force: 99, gripRate: 0.85 },
    // no force feedback: close notch by notch until it holds, add one notch, never adjust
    gentle: { speed: 0.12, force: -1, gripRate: 0.5, notch: 0.012 },
  }[style];
  S.cfg = cfg;
  const stepSim = () => {
    const inp = G.input;
    inp.mouse.grip = S.grip;
    inp.update(h);
    G.task.overridePose?.(inp.pose);
    G.hand.retarget(inp.pose);
    const chir = G.hand.spec.form === 'claw' ? 1 : inp.chirality;
    if (chir !== G.hand.chirality) G.hand.setChirality(chir);
    G.hp.targetPoint.copy(inp.targetPoint);
    G.hp.targetQuat.copy(inp.targetQuat);
    G.hand.stepActuators(h);
    G.hp.step(h);
    G.task.fixedUpdate(h);
    G.pw.step();
    G.task.postStep(h);
    S.t += h;
    if (Math.round(S.t / h) % 4 === 0) G.task.update(4 * h);
  };
  // steer the tips: move the override so the tip midpoint approaches `aim` at limited speed
  const tipMid = () => T.pose.A.tip.clone().add(T.pose.B.tip).multiplyScalar(0.5);
  const steer = (aim, which = 'mid') => {
    const tip = which === 'A' ? T.pose.A.tip.clone() : tipMid();
    const err = aim.clone().sub(tip);
    const max = cfg.speed * h;
    if (err.length() > max) err.setLength(max);
    G.input.override.add(err);
    G.input.override.clamp(G.input.ws.bounds.min, G.input.ws.bounds.max);
    return aim.distanceTo(tip);
  };
  const nutPos = (n) => { const t = n.prop.body.translation(); return new V(t.x, t.y, t.z); };
  const free = () => T.nuts.filter((n) => !n.inBowl && !n.held && n.prop.enabled && Math.hypot(nutPos(n).x - 0.092, nutPos(n).z - 0.004) > 0.065);
  const X = () => new V().setFromMatrixColumn(T.carrier, 0);
  let cur = null, wait = 0, lastHeld = false, tries = 0;
  S.run = (seconds) => {
    const end = S.t + seconds;
    while (S.t < end && !T.done) {
      const heldNow = !!T.held;
      if (heldNow !== lastHeld) { S.events.push(`${S.t.toFixed(1)} ${heldNow ? 'GRAB' : 'LOST'} F=${T.force.toFixed(2)} sq=${T.squirts} dr=${T.drops} ${heldNow ? '' : JSON.stringify(T.dbg, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v))}`); lastHeld = heldNow; }
      if (S.phase === 'pick') {
        const cands = free();
        if (!cands.length) { stepSim(); continue; }
        const tm = tipMid();
        cands.sort((a, b) => nutPos(a).distanceTo(tm) - nutPos(b).distanceTo(tm));
        cur = cands[0];
        S.grip = 0;
        const p = nutPos(cur);
        const x = X();
        // anthro: put fixed stick A just beside the kernel; grippers: centre on it
        const sideOff = T.rig.symmetric ? 0 : -(Math.max(cur.shape.rx, cur.shape.rz) * 0.0 + 0.0075);
        S.aim.copy(p).addScaledVector(x, sideOff).add(new V(0, 0.035, 0));
        const d = steer(S.aim, T.rig.symmetric ? 'mid' : 'A');
        if (d < 0.004) { S.phase = 'descend'; wait = 0; }
      } else if (S.phase === 'descend') {
        const p = nutPos(cur);
        const x = X();
        const sideOff = T.rig.symmetric ? 0 : -0.0075;
        S.aim.copy(p).addScaledVector(x, sideOff);
        S.aim.y = p.y - 0.008; // press the tips down to the plate (the push-out stops them)
        const d = steer(S.aim, T.rig.symmetric ? 'mid' : 'A');
        wait += h;
        const lateral = Math.hypot(S.aim.x - (T.rig.symmetric ? tipMid() : T.pose.A.tip).x, S.aim.z - (T.rig.symmetric ? tipMid() : T.pose.A.tip).z);
        if ((lateral < 0.0025 && wait > 0.5) || wait > 2) { S.phase = 'close'; wait = 0; }
      } else if (S.phase === 'close' && cfg.notch) {
        wait += h;
        if (wait > 0.12) {
          wait = 0;
          if (T.held) { S.grip = Math.min(1, S.grip + cfg.notch); S.phase = 'lift'; }
          else S.grip = Math.min(1, S.grip + (S.grip < 0.5 ? 0.06 : cfg.notch));
          if (S.grip >= 1 && !T.held) { S.phase = 'pick'; G.input.override.y += 0.03; }
        }
      } else if (S.phase === 'close') {
        if (T.held) {
          if (T.force < cfg.force && S.grip < 1) S.grip = Math.min(1, S.grip + cfg.gripRate * h * 0.5);
          wait += h;
          if (wait > 0.35 || T.force >= cfg.force) { S.phase = 'lift'; wait = 0; }
        } else {
          S.grip = Math.min(1, S.grip + cfg.gripRate * h);
          wait += h;
          if (wait > 2.5) {
            const f = (v) => v.toArray().map((x) => (x * 1000).toFixed(0)).join(',');
            S.events.push(`${S.t.toFixed(1)} MISS nut ${f(nutPos(cur))} A ${f(T.pose.A.tip)} B ${f(T.pose.B.tip)} g ${(T.gVis * 1000).toFixed(1)}`);
            S.phase = 'pick'; tries++; G.input.override.y += 0.03;
          }
        }
      } else if (S.phase === 'lift' || S.phase === 'carry' || S.phase === 'lower') {
        if (!T.held) { S.phase = 'pick'; S.events.push(`${S.t.toFixed(1)} dropped in ${S.phase}`); continue; }
        // keep the squeeze near the target force (a careful player watches the gauge)
        if (cfg.notch) {
          // blind: keep the grip where it is
        } else if (cfg.force < 50) {
          if (T.force < cfg.force * 0.85) S.grip = Math.min(1, S.grip + 0.3 * h);
          else if (T.force > cfg.force * 1.3) S.grip = Math.max(0, S.grip - 0.3 * h);
        } else S.grip = Math.min(1, S.grip + cfg.gripRate * h);
        const tm = tipMid();
        if (S.phase === 'lift') { S.aim.copy(tm).setY(0.095); if (steer(S.aim) < 0.004) S.phase = 'carry'; }
        else if (S.phase === 'carry') { S.aim.set(0.092, 0.095, 0.004); if (steer(S.aim) < 0.005) S.phase = 'lower'; }
        else { S.aim.set(0.092, 0.06, 0.004); if (steer(S.aim) < 0.004) { S.phase = 'drop'; wait = 0; } }
      } else if (S.phase === 'drop') {
        S.grip = Math.max(0, S.grip - 2 * h);
        wait += h;
        if (wait > 0.6) { S.phase = 'pick'; S.aim.set(0.092, 0.1, 0.004); }
      }
      stepSim();
    }
  };
  S.state = () => ({ t: +S.t.toFixed(1), phase: S.phase, grip: +S.grip.toFixed(2), F: +T.force.toFixed(2), gCmd: +(T.gCmd * 1000).toFixed(1), gVis: +(T.gVis * 1000).toFixed(1), held: !!T.held, inBowl: T.nuts.filter((n) => n.inBowl).length, sq: T.squirts, dr: T.drops, theta: +T.theta.toFixed(3), done: T.done });
}, [style]);
const T0 = Date.now();
let k = 0;
while (true) {
  await page.evaluate(() => window.__bot.run(2));
  const s = await page.evaluate(() => window.__bot.state());
  console.log(JSON.stringify(s));
  if (+shots && k % 3 === 0) await page.screenshot({ path: `${out}-${String(k).padStart(2, '0')}.png` });
  k++;
  if (s.done || s.t > +maxT) break;
}
console.log((await page.evaluate(() => window.__bot.events)).join('\n'));
await page.screenshot({ path: `${out}-end.png` });
console.log('wall', ((Date.now() - T0) / 1000).toFixed(0), 's');
console.log(logs.slice(-15).join('\n'));
await browser.close();
