// Production floor lines of the industrial deck: light-grey (and a little 脉冲蓝 — structure, not force)
// floor markings that spread out from under the hand in P1 like ink and stay on
// the stage until P12 (persist.ts). One persistent object, one call per page:
//
//   const fl = floorLines(c);            // in a page's enter(): claims the object (it stays)
//   fl.setReveal(1);                     // 0..1: ink radius from the origin, 1 = everything shown
//   fl.setNet(0..1);                     // faint net over the whole floor (P13 top view)
//   fl.highlight('slots', 1);            // part: 'lane' | 'ring' | 'slots' | 'net', amount 0..1 → brand blue
//   fl.highlightSlot(2, 1);              // one slot bracket
//   fl.slotX(k)                          // world x of slot k (the station row runs along +x, z = 0)
//
// A page that wants the lines gone simply does not call floorLines(): persist.ts
// fades them out. Every call resets highlights and net to their defaults and sets
// the reveal you pass (default 1), so a page always starts from a known state.
//
// Layout (metres, floor y = 0): a main lane along +x (edges at z = ±LANE_HALF, dashed
// centre line); SLOTS station slots on it, pitch SLOT_PITCH, slot 0 centred on the
// work station (SLOT_X0 = 0: the station group sits at the origin, its footprint is about
// 1.0 m wide, x −.51….51); an outer ring with cross aisles; blue flow chevrons.
import * as T from 'three';
import type { Ctx } from '../pages';
import { PULSE } from '../../brand/tokens';
import { keep } from './persist';

export const SLOT_X0 = 0;
export const SLOT_PITCH = 1.6;
export const SLOTS = 7;
export const LANE_HALF = .8;
/** Reveal radius (m) at setReveal(1). */
export const REVEAL_R = 18;
export const slotX = (k: number) => SLOT_X0 + k * SLOT_PITCH;

export type FloorPart = 'lane' | 'ring' | 'slots' | 'net';
export interface FloorLines {
  group: T.Group;
  setReveal(r: number): void;
  setNet(a: number): void;
  highlight(part: FloorPart, amount: number): void;
  highlightSlot(k: number, amount: number): void;
  slotX(k: number): number;
}

const GREY = new T.Color(0xa6a6a6), ORG = new T.Color(PULSE);
const Y = .0025;

// ── geometry: flat ribbons ──
class Ribbons {
  pos: number[] = [];
  seg(x0: number, z0: number, x1: number, z1: number, w: number) {
    const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, nx = -dz / l * w / 2, nz = dx / l * w / 2;
    const a = [x0 + nx, z0 + nz], b = [x0 - nx, z0 - nz], c = [x1 - nx, z1 - nz], d = [x1 + nx, z1 + nz];
    for (const p of [a, b, c, a, c, d]) this.pos.push(p[0], Y, p[1]);
  }
  poly(pts: [number, number][], w: number, close = false) {
    const n = pts.length;
    for (let i = 0; i < n - (close ? 0 : 1); i++) {
      const p = pts[i], q = pts[(i + 1) % n];
      // extend a little so corners meet
      this.seg(p[0], p[1], q[0], q[1], w);
      const dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1;
      this.seg(q[0] - dx / l * w / 2, q[1] - dz / l * w / 2, q[0] + dx / l * w / 2, q[1] + dz / l * w / 2, w);
    }
  }
  dashed(x0: number, z0: number, x1: number, z1: number, w: number, dash: number, gap: number) {
    const l = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / l, uz = (z1 - z0) / l;
    for (let s = 0; s < l; s += dash + gap) { const e = Math.min(l, s + dash); this.seg(x0 + ux * s, z0 + uz * s, x0 + ux * e, z0 + uz * e, w); }
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3));
    return g;
  }
}

function lineMaterial(color: T.Color, opacity: number) {
  return new T.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
}
function part(name: string, rb: Ribbons, color: T.Color, opacity: number, extra: Record<string, unknown> = {}) {
  const m = new T.Mesh(rb.geometry(), lineMaterial(color, opacity));
  m.name = 'floor_' + name; m.renderOrder = 2; m.frustumCulled = false; m.receiveShadow = false;
  Object.assign(m.userData, { part: name, ...extra });
  return m;
}

