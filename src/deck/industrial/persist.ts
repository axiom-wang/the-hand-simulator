// Scene objects that outlive a page: the floor lines (P1 → P12), the work
// station (P8 → P10, P12), the control cabinet (P9 → P10) …  The industrial deck
// "grows" a production line in front of the customer, so what one page builds
// stays while the next page still needs it, and fades out when it does not.
//
// Use from a page's enter():   const st = keep(c, 'station', () => buildStation());
// - The first page that asks builds the object and adds it to the stage.
// - Every page that wants it calls keep() again with the same key (it gets the same
//   object back and sets the state it needs: pages are entered fresh, also when
//   going backwards or jumping, so each page must put its objects into its own
//   starting state instead of assuming what the previous page left).
// - When a page is shown that does not ask for a key, that object fades out over
//   ~0.8 s and is dropped; asking again later rebuilds it.
// The wrapper `persistent(page)` in pages.ts does the bookkeeping around enter().
import * as T from 'three';
import type { Ctx, Page } from '../pages';

interface Kept { obj: T.Object3D; mats: { m: T.Material; o: number; t: boolean }[]; fading: number }
const kept = new Map<string, Kept>();
let claimed = new Set<string>();

/** Fetch (or build) a persistent object for this page. */
export function keep<O extends T.Object3D>(c: Ctx, key: string, build: () => O): O {
  claimed.add(key);
  let k = kept.get(key);
  if (!k) {
    const obj = build();
    // Private materials so a fade never touches shared ones.
    const mats: Kept['mats'] = [];
    obj.traverse(o => {
      const m = (o as T.Mesh).material;
      if (!m) return;
      const list = Array.isArray(m) ? m : [m];
      const copies = list.map(x => { const y = x.clone(); mats.push({ m: y, o: y.opacity, t: y.transparent }); return y; });
      (o as T.Mesh).material = Array.isArray(m) ? copies : copies[0];
    });
    k = { obj, mats, fading: -1 };
    kept.set(key, k);
    c.stage.fx.add(obj);
  }
  if (k.fading >= 0) { k.fading = -1; restore(k); }
  k.obj.visible = true;
  return k.obj as O;
}
/** Whether a key is alive (built and not fading). */
export const alive = (key: string) => { const k = kept.get(key); return !!k && k.fading < 0; };

function restore(k: Kept) { for (const { m, o, t } of k.mats) { m.opacity = o; m.transparent = t; m.depthWrite = true; } }

/** Wrap a page so unclaimed persistent objects fade after its enter(). */
export function persistent(page: Page): Page {
  return {
    ...page,
    enter(c: Ctx) {
      claimed = new Set();
      page.enter(c);
      for (const [key, k] of kept) {
        if (claimed.has(key) || k.fading >= 0) continue;
        k.fading = 0;
        for (const { m } of k.mats) { m.transparent = true; m.depthWrite = false; }
      }
      c.every(dt => {
        for (const [key, k] of kept) {
          if (k.fading < 0) continue;
          k.fading += dt / .8;
          const a = Math.max(0, 1 - k.fading);
          for (const { m, o } of k.mats) m.opacity = o * a;
          if (k.fading >= 1) { k.obj.removeFromParent(); kept.delete(key); }
        }
      });
    },
  };
}
