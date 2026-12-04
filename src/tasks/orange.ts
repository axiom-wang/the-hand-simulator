import * as THREE from 'three';
import { Task, type GaugeModel, type HudModel, type TaskEnv, type TaskMeta } from './Task';
import { RAP, Prop } from '../physics/world';
import type { CameraShot } from '../render/stage';
import { defaultWorkspace, type Workspace } from '../input/controller';
import type { HandId } from '../hands/types';
import type { RobotHand } from '../hands/RobotHand';
import { blobGeometry, fixedMeshProp, latheGeometry, mats, samplesFromGeometry, setPropGroups } from './kit';
import { audio } from '../audio/audio';
import { clamp, damp, formatTime, lerp, rng, smoothstep } from '../core/math';
import { SdfBody, sdLocal, unionPart } from '../core/sdf';
import { orangeTextures } from './orange/textures';
import { bottomCapGeometry, DPHI, fleshGeometry, Petal, PETALS, petalJitter, RX, RY, stemMesh, topCapGeometry } from './orange/peel';

/* ───────────────────────────── tuning ───────────────────────────── */

const ORANGE_MASS = 0.11;
/** fingertip force that punctures the peel (N) */
const PIERCE_N = 4;
/** whole-fruit squeeze that bursts it (N) */
const JUICE_N = 35;
/** peel adhesion per metre of peel width at the separation line (N/m) */
const PEEL_STRENGTH = 15;
/** force needed to straighten a curled flap (N) */
const T_STRAIGHT = 0.28;
/** stiffness once the flap is straight (fingers, peel stretch) (N/m) */
const K_STRETCH = 170;
/** tear speed per newton of excess pull (1/s/N) and its cap (1/s) */
const TEAR_GAIN = 5;
const TEAR_VMAX = 1.0;
/** pulling an opened petal this hard rips it off (N) */
const RIP_N = 1.35;
const FRONT_POP = 0.82;
const GAMMA_POP = 1.25;
const GAMMA_OPEN = 1.95;
const KAPPA_OPEN = 0.36;
const SEGMENTS = 10;

/** fingertip press model: stiffness of the arm+finger (N per m of commanded travel) and the most a single tip can transmit (N) */
const PRESS: Record<HandId, { k: number; cap: number }> = {
  pincer: { k: 650, cap: 120 },
  soft: { k: 140, cap: 1.2 },
  prima1: { k: 380, cap: 6 },
  flex2: { k: 530, cap: 12 },
};

/* ───────────────────────────── plate ───────────────────────────── */

/** top surface of the plate (r, y), centre → rim */
const PLATE_TOP: [number, number][] = [
  [0, 0.008], [0.017, 0.008], [0.0193, 0.0084], [0.0206, 0.0095], [0.0213, 0.0108], [0.0219, 0.0116], [0.0229, 0.012],
  [0.08, 0.012], [0.086, 0.0124], [0.0905, 0.0138], [0.094, 0.016], [0.0962, 0.0184], [0.0975, 0.0199], [0.0986, 0.0204],
];
const PLATE_PROFILE: [number, number][] = [
  [0, 0.0045], [0.018, 0.0045], [0.0235, 0.0036], [0.03, 0.0035], [0.05, 0.003], [0.0505, 0.0], [0.0555, 0.0], [0.056, 0.0032], [0.058, 0.0055],
  [0.07, 0.006], [0.085, 0.0072], [0.092, 0.0092], [0.0965, 0.0128], [0.0992, 0.0165], [0.1, 0.0182], [0.0995, 0.0196],
  ...[...PLATE_TOP].reverse(),
];
const PLATE_R = 0.1;
const FLAT_Y = 0.012;

function plateTopY(x: number, z: number) {
  const r = Math.hypot(x, z);
  if (r > PLATE_R) return 0;
  for (let i = 0; i < PLATE_TOP.length - 1; i++) {
    const [r0, y0] = PLATE_TOP[i], [r1, y1] = PLATE_TOP[i + 1];
    if (r <= r1) return lerp(y0, y1, (r - r0) / (r1 - r0 || 1));
  }
  return PLATE_TOP[PLATE_TOP.length - 1][1];
}

/** the orange rests on the floor of a shallow well; the well rim catches it when it rocks */
const WELL_Y = 0.008;
const SPAWN = new THREE.Vector3(0, WELL_Y + RY + 0.0004, 0);

/* ───────────────────────────── helpers ───────────────────────────── */

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);
/** fingers on a supported fruit's upper dome stick (friction + support); flanks get pushed */
const STICK_COS = Math.cos(1.05);
/** piercing only counts on the top of the fruit (fruit-local y) */
const PIERCE_Y = RY * Math.cos(1.0);

/**
 * The resting fruit as a compliant obstacle for the hand. While the orange sits upright on its
 * plate, the hand cannot shove it kinematically (infinite force); instead commanded travel past
 * the surface becomes press force (down: into the plate; sideways: a bounded push that rolls it).
 * Once the fruit moves, ordinary rigid-body contact takes over.
 */
class TopCapSdf extends SdfBody {
  cut = -1;
  constructor() {
    super({ kind: 'ellipsoid', rx: RX, ry: RY, rz: RX });
    this.bound = RX + 0.002;
  }
  local(p: THREE.Vector3) {
    return _c.copy(p).applyMatrix4(this.inverse);
  }
  override distance(p: THREE.Vector3) {
    const l = this.local(p);
    const d = sdLocal(this.shape, l.x, l.y, l.z) - 0.0012;
    return Math.max(d, this.cut - l.y);
  }
  /** true surface normal (world) */
  surfaceNormal(p: THREE.Vector3, out = new THREE.Vector3()) {
    const e = 0.0005;
    const l = this.local(p);
    const x = l.x, y = l.y, z = l.z;
    const f = (a: number, b: number, c: number) => Math.max(sdLocal(this.shape, a, b, c), this.cut - b);
    out.set(f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e));
    if (out.lengthSq() < 1e-14) out.set(0, 1, 0);
    return out.normalize().transformDirection(this.matrix);
  }
  /**
   * Push-out direction for the hand. Inside the fingertip friction cone the contact sticks, so
   * the hand is pushed straight back up instead of sliding off the dome.
   */
  override normal(p: THREE.Vector3, out = new THREE.Vector3()) {
    this.surfaceNormal(p, out);
    if (out.y > STICK_COS) out.set(0, 1, 0);
    return out;
  }
}

interface Pinch {
  a: number;
  b: number;
  /** pinched point in the hand-root frame */
  local: THREE.Vector3;
  /** where the pads meet (hand frame): the caught flap is drawn into the pinch */
  target: THREE.Vector3;
  loose: number;
  age: number;
  /** squeeze the pads have established (they keep squeezing while closed) */
  peak: number;
}

interface PetalState {
  petal: Petal;
  proxy: Prop;
  sdf: SdfBody;
  held: boolean;
  pinch: Pinch | null;
  /** world grab point of the flap tip (updated after each physics step) */
  gw: THREE.Vector3;
  open: boolean;
  ripped: boolean;
  gVel: number;
  tension: number;
  capacity: number;
  tearing: number;
  ripT: number;
  slipping: boolean;
  jit: { gamma: number; kappa: number; delay: number };
}

interface Drop {
  p: THREE.Vector3;
  v: THREE.Vector3;
  size: number;
  life: number;
  stain: boolean;
}

interface Stain {
  mesh: THREE.Mesh;
  born: number;
  r: number;
}

