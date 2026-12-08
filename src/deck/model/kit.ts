// Shared kit for the model-company deck pages (owned by the foundation agent).
// Import everything from here: `import { GhostHand, getHand, retarget, … } from './kit';`
//
// Four visual elements (design doc 第四节):
//   人手虚影  GhostHand (translucent warm-white human hand + near-black skeleton)
//   线框孪生  makeTwin() + gridFloor()
//   信号橙    glowDot() (force / contact only)
//   数据带    dataBlock() (the folded block; slices/ribbons are page-built)
//
// HAND FRAME (ghost holder, robotHandFrame, HumanPose wrist channels): origin at the wrist joint,
// +Y wrist → middle knuckle (fingers), +Z out of the palm, +X = Y×Z (thumb side on a right hand,
// little-finger side on a left hand). Units metres / radians.
//
// Loading: call `void preloadModelKit()` early (e.g. in P1's enter); everything below that
// needs data awaits the same cached promises, so repeated calls are free.
import { loadGhostAsset, loadHumanClips } from './kit/ghost';
import { initRetarget, type RobotModel } from './kit/retarget';
import { getHand, makeTwin, type HandSpec } from './kit/hands';
import type { ControlConfig } from '../../xynova/controller';

export * from './kit/human';
export * from './kit/ghost';
export * from './kit/retarget';
export * from './kit/hands';
export * from './kit/prims';
export * from './kit/live';

let base: Promise<void> | undefined;
/**
 * Load the ghost hands (left/right GLB), the human clips and the robot configs for retarget().
 * Optionally warm pooled robot hands / twins too. Safe to call many times.
 */
export function preloadModelKit(opts: { hands?: HandSpec[]; twins?: HandSpec[] } = {}) {
  base ??= (async () => {
    const [right] = await Promise.all([loadGhostAsset('right'), loadGhostAsset('left'), loadHumanClips()]);
    await Promise.all((['prima1', 'flex2'] as RobotModel[]).map(async m => {
      const r = await fetch(`./xynova/${m}/${m}-right.json`);
      initRetarget(m, await r.json() as ControlConfig, right.kin);
    }));
  })();
  return Promise.all([
    base,
    ...(opts.hands ?? []).map(h => getHand(h.model, h.side ?? 'right', h.slot ?? 0)),
    ...(opts.twins ?? []).map(h => makeTwin(h.model, h.side ?? 'right', h.slot ?? 0)),
  ]).then(() => undefined);
}
