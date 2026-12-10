// P11 客户专属页. The customer's scene rebuilt from station modules; the one the
// sales team suggests to start with is solid, lit and has Synca working in it; the
// others are grey wireframes tagged 下一步 / 待评估. An optional site block (the
// existing site, then grown by the area ratio to the new site) when the data has it.
//
// Everything customer specific comes from public/deck/customers/<customer>.json:
// title, which modules, which one is lit, labels, tags, site ratio. Choose the
// customer with ?customer=云尖信息 (DEFAULT_CUSTOMER when absent; ?customer=_default
// for the neutral example). No photos, no prices, no ROI. Insert and press modules
// are static: no success animation.
//
// Station modules: asset('stations', 'st_sort' | 'st_load' | 'st_insert' | 'st_press' |
// 'st_assemble' | 'st_pack') (1.2 × 1.2 m, empties `mount` = Synca base, `work` =
// work centre). While the GLB is missing, procedural stand-ins with the same footprint.
// The lit module sits at the stage origin so P12 can collapse the scene onto the
// persistent Synca work station (STATION_KEY) without moving anything.
import * as T from 'three';
import './customer.css';
import type { Ctx, Page } from '../pages';
import type { StudioRig } from '../../xynova/studio-rig';
import { asset, hasClip } from './assets';
import { MAT, box, tote, shadows, wireframe, WIRE, conveyor, lerp, sstep } from './kit';
import { buildStation, keepStation } from './station';

// ── customer data ──
export type ModuleKind = 'sort' | 'load' | 'insert' | 'press' | 'assemble' | 'pack';
export interface P11Data {
  customer: string; kicker: string; title: string;
  stations: { module: ModuleKind; label: string; tag?: string; lit?: boolean; at: [number, number] }[];
  site?: { baseLabel: string; label: string; areaRatio?: number; at: [number, number] };
  source: string;
}
/** Customer used when the URL names none. Switch to '_default' once the deck is for several customers. */
export const DEFAULT_CUSTOMER = '云尖信息';
const FALLBACK: P11Data = {
  customer: '', kicker: '您的场景', title: '建议先从一个工位开始', source: '场景由模块重建 · 工位排布为示意',
  stations: [
    { module: 'sort', label: '分拣', lit: true, at: [0, 0] },
    { module: 'load', label: '上下料', tag: '待评估', at: [1, 0] },
    { module: 'assemble', label: '装配', tag: '下一步', at: [2, 0] },
  ],
};
export let customer: P11Data = FALLBACK;
async function loadCustomer() {
  // ?customer= in the browser; the offline package sets window.__XYNOVA_CUSTOMER__ in data/customers.js.
  const want = new URLSearchParams(location.search).get('customer')
    ?? (window as unknown as { __XYNOVA_CUSTOMER__?: string }).__XYNOVA_CUSTOMER__ ?? DEFAULT_CUSTOMER;
  for (const name of [want, '_default']) {
    try {
      const r = await fetch(`./deck/customers/${encodeURIComponent(name)}.json`);
      if (r.ok) { customer = { ...FALLBACK, ...(await r.json()) as P11Data }; return customer; }
    } catch { /* try the next */ }
  }
  return customer;
}
/** Resolves when the data file is read (started at import, long before the page opens). */
export const customerReady = loadCustomer();

// ── modules ──
export const GRID = 1.9;                       // metres per data grid step
export const P11_LIT_KEY = 'p11lit';
interface Module { group: T.Group; mount: T.Vector3; work: T.Vector3 }

const padOf = (mat: T.Material) => { const p = box(1.2, .03, 1.2, mat, .006); p.position.y = .015; return p; };