export class OrangeTask extends Task {
  readonly meta: TaskMeta = {
    id: 'orange',
    index: '04',
    title: '橘子',
    titleEn: 'ORANGE',
    verb: '剥开一只橘子',
    goal: '刺破果皮，把 8 瓣橘子皮一瓣一瓣剥开',
    human: '指甲刺破果皮，指腹感受撕裂的方向',
    robot: '机械手没有指甲',
  };

  private orange!: Prop;
  private holder!: THREE.Group;
  private vis!: THREE.Group;
  private topCap!: THREE.Group;
  private capPiece: Prop | null = null;
  private pieces: Prop[] = [];
  private petals: PetalState[] = [];
  private peelMats!: THREE.Material[];
  private capSdf = new TopCapSdf();
  private resting = false;
  private orangeM = new THREE.Matrix4();
  private orangeInv = new THREE.Matrix4();
  private squash = { axis: new THREE.Vector3(1, 0, 0), dent: 0 };
  private time = 0;

  // pierce
  private pierced = false;
  private pressF = 0;
  private pressRaw = 0;
  private pressHold = 0;
  private bluntHold = 0;
  private softHold = 0;
  private peakPress = 0;
  private popT = -1;

  // mess & stats
  private juiceCount = 0;
  private juiceCool = 0;
  private maxSqueeze = 0;
  private slips = 0;
  private drags = 0;
  private ripCount = 0;
  private respawns = 0;
  private reseats = 0;
  private dragging = false;
  private flippedFor = 0;
  private outFor = 0;

  // fx
  private drops: Drop[] = [];
  private dropMesh!: THREE.InstancedMesh;
  private stains: Stain[] = [];
  private stainMat!: THREE.MeshPhysicalMaterial;
  private puddle: Stain | null = null;
  private peelLevel = 0;
  private hintText: string | null = null;
  private hintUntil = 0;
  private told = new Set<string>();
  private winAt = -1;
  private finished = false;

  workspace(hand: HandId): Workspace {
    const ws = defaultWorkspace();
    ws.bounds.set(new THREE.Vector3(-0.17, 0.0, -0.11), new THREE.Vector3(0.17, 0.2, 0.11));
    ws.depth = 0.0;
    if (hand === 'pincer' || hand === 'soft') ws.neutral.setFromEuler(new THREE.Euler(1.5, 0, 0));
    // palm down over the fruit: curled fingertips press the top, thumb and index meet beside it
    else ws.neutral.setFromEuler(new THREE.Euler(1.2, 0, 0));
    return ws;
  }

  shot(): CameraShot {
    return { target: new THREE.Vector3(0, 0.066, 0.0), distance: 0.56, yaw: 0.34, pitch: 0.52, fov: 30 };
  }

  /* ───────────────────────────── setup ───────────────────────────── */

