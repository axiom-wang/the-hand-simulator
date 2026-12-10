// Modelled assets for the industrial deck (public/xynova/industrial/, see
// catalog.json there). Everything is loaded once before the first page shows
// (`prepareIndustrial`, awaited by main.ts). A file that is missing or cannot be
// parsed (company DLP encrypts some files on disk) resolves to null and pages
// fall back to the procedural stand-ins in kit.ts, so the deck always runs.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { StudioRig, Clip } from '../../xynova/studio-rig';
import type { Stage } from '../engine';

export const DIR = './xynova/industrial/';
const loader = new GLTFLoader();

/** GLB files the deck looks for. Each page asks with `asset(file, node)`. */
export const FILES = ['workpieces', 'bins', 'workbench', 'cabinet', 'factory', 'fixtures', 'machine', 'visitors', 'lab', 'stations'] as const;
export type AssetFile = typeof FILES[number];

const scenes = new Map<AssetFile, { scene: T.Object3D; animations: T.AnimationClip[] } | null>();

/** Named node from a loaded GLB, cloned (deep for skinned meshes), shadows on. null when the file or node is missing. */
export function asset(file: AssetFile, name: string): T.Object3D | null {
  const s = scenes.get(file)?.scene.getObjectByName(name);
  if (!s) return null;
  let skinned = false;
  s.traverse(o => { if ((o as T.SkinnedMesh).isSkinnedMesh) skinned = true; });
  const c = skinned ? cloneSkinned(s) : s.clone(true);
  c.position.set(0, 0, 0); c.quaternion.identity();
  c.traverse(o => { if (o instanceof T.Mesh) { o.castShadow = true; o.receiveShadow = true; } });
  return c;
}
/**
 * A walking visitor from visitors.glb: root nodes `visitor_<k>` (skinned mesh) and
 * `visitor_<k>_rig` (armature) cloned together into one group, plus its walk clip.
 * Play with `new T.AnimationMixer(group).clipAction(clip).play()`. null when missing.
 */
export function visitor(k: 'a' | 'b' | 'c'): { group: T.Group; walk: T.AnimationClip | null } | null {
  const src = scenes.get('visitors')?.scene;
  if (!src || !cloneFn) return null;
  const copy = cloneFn(src);
  const body = copy.getObjectByName('visitor_' + k), rig = copy.getObjectByName('visitor_' + k + '_rig');
  if (!body) return null;
  const group = new T.Group(); group.name = 'visitor_' + k;
  group.add(body); if (rig) group.add(rig);
  body.traverse(o => { if (o instanceof T.Mesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
  return { group, walk: animations('visitors').find(a => a.name === 'walk_' + k) ?? null };
}
/** Animation clips stored in a GLB (e.g. the visitors' walk cycles). */
export const animations = (file: AssetFile) => scenes.get(file)?.animations ?? [];
export const loaded = (file: AssetFile) => !!scenes.get(file);

function cloneSkinned(src: T.Object3D) {
  // Lazy import keeps SkeletonUtils out of the main path when no skinned asset exists.
  return (cloneFn ?? ((o: T.Object3D) => o.clone(true)))(src);
}
let cloneFn: ((o: T.Object3D) => T.Object3D) | undefined;

// ── action clips: flex2-industrial.json, synca-industrial.json ──
export interface PropKey { t: number; translation: [number, number, number]; rotation: [number, number, number, number] }
export interface IndustrialClip extends Clip { propKeys?: PropKey[]; support?: Support }
/** Posts under a Synca workpiece at pick and place (synca-industrial.json): workpiece-local, origin at its bottom centre. */
export interface Support { posts: { centerMm: [number, number]; sizeMm: [number, number, number] }[]; note: string }
export interface BinPose { position: [number, number, number]; rotation: [number, number, number, number] }
export interface Bins {
  frame: string; note: string;
  tote: { outerSizeMm: [number, number, number]; wallMm: number; floorMm: number; note: string };
  pick: BinPose; place: BinPose;
}
interface ClipFile { clips: Record<string, IndustrialClip>; bins?: Bins }
export let bins: Bins | null = null;
/** Appendix A1 sheet (public/deck/industrial-params.json). */
export interface Params { flex2: { title: string; source: string; rows: [string, string, string][] } }
export let params: Params | null = null;

interface RigInternals { props: Map<string, T.Object3D>; stands: T.Group; prop?: T.Object3D; clipName: string; data: { clips: Record<string, Clip> } }

/** Merge a clip file into a rig and give it the workpiece props. */
function addClips(rig: StudioRig, file: ClipFile) {
  const inner = rig as unknown as RigInternals;
  Object.assign(inner.data.clips, file.clips);
  for (const c of Object.values(file.clips)) {
    if (!c.prop || inner.props.has(c.prop)) continue;
    const prop = asset('workpieces', c.prop);
    if (prop) inner.props.set(c.prop, prop);
  }
  // Industrial clips: no pedestals (the totes / the page carry the part), and props driven by propKeys.
  const choose = rig.choose.bind(rig), play = rig.play.bind(rig);
  rig.choose = (name: string) => { choose(name); if (name in file.clips) inner.stands.visible = false; };
  rig.play = (time: number) => {
    play(time);
    const c = file.clips[inner.clipName];
    if (c?.propKeys && inner.prop) {
      const { translation, rotation } = propAt(c.propKeys, time);
      inner.prop.position.set(...translation); inner.prop.quaternion.set(...rotation);
    }
  };
}
/** Workpiece pose relative to placement.parent at a clip time (linear between dense keys). */
export function propAt(keys: PropKey[], t: number): PropKey {
  let i = keys.findIndex(k => k.t >= t);
  if (i <= 0) return keys[i < 0 ? keys.length - 1 : 0];
  const a = keys[i - 1], b = keys[i], w = (t - a.t) / (b.t - a.t || 1);
  const p = new T.Vector3(...a.translation).lerp(new T.Vector3(...b.translation), w);
  const q = new T.Quaternion(...a.rotation).slerp(new T.Quaternion(...b.rotation), w);
  return { t, translation: p.toArray() as [number, number, number], rotation: q.toArray() as [number, number, number, number] };
}

/** Load every industrial asset and clip file; never rejects. */
export async function prepareIndustrial(stage: Stage) {
  try { cloneFn = (await import('three/addons/utils/SkeletonUtils.js')).clone; } catch { /* plain clone */ }
  await Promise.all(FILES.map(async f => {
    try { const g = await loader.loadAsync(DIR + f + '.glb'); scenes.set(f, { scene: g.scene, animations: g.animations }); }
    catch { scenes.set(f, null); }
  }));
  const json = async (f: string) => { try { const r = await fetch(DIR + f); return r.ok ? await r.json() as ClipFile : null; } catch { return null; } };
  const [flex, synca] = await Promise.all([json('flex2-industrial.json'), json('synca-industrial.json')]);
  try { params = await (await fetch('./deck/industrial-params.json')).json() as Params; } catch { params = null; }
  if (flex) addClips(stage.actors.flex2.rig, flex);
  if (synca) { addClips(stage.actors.synca.rig, synca); bins = synca.bins ?? null; }
  const missing = FILES.filter(f => !scenes.get(f));
  if (missing.length) console.info('[industrial] using stand-ins for', missing.join(', '));
}

/** Whether a clip exists on a rig (industrial clips are optional). */
export const hasClip = (rig: StudioRig, name: string) => name in rig.data.clips;
