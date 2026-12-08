// 人手虚影: the translucent warm-white human hand (WebXR generic-hand, MIT, see
// public/xynova/model/human/PROVENANCE.json) with an inner skeleton of thin near-black
// bone lines and joint dots. Loaded from the local asset library only (never a CDN).
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import {
  HandKinematics, ClipPlayer, HAND_JOINTS, JOINT_PARENT, wristTransform, jointIndex,
  type Side, type HandJoint, type HumanPose, type HumanClipFile, type BindJoint,
} from './human';

const HUMAN_DIR = './xynova/model/human/';
const loader = new GLTFLoader();

interface GhostAsset { scene: T.Object3D; bind: BindJoint[]; kin: HandKinematics }
const assets: Partial<Record<Side, Promise<GhostAsset>>> = {};
let clipFile: Promise<HumanClipFile> | undefined;

/** Load (once) the generic-hand GLB and its rest skeleton for one side. */
export function loadGhostAsset(side: Side): Promise<GhostAsset> {
  return assets[side] ??= loader.loadAsync(HUMAN_DIR + side + '.glb').then(g => {
    const scene = g.scene;
    scene.updateMatrixWorld(true);
    const armature = scene.getObjectByName('Armature') ?? scene;
    const inv = armature.matrixWorld.clone().invert();
    const bind = HAND_JOINTS.map(n => {
      const b = scene.getObjectByName(n);
      if (!b) throw Error('人手模型缺少关节 ' + n);
      const m = inv.clone().multiply(b.matrixWorld);
      const pos = new T.Vector3(), quat = new T.Quaternion();
      m.decompose(pos, quat, new T.Vector3());
      return { pos, quat };
    });
    return loaded[side] = { scene, bind, kin: new HandKinematics(bind, side) };
  });
}
/** Load (once) public/xynova/model/human-clips.json. */
export function loadHumanClips(): Promise<HumanClipFile> {
  return clipFile ??= fetch('./xynova/model/human-clips.json').then(r => { if (!r.ok) throw Error('human-clips.json ' + r.status); return r.json(); })
    .then(f => clipsLoaded = f);
}
// Resolved values, so a page can build ghosts synchronously inside enter() once loaded.
const loaded: Partial<Record<Side, GhostAsset>> = {};
let clipsLoaded: HumanClipFile | undefined;
/** Human clips if already loaded (see loadHumanClips / preloadModelKit). */
export const humanClipsNow = () => clipsLoaded;
/** Ghost asset for a side if already loaded (else undefined). */
export const ghostAssetNow = (side: Side) => loaded[side];

export interface GhostOptions {
  /** Draw over everything (no depth test), e.g. when the ghost sits inside a robot hand. Default false. */
  onTop?: boolean;
  /** Skin colour, default warm white #F6F1EA. */
  color?: number;
}

