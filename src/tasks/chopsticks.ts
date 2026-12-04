import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { Task, type HudModel, type TaskEnv, type TaskMeta } from './Task';
import { RAP, Prop, GRAVITY } from '../physics/world';
import { GROUP_HAND, GROUP_PROP } from '../physics/handPhysics';
import type { CameraShot } from '../render/stage';
import { defaultWorkspace, type Workspace } from '../input/controller';
import type { HandId, HumanPose } from '../hands/types';
import { HAND_SPECS } from '../hands/specs';
import type { RobotHand } from '../hands/RobotHand';
import { latheGeometry, mats } from './kit';
import { audio } from '../audio/audio';
import { clamp, damp, formatTime, rng } from '../core/math';
import { sdLocal, SdfBody, unionPart } from '../core/sdf';
import { BOWL, BOWL_YC, bowlProfile, latheCollider, LatheSdf, PEANUT, peanutGeometry, peanutSkin, PLATE_WELL, plateProfile, STICK, stickGeometry, stickRadius } from './chopsticks/props';
import { ANTHRO_CFG, makeRig, newPose, type Rig, type Seg, type SticksPose } from './chopsticks/rigs';

const PLATE = new THREE.Vector3(-0.088, 0, 0.012);
const BOWL_AT = new THREE.Vector3(0.092, 0, 0.004);
const N_NUTS = 5;
/** friction between lacquered tips and a peanut's papery seed coat */
const MU = 0.5;
/** how far a squeeze bends/twists the thin tips out of line (N per radian) */
const F_FLEX = 11;
/** squeeze at which a well-aligned grip still squirts */
const F_SQUIRT = (Math.atan(MU) - 0.04) * F_FLEX;
const TOL = 0.0009;

interface Nut {
  prop: Prop;
  mesh: THREE.Mesh;
  scale: number;
  shape: { kind: 'ellipsoid'; rx: number; ry: number; rz: number };
  held: boolean;
  /** pose relative to the carrier frame while held */
  rel: THREE.Matrix4;
  cooldown: number;
  inBowl: boolean;
  /** seconds spent resting in the bowl */
  rest: number;
  pop: number;
  flying: number;
}

interface Hit {
  d: number;
  s: number;
  axis: THREE.Vector3;
  n: THREE.Vector3;
}

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/** where the stick tips sit relative to the steered grasp point, in the hand's authored frame */
function tipLocal(hand: HandId) {
  if (hand === 'pincer') return new THREE.Vector3(0, 0.016, 0.05 + STICK.L - 0.098);
  if (hand === 'soft') return new THREE.Vector3(0, 0.006, 0.018 + STICK.L - 0.074);
  const c = ANTHRO_CFG[hand];
  return new THREE.Vector3(...c.tip).sub(new THREE.Vector3(...HAND_SPECS[hand].graspCenter));
}

/** robot neutral pose: sticks point down (slightly toward the camera) and open left–right on screen */
function neutralFor(hand: HandId, chirality: 1 | -1) {
  if (hand === 'pincer' || hand === 'soft') return new THREE.Quaternion().setFromEuler(new THREE.Euler(1.27, 0, 0));
  const c = ANTHRO_CFG[hand];
  const S = new THREE.Vector3(...c.tip).sub(new THREE.Vector3(...c.web)).normalize();
  const n = new THREE.Vector3(...c.pivot).sub(new THREE.Vector3(...c.web));
  n.addScaledVector(S, -n.dot(S)).normalize();
  const toRoot = (v: THREE.Vector3) => v.clone().setX(v.x * chirality);
  const f1 = toRoot(S).normalize();
  const f2 = toRoot(n);
  f2.addScaledVector(f1, -f2.dot(f1)).normalize();
  const f3 = new THREE.Vector3().crossVectors(f1, f2);
  const F = new THREE.Matrix4().makeBasis(f1, f2, f3);
  const g1 = new THREE.Vector3(0, -0.93, 0.37).normalize();
  let best: THREE.Quaternion | null = null;
  let bestZ = -Infinity;
  for (const sx of [1, -1]) {
    const g2 = new THREE.Vector3(sx, 0, 0);
    const g3 = new THREE.Vector3().crossVectors(g1, g2);
    const G = new THREE.Matrix4().makeBasis(g1, g2, g3);
    const R = G.multiply(F.clone().transpose());
    const q = new THREE.Quaternion().setFromRotationMatrix(R);
    // the thumb (and the sticks along it) should face the camera
    const thumb = new THREE.Vector3(chirality, 0, 0).applyQuaternion(q);
    if (thumb.z > bestZ) {
      bestZ = thumb.z;
      best = q;
    }
  }
  return best!;
}

export class ChopsticksTask extends Task {
  readonly meta: TaskMeta = {
    id: 'chopsticks',
    index: '02',
    title: '筷子',
    titleEn: 'CHOPSTICKS',
    verb: '用筷子夹花生',
    goal: '用筷子把 5 颗花生从碟子夹进碗里',
    human: '在用筷子的地方，孩子通常几岁就能夹起一颗花生',
    robot: '使用工具，意味着隔着另一根“手指”去感受世界',
  };

  private rig: Rig | null = null;
  private pose: SticksPose = newPose();
  private sticks: { group: THREE.Group; body: RAPIER.RigidBody }[] = [];
  private nuts: Nut[] = [];
  private plateSdf!: LatheSdf;
  private bowlSdf!: LatheSdf;
  private chirality: 1 | -1 = -1;
  // dynamics
  private w = 0;
  private wv = 0;
  private sway = new THREE.Vector2();
  private swayV = new THREE.Vector2();
  private tipPrev = new THREE.Vector3();
  private tipVel = new THREE.Vector3();
  private tipAcc = new THREE.Vector3();
  private angPrev = new THREE.Vector3();
  private alpha = new THREE.Vector3();
  private kinReady = false;
  private carrier = new THREE.Matrix4();
  private carrierPrev = new THREE.Matrix4();
  // grip state
  private held: Nut | null = null;
  private gHold = 0;
  private slip = 0;
  private squirtSteps = 0;
  private force = 0;
  private gVis = 0;
  private gCmd = 0;
  private theta = 0;
  private gDynPrev = 0;
  private gDynVel = 0;
  // stats
  private squirts = 0;
  private drops = 0;
  private maxForce = 0;
  private time = 0;
  private winFor = 0;
  private lastTap = 0;
  private lastEvent: { kind: 'squirt' | 'drop' | 'grab'; t: number } | null = null;
  private everHeld = false;
  /** last contact geometry (debug / tests) */
  dbg: Record<string, unknown> = {};