  setup(env: TaskEnv) {
    this.env = env;
    const { pw, group } = env;
    const tx = orangeTextures(SEGMENTS);

    // plate
    const plateMesh = new THREE.Mesh(latheGeometry(PLATE_PROFILE, 96), mats.ceramic());
    const plateShape = {
      kind: 'union' as const,
      parts: [
        unionPart({ kind: 'cylinder', h: 0.0055, r: 0.098, round: 0.002 }, new THREE.Vector3(0, 0.0065, 0)),
        unionPart({ kind: 'torus', R: 0.0948, r: 0.0046 }, new THREE.Vector3(0, 0.0156, 0)),
      ],
    };
    const plate = fixedMeshProp(pw, 'plate', plateMesh, new THREE.Vector3(0, 0, 0), plateShape, { material: 'ceramic' });
    group.add(plate.mesh);
    if (plate.sdf) env.hp.statics.push(plate.sdf);
    // the seat lip as a ring of primitives: a trimesh edge is a poor support for a rolling fruit
    const seat: InstanceType<typeof RAP.ColliderDesc>[] = [];
    const SEG = 24, SR = 0.0222, sr = 0.0016;
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      const half = Math.PI * SR / SEG;
      seat.push(
        RAP.ColliderDesc.capsule(half, sr)
          .setTranslation(Math.cos(a) * SR, FLAT_Y - sr, Math.sin(a) * SR)
          .setRotation(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)))),
      );
    }
    new Prop(pw, { name: 'seat', mesh: new THREE.Group(), collider: seat, shape: null, position: new THREE.Vector3(), mass: 1, fixed: true, graspable: false, material: 'ceramic', friction: 0.9 });

    // materials
    const outer = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      vertexColors: true,
      map: tx.peelColor,
      normalMap: tx.peelNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: tx.peelRough,
      roughness: 1.0,
      clearcoat: 0.18,
      clearcoatRoughness: 0.42,
      specularIntensity: 0.6,
    });
    const pith = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, map: tx.pith, bumpMap: tx.pithBump, bumpScale: 0.6, roughness: 0.93 });
    const rim = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.82 });
    this.peelMats = [outer, pith, rim];

    // orange visual hierarchy: holder (rigid body) → vis (squash) → flesh, caps, petals
    this.holder = new THREE.Group();
    this.vis = new THREE.Group();
    this.vis.matrixAutoUpdate = false;
    this.holder.add(this.vis);
    const fleshMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: tx.flesh,
      bumpMap: tx.fleshBump,
      bumpScale: 0.9,
      roughness: 0.42,
      clearcoat: 0.45,
      clearcoatRoughness: 0.3,
      sheen: 0.5,
      sheenRoughness: 0.4,
      sheenColor: new THREE.Color('#ffd49a'),
      emissive: new THREE.Color('#ff7a1a'),
      emissiveIntensity: 0.05,
    });
    const flesh = new THREE.Mesh(fleshGeometry(SEGMENTS), fleshMat);
    flesh.castShadow = flesh.receiveShadow = true;
    this.vis.add(flesh);
    const bottom = new THREE.Mesh(bottomCapGeometry(), this.peelMats);
    bottom.castShadow = bottom.receiveShadow = true;
    this.vis.add(bottom);
    this.topCap = new THREE.Group();
    const capMesh = new THREE.Mesh(topCapGeometry(), this.peelMats);
    capMesh.castShadow = capMesh.receiveShadow = true;
    this.topCap.add(capMesh, stemMesh());
    this.vis.add(this.topCap);

    // orange body
    const hull: number[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = (i / 12) * Math.PI;
      const n = i === 0 || i === 12 ? 1 : 22;
      for (let k = 0; k < n; k++) {
        const p = (k / n) * Math.PI * 2;
        hull.push(RX * Math.sin(t) * Math.cos(p), RY * Math.cos(t), RX * Math.sin(t) * Math.sin(p));
      }
    }
    const sampleGeo = new THREE.SphereGeometry(1, 12, 8);
    sampleGeo.scale(RX, RY, RX);
    this.orange = new Prop(pw, {
      name: 'orange',
      mesh: this.holder,
      collider: RAP.ColliderDesc.convexHull(new Float32Array(hull))!,
      shape: { kind: 'ellipsoid', rx: RX, ry: RY, rz: RX },
      position: SPAWN.clone(),
      mass: ORANGE_MASS,
      grip: 0.9,
      material: 'orange',
      samples: samplesFromGeometry(sampleGeo, 48),
      friction: 0.85,
      restitution: 0.08,
      linearDamping: 0.25,
      angularDamping: 0.9,
      contactForceThreshold: 1.5,
    });
    // a real mandarin: ~110 g, roughly uniform density
    const Ixx = (ORANGE_MASS / 5) * (RY * RY + RX * RX);
    const Iyy = (ORANGE_MASS / 5) * (2 * RX * RX);
    this.orange.colliders[0].setMassProperties(ORANGE_MASS, { x: 0, y: -0.0015, z: 0 }, { x: Ixx, y: Iyy, z: Ixx }, { x: 0, y: 0, z: 0, w: 1 });
    this.orange.onImpact = (speed, other) => audio.impact(other?.material === 'ceramic' ? 'orange' : 'orange', speed);
    this.orange.onForce = (f, source) => {
      if (source === 'hand' && f > this.maxSqueeze) this.maxSqueeze = f;
    };
    group.add(this.holder);

    // petals + their grab proxies (invisible kinematic handles the fingers can pinch)
    for (let i = 0; i < PETALS; i++) {
      const petal = new Petal(i, this.peelMats);
      this.vis.add(petal.group);
      // while pinched, the flap between the pads is a thin obstacle: the pads stop on it and squeeze
      const shape = { kind: 'capsule' as const, a: new THREE.Vector3(0, 0, -0.0025), b: new THREE.Vector3(0, 0, 0.0025), r: 0.0032 };
      const proxy = new Prop(pw, {
        name: `petal${i}`,
        mesh: new THREE.Group(),
        collider: RAP.ColliderDesc.ball(0.003),
        shape,
        position: new THREE.Vector3(0, 0.3 + i * 0.01, 0),
        mass: 0.003,
        graspable: false,
        material: 'peel',
        ccd: false,
      });
      setPropGroups(proxy, 0);
      proxy.setKinematic(true);
      const st: PetalState = { petal, proxy, sdf: proxy.sdf!, held: false, pinch: null, gw: new THREE.Vector3(), open: false, ripped: false, gVel: 0, tension: 0, capacity: 0, tearing: 0, ripT: 0, slipping: false, jit: petalJitter(i) };
      proxy.sdf = null;
      this.petals.push(st);
    }

    // juice fx
    const dropMat = new THREE.MeshPhysicalMaterial({ color: '#FF9C25', roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity: 0.88, emissive: new THREE.Color('#ff7a00'), emissiveIntensity: 0.08 });
    this.dropMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), dropMat, 160);
    this.dropMesh.count = 0;
    this.dropMesh.frustumCulled = false;
    group.add(this.dropMesh);
    this.stainMat = new THREE.MeshPhysicalMaterial({
      color: '#F59322',
      transparent: true,
      opacity: 0.5,
      roughness: 0.04,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    this.resetOrange();
  }

  /* ───────────────────────────── state helpers ───────────────────────────── */

  private resetOrange() {
    const o = this.orange;
    o.setPose(SPAWN.clone(), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.4, 0)));
    this.squash.dent = 0;
    this.vis.matrix.identity();
    this.updateOrangeMatrix();
  }

  private updateOrangeMatrix() {
    const t = this.orange.body.translation();
    const r = this.orange.body.rotation();
    this.orangeM.compose(_a.set(t.x, t.y, t.z), _q.set(r.x, r.y, r.z, r.w), _one).multiply(this.vis.matrix);
    this.orangeInv.copy(this.orangeM).invert();
  }

  /** world matrix of a petal's frame */
  private petalMatrix(i: number, out = new THREE.Matrix4()) {
    return out.makeRotationY(i * DPHI).premultiply(this.orangeM);
  }

  private restTarget(st: PetalState) {
    if (!this.pierced) return { gamma: 0, kappa: 1 };
    const f = st.petal.front;
    if (f >= FRONT_POP - 1e-3) return { gamma: GAMMA_POP + st.jit.gamma * 0.5, kappa: 1 };
    const u = clamp((FRONT_POP - f) / FRONT_POP, 0, 1);
    return { gamma: lerp(GAMMA_POP, GAMMA_OPEN, smoothstep(0, 1, u)) + st.jit.gamma, kappa: lerp(1, KAPPA_OPEN, u) + st.jit.kappa * u };
  }

  private upright() {
    const r = this.orange.body.rotation();
    _q.set(r.x, r.y, r.z, r.w);
    return _a.set(0, 1, 0).applyQuaternion(_q).y;
  }

  private say(text: string, seconds = 3.5) {
    this.hintText = text;
    this.hintUntil = this.time + seconds;
  }

  private once(key: string, text: string, tone: 'neutral' | 'bad' | 'good' = 'neutral') {
    if (this.told.has(key)) return;
    this.told.add(key);
    this.env.toast(text, tone);
  }

  /* ───────────────────────────── per step ───────────────────────────── */

  override fixedUpdate(h: number) {
    const { hp } = this.env;
    const o = this.orange;
    this.updateOrangeMatrix();
    this.juiceCool = Math.max(0, this.juiceCool - h);

    // the top of a resting, upright orange resists a press (it is supported by the plate)
    const v = o.body.linvel();
    const w = o.body.angvel();
    const capOn = !o.held && Math.hypot(v.x, v.y, v.z) < 0.2 && Math.hypot(w.x, w.y, w.z) < 3 && this.upright() > 0.75;
    const ci = hp.statics.indexOf(this.capSdf);
    if (capOn) {
      const t = o.body.translation();
      this.capSdf.setTransform(t, o.body.rotation());
      if (ci < 0) hp.statics.push(this.capSdf);
    } else if (ci >= 0) hp.statics.splice(ci, 1);
    if (capOn !== this.resting) {
      this.resting = capOn;
      // hand links (collision group 2) only touch the fruit through the compliant model while it rests
      for (const c of o.colliders) c.setCollisionGroups(capOn ? (0xffff << 16) | 0xfffd : 0xffffffff);
    }

    this.pressStep(h, capOn);

    // squeezing the whole fruit
    if (o.squeeze > this.maxSqueeze) this.maxSqueeze = o.squeeze;
    if (o.squeeze > JUICE_N && this.juiceCool <= 0) this.burst();

    // petals
    this.pinchStep(h);
    for (const st of this.petals) {
      if (st.ripped) continue;
      if (st.held && !o.held) this.pullStep(st, h);
      else this.settleStep(st, h);
    }
  }

  /** fingertip pressing on the top: commanded travel beyond the surface → force */
  private pressStep(h: number, capOn: boolean) {
    const { hp } = this.env;
    const hand = this.env.getHand();
    // closest tip link and closest any-link to the top of the fruit
    let bestTip = Infinity, bestAny = Infinity;
    const tipPoint = _b, anyPoint = new THREE.Vector3();
    if (capOn) {
      for (let li = 0; li < hand.links.length; li++) {
        const link = hand.links[li];
        for (let si = 0; si < link.spheres.length; si++) {
          const p = link.world[si];
          if (p.distanceTo(this.capSdf.center) > 0.06) continue;
          const d = this.capSdf.distance(p) - link.spheres[si].r;
          if (d < bestAny) {
            bestAny = d;
            anyPoint.copy(p);
          }
          if (link.tip && d < bestTip) {
            bestTip = d;
            tipPoint.copy(p);
          }
        }
      }
    }
    let raw = 0;
    let tip = false;
    const point = bestTip < 0.0016 ? tipPoint : anyPoint;
    let onTop = false;
    if (bestAny < 0.0016) {
      tip = bestTip < 0.0016;
      const n = this.capSdf.normal(point, _c);
      const e = _a.copy(hp.targetPoint).sub(hp.graspPoint(new THREE.Vector3()));
      const depth = Math.max(0, -e.dot(n));
      const cfg = PRESS[hand.spec.id];
      raw = cfg.k * depth;
      onTop = this.capSdf.local(point).y > PIERCE_Y;
      const f = tip && onTop ? Math.min(raw, cfg.cap) : 0;
      this.pressF = damp(this.pressF, f, 30, h);
      // a push on the flank (outside the friction cone) rolls the fruit instead
      if (n.y < 0.999 && raw > 0.05) {
        const side = _a.set(-n.x, 0, -n.z);
        const k = Math.min(raw, hand.spec.id === 'soft' ? 1 : 2) * side.length();
        if (k > 0.02) this.orange.body.applyImpulseAtPoint(side.normalize().multiplyScalar(k * h), point, true);
      }
    } else this.pressF = damp(this.pressF, 0, 30, h);
    if (this.pierced) {
      this.pressF = 0;
      return;
    }
    this.pressRaw = damp(this.pressRaw, raw, 30, h);
    if (this.pressF > this.peakPress) this.peakPress = this.pressF;
    if (this.pressF >= PIERCE_N) {
      this.pressHold += h;
      if (this.pressHold > 0.08) this.pierce(point.clone());
    } else this.pressHold = Math.max(0, this.pressHold - h * 2);
    // why it is not working
    const id = hand.spec.id;
    if (raw > 2.2 && (!tip || !onTop)) {
      this.bluntHold += h;
      if (this.bluntHold > 0.4) this.say(!onTop ? '从正上方按——口子要开在顶上' : hand.spec.form === 'claw' ? '用夹爪的尖端按，别用机身' : '用指尖按，不是手掌或指节');
    } else this.bluntHold = Math.max(0, this.bluntHold - h);
    if (id === 'soft' && raw > 1.6 && tip) {
      this.softHold += h;
      if (this.softHold > 0.35) {
        this.say('硅胶指尖刺不破果皮 — 机械手没有指甲', 5);
        this.once('soft-nail', '它的手指只会弯，不会刺', 'bad');
      }
    } else this.softHold = Math.max(0, this.softHold - h * 0.5);
  }

  private pierce(at: THREE.Vector3) {
    if (this.pierced) return;
    this.pierced = true;
    this.popT = this.time;
    this.pressHold = 0;
    const { stage } = this.env;
    audio.impact('peel', 1.6);
    audio.rip();
    stage.addShake(0.12);
    this.env.toast('刺破了。', 'good');
    // the stem button pops off
    this.popCap();
    // a fine spray of peel oil
    const up = _a.set(0, 1, 0).transformDirection(this.orangeM);
    for (let i = 0; i < 14; i++) {
      const dir = up.clone().add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.3, Math.random() - 0.5).multiplyScalar(1.6)).normalize();
      this.drops.push({ p: at.clone().addScaledVector(up, 0.002), v: dir.multiplyScalar(0.25 + Math.random() * 0.45), size: 0.0004 + Math.random() * 0.0005, life: 0.5 + Math.random() * 0.3, stain: false });
    }
    // flaps spring open a little (velocity kick; settle spring does the rest)
    for (const st of this.petals) {
      st.petal.front = FRONT_POP;
      st.gVel = 5 + st.jit.delay * 8;
    }
    this.say(this.handTip(), 5);
  }

  private handTip() {
    switch (this.env.getHand().spec.id) {
      case 'pincer':
        return '捏住翘起的果皮尖——别让夹爪夹到橘子本身';
      case 'soft':
        return '硅胶手指很粗，试着把一片果皮尖夹在两指之间';
      case 'prima1':
        return '把拇指和食指放在果皮尖两侧，再轻轻收紧';
      default:
        return '用拇指和食指捏住一片翘起的果皮尖';
    }
  }

  private popCap() {
    const { pw, group } = this.env;
    if (this.capPiece || !this.topCap.parent) return;
    this.vis.remove(this.topCap);
    const holder = new THREE.Group();
    const inner = new THREE.Group();
    holder.add(inner);
    inner.add(this.topCap);
    // centroid of the cap (local)
    const c = new THREE.Vector3(0, RY - 0.0008, 0);
    inner.matrixAutoUpdate = false;
    inner.matrix.makeTranslation(-c.x, -c.y, -c.z);
    const wc = c.clone().applyMatrix4(this.orangeM);
    const q = new THREE.Quaternion().setFromRotationMatrix(this.orangeM);
    const hull: number[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      for (const [r, y] of [[0.0055, -0.0012], [0.004, 0.0012], [0.001, 0.0035]]) hull.push(Math.cos(a) * r, y, Math.sin(a) * r);
    }
    const piece = new Prop(pw, { name: 'stem', mesh: holder, collider: RAP.ColliderDesc.convexHull(new Float32Array(hull))!, shape: null, position: wc, quaternion: q, mass: 0.0009, graspable: false, material: 'peel', friction: 0.8, restitution: 0.2, angularDamping: 0.6 });
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const side = new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
    piece.body.setLinvel({ x: up.x * 0.45 + side.x * 0.12, y: up.y * 0.45, z: up.z * 0.45 + side.z * 0.12 }, true);
    piece.body.setAngvel({ x: (Math.random() - 0.5) * 25, y: (Math.random() - 0.5) * 10, z: (Math.random() - 0.5) * 25 }, true);
    group.add(holder);
    this.capPiece = piece;
  }

  /** a held petal follows the pinch; tension tears the peel, pulls the fruit, or slips the grip */
  private pullStep(st: PetalState, h: number) {
    const { hp } = this.env;
    const p = st.petal;
    const M = this.petalMatrix(p.index, _m);
    const G = this.pinchPoint(st, new THREE.Vector3());
    const local = _b.copy(G).applyMatrix4(_m.clone().invert());
    const rest = this.restTarget(st);
    const kRest = clamp(rest.kappa, KAPPA_OPEN, 1);
    const r = p.follow(p.front, local, kRest, T_STRAIGHT, K_STRETCH);
    p.kappa = r.kappa;
    p.gamma = r.gamma;
    p.shear = r.shear;
    st.gVel = 0;
    // the peel cannot carry more than it takes to rip it: beyond that it tears through quickly
    const T = Math.min(r.tension, RIP_N + 0.15);
    st.tension = T;
    // tearing: the separation line runs down toward the hinge while the pull exceeds adhesion
    st.tearing = 0;
    if (p.front > 0) {
      const adh = PEEL_STRENGTH * p.widthAt(p.front);
      if (T > adh) {
        const fast = r.tension > RIP_N ? 2.5 : 1;
        const ds = Math.min(TEAR_VMAX * fast * h, TEAR_GAIN * (T - adh) * h);
        p.front = Math.max(0, p.front - ds);
        st.tearing = ds / (TEAR_VMAX * h);
      }
      if (p.front <= 0.002) {
        p.front = 0;
        this.openPetal(st);
      }
    } else if (T > RIP_N) {
      st.ripT += h;
      if (st.ripT > 0.06) return this.rip(st);
    } else st.ripT = Math.max(0, st.ripT - h);
    // the pull acts on the fruit at the separation line
    const F = p.frontPoint(p.front, _c).applyMatrix4(M);
    const dir = _a.copy(G).sub(F);
    const dl = dir.length();
    if (dl > 1e-5 && T > 0.01 && !this.orange.held) {
      dir.multiplyScalar(1 / dl);
      this.orange.body.applyImpulseAtPoint(dir.multiplyScalar(T * h), F, true);
    }
    // grip check: friction capacity of the pinch vs the pull
    const cap = this.pinchCapacity(st);
    st.capacity = cap;
    if (T > cap + 0.03 && st.pinch && st.pinch.age > 0.12) this.releasePetal(st, 'slip');
    void hp;
  }

  private settleStep(st: PetalState, h: number) {
    const p = st.petal;
    const tgt = this.restTarget(st);
    const w = 16, z = 0.32;
    const delay = this.pierced && this.time - this.popT < st.jit.delay ? 0 : 1;
    st.gVel += (w * w * (tgt.gamma - p.gamma) - 2 * z * w * st.gVel) * h * delay;
    p.gamma += st.gVel * h;
    p.kappa = damp(p.kappa, tgt.kappa, 8, h);
    p.shear = damp(p.shear, 0, 8, h);
    st.tension = 0;
    st.tearing = 0;
    st.ripT = 0;
    // flaps lie on the plate rather than through it
    if (p.gamma > 0.9) this.clearPlate(st);
  }

  private clearPlate(st: PetalState) {
    const p = st.petal;
    const M = this.petalMatrix(p.index, new THREE.Matrix4());
    const lowest = (gamma: number) => {
      p.shape(p.front, gamma, p.kappa, p.shear);
      let worst = Infinity;
      for (let i = 4; i < p.dx.length; i += 2) {
        _a.set(p.dx[i], p.dy[i], p.dz[i]).applyMatrix4(M);
        const clear = _a.y - plateTopY(_a.x, _a.z) - 0.0012;
        if (clear < worst) worst = clear;
      }
      return worst;
    };
    if (lowest(p.gamma) >= 0) return;
    let lo = 0, hi = p.gamma;
    for (let it = 0; it < 9; it++) {
      const mid = (lo + hi) / 2;
      if (lowest(mid) >= 0) lo = mid;
      else hi = mid;
    }
    p.gamma = lo;
    if (st.gVel > 0) st.gVel = 0;
  }

  /* ── pinching a flap: two pads (thumb + finger, both jaws, two silicone fingers) closing around its tip ── */

  /** chain pairs that can pinch, and the distal links that act as pads */
  private padPairs(): [number, number][] {
    const hand = this.env.getHand();
    const n = hand.chains.length;
    const pairs: [number, number][] = [];
    if (hand.spec.form === 'anthro') {
      const thumb = hand.chains.findIndex((c) => c.finger === 0);
      for (let i = 0; i < n; i++) if (i !== thumb && (hand.chains[i].finger === 1 || hand.chains[i].finger === 2)) pairs.push([thumb, i]);
    } else for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairs.push([i, j]);
    return pairs;
  }

  /** closest pad sphere of a chain to a point: centre, radius, surface distance */
  private pad(ci: number, p: THREE.Vector3, out: { c: THREE.Vector3; r: number; d: number }) {
    const hand = this.env.getHand();
    const chain = hand.chains[ci];
    const soft = hand.spec.id === 'soft';
    out.d = Infinity;
    for (const li of chain.links) {
      const link = hand.links[li];
      if (!link.tip && !(soft && link.depth >= chain.joints.length - 2)) continue;
      for (let si = 0; si < link.spheres.length; si++) {
        const d = link.world[si].distanceTo(p) - link.spheres[si].r;
        if (d < out.d) {
          out.d = d;
          out.r = link.spheres[si].r;
          out.c.copy(link.world[si]);
        }
      }
    }
    return out;
  }

  private padA = { c: new THREE.Vector3(), r: 0, d: 0 };
  private padB = { c: new THREE.Vector3(), r: 0, d: 0 };

  /** gap between two pads' surfaces, and whether p sits between them */
  private between(a: number, b: number, p: THREE.Vector3) {
    const A = this.pad(a, p, this.padA), B = this.pad(b, p, this.padB);
    const gap = A.c.distanceTo(B.c) - A.r - B.r;
    const seg = _a.copy(B.c).sub(A.c);
    const L2 = seg.lengthSq() || 1e-9;
    const t = _b.copy(p).sub(A.c).dot(seg) / L2;
    const perp = _b.copy(A.c).addScaledVector(seg, clamp(t, 0, 1)).distanceTo(p);
    const inside = t > 0.08 && t < 0.92 && perp < Math.max(A.r, B.r) + 0.003 && A.d < 0.009 && B.d < 0.009;
    // midpoint between the pad surfaces
    const mid = _b.copy(A.c).addScaledVector(seg, (A.r + Math.max(0, gap) / 2) / Math.sqrt(L2));
    return { gap, inside, perp, mid: mid.clone(), reach: mid.distanceTo(p) };
  }

  private pinchStep(h: number) {
    const o = this.orange;
    const hand = this.env.getHand();
    // keep / lose existing pinches
    for (const st of this.petals) {
      const pn = st.pinch;
      if (!pn) continue;
      pn.age += h;
      pn.local.lerp(pn.target, 1 - Math.exp(-h * 14));
      const G = this.pinchPoint(st, _c);
      const { gap } = this.between(pn.a, pn.b, G);
      const squeeze = Math.min(hand.chains[pn.a].force, hand.chains[pn.b].force);
      pn.peak = Math.max(pn.peak, squeeze);
      pn.loose = squeeze < 0.02 ? pn.loose + h : 0;
      // opening the hand (pads apart, or no squeeze for a while) lets go
      if (o.held || gap > 0.014 || (pn.age > 0.25 && pn.loose > 0.35)) this.releasePetal(st, 'open');
    }
    if (!this.pierced || o.held || this.petals.some((s) => s.held) || this.time - this.popT < 0.7) return;
    // new pinch: pads closing (gap shrinking, small, not through each other) with a flap tip between them
    let best: { st: PetalState; a: number; b: number; score: number; mid: THREE.Vector3 } | null = null;
    const gaps = new Map<string, number>();
    // a robot hand is large next to a 1 cm flap: how far from the meeting pads a flap still gets caught
    const clawReach = hand.spec.id === 'soft' ? 0.016 : 0.012;
    for (const st of this.petals) {
      if (st.ripped || st.held || st.petal.front >= 0.99) continue;
      for (const [a, b] of this.padPairs()) {
        const r = this.between(a, b, st.gw);
        const key = `${st.petal.index}:${a}:${b}`;
        gaps.set(key, r.gap);
        const prev = this.lastGaps.get(key);
        const closing = prev !== undefined && prev - r.gap > 0.004 * h;
        if (!closing || r.gap > 0.01 || r.gap < -0.004) continue;
        const reach = hand.spec.form === 'anthro' ? 0.01 + this.padA.r + this.padB.r : clawReach;
        if (!r.inside && r.reach > reach) continue;
        const score = (r.inside ? r.perp : r.reach) + Math.max(0, r.gap) * 0.5;
        if (!best || score < best.score) best = { st, a, b, score, mid: r.mid };
      }
    }
    this.lastGaps = gaps;
    if (best) this.grabPetal(best.st, best.a, best.b, best.mid);
  }

  private lastGaps = new Map<string, number>();

  private grabPetal(st: PetalState, a: number, b: number, mid: THREE.Vector3) {
    const { hp } = this.env;
    const root = this.env.getHand().root;
    root.updateMatrixWorld(true);
    const inv = _m.copy(root.matrixWorld).invert();
    const local = st.gw.clone().applyMatrix4(inv);
    const target = mid.clone().applyMatrix4(inv);
    st.pinch = { a, b, local, target, loose: 0, age: 0, peak: 0 };
    st.held = true;
    st.slipping = false;
    st.proxy.sdf = st.sdf;
    this.placeProxy(st, st.gw);
    audio.contact('peel', 0.7);
    void hp;
    if (!this.told.has('first-pinch')) {
      this.told.add('first-pinch');
      this.say('捏住了。往外、往下拉——慢一点', 3);
    }
  }

  /** current world position of a pinched flap point */
  private pinchPoint(st: PetalState, out: THREE.Vector3) {
    if (!st.pinch) return out.copy(st.gw);
    const root = this.env.getHand().root;
    return out.copy(st.pinch.local).applyMatrix4(root.matrixWorld);
  }

  /** friction the pinch can carry: μ × (pad forces) on wet peel */
  private pinchCapacity(st: PetalState) {
    const pn = st.pinch;
    if (!pn) return 0;
    const hand = this.env.getHand();
    // pads squeezing the flap: measured chain force, or (when the pads close beside it) the
    // closure-limited share of each chain's rating
    const A = hand.chains[pn.a], B = hand.chains[pn.b];
    const { gap } = this.between(pn.a, pn.b, this.pinchPoint(st, _c));
    const est = Math.min(A.maxForce, B.maxForce) * clamp(1 - gap / 0.01, 0.3, 1);
    const sq = Math.max(Math.min(A.force, B.force), pn.peak * 0.85, est);
    return hand.spec.friction * 0.8 * 2 * sq;
  }

  private placeProxy(st: PetalState, p: THREE.Vector3) {
    const pr = st.proxy;
    if (pr.body.isDynamic()) pr.setKinematic(true);
    _q.setFromRotationMatrix(this.petalMatrix(st.petal.index, _m));
    pr.body.setTranslation(p, false);
    pr.body.setRotation(_q, false);
    st.sdf.setTransform(p, _q);
  }

  private releasePetal(st: PetalState, reason: 'open' | 'slip') {
    if (!st.held) return;
    st.held = false;
    st.pinch = null;
    st.proxy.sdf = null;
    st.tension = 0;
    if (reason === 'slip') {
      this.slips++;
      audio.squirt();
      this.say(this.env.getHand().spec.id === 'pincer' ? '滑脱了——金属夹爪在湿果皮上很滑' : '滑脱了——捏紧一点，或拉得慢一点');
      if (this.slips === 1) this.env.toast('啪。', 'bad');
      // flap snaps back toward its rest pose
      st.gVel = -8;
    } else {
      if (!st.open) audio.contact('peel', 0.5);
      st.gVel = -3;
    }
  }

  private openPetal(st: PetalState) {
    if (st.open) return;
    st.open = true;
    audio.rip();
    const n = this.openCount();
    if (n < PETALS) this.env.toast(`${n} / ${PETALS}`, 'neutral');
    this.checkWin();
  }

  private rip(st: PetalState) {
    const { hp, pw, group } = this.env;
    const p = st.petal;
    const wasHeld = st.held;
    st.held = false;
    st.pinch = null;
    st.ripped = true;
    st.open = true;
    st.proxy.sdf = null;
    this.ripCount++;
    audio.rip();
    p.apply();
    // the flap becomes a loose piece of peel
    const M = this.petalMatrix(p.index, new THREE.Matrix4());
    const pts = p.hullPoints(M, 2);
    const c = new THREE.Vector3();
    pts.forEach((x) => c.add(x));
    c.divideScalar(pts.length);
    p.shape(p.front, p.gamma, p.kappa, p.shear);
    const grab = p.grabPoint(p.front, new THREE.Vector3()).applyMatrix4(M).sub(c);
    const holder = new THREE.Group();
    p.group.removeFromParent();
    p.group.matrixAutoUpdate = false;
    p.group.matrix.copy(M).premultiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
    holder.add(p.group);
    group.add(holder);
    const hull = new Float32Array(pts.flatMap((x) => [x.x - c.x, x.y - c.y, x.z - c.z]));
    const cd = RAP.ColliderDesc.convexHull(hull) ?? RAP.ColliderDesc.ball(0.006);
    const piece = new Prop(pw, {
      name: `peel${p.index}`,
      mesh: holder,
      collider: cd,
      shape: { kind: 'union', parts: [unionPart({ kind: 'sphere', r: 0.0028 }, grab)] },
      position: c,
      mass: 0.004,
      grip: 0.8,
      material: 'peel',
      friction: 0.9,
      restitution: 0.05,
      angularDamping: 1.5,
      linearDamping: 0.6,
    });
    this.pieces.push(piece);
    if (wasHeld) hp.attach(piece);
    this.env.toast('整片撕下来了。', 'neutral');
    this.checkWin();
  }

  private openCount() {
    return this.petals.reduce((s, st) => s + (st.open ? 1 : 0), 0);
  }

  private checkWin() {
    if (this.done || this.openCount() < PETALS) return;
    this.done = true;
    this.winAt = this.time;
    audio.success();
    this.env.toast('一朵花。', 'good');
    const shot = this.shot();
    this.env.stage.setShot({ target: shot.target.clone().add(new THREE.Vector3(0, -0.008, 0)), distance: shot.distance * 0.84, pitch: shot.pitch + 0.08 });
  }

  /** whole-fruit squeeze over the limit: juice everywhere */
  private burst() {
    const { hp, stage } = this.env;
    const o = this.orange;
    this.juiceCool = 0.9;
    this.juiceCount++;
    audio.juice();
    stage.addShake(0.45);
    const hand = this.env.getHand().spec;
    this.env.toast(this.juiceCount === 1 ? '噗。' : ['又挤出来了。', '这是在榨汁。', `第 ${this.juiceCount} 次。`][this.juiceCount % 3], 'bad');
    this.say(hand.sensing === 'none' ? '夹爪没有力觉——它不知道橘子有多软' : '握得太紧了：橘子只需要很小的力就能拿住', 4.5);
    // squeeze axis from the most opposed pair of hand contacts
    const cs = hp.contacts.filter((c) => c.prop === o);
    let axis = new THREE.Vector3(1, 0, 0);
    let bestDot = 2;
    for (let i = 0; i < cs.length; i++)
      for (let j = i + 1; j < cs.length; j++) {
        const d = cs[i].normal.dot(cs[j].normal);
        if (d < bestDot) {
          bestDot = d;
          axis = cs[i].normal.clone().sub(cs[j].normal).normalize();
        }
      }
    const t = o.body.translation();
    const center = new THREE.Vector3(t.x, t.y, t.z);
    // permanent dent along the squeeze axis (fruit-local)
    const r = o.body.rotation();
    const inv = new THREE.Quaternion(r.x, r.y, r.z, r.w).invert();
    this.squash.axis.copy(axis).applyQuaternion(inv).normalize();
    this.squash.dent = Math.min(0.16, this.squash.dent + 0.06);
    this.applySquash();
    // spray: out of the sides perpendicular to the squeeze
    const side = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(0, 1, 0));
    if (side.lengthSq() < 1e-4) side.set(0, 0, 1);
    side.normalize();
    const rr = rng(this.juiceCount * 17 + 3);
    for (let i = 0; i < 34; i++) {
      const s = rr() < 0.5 ? 1 : -1;
      const dir = side.clone().multiplyScalar(s).add(new THREE.Vector3((rr() - 0.5) * 0.9, 0.35 + rr() * 0.9, (rr() - 0.5) * 0.9)).normalize();
      const p = center.clone().addScaledVector(dir, RX * 0.9);
      this.drops.push({ p, v: dir.multiplyScalar(0.22 + rr() * 0.6), size: 0.0008 + rr() * 0.0016, life: 2.5, stain: true });
    }
    // puddle at the base
    this.addStain(new THREE.Vector3(t.x + (rr() - 0.5) * 0.01, 0, t.z + (rr() - 0.5) * 0.01), 0.026 + this.juiceCount * 0.004, true);
  }

  private applySquash() {
    const a = this.squash.axis;
    const d = this.squash.dent;
    const b = Math.abs(a.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(a, b).normalize();
    const w = new THREE.Vector3().crossVectors(a, u).normalize();
    const R = new THREE.Matrix4().makeBasis(a, u, w);
    const S = new THREE.Matrix4().makeScale(1 - d, 1 + d * 0.45, 1 + d * 0.45);
    this.vis.matrix.copy(R).multiply(S).multiply(R.clone().invert());
    this.vis.matrixWorldNeedsUpdate = true;
  }

  private addStain(at: THREE.Vector3, r: number, puddle = false) {
    if (this.stains.length > 90) return;
    const seed = Math.floor(Math.random() * 1000);
    const mesh = new THREE.Mesh(blobGeometry(1, seed, puddle ? 0.26 : 0.18, puddle ? 56 : 28), this.stainMat);
    mesh.position.set(at.x, plateTopY(at.x, at.z) + 0.00035 + this.stains.length * 0.000004, at.z);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    mesh.scale.setScalar(puddle ? r * 0.08 : r);
    mesh.renderOrder = 2;
    mesh.receiveShadow = true;
    this.env.group.add(mesh);
    const s = { mesh, born: this.time, r };
    this.stains.push(s);
    if (puddle) this.puddle = s;
  }

  override postStep(_h: number) {
    const o = this.orange;
    this.updateOrangeMatrix();
    // left the plate / table
    const t = o.body.translation();
    const away = Math.hypot(t.x, t.z);
    if (t.y < -0.1 || Math.abs(t.x) > 0.45 || Math.abs(t.z) > 0.4) this.respawn('掉下去了。');
    else if (!o.held && away > 0.16) {
      this.outFor += 1 / 120;
      if (this.outFor > 1.5) this.respawn('橘子滚远了。');
    } else this.outFor = 0;
    // flap tips: where they are now; a pinched flap's obstacle rides with the pads
    const M = new THREE.Matrix4();
    for (const st of this.petals) {
      if (st.ripped) continue;
      const p = st.petal;
      p.shape(p.front, p.gamma, p.kappa, p.shear);
      p.grabPoint(p.front, st.gw).applyMatrix4(this.petalMatrix(p.index, M));
      if (st.held) this.placeProxy(st, this.pinchPoint(st, _a));
      else st.proxy.sdf = null;
    }
  }

  private respawn(msg: string) {
    const { hp } = this.env;
    for (const st of this.petals) this.releasePetal(st, 'open');
    if (this.orange.held) hp.release(this.orange, 'open');
    this.resetOrangePose();
    this.respawns++;
    this.outFor = 0;
    this.env.toast(msg, 'neutral');
  }

  private resetOrangePose() {
    this.orange.setPose(SPAWN.clone().add(new THREE.Vector3(0, 0.004, 0)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.4, 0)));
    this.updateOrangeMatrix();
  }

  /* ───────────────────────────── per frame ───────────────────────────── */

  override update(dt: number) {
    super.update(dt);
    this.time += dt;
    for (const st of this.petals) st.petal.apply();
    // peel audio: tearing loudness follows the separation speed
    let tear = 0;
    for (const st of this.petals) tear = Math.max(tear, st.tearing);
    if (this.popT >= 0 && this.time - this.popT < 0.22) tear = Math.max(tear, 0.7);
    this.peelLevel = damp(this.peelLevel, tear, tear > this.peelLevel ? 30 : 10, dt);
    audio.peel(this.peelLevel > 0.03 ? clamp(this.peelLevel, 0, 1) : 0);
    this.updateDrops(dt);
    this.updateStains();
    this.watch(dt);
    if (this.winAt >= 0 && !this.finished && this.time - this.winAt > 1.7) {
      this.finished = true;
      this.finish();
    }
  }

  /** contextual nudges */
  private watch(dt: number) {
    const o = this.orange;
    const held = this.petals.find((s) => s.held);
    const t = o.body.translation();
    const moved = Math.hypot(t.x - SPAWN.x, t.z - SPAWN.z);
    const tilt = Math.acos(clamp(this.upright(), -1, 1));
    if (held && (moved > 0.012 || tilt > 0.4)) {
      if (!this.dragging) {
        this.dragging = true;
        this.drags++;
        this.env.toast(tilt > 0.4 ? '橘子被拽倒了。' : '橘子被拖走了。', 'bad');
      }
      this.say('拉得太快，整只橘子跟着走——慢一点，往外往下拉');
    } else if (!held) this.dragging = false;
    if (o.held && this.pierced && !this.done) this.say('你抓住的是整只橘子——只捏住果皮尖', 1);
    const v = o.body.linvel();
    if (!o.held && !held && (this.upright() < 0.5 || moved > 0.03) && Math.hypot(v.x, v.y, v.z) < 0.05) {
      this.flippedFor += dt;
      if (this.flippedFor > 1.2) this.say(moved > 0.03 ? '橘子离开了托座' : '橘子被拽倒了', 1);
      // a fallen fruit is set back on its plate (the task is the peeling, not the righting)
      if (this.flippedFor > 2.5) {
        this.flippedFor = 0;
        this.reseats++;
        this.resetOrangePose();
        this.env.toast('把它扶正了。', 'neutral');
      }
    } else this.flippedFor = 0;
  }

  private updateDrops(dt: number) {
    const m = new THREE.Matrix4();
    let n = 0;
    const alive: Drop[] = [];
    for (const d of this.drops) {
      d.life -= dt;
      d.v.y -= 9.81 * dt;
      d.v.multiplyScalar(1 - 0.6 * dt);
      d.p.addScaledVector(d.v, dt);
      const floor = plateTopY(d.p.x, d.p.z);
      if (d.p.y <= floor + d.size * 0.3) {
        if (d.stain && Math.random() < 0.75) this.addStain(new THREE.Vector3(d.p.x, 0, d.p.z), d.size * (1.6 + Math.random() * 1.8));
        continue;
      }
      if (d.life <= 0) continue;
      alive.push(d);
      if (n < this.dropMesh.instanceMatrix.count) {
        const sp = d.v.length();
        const stretch = 1 + Math.min(1.2, sp * 0.5);
        _q.setFromUnitVectors(_b.set(0, 1, 0), _c.copy(d.v).normalize());
        m.compose(d.p, _q, _a.set(d.size, d.size * stretch, d.size));
        this.dropMesh.setMatrixAt(n++, m);
      }
    }
    this.drops = alive;
    this.dropMesh.count = n;
    this.dropMesh.instanceMatrix.needsUpdate = true;
  }

  private updateStains() {
    for (const s of this.stains) {
      const age = this.time - s.born;
      if (s === this.puddle || s.r > 0.02) {
        const k = 1 - Math.pow(1 - clamp(age / 0.9, 0, 1), 3);
        s.mesh.scale.setScalar(s.r * (0.08 + 0.92 * k));
      } else {
        const k = clamp(age / 0.12, 0, 1);
        s.mesh.scale.setScalar(s.r * (0.4 + 0.6 * k));
      }
    }
  }

  /* ───────────────────────────── result ───────────────────────────── */

  private finish() {
    const t = this.elapsed;
    const hand = this.env.getHand().spec;
    const j = this.juiceCount;
    const grade =
      j === 0 && this.ripCount === 0 && this.slips <= 2 && t < 60
        ? ['一朵花', 'THE FLOWER']
        : j === 0 && this.ripCount <= 2
          ? ['耐心的手', 'PATIENT HANDS']
          : j === 0
            ? ['撕扯者', 'THE TEARER']
            : j < 3
              ? ['汁水四溅', 'JUICY']
              : ['榨汁机', 'THE JUICER'];
    this.env.finish({
      success: true,
      grade: grade[0],
      gradeEn: grade[1],
      headline: formatTime(t),
      headlineLabel: '用时',
      stats: [
        ['果汁', j ? `${j} 次` : '一滴没洒'],
        ['滑脱', `${this.slips} 次`],
        ['撕下的果皮', `${this.ripCount} 片`],
        ['机械手', `${hand.code} · ${hand.dof} DOF`],
      ],
      insight: '人剥橘子，先用指甲刺破果皮，再靠指尖的触觉感受果皮从果肉上分开的方向。机械手没有指甲，也很少有能感觉到这种撕裂的皮肤。',
      shareLine: j === 0 ? `我用 ${hand.code} 把一只橘子剥成了一朵花。` : `我用 ${hand.code} 剥开了一只橘子，挤出了 ${j} 次果汁。`,
      score: Math.max(1, Math.round(1000 - t * 5 - j * 90 - this.slips * 15 - this.ripCount * 20 - this.drags * 10 - this.reseats * 20)),
      record: j ? `${formatTime(t).slice(0, 5)} / 汁${j}` : formatTime(t).slice(0, 5),
    });
  }

  hud(): HudModel {
    const hand = this.env.getHand();
    const o = this.orange;
    const held = this.petals.find((s) => s.held);
    const open = this.openCount();
    let objective: string;
    if (this.done) objective = '剥开了。';
    else if (!this.pierced) objective = '用指尖在橘子顶上按出一个口子';
    else if (held) objective = held.open ? '这一瓣已经剥开——松手，或者把它整片撕下' : '慢慢往外、往下拉';
    else if (open === 0) objective = '捏住一片翘起的果皮尖，往外拉开';
    else objective = `再剥开 ${PETALS - open} 瓣`;
    let gauge: GaugeModel | null;
    if (held) {
      gauge = {
        value: held.tension,
        max: 2,
        unit: 'N',
        zones: [
          { from: 0.25, to: 0.75, kind: 'hold' },
          { from: 0.75, to: 2, kind: 'warn' },
        ],
        sensing: hand.spec.sensing,
        label: '拉力',
      };
    } else if (!this.pierced && o.squeeze < 1) {
      gauge = {
        value: this.pressF,
        max: 10,
        unit: 'N',
        zones: [{ from: PIERCE_N, to: 10, kind: 'hold' }],
        sensing: hand.spec.sensing,
        label: '指尖压力',
      };
    } else {
      gauge = {
        value: o.squeeze,
        max: 50,
        unit: 'N',
        zones: [
          { from: 22, to: JUICE_N, kind: 'warn' },
          { from: JUICE_N, to: 50, kind: 'break' },
        ],
        sensing: hand.spec.sensing,
        label: '握力',
      };
    }
    const hint = this.time < this.hintUntil ? this.hintText : null;
    return {
      objective,
      metrics: [
        { label: '用时', value: formatTime(this.elapsed) },
        { label: '果汁', value: String(this.juiceCount), alert: this.juiceCount > 0 },
      ],
      progress: { value: open, max: PETALS, label: '果皮' },
      gauge,
      hint,
    };
  }

  override onHandChanged(_hand: RobotHand) {
    for (const st of this.petals) this.releasePetal(st, 'open');
    this.pressF = 0;
    this.pressRaw = 0;
    this.pressHold = 0;
    this.softHold = 0;
    this.bluntHold = 0;
    if (this.pierced && !this.done) this.say(this.handTip(), 4);
  }

  /** test/debug snapshot */
  debugState() {
    const o = this.orange;
    const t = o.body.translation();
    return {
      pierced: this.pierced,
      press: +this.pressF.toFixed(2),
      pressRaw: +this.pressRaw.toFixed(2),
      orange: [t.x, t.y, t.z].map((x) => +x.toFixed(4)),
      up: +this.upright().toFixed(3),
      held: o.held,
      squeeze: +o.squeeze.toFixed(1),
      juice: this.juiceCount,
      slips: this.slips,
      open: this.openCount(),
      ripped: this.ripCount,
      done: this.done,
      tips: this.petals.map((s) => s.gw.toArray().map((x) => +x.toFixed(4))),
      petals: this.petals.map((s) => ({ f: +s.petal.front.toFixed(3), g: +s.petal.gamma.toFixed(2), k: +s.petal.kappa.toFixed(2), held: s.held, T: +s.tension.toFixed(2), cap: +s.capacity.toFixed(2), open: s.open })),
    };
  }

  reset() {
    const { hp } = this.env;
    for (const p of this.env.pw.props) if (p.held) hp.release(p, 'open');
    // loose pieces
    this.capPiece?.remove();
    this.capPiece = null;
    this.topCap.removeFromParent();
    this.topCap.position.set(0, 0, 0);
    this.vis.add(this.topCap);
    for (const pc of this.pieces) pc.remove();
    this.pieces = [];
    for (const st of this.petals) {
      const p = st.petal;
      p.group.removeFromParent();
      p.group.matrixAutoUpdate = true;
      p.group.position.set(0, 0, 0);
      p.group.rotation.set(0, p.index * DPHI, 0);
      p.group.scale.set(1, 1, 1);
      this.vis.add(p.group);
      p.reset();
      Object.assign(st, { held: false, pinch: null, open: false, ripped: false, gVel: 0, tension: 0, capacity: 0, tearing: 0, ripT: 0, slipping: false });
      st.proxy.sdf = null;
    }
    // mess
    for (const s of this.stains) s.mesh.removeFromParent();
    this.stains = [];
    this.puddle = null;
    this.drops = [];
    this.dropMesh.count = 0;
    const ci = hp.statics.indexOf(this.capSdf);
    if (ci >= 0) hp.statics.splice(ci, 1);
    this.resetOrange();
    Object.assign(this, {
      pierced: false, pressF: 0, pressRaw: 0, pressHold: 0, bluntHold: 0, softHold: 0, peakPress: 0, popT: -1,
      juiceCount: 0, juiceCool: 0, maxSqueeze: 0, slips: 0, drags: 0, ripCount: 0, respawns: 0, reseats: 0, dragging: false, flippedFor: 0, outFor: 0,
      peelLevel: 0, hintText: null, hintUntil: 0, winAt: -1, finished: false,
    });
    this.told.clear();
    this.elapsed = 0;
    this.done = false;
    this.env.stage.setShot(this.shot());
    audio.peel(0);
  }

  override teardown() {
    audio.peel(0);
    super.teardown();
  }
}