/** Warm translucent skin with a fresnel rim. Skinning comes from MeshStandardMaterial. */
function ghostSkinMaterial(color: number) {
  const m = new T.MeshStandardMaterial({ color, roughness: .62, metalness: 0, emissive: color, emissiveIntensity: .32, transparent: true, depthWrite: false, opacity: .55 });
  const uniforms = { uRim: { value: new T.Color(0xfffdf8) }, uEdge: { value: new T.Color(0xa59c90) } };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim; uniform vec3 uEdge;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        float ndv = abs(dot(normalize(normal), normalize(vViewPosition)));
        float fr = pow(1.0 - ndv, 2.2);
        // bright rim glow just inside the silhouette, a soft warm-grey edge at the very outline
        vec3 rimCol = mix(uRim, uEdge, smoothstep(.55, .95, fr));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, rimCol, clamp(fr * 1.25, 0.0, 1.0));
        gl_FragColor.a = clamp(opacity * (0.38 + 1.25 * fr), 0.0, 1.0);`);
  };
  m.customProgramCacheKey = () => 'xynova-ghost-skin';
  return m;
}

const SKELETON_SEGMENTS: [number, number][] = HAND_JOINTS.map((_, i) => [JOINT_PARENT[i], i] as [number, number]).filter(([p]) => p >= 0);
const dotGeo = new T.SphereGeometry(1, 12, 8);

/**
 * A ghost (human) hand. Put `holder` in the scene (via `c.add(g.holder)`) and position it.
 *
 * The holder's local frame IS the hand frame: origin at the wrist joint, +Y toward the
 * middle knuckle (fingers), +Z out of the palm, +X = Y×Z (thumb side on a right hand,
 * little-finger side on a left hand). Hand length wrist→middle fingertip ≈ 0.177 m at scale 1.
 * Wrist channels of the pose (wr_*, tx/ty/tz) move the hand inside the holder.
 *
 * Per frame: `g.update(dt)` (plays `g.player` clips; skip it if you call setPose yourself).
 */
export class GhostHand {
  /** Page-positioned group (hand frame). */
  readonly holder = new T.Group();
  /** Wrist-driven group inside the holder (hand frame after the wrist channels). */
  readonly wrist = new T.Group();
  readonly kin: HandKinematics;
  readonly player: ClipPlayer;
  readonly mesh: T.SkinnedMesh;
  readonly skinMaterial: T.MeshStandardMaterial;
  readonly lines: LineSegments2;
  readonly dots: T.InstancedMesh;
  /** Current pose (read-only; use setPose / player). */
  pose: HumanPose = {};
  /** Joint matrices in the wrist group's frame (hand frame), from the last setPose. */
  readonly joints: T.Matrix4[] = HAND_JOINTS.map(() => new T.Matrix4());
  private bones: T.Bone[];
  private frameM: T.Matrix4;
  private dotRadius = .0021;
  private _skin = .55; private _skel = 1; private _dots = 1;
  private samples = new Map<number, { tri: Uint32Array; bary: Float32Array }>();
  private skinned?: Float32Array; private skinnedAt = new T.Matrix4();

  private constructor(readonly side: Side, asset: GhostAsset, clips: HumanClipFile, opts: GhostOptions) {
    this.kin = asset.kin;
    this.player = new ClipPlayer(clips.clips);
    this.holder.name = 'ghost_' + side;
    const scene = cloneSkinned(asset.scene);
    const inner = new T.Group(); inner.name = 'ghost_asset';
    this.frameM = this.kin.frame.clone();
    inner.matrixAutoUpdate = false;
    inner.add(scene); this.wrist.add(inner); this.holder.add(this.wrist);
    let mesh: T.SkinnedMesh | undefined;
    scene.traverse(o => { if (o instanceof T.SkinnedMesh) mesh = o; });
    if (!mesh) throw Error('人手模型缺少蒙皮网格');
    this.mesh = mesh;
    this.skinMaterial = mesh.material = ghostSkinMaterial(opts.color ?? 0xf6f1ea);
    mesh.castShadow = false; mesh.receiveShadow = false; mesh.frustumCulled = false; mesh.renderOrder = 6;
    this.bones = HAND_JOINTS.map(n => scene.getObjectByName(n) as T.Bone);
    // Bones are direct children of the armature and are posed in armature space; the inner group
    // cancels the armature's offset in the scene and moves the hand frame to the wrist group's origin.
    const armature = this.bones[0].parent!;
    if (this.bones.some(b => b.parent !== armature)) throw Error('人手模型骨骼层级不符合 WebXR 手部约定');
    scene.updateMatrixWorld(true);
    const A = scene.matrixWorld.clone().invert().multiply(armature.matrixWorld);
    inner.matrix.copy(this.frameM).invert().multiply(A.invert());

    const geo = new LineSegmentsGeometry();
    geo.setPositions(new Float32Array(SKELETON_SEGMENTS.length * 6));
    const lm = new LineMaterial({ color: 0x222222, linewidth: 1.4, transparent: true, opacity: 1, depthWrite: false });
    this.lines = new LineSegments2(geo, lm);
    this.lines.frustumCulled = false; this.lines.renderOrder = 7;
    this.dots = new T.InstancedMesh(dotGeo, new T.MeshBasicMaterial({ color: 0x222222, transparent: true, depthWrite: false }), HAND_JOINTS.length);
    this.dots.frustumCulled = false; this.dots.renderOrder = 8;
    this.wrist.add(this.lines, this.dots);
    if (opts.onTop) for (const m of [this.skinMaterial, lm, this.dots.material as T.Material]) m.depthTest = false;
    this.setPose({});
  }

  /** Create a ghost hand (assets and clips are loaded once and cached). */
  static async create(side: Side = 'right', opts: GhostOptions = {}) {
    const [asset, clips] = await Promise.all([loadGhostAsset(side), loadHumanClips()]);
    return new GhostHand(side, asset, clips, opts);
  }
  /** Create a ghost hand now if its assets are already loaded (else null). */
  static createNow(side: Side = 'right', opts: GhostOptions = {}) {
    const asset = loaded[side];
    return asset && clipsLoaded ? new GhostHand(side, asset, clipsLoaded, opts) : null;
  }

  /** Skin opacity 0…1 (default .55). 0 hides the skin. */
  get skin() { return this._skin; }
  set skin(v: number) { this._skin = v; this.skinMaterial.opacity = v; this.mesh.visible = v > .001; }
  /** Bone-line opacity 0…1 (default 1). */
  get skeleton() { return this._skel; }
  set skeleton(v: number) { this._skel = v; (this.lines.material as LineMaterial).opacity = v; this.lines.visible = v > .001; }
  /** Joint-dot opacity 0…1 (default 1). */
  get jointDots() { return this._dots; }
  set jointDots(v: number) { this._dots = v; (this.dots.material as T.MeshBasicMaterial).opacity = v; this.dots.visible = v > .001; }
  /** Bone-line width in screen pixels (default 1.4). */
  set lineWidth(px: number) { (this.lines.material as LineMaterial).linewidth = px; }
  /** Joint-dot radius in metres (default 2.1 mm). */
  set dotSize(r: number) { this.dotRadius = r; this.writeSkeleton(); }

  /** Pose the hand now (also stops nothing: if you drive poses yourself, don't call update). */
  setPose(pose: HumanPose) {
    this.pose = pose;
    this.kin.solve(pose, this.joints);
    const w = wristTransform(pose, this.side);
    this.wrist.position.copy(w.pos); this.wrist.quaternion.copy(w.quat);
    const m = new T.Matrix4();
    for (let i = 0; i < this.bones.length; i++) {
      m.multiplyMatrices(this.frameM, this.joints[i]);
      m.decompose(this.bones[i].position, this.bones[i].quaternion, this.bones[i].scale);
    }
    this.writeSkeleton();
    this.skinned = undefined;
    return this;
  }
  private writeSkeleton() {
    const attr = (this.lines.geometry as LineSegmentsGeometry).attributes.instanceStart as T.InterleavedBufferAttribute;
    const arr = attr.data.array as Float32Array;
    const p = (i: number, o: number) => { const e = this.joints[i].elements; arr[o] = e[12]; arr[o + 1] = e[13]; arr[o + 2] = e[14]; };
    SKELETON_SEGMENTS.forEach(([a, b], k) => { p(a, k * 6); p(b, k * 6 + 3); });
    attr.data.needsUpdate = true;
    this.lines.geometry.computeBoundingSphere();
    const m = new T.Matrix4(), s = new T.Vector3();
    for (let i = 0; i < HAND_JOINTS.length; i++) {
      const r = HAND_JOINTS[i].endsWith('tip') ? this.dotRadius * .8 : this.dotRadius;
      m.makeScale(r, r, r).setPosition(s.setFromMatrixPosition(this.joints[i]));
      this.dots.setMatrixAt(i, m);
    }
    this.dots.instanceMatrix.needsUpdate = true;
  }

  /** Advance the clip player and apply its pose. */
  update(dt: number) {
    if (this.player.clip) this.setPose(this.player.update(dt));
    return this;
  }
  /** Shortcut for player.play(...). */
  play(...args: Parameters<ClipPlayer['play']>) { this.player.play(...args); return this; }

  /** World position of a WebXR joint for the current pose. */
  joint(name: HandJoint, target = new T.Vector3()) {
    this.wrist.updateWorldMatrix(true, false);
    return target.setFromMatrixPosition(this.joints[jointIndex(name)]).applyMatrix4(this.wrist.matrixWorld);
  }
  /** Joint position in the holder (hand) frame, wrist channels included. */
  jointLocal(name: HandJoint, target = new T.Vector3()) {
    return target.setFromMatrixPosition(this.joints[jointIndex(name)]).applyQuaternion(this.wrist.quaternion).add(this.wrist.position);
  }

  /**
   * `n` points on the skin surface of the current pose, in WORLD space, as xyz triples.
   * Sampling is area-weighted and deterministic per n: point k sits at the same spot of the
   * skin every call, so frame-to-frame points correspond (good for a point cloud that morphs).
   */
  samplePoints(n: number, out = new Float32Array(n * 3)) {
    const geo = this.mesh.geometry;
    const pos = geo.attributes.position as T.BufferAttribute;
    let s = this.samples.get(n);
    if (!s) {
      const index = geo.index!.array, triCount = index.length / 3;
      const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
      const cum = new Float64Array(triCount); let total = 0;
      for (let t = 0; t < triCount; t++) {
        a.fromBufferAttribute(pos, index[t * 3]); b.fromBufferAttribute(pos, index[t * 3 + 1]); c.fromBufferAttribute(pos, index[t * 3 + 2]);
        total += b.sub(a).cross(c.sub(a)).length() / 2; cum[t] = total;
      }
      let seed = 0x9e3779b9 ^ n;
      const rnd = () => { seed |= 0; seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
      const tri = new Uint32Array(n * 3), bary = new Float32Array(n * 2);
      for (let k = 0; k < n; k++) {
        const r = rnd() * total; let lo = 0, hi = triCount - 1;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid; }
        tri[k * 3] = index[lo * 3]; tri[k * 3 + 1] = index[lo * 3 + 1]; tri[k * 3 + 2] = index[lo * 3 + 2];
        let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
        bary[k * 2] = u; bary[k * 2 + 1] = v;
      }
      this.samples.set(n, s = { tri, bary });
    }
    const sk = this.skinnedVertices();
    for (let k = 0; k < n; k++) {
      const i0 = s.tri[k * 3] * 3, i1 = s.tri[k * 3 + 1] * 3, i2 = s.tri[k * 3 + 2] * 3, u = s.bary[k * 2], v = s.bary[k * 2 + 1], w = 1 - u - v;
      for (let j = 0; j < 3; j++) out[k * 3 + j] = sk[i0 + j] * w + sk[i1 + j] * u + sk[i2 + j] * v;
    }
    return out;
  }
  /** All skinned vertex positions (world space) for the current pose; cached until the pose or the holder moves. */
  skinnedVertices() {
    // updateMatrixWorld (not updateWorldMatrix): SkinnedMesh refreshes bindMatrixInverse only there
    this.holder.updateWorldMatrix(true, false); this.holder.updateMatrixWorld(true);
    if (this.skinned && this.skinnedAt.equals(this.wrist.matrixWorld)) return this.skinned;
    this.skinnedAt.copy(this.wrist.matrixWorld);
    const pos = this.mesh.geometry.attributes.position as T.BufferAttribute;
    const out = new Float32Array(pos.count * 3), v = new T.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      this.mesh.applyBoneTransform(i, v).applyMatrix4(this.mesh.matrixWorld);
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
    return this.skinned = out;
  }

  /** Free the per-instance materials/geometry (the GLB geometry is shared and kept). */
  dispose() {
    this.holder.removeFromParent();
    this.skinMaterial.dispose(); (this.lines.material as LineMaterial).dispose(); this.lines.geometry.dispose();
    (this.dots.material as T.Material).dispose(); this.dots.dispose();
  }
}
