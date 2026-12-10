// Hand-offs between neighbouring model-deck pages. The stage is shared, so a hand that carries over
// simply keeps its transform; everything the leaving page owned (other hands, plinths, devices) is
// kept as a still of its last frame, which the next page fades out over its own scene.
import type * as T from 'three';
import type { Ctx } from '../pages';

export interface Handoff<D> { still: HTMLCanvasElement; beat: number; data: D | undefined }
let pending: (Handoff<unknown> & { from: string; at: number }) | null = null;

/**
 * Call first thing in enter(): exits run in order, so this one still sees the page's objects.
 * `hide`: objects left out of the still (the next page draws them live). `data`: state to pass on.
 */
export function leaveStill<D>(c: Ctx, from: string, opts: { hide?: () => T.Object3D[]; data?: () => D | undefined } = {}) {
  c.exit(() => {
    const { renderer, scene, camera, canvas } = c.stage;
    const hidden = (opts.hide?.() ?? []).filter(o => o.visible);
    for (const o of hidden) o.visible = false;
    renderer.render(scene, camera); // draw and copy in one task: the drawing buffer is not preserved
    const still = document.createElement('canvas');
    still.width = canvas.width; still.height = canvas.height;
    still.getContext('2d')!.drawImage(canvas, 0, 0);
    for (const o of hidden) o.visible = true;
    pending = { from, at: performance.now(), still, beat: c.beat, data: opts.data?.() };
  });
}

/** What `from` left behind, if the presenter has just come from that page; else null. */
export function arriveFrom<D = undefined>(from: string) {
  const p = pending;
  pending = null;
  return p && p.from === from && performance.now() - p.at < 500 ? p as Handoff<D> : null;
}

/** Lay the still behind the live stage canvas (so a carried hand moves in front of it) and fade it out on the page clock. */
export function fadeStill(c: Ctx, still: HTMLCanvasElement, seconds: number) {
  still.style.pointerEvents = 'none';
  still.setAttribute('aria-hidden', 'true');
  c.stage.canvas.before(still);
  const t0 = c.t;
  c.every(() => {
    const k = Math.min(1, Math.max(0, (c.t - t0) / seconds));
    still.style.opacity = String(1 - k * k * (3 - 2 * k));
    if (k >= 1) still.remove();
  });
  c.exit(() => still.remove());
}