function build() {
  const group = new T.Group(); group.name = 'floorLines';
  const X0 = -6, X1 = 12.4;
  // main lane: edges + dashed centre
  const lane = new Ribbons();
  for (const z of [-LANE_HALF, LANE_HALF]) lane.seg(X0, z, X1, z, .036);
  lane.dashed(X0, 0, X1, 0, .022, .42, .3);
  group.add(part('lane', lane, GREY, .95));
  // outer ring with cross aisles
  const ring = new Ribbons();
  const RX0 = -5.4, RX1 = 11.4, RZ = 3.1;
  ring.poly([[RX0, -RZ], [RX1, -RZ], [RX1, RZ], [RX0, RZ]], .03, true);
  for (const x of [-3.2, 3.8, 9.4]) { ring.seg(x, LANE_HALF, x, RZ, .03); ring.seg(x, -LANE_HALF, x, -RZ, .03); }
  group.add(part('ring', ring, GREY, .8));
  // faint blue flow chevrons in the aisles
  const chev = new Ribbons();
  for (const z of [-1.95, 1.95]) for (const x of [2.2, 5.6, 8.8]) {
    chev.seg(x - .11, z - .11, x, z, .028); chev.seg(x - .11, z + .11, x, z, .028);
    chev.seg(x + .11, z - .11, x + .22, z, .028); chev.seg(x + .11, z + .11, x + .22, z, .028);
  }
  group.add(part('accent', chev, ORG, .9));
  // station slots: four corner brackets each, slot 0 blue by default
  for (let k = 0; k < SLOTS; k++) {
    const r = new Ribbons(), h = .66, a = .22, cx = slotX(k);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const px = cx + sx * h, pz = sz * h;
      r.seg(px, pz, px - sx * a, pz, .03); r.seg(px, pz, px, pz - sz * a, .03);
    }
    group.add(part('slot' + k, r, k === 0 ? ORG : GREY, .95, { slot: k }));
  }
  // net: wide grid between the stations (only visible with setNet)
  const net = new Ribbons();
  for (let x = -12.8; x <= 20; x += 3.2) net.seg(x, -12, x, 12, .02);
  for (let z = -LANE_HALF - 3.2 * 3; z <= LANE_HALF + 3.2 * 3; z += 3.2) net.seg(-12.8, z, 20, z, .02);
  // nodes at crossings
  for (let x = -12.8; x <= 20; x += 3.2) for (let z = -LANE_HALF - 9.6; z <= LANE_HALF + 9.6; z += 3.2) net.seg(x - .06, z, x + .06, z, .12);
  group.add(part('net', net, GREY, .7, { net: true }));
  return group;
}

/** Bind the live (persist-cloned) materials once: ink reveal + net alpha. */
function bind(group: T.Group): FloorLines {
  const uni = { reveal: { value: 0 }, net: { value: 0 }, origin: { value: new T.Vector2(0, 0) } };
  const byPart = new Map<string, T.MeshBasicMaterial[]>();
  const slots: T.MeshBasicMaterial[] = [];
  group.traverse(o => {
    if (!(o instanceof T.Mesh)) return;
    const m = o.material as T.MeshBasicMaterial, p = o.userData.part as string, isNet = !!o.userData.net;
    m.onBeforeCompile = sh => {
      sh.uniforms.uR = uni.reveal; sh.uniforms.uNet = uni.net; sh.uniforms.uC = uni.origin;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vFl;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFl = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vFl;\nuniform float uR; uniform float uNet; uniform vec2 uC;')
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
          vec2 dv = vFl - uC; float ang = atan(dv.y, dv.x);
          float d = length(dv) + .22 * sin(ang * 5.0 + 1.3) + .12 * sin(ang * 11.0);
          gl_FragColor.a *= 1.0 - smoothstep(uR - .5, uR, d);
          ${isNet ? 'gl_FragColor.a *= uNet;' : ''}`);
    };
    m.customProgramCacheKey = () => 'floorlines' + (isNet ? 'N' : '');
    m.needsUpdate = true;
    if (p.startsWith('slot')) slots[o.userData.slot as number] = m;
    else { const l = byPart.get(p) ?? []; l.push(m); byPart.set(p, l); }
  });
  const tint = (m: T.MeshBasicMaterial, a: number) => m.color.copy(GREY).lerp(ORG, a);
  const api: FloorLines = {
    group,
    setReveal(r) { uni.reveal.value = Math.max(0, r) * REVEAL_R; },
    setNet(a) { uni.net.value = Math.max(0, Math.min(1, a)); },
    highlight(p, a) {
      if (p === 'slots') slots.forEach(m => tint(m, a));
      else for (const m of byPart.get(p) ?? []) tint(m, a);
    },
    highlightSlot(k, a) { if (slots[k]) tint(slots[k], a); },
    slotX,
  };
  /** Defaults every page starts from. */
  (api as FloorLines & { reset(): void }).reset = () => {
    api.setNet(0);
    for (const p of ['lane', 'ring']) api.highlight(p as FloorPart, 0);
    slots.forEach((m, k) => tint(m, k === 0 ? 1 : 0));
  };
  return api;
}

/** Claim (and build on first use) the persistent floor lines; resets highlights/net, sets the reveal. */
export function floorLines(c: Ctx, reveal = 1): FloorLines {
  const g = keep(c, 'floorLines', build);
  const api = ((g.userData.fl as FloorLines | undefined) ??= bind(g)) as FloorLines & { reset(): void };
  api.reset(); api.setReveal(reveal);
  return api;
}
