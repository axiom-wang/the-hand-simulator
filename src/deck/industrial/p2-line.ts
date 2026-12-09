// P2 一只手，覆盖多种工件. Two lanes fed with the same parts: a generic parallel
// gripper (left) and Synca XFS with Flex 2 (right). Beat 1: one part type, both
// keep up. Beat 2: the parts start to vary; the gripper stops to change jaws each
// time, the hand does not. Both work cycles take exactly the same time: the only
// difference shown is the jaw change. Everything is labelled 示意.
import * as T from 'three';
import type { Ctx, Page } from '../pages';
import { type Work, MAT, WORK_MATS, workpiece, jawPair, setJaw, conveyor, tote, plinth, box, shadows, sstep, lerp } from './kit';

const CLIP = 'reach_grasp_place';
const RATE = 1.4;                       // playback rate of Synca's clip (visual rhythm only)
const ATTACH = 1.2, RELEASE = 3.7, LEN = 5.4; // clip seconds
const T_CYCLE = LEN / RATE;
const CHANGE = 3.4;                     // gripper jaw change, seconds (visual)
const SPACING = .19;                    // part pitch on the belt
const V = SPACING / T_CYCLE;            // belt speed
const C0 = V * ATTACH / RATE;           // belt travel from t=0 to the first pick
const OPEN = .9;                        // belt length visible outside the infeed hood
const UP = 1.5;                         // belt length upstream of the pick point
const LANE_GAP = .86;
const VARIED: Work[] = ['cylinder', 'lbracket', 'box', 'ring', 'pouch'];
const RACK: Work[] = ['block', ...VARIED];
const SLOT = .065;
const T0 = 1.6;                         // page time the line starts

interface RigInternals { parked: T.Matrix4[]; props: Map<string, T.Object3D>; stands: T.Group }

export const p2: Page = {
  id: 'i2', chapter: '2', title: '一只手，覆盖多种工件', beats: 1,
  notes: '第一拍：大批量、单一工件，夹爪又快又稳，"这种活夹爪做得很好，我们不跟它抢"。\n第二拍（再按一次）：工件开始变。夹爪每来一种新工件就要停下来换夹具，传送带跟着停；灵巧手一路抓下去。两个工位一个循环的时间完全一样，差别只在换不换夹具。\n不说"节省多少换型时间"，我们没有这种数据。工件是中性造型，具体工件要现场验证。',
  html: () => `<div class="col">
      <p class="kicker"><i></i>02<span>/</span>场景</p>
      <h1 data-at="0">一只手<br>覆盖多种工件</h1>
      <div data-beat-hide="1"><p class="desc" data-at=".5">大批量、单一工件：<br>夹爪做得很好。</p></div>
      <div data-beat="1"><p class="desc" data-at="0">多品种、常换型：<br>每换一种工件，夹爪要停下换夹具。</p></div>
    </div>
    <p class="src"><span>工件为中性造型 · 动作时长不代表节拍 · 具体工件需要现场验证</span><em>示意</em></p>`,
  enter(c) { buildLine(c); },
  beat(c) { (c as Ctx & { p2Vary?: () => void }).p2Vary?.(); },
};