/** Procedural stand-in for one module (solid); same 1.2 × 1.2 m footprint. */
function standIn(kind: ModuleKind): Module {
  const g = new T.Group();
  let mount = new T.Vector3(0, .8, 0), work = new T.Vector3(0, .8, 0);
  const add = (m: T.Object3D, x: number, y: number, z: number) => { m.position.set(x, y, z); g.add(shadows(m)); return m; };
  g.add(shadows(padOf(MAT.light)));
  switch (kind) {
    case 'sort': {
      const s = buildStation(); g.add(s.group); s.group.position.x = -.15;
      mount = s.syncaPos.clone().add(new T.Vector3(-.15, 0, 0)); work = new T.Vector3(.15, .8, 0);
      break;
    }
    case 'load': {
      add(box(.62, .62, .6, MAT.white, .01), -.2, .34, -.1);
      add(box(.4, .26, .02, MAT.graphite, .004), -.2, .42, .21);          // door
      add(box(.18, .02, .18, MAT.steel), -.2, .26, .12);                  // fixture bed
      add(tote(.3, .08, .22), .32, .03, .3);
      work = new T.Vector3(-.2, .3, .12); mount = new T.Vector3(.35, .3, -.2);
      break;
    }
    case 'insert': {
      add(box(.9, .04, .6, MAT.white, .004), 0, .76, 0);
      for (const x of [-.4, .4]) for (const z of [-.25, .25]) add(box(.04, .74, .04, MAT.steel), x, .37, z);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) add(box(.05, .01, .05, MAT.graphite), -.12 + i * .12, .8, -.12 + j * .12); // hole grid
      add(box(.04, .5, .04, MAT.steel), .4, 1.05, -.25);                  // camera mast
      add(box(.28, .03, .04, MAT.steel), .27, 1.3, -.25);
      add(box(.09, .06, .06, MAT.graphite, .006), .15, 1.27, -.25);
      work = new T.Vector3(0, .8, 0); mount = new T.Vector3(-.35, .8, .18);
      break;
    }
    case 'press': {
      add(box(.7, .16, .56, MAT.white, .01), 0, .11, 0);
      for (const x of [-.28, .28]) add(box(.07, .9, .07, MAT.steel), x, .6, -.18);
      add(box(.7, .14, .12, MAT.white, .01), 0, 1.1, -.18);
      add(new T.Mesh(new T.CylinderGeometry(.06, .06, .3, 24), MAT.graphite), 0, .92, -.18);
      add(box(.2, .05, .2, MAT.steel), 0, .22, -.04);
      work = new T.Vector3(0, .3, -.04); mount = new T.Vector3(.45, .3, .25);
      break;
    }
    case 'assemble': {
      add(new T.Mesh(new T.CylinderGeometry(.4, .4, .05, 48), MAT.white), 0, .7, 0);
      add(new T.Mesh(new T.CylinderGeometry(.06, .08, .68, 20), MAT.steel), 0, .34, 0);
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + .4; add(box(.12, .03, .12, MAT.light, .004), Math.cos(a) * .27, .74, Math.sin(a) * .27); }
      add(box(.05, .5, .05, MAT.steel), -.5, .55, -.5);
      work = new T.Vector3(0, .76, 0); mount = new T.Vector3(.5, .3, .45);
      break;
    }
    case 'pack': {
      add(box(.7, .04, .5, MAT.white, .004), -.15, .74, .1);
      for (const x of [-.45, .15]) for (const z of [-.1, .3]) add(box(.04, .72, .04, MAT.steel), x, .36, z);
      add(tote(.34, .2, .26, MAT.wood), -.15, .76, .1);
      const cv = conveyor(-.55, .55, .3, .16); cv.group.position.x = .42; g.add(cv.group);
      work = new T.Vector3(-.15, .9, .1); mount = new T.Vector3(.1, .3, -.4);
      break;
    }
  }
  return { group: g, mount, work };
}
/** A module from the library (its `mount` / `work` empties) or the stand-in. */
export function p11Module(kind: ModuleKind): Module {
  const a = asset('stations', 'st_' + kind);
  if (!a) return standIn(kind);
  const group = new T.Group(); group.add(a);
  const at = (n: string, d: T.Vector3) => { let f: T.Object3D | null = null; a.traverse(o => { if (!f && new RegExp('^' + n + '(_\\d+)?$').test(o.name)) f = o; }); return f ? (f as T.Object3D).getWorldPosition(new T.Vector3()) : d; };
  return { group, mount: at('mount', new T.Vector3(0, .8, 0)), work: at('work', new T.Vector3(0, .8, 0)) };
}