  workspace(hand: HandId): Workspace {
    const ws = defaultWorkspace();
    if (this.env) this.chirality = hand === 'pincer' || hand === 'soft' ? 1 : this.env.input.chirality;
    ws.neutral.copy(neutralFor(hand, this.chirality));
    // bounds for the steered point = reachable region of the tips, shifted by the tip offset
    const off = tipLocal(hand);
    off.x *= this.chirality;
    off.applyQuaternion(ws.neutral);
    const tipMin = new THREE.Vector3(-0.2, 0.0, -0.075);
    const tipMax = new THREE.Vector3(0.2, 0.15, 0.1);
    ws.bounds.set(tipMin.sub(off), tipMax.sub(off));
    ws.depth = BOWL_AT.z - off.z;
    ws.rotGain = 0.7;
    ws.maxTilt = 0.8;
    return ws;
  }

  shot(): CameraShot {
    return { target: new THREE.Vector3(0.0, 0.105, 0.0), distance: 0.9, yaw: 0.2, pitch: 0.46, fov: 30 };
  }

  setup(env: TaskEnv) {
    this.env = env;
    const { pw, group } = env;
    // the workspace was built before env existed: refresh it for the actual chirality
    this.refreshWorkspace(true);

    /* plate */
    const plateMesh = new THREE.Mesh(latheGeometry(plateProfile(), 96), new THREE.MeshPhysicalMaterial({ color: '#F3F1EC', roughness: 0.2, clearcoat: 0.9, clearcoatRoughness: 0.1 }));
    const plate = this.staticLathe('plate', plateMesh, plateProfile(), PLATE);
    group.add(plate.mesh);
    this.plateSdf = new LatheSdf(plateProfile(), PLATE);
    const plateShape = { kind: 'union' as const, parts: [unionPart({ kind: 'cylinder', h: 0.0048, r: 0.066 }, new THREE.Vector3(0, 0.0048, 0)), unionPart({ kind: 'torus', R: 0.0664, r: 0.0024 }, new THREE.Vector3(0, 0.0168, 0))] };
    const plateStatic = new SdfBody(plateShape);
    plateStatic.setTransform(PLATE, new THREE.Quaternion());
    env.hp.statics.push(plateStatic);
    // a fine graphite line on the rim
    const line = new THREE.Mesh(new THREE.TorusGeometry(0.0664, 0.00035, 6, 128), mats.matte('#3a3a3a'));
    line.rotation.x = Math.PI / 2;
    line.position.copy(PLATE).add(new THREE.Vector3(0, 0.0187, 0));
    group.add(line);

    /* bowl: unglazed stoneware outside, dark glaze inside */
    const prof = bowlProfile();
    const bowlGroup = new THREE.Group();
    const outerMat = new THREE.MeshStandardMaterial({ color: '#D9D3C8', roughness: 0.86 });
    const innerMat = new THREE.MeshPhysicalMaterial({ color: '#26272A', roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08 });
    const outerLathe = latheGeometry(prof.all.slice(0, prof.outer.length + 4), 96);
    const innerLathe = latheGeometry(prof.all.slice(prof.outer.length + 3), 96);
    for (const [g, m] of [[outerLathe, outerMat], [innerLathe, innerMat]] as const) {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = mesh.receiveShadow = true;
      bowlGroup.add(mesh);
    }
    const bowl = this.staticLathe('bowl', bowlGroup, prof.all, BOWL_AT);
    group.add(bowl.mesh);
    this.bowlSdf = new LatheSdf(prof.all, BOWL_AT);
    const bowlShape = {
      kind: 'union' as const,
      parts: [
        unionPart({ kind: 'bowl', R: (BOWL.Ro + BOWL.Ri) / 2, t: (BOWL.Ro - BOWL.Ri) / 2, rimY: BOWL.rimY - (BOWL_YC - (BOWL.Ro + BOWL.Ri) / 2) }, new THREE.Vector3(0, BOWL_YC - (BOWL.Ro + BOWL.Ri) / 2, 0)),
        unionPart({ kind: 'cylinder', h: 0.004, r: 0.027 }, new THREE.Vector3(0, 0.004, 0)),
      ],
    };
    const bowlStatic = new SdfBody(bowlShape);
    bowlStatic.setTransform(BOWL_AT, new THREE.Quaternion());
    env.hp.statics.push(bowlStatic);

    /* chopsticks */
    const geo = stickGeometry();
    const lacquer = new THREE.MeshPhysicalMaterial({ color: '#2A2B2D', roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.55 });
    const tipMat = new THREE.MeshStandardMaterial({ color: '#2E2F31', roughness: 0.82 });
    const accent = new THREE.MeshStandardMaterial({ color: '#FF4F1A', roughness: 0.45 });
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.Mesh(geo, [lacquer, tipMat, accent]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const g = new THREE.Group();
      g.add(mesh);
      group.add(g);
      const body = pw.world.createRigidBody(RAP.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 0.5, 0));
      // three capsules approximating the taper (local +Y from butt to tip)
      for (const [s0, s1] of [[0.3, 0.6], [0.6, 0.84], [0.84, 1]]) {
        const r = stickRadius(s1) + 0.0001;
        const half = ((s1 - s0) * STICK.L) / 2;
        const cd = RAP.ColliderDesc.capsule(half, r).setTranslation(0, ((s0 + s1) / 2) * STICK.L, 0).setCollisionGroups(GROUP_HAND).setFriction(0.45).setRestitution(0.05);
        pw.world.createCollider(cd, body);
      }
      this.sticks.push({ group: g, body });
    }

