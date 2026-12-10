// Synca sorting parts tote → tote at the station (P8, P10; P12 may reuse it).
// Each bin_sort_wp_* clip picks at the centre of the left tote and places at the
// centre of the right one. Three parts take turns: the next part waits in a
// corner of its tote and slides to the centre while the arm is away; a placed
// part slides off the centre before the next one comes. The part being sorted
// sits on the clip's `support` posts (one or two, placed where the fingers that
// wrap under the part never go), standing on the tote floor at its centre.
// After the three parts have crossed, the arm sorts them back (the clip played in
// reverse is the same motion the other way round), so production keeps going.
// Durations are visual rhythm only.
import * as T from 'three';
import type { Ctx } from '../pages';
import type { Actor } from '../engine';
import { sample, type StudioRig } from '../../xynova/studio-rig';
import { hasClip, type IndustrialClip } from './assets';
import type { Station, ToteKey } from './station';

/** Preferred parts, in order; the first three with a clip are used. */
const PREFERRED = ['wp_block', 'wp_ring', 'wp_lbracket', 'wp_cylinder', 'wp_box', 'wp_plate'];
const RATE = 1.1;
const ATTACH = .8, RELEASE = 3.8, END = 6;
/** Rest slots (tote-local x/z, metres from the centre) for waiting / placed parts. */
const SLOTS: [number, number][] = [[.068, .068], [.068, -.068], [-.068, .068], [-.068, -.068]];

interface Inner { props: Map<string, T.Object3D>; stands: T.Group; prop?: T.Object3D; parked: T.Matrix4[] }
type Slot = number; // -1 = centre, else index into SLOTS
interface Layout { k: number; where: Record<string, { tote: ToteKey; slot: Slot }>; riser: Record<ToteKey, string | null> }

export const sortClip = (wp: string) => 'bin_sort_' + wp;
export function sortParts(rig: StudioRig) { return PREFERRED.filter(w => hasClip(rig, sortClip(w))).slice(0, 3); }
export const canSort = (rig: StudioRig) => sortParts(rig).length > 0;

/** Centre pose of a part (tote-local) at pick / place, and its support size. Cached per part. */
interface PartInfo { centre: Record<ToteKey, { p: T.Vector3; q: T.Quaternion }>; support: { c: T.Vector3; size: T.Vector3 }[] | null }
const infoCache = new Map<string, PartInfo>();
function partInfo(st: Station, rig: StudioRig, wp: string): PartInfo {
  const key = wp + ':' + st.tote.size.join(',');
  let info = infoCache.get(key);
  if (info) return info;
  const inner = rig as unknown as Inner;
  const pose = { ...rig.control.targets }, prop = inner.prop, wasVisible = prop?.visible;
  rig.choose(sortClip(wp));
  rig.control.setPose(pose); Object.assign(rig.control.values, rig.control.targets); rig.control.update(0);
  if (inner.prop) inner.prop.visible = false;
  if (prop && wasVisible !== undefined) prop.visible = wasVisible;
  // parked[] are in the rig mount frame = Synca base frame (the frame of `bins`).
  const centre = {} as PartInfo['centre'];
  (['pick', 'place'] as ToteKey[]).forEach((k, i) => {
    const toteInBase = st.baseFrame.clone().invert().multiply(st.toteHome[k]);
    const m = toteInBase.invert().multiply(inner.parked[i]);
    const p = new T.Vector3(), q = new T.Quaternion(); m.decompose(p, q, new T.Vector3());
    centre[k] = { p, q };
  });
  const posts = (rig.data.clips[sortClip(wp)] as IndustrialClip).support?.posts;
  info = {
    centre,
    support: posts?.length ? posts.slice(0, 2).map(p => ({
      c: new T.Vector3(p.centerMm[0] / 1000, 0, p.centerMm[1] / 1000),
      size: new T.Vector3(p.sizeMm[0] / 1000, p.sizeMm[1] / 1000, p.sizeMm[2] / 1000),
    })) : null,
  };
  infoCache.set(key, info);
  return info;
}

function layoutOf(st: Station): Layout | undefined { return st.group.userData.sortLayout as Layout | undefined; }