/** Turn a module into grey edge lines with its own materials (so it can fade alone). */
export function p11Wire(o: T.Object3D) {
  wireframe(o, 25);
  const mats: T.LineBasicMaterial[] = [];
  o.traverse(l => { if (l instanceof T.LineSegments) { const m = WIRE.clone(); m.opacity = 0; mats.push(m); l.material = m; } });
  return mats;
}

/** Spoken names for the data's grid: world position of a station relative to the lit one. */
export function p11Layout(d: P11Data) {
  const lit = d.stations.find(s => s.lit) ?? d.stations[0];
  const pos = (at: [number, number]) => new T.Vector3((at[0] - lit.at[0]) * GRID, 0, (at[1] - lit.at[1]) * GRID);
  return { lit, pos };
}


/** The Synca work station at the origin (persistent), or the library module when it exists. */
function litModule(c: Ctx, kind: ModuleKind) {
  if (kind === 'sort' && !asset('stations', 'st_sort')) {
    const s = keepStation(c);
    return { obj: s.group as T.Object3D, mount: s.syncaPos.clone(), work: new T.Vector3(), yaw: s.syncaYaw, own: false, setLight: s.setLight };
  }
  const m = p11Module(kind);
  return { obj: m.group as T.Object3D, mount: m.mount, work: m.work, yaw: 0, own: true, setLight: (_: boolean) => {} };
}

/** Yaw that turns the reach clip (no sorting clip yet) so its pick/place midpoint faces the module's work centre. */
export function p11Aim(rig: StudioRig, mount: T.Vector3, work: T.Vector3) {
  const inner = rig as unknown as { parked: T.Matrix4[] };
  rig.choose('reach_grasp_place'); rig.mount.updateMatrix();
  const mid = new T.Vector3();
  for (const m of inner.parked) mid.add(new T.Vector3().setFromMatrixPosition(rig.mount.matrix.clone().multiply(m)).multiplyScalar(.5));
  const ang = (v: T.Vector3) => Math.atan2(-v.z, v.x);
  return ang(work.clone().sub(mount)) - ang(mid);
}

/** Make Synca work in the lit station: the sorting clip when it exists, else the reach clip, repeated. */
export function p11SyncaWork(c: Ctx) {
  const s = c.a.synca, rig = s.rig;
  const clip = hasClip(rig, 'bin_sort_wp_block') ? 'bin_sort_wp_block' : 'reach_grasp_place';
  s.set({}); s.play([clip], null);
  const stands = (rig as unknown as { stands: T.Group }).stands;
  c.exit(() => { stands.visible = true; });
  c.every(() => {
    stands.visible = false;
    if (s.rate > 0 && s.t >= s.clipDuration() - .03) s.play([clip], null);
  });
}

// ── page ──
const SITE_BASE = { w: 2.4, d: 1.6 };