function buildLine(c: Ctx) {
  const s = c.a.synca, rig = s.rig, inner = rig as unknown as RigInternals;
  // ── Synca: where its clip picks and places, in the holder frame ──
  rig.choose(CLIP);
  rig.mount.updateMatrix();
  const local = inner.parked.map(m => rig.mount.matrix.clone().multiply(m));
  const p0 = new T.Vector3().setFromMatrixPosition(local[0]), p1 = new T.Vector3().setFromMatrixPosition(local[1]);
  const yaw = Math.atan2(p1.z - p0.z, p1.x - p0.x);
  const yq = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), yaw);
  const xS = .36;
  const base = new T.Vector3(xS, 0, 0).sub(p0.clone().applyQuaternion(yq)).setY(0);
  const H = new T.Matrix4().compose(base, yq, new T.Vector3(1, 1, 1));
  const P0 = p0.clone().applyMatrix4(H), P1 = p1.clone().applyMatrix4(H);
  const Q0 = yq.clone().multiply(new T.Quaternion().setFromRotationMatrix(local[0]));
  // Hard cut, like the camera: a tween would slide P1's Flex 2 off across the
  // new wide shot and fly Synca in from the side.
  c.cast({ synca: { pos: base.toArray() as [number, number, number], yaw } }, 0);
  s.set({}); s.frozen = true; rig.play(0);
  const prop = inner.props.get(CLIP);
  if (prop) prop.visible = false;
  c.exit(() => { if (prop) prop.visible = true; inner.stands.visible = true; s.frozen = false; });
  const link = rig.root.getObjectByName('R_WR2_Link')!;
  const grip = new T.Matrix4().makeTranslation(.132, -.035, -.014);

  const root = c.add(new T.Group());
  const xG = xS - LANE_GAP;
  // The gripper places to the same side as Synca; its jaw rack sits on the other side.
  const G0 = new T.Vector3(xG, P0.y, P0.z), G1 = new T.Vector3(xG + (P1.x - P0.x), P1.y, P1.z);

  // Rest height of each part kind on a belt (oriented like the part at pick).
  const restHalf = new Map<Work, number>();
  for (const k of RACK) {
    const o = workpiece(k); o.quaternion.copy(Q0); o.updateMatrixWorld(true);
    restHalf.set(k, -new T.Box3().setFromObject(o).min.y);
  }
  const top = P0.y - restHalf.get('block')!;

  // ── belts, hoods, output totes ──
  const belts = [xG, xS].map(x => {
    const b = conveyor(-UP, .12, top); b.group.position.x = x; root.add(b.group);
    const hood = box(.2, .13, UP - OPEN, MAT.white, .01); hood.position.set(x, top + .065, -UP + (UP - OPEN) / 2);
    root.add(shadows(hood));
    const lip = box(.17, .004, .01, MAT.graphite); lip.position.set(x, top + .11, -OPEN + .005); root.add(lip);
    return b;
  });
  const outs = [G1, P1].map((p, i) => {
    const t = tote(.17, .055, .15), topY = p.y - .035;
    const floor = Math.max(.02, topY - .055);
    t.position.set(p.x + (i === 0 ? 0 : .02), floor, p.z);
    root.add(t, (() => { const pl = plinth(.18, .16, floor); pl.position.set(t.position.x, 0, p.z); return pl; })());
    return { pos: t.position.clone(), floor: floor + .004 };
  });

  // ── gripper gantry ──
  const rackX0 = G0.x - .2;
  const beamA = G1.x + .1, beamB = rackX0 - SLOT * (RACK.length - 1) - .07;
  const travel = Math.max(G0.y, G1.y) + .13;
  const beamY = travel + .2;
  const beam = box(beamA - beamB, .04, .05, MAT.white, .006); beam.position.set((beamA + beamB) / 2, beamY, -.11);
  root.add(shadows(beam));
  for (const x of [beamA, beamB]) { const post = box(.04, beamY + .02, .04, MAT.white, .006); post.position.set(x, (beamY + .02) / 2, -.11); root.add(shadows(post)); }
  const carriage = new T.Group(); root.add(carriage);
  const sled = box(.07, .06, .08, MAT.light, .006); sled.position.set(0, beamY, -.075); carriage.add(shadows(sled));
  const arm = box(.03, .03, .1, MAT.light, .004); arm.position.set(0, beamY - .045, -.035); carriage.add(shadows(arm));
  const rod = new T.Mesh(new T.CylinderGeometry(.009, .009, 1, 20), MAT.steel); carriage.add(shadows(rod));
  const body = box(.05, .04, .055, MAT.white, .006); carriage.add(shadows(body));
  // tool rack
  const rackTop = G1.y + .005;
  const rack = box(SLOT * RACK.length + .04, .03, .09, MAT.white, .006);
  rack.position.set(rackX0 - SLOT * (RACK.length - 1) / 2, rackTop - .015, 0);
  root.add(shadows(rack), (() => { const pl = plinth(SLOT * RACK.length + .02, .07, rackTop - .03, MAT.light); pl.position.set(rack.position.x, 0, 0); return pl; })());
  const jaws = new Map<Work, T.Group>(RACK.map(k => [k, jawPair(k)]));
  for (const j of jaws.values()) root.add(j);
  const slotPos = (k: Work) => new T.Vector3(rackX0 - SLOT * RACK.indexOf(k), rackTop + .074, 0);

  // ── schedule ──
  let K2 = Infinity;                    // first varied part (set on beat 2)
  const kind = (k: number): Work => k < K2 ? 'block' : VARIED[k - K2] ?? 'block';
  const count = () => K2 === Infinity ? Infinity : K2 + VARIED.length;
  const changesUpTo = (k: number) => k < K2 ? 0 : Math.min(k - K2 + 1, VARIED.length);
  const start = (lane: number, k: number) => T0 + k * T_CYCLE + (lane === 0 ? CHANGE * changesUpTo(k) : 0);
  const stalled = (lane: number, t: number) => {
    if (lane === 1 || K2 === Infinity) return 0;
    let sum = 0;
    for (let k = K2; k < count(); k++) { const s0 = start(0, k) - CHANGE; sum += T.MathUtils.clamp(t - s0, 0, CHANGE); }
    return sum;
  };
  const advance = (lane: number, t: number) => V * Math.max(0, t - T0 - stalled(lane, t));
  (c as Ctx & { p2Vary?: () => void }).p2Vary = () => {
    // Parts still under the hood become varied; what the audience has already seen stays.
    const a = advance(0, c.t);
    K2 = Math.max(0, Math.ceil((a - C0 + OPEN) / SPACING));
    labels.forEach(l => { l.style.opacity = '1'; });
  };

  // ── parts ──
  const parts = new Map<string, T.Object3D>();
  const used = new Set<string>();
  const part = (lane: number, k: number) => {
    const key = `${lane}:${k}:${kind(k)}`; used.add(key);
    let o = parts.get(key);
    if (!o) { o = workpiece(kind(k), WORK_MATS[k % 3]); o.matrixAutoUpdate = false; root.add(o); parts.set(key, o); }
    return o;
  };
  const q = new T.Quaternion(), v = new T.Vector3(), one = new T.Vector3(1, 1, 1);
  const pile = (k: number) => new T.Vector3(((k * 7) % 3 - 1) * .045, 0, (((k * 5) % 3) - 1) * .04);

  // Pose of lane `lane`'s part k at time t; false when it is not on stage.
  function placePart(lane: number, k: number, t: number, handWorld: T.Matrix4 | null): boolean {
    const S = start(lane, k), at = S + ATTACH / RATE, rel = S + RELEASE / RATE;
    const x = lane === 0 ? xG : xS, pick = lane === 0 ? G0 : P0;
    const half = restHalf.get(kind(k))!;
    const o = part(lane, k);
    if (t < at) {
      const sPos = advance(lane, t) - k * SPACING - C0;
      if (sPos < -OPEN - .02 || sPos < -UP) { o.visible = false; return true; }
      o.visible = true;
      const rest = new T.Vector3(x, top + half, pick.z + sPos);
      // Lift into the grasp over the last moment before the pick.
      const lift = sstep(t, at - .25, at);
      if (lift > 0 && handWorld) {
        handWorld.decompose(v, q, new T.Vector3());
        rest.lerp(v, lift); q.slerp(Q0, 1 - lift);
      } else q.copy(Q0);
      o.matrix.compose(rest, q, one); return true;
    }
    if (t < rel) { o.visible = true; if (handWorld) o.matrix.copy(handWorld); return true; }
    // Released: fall into the tote, then stay in the pile.
    const out = outs[lane], drop = T.MathUtils.clamp((t - rel) / .38, 0, 1);
    const from = lane === 0 ? G1 : P1;
    const to = out.pos.clone().add(pile(k)).setY(out.floor + half);
    v.lerpVectors(from, to, drop * drop);
    v.x = lerp(from.x, to.x, drop); v.z = lerp(from.z, to.z, drop);
    o.visible = true; o.matrix.compose(v, Q0, one);
    return true;
  }

  // ── gripper state at time t ──
  const jawHalf: Record<Work, [number, number]> = { block: [.03, .0185], cylinder: [.03, .02], lbracket: [.032, .021], box: [.03, .0185], ring: [.006, .0145], pouch: [.032, .019] };
  function gripper(t: number) {
    // Which part / change is active?
    let mounted: Work = 'block', x = G0.x, y = G0.y + .12, half = jawHalf.block[0], held = -1, inChange: { from: Work; to: Work; u: number } | null = null;
    const n = count();
    for (let k = 0; k < Math.min(n, 400); k++) {
      const S = start(0, k);
      if (k >= K2 && k < n) {
        const from = kind(k - 1), to = kind(k);
        if (t >= S - CHANGE && t < S) { inChange = { from, to, u: (t - S + CHANGE) / CHANGE }; mounted = from; break; }
      }
      if (t < S) { mounted = kind(Math.max(0, k - 1)); if (k === 0) mounted = 'block'; break; }
      mounted = kind(k);
      if (t < S + T_CYCLE) {
        const tau = (t - S) * RATE, open = jawHalf[mounted][0], shut = jawHalf[mounted][1];
        const hy = G0.y + .12;
        // x along the beam, y of the jaw centre
        if (tau < 1.8) x = G0.x; else if (tau < 3.2) x = lerp(G0.x, G1.x, sstep(tau, 1.8, 3.2)); else if (tau < 4.1) x = G1.x; else x = lerp(G1.x, G0.x, sstep(tau, 4.1, 5.4));
        if (tau < .5) y = hy; else if (tau < 1.2) y = lerp(hy, G0.y, sstep(tau, .5, 1.2)); else if (tau < 1.35) y = G0.y;
        else if (tau < 1.8) y = lerp(G0.y, travel, sstep(tau, 1.35, 1.8)); else if (tau < 3.2) y = travel;
        else if (tau < 3.7) y = lerp(travel, G1.y, sstep(tau, 3.2, 3.7)); else if (tau < 4.1) y = lerp(G1.y, hy, sstep(tau, 3.7, 4.1)); else y = hy;
        half = tau < 1.2 ? open : tau < 1.35 ? lerp(open, shut, sstep(tau, 1.2, 1.35)) : tau < 3.7 ? shut : lerp(shut, open, sstep(tau, 3.7, 3.9));
        if (tau >= ATTACH && tau < RELEASE) held = k;
        break;
      }
      if (k === n - 1) { x = G0.x; y = G0.y + .12; }
    }
    let jaw: Work | null = mounted;
    if (inChange) {
      const u = inChange.u, a = slotPos(inChange.from), b = slotPos(inChange.to), hy = G0.y + .12;
      const low = a.y - .065;                     // fingertip height when the jaw is docked
      if (u < .25) { x = lerp(G0.x, a.x, sstep(u, 0, .25)); y = lerp(hy, travel, sstep(u, 0, .12)); }
      else if (u < .35) { x = a.x; y = lerp(travel, low, sstep(u, .25, .35)); }
      else if (u < .45) { x = a.x; y = lerp(low, travel, sstep(u, .35, .45)); jaw = null; }
      else if (u < .6) { x = lerp(a.x, b.x, sstep(u, .45, .6)); y = travel; jaw = null; }
      else if (u < .7) { x = b.x; y = lerp(travel, low, sstep(u, .6, .7)); jaw = u < .68 ? null : inChange.to; }
      else if (u < .8) { x = b.x; y = lerp(low, travel, sstep(u, .7, .8)); jaw = inChange.to; }
      else { x = lerp(b.x, G0.x, sstep(u, .8, 1)); y = lerp(travel, hy, sstep(u, .9, 1)); jaw = inChange.to; }
      if (jaw) half = jawHalf[jaw][0];
    }
    return { x, y, half, held, jaw, changes: (() => { let n2 = 0; for (let k = K2; k < count(); k++) if (t >= start(0, k) - CHANGE) n2++; return n2; })() };
  }

  // ── labels ──
  const tagG = c.add(new T.Object3D()); tagG.position.set((G0.x + G1.x) / 2, beamY + .12, -.11);
  const tagS = c.add(new T.Object3D()); tagS.position.set((P0.x + P1.x) / 2, beamY + .12, -.11);
  c.label(tagG, '<b>夹爪工位</b><span class="cnt">换夹具 <em id="cg">0</em> 次</span>', 'station');
  c.label(tagS, '<b>灵巧手工位</b><span class="cnt">换夹具 <em id="cs">0</em> 次</span>', 'station');
  const labels = [...c.layer.ownerDocument.querySelectorAll<HTMLElement>('.label.station .cnt')];
  labels.forEach(l => { l.style.opacity = '0'; l.style.transition = 'opacity .6s'; });

  // ── camera ──
  const cx = (beamB + P1.x + .1) / 2;
  c.look({ target: [cx, .42, -.2], az: .45, el: .42, dist: 4.1, shift: 310 }, 0);
  c.look({ target: [cx, .44, -.15], az: .28, el: .3, dist: 3.6, shift: 310 }, 2.4);
  c.textStart = 1.2;

  let lastChanges = -1;
  const hand = new T.Matrix4();
  c.every(() => {
    const t = c.t;
    // Synca
    const k = Math.floor((t - T0) / T_CYCLE);
    const n = count();
    const tau = t < T0 || k >= n ? 0 : (t - start(1, k)) * RATE;
    rig.play(Math.min(tau, LEN));
    inner.stands.visible = false;
    s.holder.updateMatrixWorld(true);
    hand.multiplyMatrices(link.matrixWorld, grip);
    // Gripper
    const g = gripper(t);
    carriage.position.x = g.x;
    body.position.set(0, g.y + .085, 0);
    rod.position.set(0, (beamY - .045 + g.y + .105) / 2, 0); rod.scale.y = Math.max(.01, beamY - .045 - (g.y + .105));
    arm.position.set(0, beamY - .045, -.035);
    for (const [w, j] of jaws) {
      if (w === g.jaw) { j.position.set(g.x, g.y + .065, 0); setJaw(j, g.half); }
      else { j.position.copy(slotPos(w)); setJaw(j, jawHalf[w][0]); }
    }
    const gHand = new T.Matrix4().compose(new T.Vector3(g.x, g.y, G0.z), Q0, new T.Vector3(1, 1, 1));
    // Belts
    belts.forEach((b, lane) => b.setAdvance(advance(lane, t)));
    // Parts: visible window on each lane, held ones, and the pile.
    used.clear();
    for (let lane = 0; lane < 2; lane++) {
      const a = advance(lane, t);
      const kHi = Math.min(n - 1, Math.floor((a - C0 + UP) / SPACING));
      const kLo = Math.max(0, kHi - 16);
      for (let kk = kLo; kk <= kHi; kk++) {
        const held = lane === 0 ? g.held === kk : (kk === k && tau >= ATTACH && tau < RELEASE);
        const lift = lane === 0 ? (g.held === kk || (kk === nextPick(0, t))) : (kk === k);
        placePart(lane, kk, t, held || lift ? (lane === 0 ? gHand : hand) : null);
      }
    }
    for (const [key, o] of parts) if (!used.has(key)) { o.removeFromParent(); parts.delete(key); }
    if (g.changes !== lastChanges) {
      lastChanges = g.changes;
      const e = c.layer.ownerDocument.getElementById('cg'); if (e) e.textContent = String(g.changes);
    }
  });
  function nextPick(lane: number, t: number) {
    for (let k = 0; k < Math.min(count(), 400); k++) if (t < start(lane, k) + ATTACH / RATE) return k;
    return -1;
  }
}