/** Put the parts back to the opening state: all in the left tote, the first at the centre. */
export function resetSort(st: Station, rig: StudioRig) {
  const P = sortParts(rig);
  const where: Layout['where'] = {};
  P.forEach((w, i) => { where[w] = { tote: 'pick', slot: i === 0 ? -1 : i - 1 }; });
  const L: Layout = { k: 0, where, riser: { pick: P[0] ?? null, place: P[0] ?? null } };
  st.group.userData.sortLayout = L;
  apply(st, rig, L);
}
/** Show the parts as the station's layout has them (the opening layout if there is none yet). */
export function showLayout(st: Station, rig: StudioRig) {
  const P = sortParts(rig);
  if (!P.length) return;
  const L = layoutOf(st);
  if (!L || Object.keys(L.where).join() !== P.join()) resetSort(st, rig);
  else apply(st, rig, L);
}
/** Lay out parts and risers exactly as the layout says (no animation). */
function apply(st: Station, rig: StudioRig, L: Layout) {
  for (const [w, at] of Object.entries(L.where)) {
    const o = st.part(w); st.totes[at.tote].add(o); o.visible = true;
    poseAt(st, rig, w, at.tote, at.slot, o);
  }
  for (const k of ['pick', 'place'] as ToteKey[]) setRiser(st, rig, k, L.riser[k]);
}
function poseAt(st: Station, rig: StudioRig, w: string, tote: ToteKey, slot: Slot, o: T.Object3D) {
  const info = partInfo(st, rig, w), c = info.centre[tote];
  if (slot < 0) { o.position.copy(c.p); o.quaternion.copy(c.q); return; }
  const [x, z] = SLOTS[slot];
  o.position.set(x, st.tote.floor, z); o.quaternion.copy(c.q);
}
function setRiser(st: Station, rig: StudioRig, k: ToteKey, w: string | null, from?: { p: T.Vector3; q: T.Quaternion; s: T.Vector3 }, u = 1) {
  const r = st.risers[k];
  const to = riserPose(st, rig, k, w);
  if (from) {
    r.position.lerpVectors(from.p, to.p, u); r.quaternion.slerpQuaternions(from.q, to.q, u); r.scale.lerpVectors(from.s, to.s, u);
    // The posts switch to the new part's at once; while the group moves between the two part heights,
    // squash them so they always stand on the tote floor (a taller post would poke through the floor).
    const h = to.p.y - st.tote.floor;
    if (w && h > .001) r.scale.y = Math.max(.0001, (r.position.y - st.tote.floor) / h) * to.s.y;
  } else { r.position.copy(to.p); r.quaternion.copy(to.q); r.scale.copy(to.s); }
  // Posts in the part's local frame (the group sits at the part's bottom centre; its y scale grows them).
  const posts = (w ? partInfo(st, rig, w).support : null) ?? [];
  r.children.forEach((m, i) => {
    const p = posts[i];
    m.visible = !!p;
    if (p) { m.position.copy(p.c); m.scale.copy(p.size); }
  });
  r.visible = r.scale.y > .0008 && posts.length > 0;
}
function riserPose(st: Station, rig: StudioRig, k: ToteKey, w: string | null) {
  const info = w ? partInfo(st, rig, w) : null;
  const c = info?.centre[k];
  const s = info?.support;
  if (!c || !s) {
    // No support: a flat pad at the tote centre with zero height.
    const any = c ?? { p: new T.Vector3(0, st.tote.floor, 0), q: new T.Quaternion() };
    return { p: any.p.clone().setY(st.tote.floor), q: any.q.clone(), s: new T.Vector3(.02, .0001, .02) };
  }
  return { p: c.p.clone(), q: c.q.clone(), s: new T.Vector3(1, 1, 1) };
}

/**
 * Joint-space blend from `from` to `to` (w 0…1) that lifts the hand on the way, using the sort clip's
 * own lift (pickClosed → lift) as the lifting direction. A straight joint blend that starts low in a
 * tote (e.g. leaving P8 mid-cycle) would sweep the forearm through the tote wall.
 */
export function liftedPose(rig: StudioRig, from: Record<string, number>, to: Record<string, number>, w: number) {
  const P = sortParts(rig), clip = P.length ? rig.data.clips[sortClip(P[0])] : null;
  const a = clip ? sample(clip, 1.4) : null, b = clip ? sample(clip, 2.0) : null;
  const arc = 1.5 * Math.sin(Math.PI * w), pose: Record<string, number> = {};
  for (const j of Object.keys(to)) {
    const lift = a && b && /^R_joint\d$/.test(j) ? (b[j] ?? 0) - (a[j] ?? 0) : 0;
    pose[j] = T.MathUtils.lerp(from[j] ?? to[j], to[j], w) + arc * lift;
  }
  return pose;
}