    /* peanuts */
    for (let i = 0; i < N_NUTS; i++) this.nuts.push(this.makeNut(i));
    this.layoutNuts();
    this.bindRig(env.getHand());
  }

  /** a fixed lathe-turned prop with an exact trimesh collider */
  private staticLathe(name: string, mesh: THREE.Object3D, profile: [number, number][], at: THREE.Vector3) {
    const { vertices, indices } = latheCollider(profile, 72);
    const cd = RAP.ColliderDesc.trimesh(vertices, indices, RAP.TriMeshFlags.FIX_INTERNAL_EDGES | RAP.TriMeshFlags.DELETE_DEGENERATE_TRIANGLES).setCollisionGroups(GROUP_PROP);
    const wrapper = new THREE.Group();
    wrapper.add(mesh);
    mesh.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    return new Prop(this.env.pw, { name, mesh: wrapper, collider: cd, shape: null, position: at.clone(), mass: 1, fixed: true, graspable: false, material: 'ceramic', friction: 0.55, restitution: 0.2 });
  }

  private makeNut(i: number): Nut {
    const r = rng(1234 + i * 77);
    const scale = 0.94 + r() * 0.12;
    const geo = peanutGeometry(scale, 300 + i * 13);
    const tint = new THREE.Color().setHSL(0.075 + r() * 0.012, 0.42 + r() * 0.1, 0.52 + r() * 0.07);
    const mat = new THREE.MeshPhysicalMaterial({ color: tint, map: peanutSkin(), roughness: 0.62, sheen: 0.4, sheenRoughness: 0.5, sheenColor: new THREE.Color('#f3d2a8') });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    const holder = new THREE.Group();
    holder.add(mesh);
    this.env.group.add(holder);
    // convex hull of the actual kernel shape
    const p = geo.attributes.position as THREE.BufferAttribute;
    const hull: number[] = [];
    for (let k = 0; k < p.count; k += 3) hull.push(p.getX(k), p.getY(k), p.getZ(k));
    const cd = RAP.ColliderDesc.convexHull(new Float32Array(hull)) ?? RAP.ColliderDesc.capsule(PEANUT.rx * scale - PEANUT.rz * scale, PEANUT.rz * scale).setRotation(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)));
    cd.setCollisionGroups(GROUP_PROP);
    const prop = new Prop(this.env.pw, {
      name: `peanut${i}`,
      mesh: holder,
      collider: cd,
      shape: null,
      position: new THREE.Vector3(PLATE.x, 0.05, PLATE.z),
      mass: PEANUT.mass,
      graspable: false,
      material: 'peanut',
      friction: 0.5,
      restitution: 0.25,
      linearDamping: 0.25,
      angularDamping: 1.2,
      contactForceThreshold: 0.05,
    });
    // Prop distributes mass by an approximate volume; set the real density for the hull
    for (const c of prop.colliders) c.setDensity(PEANUT.mass / Math.max(1e-9, c.volume()));
    const nut: Nut = { prop, mesh, scale, shape: { kind: 'ellipsoid', rx: PEANUT.rx * scale, ry: PEANUT.ry * scale * 1.04, rz: PEANUT.rz * scale }, held: false, rel: new THREE.Matrix4(), cooldown: 0, inBowl: false, rest: 0, pop: 1, flying: 0 };
    prop.onImpact = (speed, other) => {
      if (nut.held) return;
      const mat = other?.material === 'ceramic' ? 'ceramic' : 'peanut';
      audio.impact(mat, speed * (mat === 'ceramic' ? 0.7 : 1));
      if (mat === 'peanut' || speed > 0.25) audio.impact('peanut', speed);
      nut.flying = 0;
    };
    return nut;
  }

  /** scatter the kernels in the plate's well */
  private layoutNuts() {
    const spots = [
      [-0.012, 0.009],
      [0.011, 0.012],
      [0.002, -0.011],
      [-0.019, -0.013],
      [0.02, -0.008],
    ];
    const r = rng(77);
    this.nuts.forEach((n, i) => {
      const [x, z] = spots[i];
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r() * Math.PI * 2, 0));
      n.prop.setKinematic(false);
      n.prop.setPose(new THREE.Vector3(PLATE.x + x, PLATE_WELL + n.shape.ry + 0.0006, PLATE.z + z), q);
      n.held = false;
      n.inBowl = false;
      n.rest = 0;
      n.cooldown = 0;
    });
  }

  private respawn(n: Nut) {
    if (n.held) this.release(n, 'open');
    // first free spot in the well
    let best = new THREE.Vector3(PLATE.x, 0, PLATE.z);
    let bestD = -1;
    const r = rng(Math.floor(this.time * 1000) + 3);
    for (let k = 0; k < 24; k++) {
      const a = r() * Math.PI * 2, rad = 0.008 + r() * 0.022;
      const c = new THREE.Vector3(PLATE.x + Math.cos(a) * rad, 0, PLATE.z + Math.sin(a) * rad);
      let d = Infinity;
      for (const o of this.nuts) {
        if (o === n) continue;
        const t = o.prop.body.translation();
        d = Math.min(d, Math.hypot(t.x - c.x, t.z - c.z));
      }
      if (d > bestD) {
        bestD = d;
        best = c;
      }
    }
    best.y = PLATE_WELL + n.shape.ry + 0.012;
    n.prop.setKinematic(false);
    n.prop.setPose(best, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r() * 6.28, 0)));
    n.pop = 0;
    n.inBowl = false;
    n.rest = 0;
  }

  /* ───────────────────────── hand & rig ───────────────────────── */

  private bindRig(hand: RobotHand) {
    if (this.held) this.release(this.held, 'open');
    this.rig = makeRig(hand);
    this.w = this.wv = 0;
    this.sway.set(0, 0);
    this.swayV.set(0, 0);
    this.kinReady = false;
  }

  override onHandChanged(hand: RobotHand) {
    this.bindRig(hand);
    this.refreshWorkspace(false);
  }

  /** neutral orientation depends on which hand (left/right) the player uses */
  private refreshWorkspace(force: boolean) {
    const env = this.env;
    const id = env.getHand().spec.id;
    const chir: 1 | -1 = id === 'pincer' || id === 'soft' ? 1 : env.input.chirality;
    if (!force && chir === this.chirality) return;
    this.chirality = chir;
    const ws = this.workspace(id);
    const cur = env.input.ws;
    cur.neutral.copy(ws.neutral);
    cur.bounds.copy(ws.bounds);
    cur.depth = ws.depth;
    cur.rotGain = ws.rotGain;
    cur.maxTilt = ws.maxTilt;
    env.hp.bounds.copy(ws.bounds);
  }

  override overridePose(pose: HumanPose): boolean {
    return this.rig ? this.rig.overridePose(pose) : false;
  }

  /* ───────────────────────── geometry queries ───────────────────────── */

  /** closest approach of a stick's working end to a kernel (d < 0 = overlap) */
  private hit(seg: Seg, n: Nut, nutM: THREE.Matrix4, out: Hit): Hit {
    const inv = _m2.copy(nutM).invert();
    const f = (s: number) => {
      _v.copy(seg.back).lerp(seg.tip, s).applyMatrix4(inv);
      return sdLocal(n.shape, _v.x, _v.y, _v.z) - stickRadius(s);
    };
    let best = Infinity, bs = 1;
    for (let i = 0; i <= 12; i++) {
      const s = 0.55 + (0.45 * i) / 12;
      const d = f(s);
      if (d < best) {
        best = d;
        bs = s;
      }
    }
    let lo = Math.max(0.55, bs - 0.0375), hi = Math.min(1, bs + 0.0375);
    for (let it = 0; it < 10; it++) {
      const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
      if (f(a) < f(b)) hi = b;
      else lo = a;
    }
    bs = (lo + hi) / 2;
    out.d = f(bs);
    out.s = bs;
    out.axis.copy(seg.back).lerp(seg.tip, bs);
    // outward kernel normal at the axis point (central differences in kernel space)
    _v.copy(out.axis).applyMatrix4(inv);
    const e = 0.0003, sh = n.shape;
    _v2.set(
      sdLocal(sh, _v.x + e, _v.y, _v.z) - sdLocal(sh, _v.x - e, _v.y, _v.z),
      sdLocal(sh, _v.x, _v.y + e, _v.z) - sdLocal(sh, _v.x, _v.y - e, _v.z),
      sdLocal(sh, _v.x, _v.y, _v.z + e) - sdLocal(sh, _v.x, _v.y, _v.z - e),
    );
    if (_v2.lengthSq() < 1e-16) _v2.set(0, 1, 0);
    out.n.copy(_v2.normalize()).transformDirection(nutM);
    return out;
  }
  private hA: Hit = { d: 0, s: 0, axis: new THREE.Vector3(), n: new THREE.Vector3() };
  private hB: Hit = { d: 0, s: 0, axis: new THREE.Vector3(), n: new THREE.Vector3() };
  private tmpPose: SticksPose = newPose();

  private nutMatrix(n: Nut, out: THREE.Matrix4) {
    return n.prop.worldMatrix(out);
  }

  /** penetration of a sphere into the static world (table, plate, bowl), approached from above */
  private staticDepth(p: THREE.Vector3, rad: number, nOut: THREE.Vector3): { depth: number; mat: 'wood' | 'ceramic' } {
    let depth = rad - p.y;
    let mat: 'wood' | 'ceramic' = 'wood';
    nOut.set(0, 1, 0);
    const n = _v2;
    for (const sdf of [this.plateSdf, this.bowlSdf]) {
      const d = sdf.fromAbove(p, rad, n);
      if (d > depth) {
        depth = d;
        nOut.copy(n);
        mat = 'ceramic';
      }
    }
    return { depth, mat };
  }

  /** push the whole hand (sticks are rigid tools) out of the table, plate and bowl */
  private pushOut(): number {
    const hp = this.env.hp;
    const hand = this.env.getHand();
    let total = 0;
    const nrm = new THREE.Vector3();
    const wn = new THREE.Vector3();
    let mat: 'wood' | 'ceramic' = 'wood';
    for (let iter = 0; iter < 3; iter++) {
      let worst = 0;
      for (const seg of [this.pose.A, this.pose.B]) {
        for (let i = 0; i <= 8; i++) {
          const s = 0.4 + (0.6 * i) / 8;
          _s.copy(seg.back).lerp(seg.tip, s);
          const st = this.staticDepth(_s, stickRadius(s), nrm);
          if (st.depth > worst) {
            worst = st.depth;
            wn.copy(nrm);
            mat = st.mat;
          }
        }
      }
      // a stick pressing down on a loose kernel rests on it instead of crushing it into the plate
      for (const n of this.nuts) {
        if (n.held || !n.prop.enabled) continue;
        const M = this.nutMatrix(n, _m);
        const inv = _m2.copy(M).invert();
        const c = _v.setFromMatrixPosition(M);
        for (const seg of [this.pose.A, this.pose.B]) {
          for (let i = 0; i <= 8; i++) {
            const s = 0.55 + (0.45 * i) / 8;
            _s.copy(seg.back).lerp(seg.tip, s);
            if (_s.distanceTo(c) > 0.012) continue;
            const q = _s.clone().applyMatrix4(inv);
            const d = sdLocal(n.shape, q.x, q.y, q.z) - stickRadius(s);
            if (-d <= worst) continue;
            const e = 0.0003, sh = n.shape;
            nrm.set(
              sdLocal(sh, q.x + e, q.y, q.z) - sdLocal(sh, q.x - e, q.y, q.z),
              sdLocal(sh, q.x, q.y + e, q.z) - sdLocal(sh, q.x, q.y - e, q.z),
              sdLocal(sh, q.x, q.y, q.z + e) - sdLocal(sh, q.x, q.y, q.z - e),
            ).normalize().transformDirection(M);
            if (nrm.y < 0.85) continue; // only when coming down on top of it
            worst = -d;
            wn.copy(nrm);
            mat = 'wood';
          }
        }
      }
      if (this.held) {
        const M = this.nutWorld(this.held, _m);
        const sh = this.held.shape;
        const low = this.lowest(this.held, M, new THREE.Vector3());
        for (const [x, y, z] of [[sh.rx, 0, 0], [-sh.rx, 0, 0], [0, 0, sh.rz], [0, 0, -sh.rz], [NaN, 0, 0]]) {
          if (isNaN(x)) _s.copy(low);
          else _s.set(x, y, z).applyMatrix4(M);
          const st = this.staticDepth(_s, 0, nrm);
          if (st.depth > worst) {
            worst = st.depth;
            wn.copy(nrm);
            mat = st.mat;
          }
        }
      }
      if (worst < 2e-5) break;
      const dv = wn.multiplyScalar(worst + 1e-5);
      hp.rootPos.add(dv);
      hand.root.position.copy(hp.rootPos);
      hand.root.updateMatrixWorld(true);
      total += worst;
      this.placeSticks(this.gVis);
    }
    if (total > 0.0004 && this.time - this.lastTap > 0.12) {
      const vDown = -this.tipVel.y;
      if (vDown > 0.05) audio.impact(mat, Math.min(0.6, vDown * 0.8));
      this.lastTap = this.time;
    }
    return total;
  }

  /** rig pose for opening g plus the loose-stick sway */
  private placeSticks(g: number) {
    const rig = this.rig!;
    rig.pose(g, this.pose);
    if (rig.tune.sway && (this.sway.x || this.sway.y)) {
      rig.carrier(_m);
      const X = _v.setFromMatrixColumn(_m, 0);
      const Z = _v2.setFromMatrixColumn(_m, 2);
      const M = rig.mount(new THREE.Vector3());
      const tipMid = this.pose.A.tip.clone().add(this.pose.B.tip).multiplyScalar(0.5);
      const from = tipMid.clone().sub(M);
      const to = from.clone().addScaledVector(X, this.sway.x).addScaledVector(Z, this.sway.y);
      _q.setFromUnitVectors(from.normalize(), to.normalize());
      for (const seg of [this.pose.A, this.pose.B]) for (const p of [seg.back, seg.tip]) p.sub(M).applyQuaternion(_q).add(M);
    }
  }

  /** carrier frame including sway */
  private carrierNow(out: THREE.Matrix4) {
    const rig = this.rig!;
    rig.carrier(out);
    if (rig.tune.sway && (this.sway.x || this.sway.y)) {
      const X = new THREE.Vector3().setFromMatrixColumn(out, 0);
      const Z = new THREE.Vector3().setFromMatrixColumn(out, 2);
      const M = rig.mount(new THREE.Vector3());
      const o = new THREE.Vector3().setFromMatrixPosition(out);
      const from = o.clone().sub(M);
      const to = from.clone().addScaledVector(X, this.sway.x).addScaledVector(Z, this.sway.y);
      const q = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.normalize());
      const rot = new THREE.Matrix4().makeRotationFromQuaternion(q);
      const t1 = new THREE.Matrix4().makeTranslation(-M.x, -M.y, -M.z);
      const t2 = new THREE.Matrix4().makeTranslation(M.x, M.y, M.z);
      out.premultiply(t1).premultiply(rot).premultiply(t2);
    }
    return out;
  }

  private nutWorld(n: Nut, out: THREE.Matrix4) {
    out.multiplyMatrices(this.carrier, n.rel);
    if (this.slip > 0) {
      const Y = _v.setFromMatrixColumn(this.carrier, 1);
      out.elements[12] -= Y.x * this.slip;
      out.elements[13] -= Y.y * this.slip;
      out.elements[14] -= Y.z * this.slip;
    }
    return out;
  }

  /* ───────────────────────── per-step simulation ───────────────────────── */

  override fixedUpdate(h: number) {
    const env = this.env;
    const hand = env.getHand();
    if (!this.rig || this.rig.hand !== hand) this.bindRig(hand);
    const rig = this.rig!;
    hand.root.updateMatrixWorld(true);
    const tune = rig.tune;

    // ── commanded opening (from the hand's actual joints) + loose-stick dynamics ──
    this.gCmd = rig.commanded();
    rig.carrier(this.carrier);
    const X = _v.setFromMatrixColumn(this.carrier, 0);
    if (tune.wob.gain) {
      const wn = 2 * Math.PI * tune.wob.f;
      const acc = -wn * wn * this.w - 2 * tune.wob.zeta * wn * this.wv + tune.wob.gain * 0.5 * this.tipAcc.dot(X) + tune.wob.gain * 6 * (Math.abs(this.swayV.x) + Math.abs(this.swayV.y)) * Math.sin(this.time * 37);
      this.wv += acc * h;
      this.w += this.wv * h;
      this.w = clamp(this.w, -0.012, 0.012);
    }
    if (tune.sway) {
      const sw = tune.sway;
      const wn = 2 * Math.PI * sw.f;
      const Z = _v2.setFromMatrixColumn(this.carrier, 2);
      const ax = this.tipAcc.dot(X), az = this.tipAcc.dot(Z);
      this.swayV.x += (-wn * wn * this.sway.x - 2 * sw.zeta * wn * this.swayV.x - sw.gain * ax * 0.6) * h;
      this.swayV.y += (-wn * wn * this.sway.y - 2 * sw.zeta * wn * this.swayV.y - sw.gain * az * 0.6) * h;
      this.sway.addScaledVector(this.swayV, h);
      const lim = sw.max * 0.2;
      if (this.sway.length() > lim) {
        this.sway.setLength(lim);
        this.swayV.multiplyScalar(0.5);
      }
    }
    const gDyn = this.gCmd + this.w;
    this.gDynVel = damp(this.gDynVel, (gDyn - this.gDynPrev) / h, 20, h);
    this.gDynPrev = gDyn;

    // ── held kernel: open → release ──
    if (this.held && gDyn > this.gHold + 0.0005) this.release(this.held, 'open');
    this.gVis = this.held ? this.gHold : clamp(gDyn, rig.gMin, rig.gMax);
    this.placeSticks(this.gVis);
    this.carrierNow(this.carrier);
    this.pushOut();
    this.carrierNow(this.carrier);
    rig.dress(this.gVis, this.pose);
    this.force = this.held ? rig.squeeze(this.gHold, gDyn) : 0;
    rig.feel(this.force);
    if (this.force > this.maxForce) this.maxForce = this.force;

    // ── write the kinematic sticks ──
    for (let i = 0; i < 2; i++) {
      const seg = i === 0 ? this.pose.A : this.pose.B;
      const st = this.sticks[i];
      const dir = _v.copy(seg.tip).sub(seg.back).normalize();
      _q.setFromUnitVectors(_up, dir);
      if (this.kinReady) {
        st.body.setNextKinematicTranslation(seg.back);
        st.body.setNextKinematicRotation(_q);
      } else {
        st.body.setTranslation(seg.back, true);
        st.body.setRotation(_q, true);
      }
      st.group.position.copy(seg.back);
      st.group.quaternion.copy(_q);
    }

    // ── tip kinematics from the arm's own motion (push-out corrections are not real jerks) ──
    const hp = env.hp;
    const tipMid = _s.copy(this.pose.A.tip).add(this.pose.B.tip).multiplyScalar(0.5);
    const r = _v.copy(tipMid).sub(hp.rootPos);
    const w = hp.rootAngVel;
    if (this.kinReady) {
      const alpha = _v2.copy(w).sub(this.angPrev).divideScalar(h);
      if (alpha.length() > 400) alpha.setLength(400);
      this.alpha.x = damp(this.alpha.x, alpha.x, 14, h);
      this.alpha.y = damp(this.alpha.y, alpha.y, 14, h);
      this.alpha.z = damp(this.alpha.z, alpha.z, 14, h);
    }
    this.angPrev.copy(w);
    const wxr = new THREE.Vector3().crossVectors(w, r);
    this.tipVel.copy(hp.rootVel).add(wxr);
    this.tipAcc.copy(hp.rootAcc).add(new THREE.Vector3().crossVectors(this.alpha, r)).add(new THREE.Vector3().crossVectors(w, wxr));
    if (!this.kinReady) this.tipAcc.set(0, 0, 0);
    if (this.tipAcc.length() > 60) this.tipAcc.setLength(60);
    this.tipPrev.copy(tipMid);
    this.kinReady = true;

    if (this.held) this.updateHold(h, gDyn);
    else this.tryGrip(gDyn);
    this.carrierPrev.copy(this.carrier);
  }

  private tryGrip(gDyn: number) {
    const rig = this.rig!;
    const tipMid = _s.copy(this.pose.A.tip).add(this.pose.B.tip).multiplyScalar(0.5);
    for (const n of this.nuts) {
      if (n.cooldown > 0 || !n.prop.enabled) continue;
      const t = n.prop.body.translation();
      if (Math.hypot(t.x - tipMid.x, t.y - tipMid.y, t.z - tipMid.z) > 0.06) continue;
      const M = this.nutMatrix(n, new THREE.Matrix4());
      const a = this.hit(this.pose.A, n, M, this.hA);
      const b = this.hit(this.pose.B, n, M, this.hB);
      if (a.d > TOL || b.d > TOL) continue;
      if (a.n.dot(b.n) > -0.25) continue; // not between the sticks
      // move the kernel into the grip: against A (fixed stick) or centred (gripper)
      const shift = new THREE.Vector3();
      if (rig.symmetric) {
        const X = new THREE.Vector3().setFromMatrixColumn(this.carrier, 0);
        shift.copy(X).multiplyScalar(-(a.d - b.d) / 2);
      } else shift.copy(a.n).multiplyScalar(a.d);
      M.elements[12] += shift.x;
      M.elements[13] += shift.y;
      M.elements[14] += shift.z;
      const rel = new THREE.Matrix4().copy(this.carrier).invert().multiply(M);
      // opening at which the sticks just touch the kernel
      let lo = 0, hi = rig.gMax;
      const probe = this.tmpPose;
      for (let it = 0; it < 18; it++) {
        const mid = (lo + hi) / 2;
        rig.pose(mid, probe);
        this.swayInto(probe);
        const db = this.hit(probe.B, n, M, this.hB).d;
        const da = rig.symmetric ? this.hit(probe.A, n, M, this.hA).d : 0;
        if (Math.max(db, da) > 0) hi = mid;
        else lo = mid;
      }
      const gHold = hi;
      if (gDyn > gHold - 0.0003) continue; // touching, but not squeezing (yet)
      this.engage(n, rel, gHold);
      return;
    }
  }

  private swayInto(p: SticksPose) {
    const rig = this.rig!;
    if (!rig.tune.sway || (!this.sway.x && !this.sway.y)) return;
    const X = new THREE.Vector3().setFromMatrixColumn(this.carrier, 0);
    const Z = new THREE.Vector3().setFromMatrixColumn(this.carrier, 2);
    const M = rig.mount(new THREE.Vector3());
    const tipMid = p.A.tip.clone().add(p.B.tip).multiplyScalar(0.5);
    const from = tipMid.clone().sub(M);
    const to = from.clone().addScaledVector(X, this.sway.x).addScaledVector(Z, this.sway.y);
    const q = new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize());
    for (const seg of [p.A, p.B]) for (const pt of [seg.back, seg.tip]) pt.sub(M).applyQuaternion(q).add(M);
  }

  private engage(n: Nut, rel: THREE.Matrix4, gHold: number) {
    n.held = true;
    n.rel.copy(rel);
    n.prop.setKinematic(true);
    this.held = n;
    this.gHold = gHold;
    this.gVis = gHold;
    this.slip = 0;
    this.squirtSteps = 0;
    this.everHeld = true;
    this.lastEvent = { kind: 'grab', t: this.time };
    audio.contact('peanut', 0.6);
    // the sticks stop on the kernel this very step
    this.placeSticks(gHold);
  }

  private updateHold(h: number, gDyn: number) {
    const n = this.held!;
    const rig = this.rig!;
    const M = this.nutWorld(n, new THREE.Matrix4());
    // contact geometry on the kernel
    const a = this.hit(this.pose.A, n, M, this.hA);
    const b = this.hit(this.pose.B, n, M, this.hB);
    const opp = clamp(-a.n.dot(b.n), -1, 1);
    const geom = Math.acos(opp) / 2;
    const F = this.force;
    // thin tips bend and twist under load; loose mounts add their own slop
    const swayK = rig.tune.sway ? (Math.abs(this.swayV.x) + Math.abs(this.swayV.y)) * 0.15 : 0;
    this.theta = geom + F / F_FLEX + rig.tune.slop + swayK;
    this.dbg = { sA: a.s, sB: b.s, dA: a.d, dB: b.d, nA: a.n.toArray(), nB: b.n.toArray(), geom, F, rel: n.rel.elements.slice(12, 15) };
    // ── squirt: the squeeze leaves the friction cone ──
    if (Math.tan(this.theta) > MU && F > 0.25) this.squirtSteps++;
    else this.squirtSteps = 0;
    if (this.squirtSteps >= 2) {
      const dir = new THREE.Vector3().copy(a.n).add(b.n).multiplyScalar(-1);
      // squeezed down onto the plate/table: the support takes the push, the kernel just escapes the tips
      if (dir.y < -0.25 * dir.length() && this.supported(n, M)) {
        this.release(n, 'open');
        n.cooldown = 0.4;
        return;
      }
      const Y = new THREE.Vector3().setFromMatrixColumn(this.carrier, 1);
      const Z = new THREE.Vector3().setFromMatrixColumn(this.carrier, 2);
      const side = Math.sin(this.time * 91.7) > 0 ? 1 : -1;
      dir.addScaledVector(Z, 0.7 * side).addScaledVector(Y, -0.35).add(new THREE.Vector3(0, 0.25, 0)).normalize();
      const speed = clamp(0.45 + 0.1 * F, 0.5, 2.3);
      this.release(n, 'squirt', dir.multiplyScalar(speed));
      return;
    }
    // ── slip: too little squeeze for weight, jerks and a rolling kernel ──
    const gEff = _v.copy(GRAVITY).sub(this.tipAcc).length();
    const need = rig.tune.fSeat + rig.tune.cAcc * this.tipAcc.length() + (PEANUT.mass * gEff) / (2 * MU * Math.max(0.2, Math.cos(this.theta)));
    // a kernel still resting on the plate cannot slip out under a light touch — only once lifted
    const resting = F < need && this.supported(n, M);
    this.dbg.need = need;
    this.dbg.acc = this.tipAcc.length();
    this.dbg.w = this.w;
    this.dbg.resting = resting;
    if (F < need && !resting) {
      const deficit = 1 - F / need;
      this.slip += (0.004 + 0.05 * deficit) * h;
      if (this.slip > 0.0055 || deficit > 0.92) {
        // easing off on purpose (opening, or right over the bowl) is a release, not a drop
        const t = n.prop.body.translation();
        const overBowl = Math.hypot(t.x - BOWL_AT.x, t.z - BOWL_AT.z) < BOWL.Ri * 0.85;
        this.release(n, this.gDynVel > 0.004 || overBowl ? 'open' : 'slip');
        return;
      }
    } else this.slip = Math.max(0, this.slip - 0.003 * h);
    // ── the kernel rides with the tips ──
    this.nutWorld(n, M);
    M.decompose(_v, _q, _s);
    n.prop.body.setNextKinematicTranslation(_v);
    n.prop.body.setNextKinematicRotation(_q);
  }

  /** exact lowest point of the (ellipsoidal) kernel in world space */
  private lowest(n: Nut, M: THREE.Matrix4, out: THREE.Vector3) {
    const sh = n.shape;
    // support point of the ellipsoid in direction −Y, expressed in kernel space
    const d = _v2.set(0, -1, 0).transformDirection(_m2.copy(M).invert());
    const ax = sh.rx * sh.rx * d.x, ay = sh.ry * sh.ry * d.y, az = sh.rz * sh.rz * d.z;
    const k = Math.sqrt((sh.rx * d.x) ** 2 + (sh.ry * d.y) ** 2 + (sh.rz * d.z) ** 2) || 1;
    return out.set(ax / k, ay / k, az / k).applyMatrix4(M);
  }

  /** is the kernel resting on something (its lowest point within ~1.5 mm of a surface)? */
  private supported(n: Nut, M: THREE.Matrix4) {
    const p = this.lowest(n, M, new THREE.Vector3());
    return -this.staticDepth(p, 0, new THREE.Vector3()).depth < 0.0015;
  }

  private release(n: Nut, why: 'open' | 'slip' | 'squirt', kick?: THREE.Vector3) {
    if (!n.held) return;
    n.held = false;
    if (this.held === n) this.held = null;
    n.prop.setKinematic(false);
    const v = this.tipVel.clone().clampLength(0, 2.5);
    if (kick) v.add(kick);
    n.prop.body.setLinvel(v, true);
    const r = Math.sin(this.time * 53.1);
    n.prop.body.setAngvel(kick ? { x: 30 * r, y: -22, z: 26 * Math.cos(this.time * 17) } : { x: 0, y: 0, z: 0 }, true);
    n.cooldown = why === 'open' ? 0.15 : 0.35;
    this.slip = 0;
    this.force = 0;
    if (why === 'squirt') {
      this.squirts++;
      n.flying = 1;
      audio.squirt();
      this.env.stage.addShake(0.12);
      this.lastEvent = { kind: 'squirt', t: this.time };
      this.env.toast(this.squirts === 1 ? '嗖——' : ['又飞了。', '花生起飞。', '轻一点。', `第 ${this.squirts} 颗。`][this.squirts % 4], 'bad');
    } else if (why === 'slip') {
      this.drops++;
      this.lastEvent = { kind: 'drop', t: this.time };
      this.env.toast(this.drops === 1 ? '滑掉了。' : ['又掉了。', '夹稳一点。', '手别太快。'][this.drops % 3], 'bad');
    }
  }

  override postStep(h: number) {
    let inBowl = 0;
    for (const n of this.nuts) {
      if (n.cooldown > 0) n.cooldown -= h;
      const t = n.prop.body.translation();
      if (!isFinite(t.x) || t.y < -0.05 || Math.abs(t.x) > 0.34 || t.z < -0.2 || t.z > 0.24) {
        this.respawn(n);
        continue;
      }
      // never let a kernel end up inside/under the plate or bowl (thin trimeshes)
      if (!n.held) {
        _v.set(t.x, t.y, t.z);
        const sink = this.staticDepth(_v, n.shape.ry * 0.6, _v2).depth;
        if (sink > 0 && _v2.y > 0.5) {
          n.prop.body.setTranslation({ x: t.x, y: t.y + sink + n.shape.ry * 0.45, z: t.z }, true);
          n.prop.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        }
      }
      const lv = n.prop.body.linvel();
      // tame solver kicks on a 0.7 g body squeezed between kinematic sticks
      const sp = Math.hypot(lv.x, lv.y, lv.z);
      if (!n.held && sp > 3.2) n.prop.body.setLinvel({ x: (lv.x / sp) * 3.2, y: (lv.y / sp) * 3.2, z: (lv.z / sp) * 3.2 }, true);
      const dx = t.x - BOWL_AT.x, dz = t.z - BOWL_AT.z;
      const inside = !n.held && Math.hypot(dx, t.y - BOWL_YC, dz) < BOWL.Ri - 0.002 && t.y < BOWL.rimY - 0.002;
      if (inside && sp < 0.06) n.rest += h;
      else if (!inside) n.rest = 0;
      n.inBowl = inside && n.rest > 0.25;
      if (n.inBowl) inBowl++;
    }
    if (inBowl === N_NUTS && !this.done) {
      this.winFor += h;
      if (this.winFor > 0.6) this.win();
    } else this.winFor = 0;
  }

  private win() {
    this.done = true;
    if (this.held) this.release(this.held, 'open');
    audio.success();
    const t = this.elapsed;
    const hand = this.env.getHand().spec;
    const s = this.squirts, d = this.drops;
    const grade =
      s === 0 && d <= 1 && t < 70 ? ['筷子大师', 'CHOPSTICK MASTER'] : s >= 6 ? ['花生发射器', 'PEANUT LAUNCHER'] : d >= 6 ? ['滑不留手', 'BUTTERFINGERS'] : s === 0 ? ['稳当的食客', 'STEADY DINER'] : ['筷子学徒', 'APPRENTICE'];
    this.env.finish({
      success: true,
      grade: grade[0],
      gradeEn: grade[1],
      headline: formatTime(t),
      headlineLabel: '用时',
      stats: [
        ['弹飞', `${s} 颗`],
        ['滑落', `${d} 次`],
        ['峰值夹持力', `${this.maxForce.toFixed(1)} N`],
        ['机械手', `${hand.code} · ${hand.dof} DOF`],
      ],
      insight: '用筷子，是隔着两根木棍去摸一颗花生：夹得多紧、有没有在滑，都只能沿着筷子传回指尖。机器人要学的，正是这种“隔着工具的触觉”。',
      shareLine: s === 0 ? `我用 ${hand.code} 拿筷子夹了 5 颗花生，一颗都没弹飞。` : `我用 ${hand.code} 拿筷子夹花生，弹飞了 ${s} 颗。`,
      score: Math.max(1, Math.round(1000 - t * 4 - s * 45 - d * 15)),
      record: s ? `${formatTime(t).slice(0, 5)} / 飞${s}` : formatTime(t).slice(0, 5),
    });
  }

  override update(dt: number) {
    super.update(dt);
    this.time += dt;
    if (this.env.input.mode === 'camera') this.refreshWorkspace(false);
    for (const n of this.nuts) {
      if (n.pop < 1) {
        n.pop = Math.min(1, n.pop + dt * 4);
        n.mesh.scale.setScalar(0.4 + 0.6 * (1 - Math.pow(1 - n.pop, 3)));
      }
    }
  }

  hud(): HudModel {
    const hand = this.env.getHand();
    const inBowl = this.nuts.filter((n) => n.inBowl).length;
    let objective = '用筷子尖夹起碟子里的一颗花生';
    if (this.done) objective = '五颗都在碗里了';
    else if (this.held) objective = '夹住了——移到右边的碗上方，再松开';
    else if (inBowl > 0) objective = `再夹一颗——还剩 ${N_NUTS - inBowl} 颗`;
    const id = hand.spec.id;
    const mouse = this.env.input.mode === 'mouse';
    let hint: string | null = null;
    const ev = this.lastEvent;
    if (ev && this.time - ev.t < 2.4 && ev.kind === 'squirt') hint = '弹飞了：夹得太狠，筷尖一错开，花生就被挤出去';
    else if (ev && this.time - ev.t < 2.4 && ev.kind === 'drop') hint = '滑掉了：夹得太轻，或者手动得太急';
    else if (this.held && this.force > F_SQUIRT * 0.65 && id !== 'pincer') hint = '再用力就要弹飞了';
    else if (this.held && id === 'soft') hint = '慢一点：软手指里的筷子会晃';
    else if (this.held && id === 'pincer' && this.force > 3) hint = '它感觉不到自己有多用力';
    else if (!this.held && !this.everHeld) {
      if (id === 'pincer') hint = mouse ? '让两根筷子尖分在花生两侧，再用 Shift + 滚轮一格一格收紧' : '捏合手指收紧夹爪——它没有力觉，只认开口宽度';
      else if (id === 'soft') hint = '让筷子尖分在花生两侧，再充气收紧';
      else if (id === 'prima1') hint = '食指和中指推动上面那根筷子：让两根筷子尖分在花生两侧，再收紧';
      else hint = '指尖隔着筷子也能感到花生：让筷子尖分在花生两侧，再收紧';
    }
    return {
      objective,
      metrics: [
        { label: '用时', value: formatTime(this.elapsed) },
        { label: '弹飞', value: String(this.squirts), alert: this.squirts > 0 },
        { label: '滑落', value: String(this.drops), alert: this.drops > 0 },
      ],
      progress: { value: inBowl, max: N_NUTS, label: '碗里' },
      gauge: {
        value: this.force,
        max: 10,
        unit: 'N',
        zones: [
          { from: 0.15, to: F_SQUIRT * 0.65, kind: 'hold' },
          { from: F_SQUIRT * 0.65, to: F_SQUIRT, kind: 'warn' },
          { from: F_SQUIRT, to: 10, kind: 'break' },
        ],
        sensing: hand.spec.sensing,
        label: '筷尖夹力',
      },
      hint,
    };
  }

  reset() {
    if (this.held) this.release(this.held, 'open');
    this.layoutNuts();
    for (const n of this.nuts) n.pop = 0;
    this.squirts = 0;
    this.drops = 0;
    this.maxForce = 0;
    this.elapsed = 0;
    this.done = false;
    this.winFor = 0;
    this.lastEvent = null;
    this.everHeld = false;
    this.force = 0;
  }

  override teardown() {
    this.held = null;
    for (const st of this.sticks) this.env.pw.world.removeRigidBody(st.body);
    this.sticks = [];
    this.nuts = [];
    this.rig = null;
    super.teardown();
  }
}