export const p11: Page = {
  id: 'i11', chapter: '', title: '您的场景',
  notes: '舞台变成客户自己的场景，用模块重建，不放现场照片。亮着、里面有 Synca 在干活的是我们建议先验证的那个；灰色线框是下一步或待评估的。\n只放客户说过的场景，不替客户编需求；不讲价格，不讲回本。\n厂区块（如果有）：白色地块长大到新基地的大小，用面积比例表示"新基地有多大"，比例待看现场核实。\n讲法：先说为什么选这个（最接近灵巧手现有能力、新基地马上有能演示的工位），再说其他两个"看现场、研发评估后给结论"。',
  html: () => `<div class="col">
      <p class="kicker"><i></i>11<span>/</span>${customer.kicker}</p>
      <h1 data-at="0">${customer.title}</h1>
    </div>
    <p class="src"><span>${customer.source}</span><em>示意</em></p>`,
  enter(c) {
    p11Reach(c);
    c.exit(() => { p11State.leftAt = performance.now(); });
    const d = customer;
    const { lit, pos } = p11Layout(d);
    // lit station: solid, lamp on, Synca working
    const L = litModule(c, lit.module);
    if (L.own) c.add(L.obj);
    L.setLight(true);
    const yaw = L.own && !hasClip(c.a.synca.rig, 'bin_sort_wp_block') ? p11Aim(c.a.synca.rig, L.mount, L.work) : L.yaw;
    c.cast({ synca: { pos: L.mount.toArray() as [number, number, number], yaw } }, 1.0);
    p11SyncaWork(c);
    const anchor = (x: number, y: number, z: number) => { const o = c.add(new T.Object3D()); o.position.set(x, y, z); return o; };
    c.label(anchor(0, 1.75, 0), `<b>${lit.label}</b>${lit.tag ? `<i>${lit.tag}</i>` : ''}`, 'mod lit');

    // the others: grey wireframes with a tag
    const fades: { mats: T.LineBasicMaterial[]; at: number; el: HTMLElement }[] = [];
    d.stations.filter(s => s !== lit).forEach((s, i) => {
      const m = p11Module(s.module), p = pos(s.at);
      const g = c.add(m.group); g.position.copy(p);
      const mats = p11Wire(m.group);
      const el = c.label(anchor(p.x, 1.7, p.z), `<b>${s.label}</b>${s.tag ? `<i>${s.tag}</i>` : ''}`, 'mod wire hide');
      fades.push({ mats, at: .8 + i * .45, el });
    });
    c.every(() => {
      for (const f of fades) {
        const a = sstep(c.t, f.at, f.at + .7);
        for (const m of f.mats) m.opacity = .85 * a;
        f.el.classList.toggle('hide', a < .5);
      }
    });

    // optional site block: the existing site grows by the area ratio
    const site = d.site;
    let siteK: (() => void) | null = null;
    if (site?.areaRatio && site.areaRatio > 0) {
      const k = Math.sqrt(site.areaRatio);                 // area ratio → scale of each side
      const sp = pos(site.at);
      const x0 = sp.x - SITE_BASE.w / 2, z0 = sp.z + SITE_BASE.d / 2; // front-left corner stays put
      const slab = box(SITE_BASE.w, .06, SITE_BASE.d, MAT.white, .006); slab.geometry.translate(SITE_BASE.w / 2, .03, -SITE_BASE.d / 2);
      const root = c.add(new T.Group()); root.position.set(x0, 0, z0); root.add(shadows(slab));
      const outline = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(SITE_BASE.w, .002, SITE_BASE.d).translate(SITE_BASE.w / 2, .062, -SITE_BASE.d / 2)),
        new T.LineBasicMaterial({ color: 0x555450 }));
      root.add(outline);
      const baseA = anchor(x0 + SITE_BASE.w / 2, .3, z0 - SITE_BASE.d / 2);
      c.label(baseA, `<b>${site.baseLabel}</b>`, 'mod site');
      const newA = anchor(0, .3, 0);
      const newEl = c.label(newA, `<b>${site.label}</b>`, 'mod site lit hide');
      root.scale.set(1, 1, 1);
      siteK = () => {
        const u = sstep(c.t, 3.6, 6.2);
        const s = lerp(1, k, u);
        root.scale.set(s, 1, s);
        newA.position.set(x0 + SITE_BASE.w * s * .72, .3, z0 - SITE_BASE.d * s * .5);
        newEl.classList.toggle('hide', u < .95);
      };
      c.every(() => siteK?.());
    }

    // camera: the row of modules, site behind, subject right of the text column
    const cx = d.stations.reduce((a, s) => a + pos(s.at).x, 0) / d.stations.length;
    c.look({ target: [cx, .3, site ? -.9 : -.2], az: .22, el: .46, dist: site ? 8.8 : 7.4, shift: 330 }, 1.8);
  },
};

/** The orbit controls clamp the camera to 6 m; wide shots (P11–P13) lift the limit while their page is shown. */
export function p11Reach(c: Ctx, max = 24) {
  const ctl = c.stage.controls, prev = ctl.maxDistance;
  ctl.maxDistance = Math.max(prev, max);
  c.exit(() => { ctl.maxDistance = prev; });
}

/** When P11 was last left (performance.now()): P12 collapses P11's scene only when it follows P11 directly. */
export const p11State = { leftAt: -1e9 };