interface Tween { run(u: number): void; dur: number; t: number; done?: () => void }

export interface Sorter {
  /** Synca joint pose the sorting starts from (for pages that move the arm there first). */
  readonly startPose: Record<string, number>;
}

/**
 * Run the sorting from page time `at` (the arm blends to the start pose over `lead`
 * seconds first). Resumes from the layout the station holds (P8 → P10); call
 * resetSort() before to start over. Leaving the page snaps everything to a
 * consistent layout so the next page can resume.
 */
export function runSort(c: Ctx, st: Station, s: Actor, at: number, lead = .8): Sorter | null {
  const rig = s.rig, inner = rig as unknown as Inner;
  const P = sortParts(rig);
  if (!P.length) return null;
  s.frozen = true;
  const before = { ...rig.control.targets };
  let from: Record<string, number> | null = null;
  if (Object.keys(layoutOf(st)?.where ?? {}).join() !== P.join()) resetSort(st, rig);
  const L = layoutOf(st)!;
  apply(st, rig, L);
  const n = P.length;
  const cyc = (k: number) => {
    const run = Math.floor(k / n), i = k % n, fwd = run % 2 === 0;
    const part = fwd ? P[i] : P[n - 1 - i];
    return { fwd, part, src: (fwd ? 'pick' : 'place') as ToteKey, dst: (fwd ? 'place' : 'pick') as ToteKey };
  };
  const tau = (k: number, sigma: number) => cyc(k).fwd ? sigma : END - sigma;
  const start = cyc(L.k);
  const startPose = sample(rig.data.clips[sortClip(start.part)], tau(L.k, 0));

  // partInfo() chose clips to read their prop poses: put the arm back where it was until the blend starts.
  rig.control.setPose(before); Object.assign(rig.control.values, rig.control.targets); rig.control.update(0);
  if (inner.prop) inner.prop.visible = false;
  const tweens: Tween[] = [];
  const tween = (dur: number, run: (u: number) => void, done?: () => void) => { tweens.push({ dur, t: 0, run, done }); };
  const k0 = L.k;
  let k = L.k, sigma = -1, chosen = -1, prevSigma = 0, held = false;
  const ev = { dst: false, src: false };
  const freeSlot = (tote: ToteKey) => {
    const used = new Set(Object.values(L.where).filter(w => w.tote === tote).map(w => w.slot));
    return SLOTS.findIndex((_, i) => !used.has(i));
  };
  const moveRiser = (k2: ToteKey, w: string | null, dur: number) => {
    if (L.riser[k2] === w) return;
    const r = st.risers[k2];
    const fromPose = { p: r.position.clone(), q: r.quaternion.clone(), s: r.scale.clone() };
    L.riser[k2] = w;
    tween(dur, u => setRiser(st, rig, k2, w, fromPose, T.MathUtils.smoothstep(u, 0, 1)));
  };
  const glide = (w: string, tote: ToteKey, slot: Slot, dur: number, delay = 0) => {
    const o = st.part(w);
    const a = { p: o.position.clone(), q: o.quaternion.clone() };
    L.where[w] = { tote, slot };
    const b = new T.Object3D(); poseAt(st, rig, w, tote, slot, b);
    tween(dur + delay, u => {
      const v = T.MathUtils.smoothstep((u * (dur + delay) - delay) / dur, 0, 1);
      o.position.lerpVectors(a.p, b.position, v);
      o.position.y += .01 * Math.sin(Math.PI * v);
      o.quaternion.slerpQuaternions(a.q, b.quaternion, v);
    });
  };
  const finish = () => { for (const tw of tweens.splice(0)) { tw.run(1); tw.done?.(); } };

  c.every(dt => {
    for (const tw of [...tweens]) { tw.t = Math.min(tw.dur, tw.t + dt); tw.run(tw.dur ? tw.t / tw.dur : 1); if (tw.t >= tw.dur) { tweens.splice(tweens.indexOf(tw), 1); tw.done?.(); } }
    const t = c.t - at;
    if (t < 0) return;
    if (t < lead) {
      // Blend the arm (and hand) from wherever it is to the start pose.
      from ??= { ...rig.control.targets };
      const pose = liftedPose(rig, from, startPose, T.MathUtils.smoothstep(t / lead, 0, 1));
      rig.control.setPose(pose); Object.assign(rig.control.values, rig.control.targets); rig.control.update(0);
      if (inner.prop) inner.prop.visible = false;
      return;
    }
    sigma = (t - lead) * RATE - (k - k0) * END;
    while (sigma >= END) { endCycle(); sigma -= END; }
    const cy = cyc(k);
    if (chosen !== k) { rig.choose(sortClip(cy.part)); chosen = k; ev.dst = ev.src = false; prevSigma = 0; }
    const tt = tau(k, sigma);
    rig.play(tt);
    // Grasp / release: swap the station's copy and the rig's own prop.
    const inHand = tt >= ATTACH && tt <= RELEASE;
    const me = st.part(cy.part);
    if (inHand !== held) {
      held = inHand;
      if (!held) { st.totes[cy.dst].add(me); L.where[cy.part] = { tote: cy.dst, slot: -1 }; poseAt(st, rig, cy.part, cy.dst, -1, me); }
    }
    me.visible = !held;
    if (inner.prop) inner.prop.visible = held;
    // Windows in which a tote is free of the hand (sigma, see the header of this file).
    const dstFree = cy.fwd ? [.2, 2.4] : [.8, 3.2], srcFree = cy.fwd ? [2.8, 5.2] : [3.6, 5.8];
    if (!ev.dst && sigma >= dstFree[0] && prevSigma <= dstFree[1]) {
      ev.dst = true;
      const span = (dstFree[1] - dstFree[0]) / RATE;
      const occupant = Object.entries(L.where).find(([w, at2]) => at2.tote === cy.dst && at2.slot < 0 && w !== cy.part)?.[0];
      if (occupant) glide(occupant, cy.dst, freeSlot(cy.dst), span * .5);
      const r = cy.part;
      setTimeout0(() => moveRiser(cy.dst, r, span * .4), occupant ? span * .55 : 0);
    }
    if (!ev.src && sigma >= srcFree[0]) {
      ev.src = true;
      const nx = cyc(k + 1), span = (srcFree[1] - srcFree[0]) / RATE;
      if (nx.src === cy.src && L.where[nx.part]?.tote === cy.src) {
        moveRiser(cy.src, nx.part, span * .35);
        glide(nx.part, cy.src, -1, span * .55, span * .4);
      }
    }
    prevSigma = sigma;
  });
  // Delayed actions on the page clock (cleared with the page).
  function setTimeout0(fn: () => void, delay: number) { if (delay <= 0) fn(); else tween(delay, () => {}, fn); }
  function endCycle() {
    // Finish a cycle that the frame step skipped past.
    const cy = cyc(k);
    if (held || (L.where[cy.part]?.slot === -1 && L.where[cy.part]?.tote === cy.src)) {
      const me = st.part(cy.part); st.totes[cy.dst].add(me); L.where[cy.part] = { tote: cy.dst, slot: -1 }; poseAt(st, rig, cy.part, cy.dst, -1, me);
    }
    held = false; k++; L.k = k;
  }

  c.exit(() => {
    finish();
    if (sigma >= 0) {
      const cy = cyc(k);
      const past = cy.fwd ? sigma >= ATTACH : sigma >= END - RELEASE;
      if (past) {
        // The part is in the hand or already placed: complete this cycle.
        const me = st.part(cy.part); st.totes[cy.dst].add(me); me.visible = true;
        L.where[cy.part] = { tote: cy.dst, slot: -1 }; poseAt(st, rig, cy.part, cy.dst, -1, me);
        L.k = k + 1;
        const nx = cyc(k + 1);
        if (nx.src === cy.src && L.where[nx.part]?.tote === cy.src) {
          L.where[nx.part] = { tote: cy.src, slot: -1 }; L.riser[cy.src] = nx.part;
        }
      } else L.k = k;
    }
    apply(st, rig, L);
    for (const p of inner.props.values()) p.visible = true;
  });
  return { startPose };
}

/** Synca joint pose at the start of the next sorting cycle (arm above the source tote). */
export function sortStartPose(st: Station, rig: StudioRig) {
  const P = sortParts(rig);
  if (!P.length) return null;
  const L = layoutOf(st);
  const k = L?.k ?? 0, n = P.length;
  const run = Math.floor(k / n), i = k % n, fwd = run % 2 === 0;
  const part = fwd ? P[i] : P[n - 1 - i];
  return sample(rig.data.clips[sortClip(part)], fwd ? 0 : END);
}
