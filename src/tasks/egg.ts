import * as THREE from 'three';
import { Task, type HudModel, type TaskEnv, type TaskMeta } from './Task';
import { RAP, Prop } from '../physics/world';
import type { CameraShot } from '../render/stage';
import { defaultWorkspace, type Workspace } from '../input/controller';
import type { HandId } from '../hands/types';
import { blobGeometry, fixedMeshProp, latheGeometry, mats, samplesFromGeometry, targetMarker } from './kit';
import { audio } from '../audio/audio';
import { clamp, formatTime, rng } from '../core/math';
import { unionPart } from '../core/sdf';

const R = 0.0218; // egg equatorial radius
const TOP = 0.0312;
const BOTTOM = 0.0252;
const CRACK_N = 9; // stress where hairline cracks start (N)
const BREAK_N = 21; // squeeze that breaks the shell (N)
const BREAK_V = 1.05; // impact speed that breaks it (m/s)

const STAND = new THREE.Vector3(-0.125, 0, 0.0);
const HAND_HINT: Record<HandId, string> = {
  pincer: '它没有力觉，只知道开口宽度。鸡蛋宽约 44 mm',
  soft: '握紧之后等一等——气压建立需要时间',
  prima1: '用拇指和其余四指把鸡蛋包住',
  flex2: '用拇指和食指轻轻夹住鸡蛋，留意估算握力',
};
const CUP = new THREE.Vector3(0.125, 0, 0.0);

function eggProfile(n = 36): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI;
    const y = t < Math.PI / 2 ? -BOTTOM * Math.cos(t) : -TOP * Math.cos(t);
    pts.push([Math.max(1e-5, R * Math.sin(t)), y]);
  }
  return pts;
}

/** Crack texture painter in the lathe's UV space. */
class CrackMap {
  canvas = document.createElement('canvas');
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  private rand = rng(42);
  constructor() {
    this.canvas.width = 1024;
    this.canvas.height = 512;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.wrapS = THREE.RepeatWrapping;
    this.clear();
  }
  clear() {
    const g = this.ctx;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 1024, 512);
    // faint natural speckle
    const r = rng(7);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(150,120,90,${0.04 + r() * 0.06})`;
      g.beginPath();
      g.arc(r() * 1024, r() * 512, 0.6 + r() * 1.6, 0, Math.PI * 2);
      g.fill();
    }
    this.tex.needsUpdate = true;
  }
  /** draw a branching crack starting at uv, length in px */
  crack(u: number, v: number, length: number, width: number) {
    const g = this.ctx;
    const walk = (x: number, y: number, ang: number, len: number, w: number, depth: number) => {
      g.strokeStyle = `rgba(78,64,52,${0.75 - depth * 0.15})`;
      g.lineWidth = w;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x, y);
      let px = x, py = y;
      const steps = Math.max(3, Math.floor(len / 6));
      for (let i = 0; i < steps; i++) {
        ang += (this.rand() - 0.5) * 0.9;
        px += Math.cos(ang) * 6;
        py += Math.sin(ang) * 6 * 0.8;
        g.lineTo(px, py);
        if (depth < 2 && this.rand() < 0.12) walk(px, py, ang + (this.rand() > 0.5 ? 1 : -1) * (0.6 + this.rand()), len * 0.45, w * 0.7, depth + 1);
      }
      g.stroke();
      // wrap-around duplicate
      if (px < 0 || px > 1024) {
        g.save();
        g.translate(px < 0 ? 1024 : -1024, 0);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(px, py);
        g.stroke();
        g.restore();
      }
    };
    const x = u * 1024, y = (1 - v) * 512;
    const n = 2 + Math.floor(this.rand() * 3);
    for (let i = 0; i < n; i++) walk(x, y, this.rand() * Math.PI * 2, length, width, 0);
    this.tex.needsUpdate = true;
  }
}

function localToUV(p: THREE.Vector3) {
  const phi = Math.atan2(p.x, p.z);
  const u = (phi / (2 * Math.PI) + 1) % 1;
  const t = p.y < 0 ? Math.acos(clamp(-p.y / BOTTOM, -1, 1)) : Math.acos(clamp(-p.y / TOP, -1, 1));
  return { u, v: t / Math.PI };
}

interface Debris {
  prop?: Prop;
  mesh: THREE.Object3D;
  born: number;
  life: number;
  kind: 'shard' | 'yolk' | 'white';
}

export class EggTask extends Task {
  readonly meta: TaskMeta = {
    id: 'egg',
    index: '01',
    title: '鸡蛋',
    titleEn: 'THE EGG',
    verb: '拿起一枚鸡蛋',
    goal: '把鸡蛋从托架移进蛋杯',
    human: '婴儿约 9–12 个月学会用指尖捏起小东西',
    robot: '多大的力算“刚好”？机器人需要传感器和控制算法来回答',
  };
  private egg: Prop | null = null;
  private eggMesh!: THREE.Mesh;
  private eggMat!: THREE.MeshPhysicalMaterial;
  private crack = new CrackMap();
  private damage = 0;
  private broken = 0;
  private maxForce = 0;
  private debris: Debris[] = [];
  private respawnAt = -1;
  private inCupFor = 0;
  private time = 0;
  private lastCrackSound = 0;
  private stress = 0;
  private worldStress = 0;
  private spawnAnim = 1;
  private everLifted = false;
  private drops = 0;

  workspace(hand: HandId): Workspace {
    const ws = defaultWorkspace();
    ws.bounds.set(new THREE.Vector3(-0.24, 0.0, -0.09), new THREE.Vector3(0.24, 0.24, 0.11));
    ws.depth = 0.0;
    ws.neutral.setFromEuler(new THREE.Euler(hand === 'pincer' || hand === 'soft' ? 1.5 : 0.8, 0, 0));
    return ws;
  }

  shot(): CameraShot {
    return { target: new THREE.Vector3(0, 0.1, 0.0), distance: 0.7, yaw: 0.38, pitch: 0.32, fov: 30 };
  }

  setup(env: TaskEnv) {
    this.env = env;
    const { pw, group } = env;
    // stand: a small brushed ring
    const ringMat = mats.steel();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0155, 0.0032, 20, 64), ringMat);
    ring.rotation.x = Math.PI / 2;
    const standGroup = new THREE.Group();
    standGroup.add(ring);
    ring.position.y = 0.0032;
    ring.castShadow = ring.receiveShadow = true;
    const standColliders: InstanceType<typeof RAP.ColliderDesc>[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      // capsule segments laid tangent to the ring
      const tangent = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      const cd = RAP.ColliderDesc.capsule(0.0042, 0.0032)
        .setTranslation(Math.cos(a) * 0.0155, 0.0032, Math.sin(a) * 0.0155)
        .setRotation(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent));
      standColliders.push(cd);
    }
    new Prop(pw, { name: 'stand', mesh: standGroup, collider: standColliders, shape: { kind: 'torus', R: 0.0155, r: 0.0032 }, position: STAND.clone(), mass: 1, fixed: true, graspable: false, material: 'metal' });
    group.add(standGroup);

    // egg cup (target)
    const cupProfile: [number, number][] = [
      [0.0, 0.0],
      [0.021, 0.0],
      [0.0225, 0.0018],
      [0.021, 0.004],
      [0.011, 0.012],
      [0.0085, 0.024],
      [0.012, 0.031],
      [0.019, 0.037],
      [0.0235, 0.046],
      [0.0245, 0.055],
      [0.0238, 0.0565],
      [0.0205, 0.0555],
      [0.0198, 0.047],
      [0.0165, 0.04],
      [0.009, 0.0352],
      [0.0, 0.0342],
    ];
    const cupMesh = new THREE.Mesh(latheGeometry(cupProfile, 72), mats.ceramic());
    const cupShape = { kind: 'union' as const, parts: [unionPart({ kind: 'cylinder', h: 0.016, r: 0.016 }, new THREE.Vector3(0, 0.016, 0)), unionPart({ kind: 'bowl', R: 0.024, t: 0.0018, rimY: 0.0245 }, new THREE.Vector3(0, 0.032, 0))] };
    const cup = fixedMeshProp(pw, 'cup', cupMesh, CUP.clone(), cupShape, { material: 'ceramic' });
    group.add(cup.mesh);
    if (cup.sdf) env.hp.statics.push(cup.sdf);
    const mark = targetMarker(0.034);
    mark.position.copy(CUP);
    group.add(mark);

    // egg mesh (shared, re-used for respawns)
    this.eggMat = new THREE.MeshPhysicalMaterial({ color: '#F1E6D6', roughness: 0.58, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color('#fff6ea'), map: this.crack.tex });
    this.eggMesh = new THREE.Mesh(latheGeometry(eggProfile(), 64), this.eggMat);
    this.eggMesh.castShadow = this.eggMesh.receiveShadow = true;
    this.spawnEgg();
  }

  private spawnEgg() {
    const { pw, group } = this.env;
    this.crack.clear();
    this.damage = 0;
    this.stress = 0;
    this.inCupFor = 0;
    const holder = new THREE.Group();
    holder.add(this.eggMesh);
    const hull = new Float32Array(
      eggProfile(10).flatMap(([r, y]) => {
        const out: number[] = [];
        for (let k = 0; k < 14; k++) {
          const a = (k / 14) * Math.PI * 2;
          out.push(Math.sin(a) * r, y, Math.cos(a) * r);
        }
        return out;
      }),
    );
    const cd = RAP.ColliderDesc.convexHull(hull)!;
    const egg = new Prop(pw, {
      name: 'egg',
      mesh: holder,
      collider: cd,
      shape: { kind: 'egg', r: R, top: TOP, bottom: BOTTOM },
      position: STAND.clone().add(new THREE.Vector3(0, 0.0272 + 0.0008, 0)),
      mass: 0.06,
      grip: 0.9,
      material: 'shell',
      samples: samplesFromGeometry(this.eggMesh.geometry, 60),
      friction: 0.55,
      restitution: 0.06,
      angularDamping: 0.6,
      contactForceThreshold: 2,
    });
    egg.onImpact = (speed, other) => {
      if (speed > BREAK_V) this.breakEgg('drop');
      else if (speed > 0.55) {
        this.addCrack(this.lowestLocalPoint(), (speed - 0.55) * 1.6);
        audio.crack(0.4);
      }
      audio.impact(other?.material === 'metal' ? 'metal' : 'shell', speed);
      if (other === null && this.everLifted && !egg.held && speed > 0.3) this.drops++;
    };
    egg.onForce = (f, source, point) => {
      // world contact forces (e.g. pressed into the table by the palm) are spiky: they only
      // crack the shell gradually unless they are enormous
      // Rapier's contact forces are not physical loads here (kinematic links push with unbounded
      // force; mesh contacts spike). The egg is broken only by bounded hand squeeze, bounded hand
      // pressing (both arrive as 'hand') and by impact speed.
      if (source === 'world') return;
      const force = f;
      if (force > this.stress) this.stress = force;
      if (point && force > CRACK_N && this.egg) {
        const local = point.clone().applyMatrix4(this.egg.worldMatrix().invert());
        if (Math.random() < 0.25) this.addCrack(local, (force - CRACK_N) / (BREAK_N - CRACK_N) * 0.5);
      }
    };
    egg.onGrasp = (held) => {
      if (held) this.everLifted = true;
    };
    group.add(holder);
    this.egg = egg;
    this.spawnAnim = 0;
  }

  private lowestLocalPoint() {
    if (!this.egg) return new THREE.Vector3();
    const inv = this.egg.worldMatrix().invert();
    return new THREE.Vector3(0, -0.02, 0).applyMatrix4(inv).normalize().multiplyScalar(0.022);
  }

  private addCrack(local: THREE.Vector3, amount: number) {
    const { u, v } = localToUV(local);
    this.crack.crack(u, v, 30 + amount * 120, 1.2 + amount * 1.5);
    this.damage += amount * 0.25;
    if (this.time - this.lastCrackSound > 0.08) {
      audio.crack(clamp(amount, 0.2, 1));
      this.lastCrackSound = this.time;
    }
  }

  override fixedUpdate(h: number) {
    const egg = this.egg;
    if (!egg) return;
    // held egg pressed into the table/cup
    if (this.worldStress > CRACK_N) {
      this.damage += ((this.worldStress - CRACK_N) / (BREAK_N - CRACK_N)) * h * 0.9;
      if (Math.random() < 0.15) this.addCrack(this.lowestLocalPoint().multiplyScalar(-1), 0.25);
      this.worldStress = 0;
      if (this.damage >= 1) return this.breakEgg('squeeze');
    }
    if (this.stress > this.maxForce) this.maxForce = this.stress;
    if (this.stress > BREAK_N) this.breakEgg('squeeze');
    else if (this.stress > CRACK_N) {
      this.damage += ((this.stress - CRACK_N) / (BREAK_N - CRACK_N)) * h * 1.4;
      if (this.damage >= 1) this.breakEgg('squeeze');
    }
    this.stress *= 0.0; // re-accumulated every step by force callbacks
  }

  private breakEgg(reason: 'drop' | 'squeeze') {
    const egg = this.egg;
    if (!egg) return;
    const { pw, group, hp, stage } = this.env;
    if (egg.held) hp.release(egg, 'open');
    const m = egg.worldMatrix();
    const vel = egg.body.linvel();
    egg.remove();
    this.egg = null;
    this.broken++;
    audio.splat();
    stage.addShake(reason === 'squeeze' ? 0.7 : 0.45);
    this.env.slowmo?.(0.9, 0.3);
    this.env.toast(this.broken === 1 ? '啪。' : ['又一枚。', '它很脆弱。', `第 ${this.broken} 枚。`, '力度。力度。'][this.broken % 4], 'bad');
    // shell shards
    const r = rng(this.broken * 31 + 7);
    const bands = 4, sectors = 6;
    const shellMat = new THREE.MeshPhysicalMaterial({ color: '#F1E6D6', roughness: 0.6, side: THREE.DoubleSide, sheen: 0.3 });
    for (let b = 0; b < bands; b++) {
      for (let s = 0; s < sectors; s++) {
        const t0 = (b / bands) * Math.PI + (b ? (r() - 0.5) * 0.25 : 0);
        const t1 = ((b + 1) / bands) * Math.PI + (b < bands - 1 ? (r() - 0.5) * 0.25 : 0);
        const p0 = (s / sectors) * Math.PI * 2 + (r() - 0.5) * 0.3;
        const p1 = ((s + 1) / sectors) * Math.PI * 2 + (r() - 0.5) * 0.3;
        const geo = new THREE.BufferGeometry();
        const N = 4;
        const verts: number[] = [];
        const hull: number[] = [];
        const pt = (t: number, p: number, inset = 0) => {
          const y = t < Math.PI / 2 ? -BOTTOM * Math.cos(t) : -TOP * Math.cos(t);
          const rr = R * Math.sin(t) - inset;
          return new THREE.Vector3(Math.sin(p) * rr, y * (1 - inset * 8), Math.cos(p) * rr);
        };
        const grid: THREE.Vector3[][] = [];
        for (let i = 0; i <= N; i++) {
          grid.push([]);
          for (let j = 0; j <= N; j++) {
            const v = pt(t0 + ((t1 - t0) * i) / N, p0 + ((p1 - p0) * j) / N);
            grid[i].push(v);
          }
        }
        const center = new THREE.Vector3();
        grid.forEach((row) => row.forEach((v) => center.add(v)));
        center.divideScalar((N + 1) * (N + 1));
        for (let i = 0; i < N; i++)
          for (let j = 0; j < N; j++) {
            const a = grid[i][j], bq = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
            for (const v of [a, bq, c, a, c, d]) verts.push(v.x - center.x, v.y - center.y, v.z - center.z);
          }
        grid.forEach((row) =>
          row.forEach((v) => {
            hull.push(v.x - center.x, v.y - center.y, v.z - center.z);
            const inner = v.clone().multiplyScalar(0.93);
            hull.push(inner.x - center.x, inner.y - center.y, inner.z - center.z);
          }),
        );
        geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, shellMat);
        mesh.castShadow = true;
        const holder = new THREE.Group();
        holder.add(mesh);
        group.add(holder);
        const worldCenter = center.clone().applyMatrix4(m);
        const q = new THREE.Quaternion().setFromRotationMatrix(m);
        const cd = RAP.ColliderDesc.convexHull(new Float32Array(hull));
        if (!cd) continue;
        const prop = new Prop(pw, { name: 'shard', mesh: holder, collider: cd, shape: null, position: worldCenter, quaternion: q, mass: 0.0012, graspable: false, material: 'shell', friction: 0.7, restitution: 0.25, ccd: false, angularDamping: 0.5 });
        const out = worldCenter.clone().sub(new THREE.Vector3().setFromMatrixPosition(m)).normalize();
        const k = reason === 'squeeze' ? 0.55 : 0.35;
        prop.body.setLinvel({ x: vel.x * 0.4 + out.x * k * (0.4 + r()), y: Math.abs(vel.y) * 0.2 + out.y * k * 0.5 + 0.25 * r(), z: vel.z * 0.4 + out.z * k * (0.4 + r()) }, true);
        prop.body.setAngvel({ x: (r() - 0.5) * 30, y: (r() - 0.5) * 30, z: (r() - 0.5) * 30 }, true);
        this.debris.push({ prop, mesh: holder, born: this.time, life: 3.2 + r(), kind: 'shard' });
      }
    }
    // yolk
    const yolkMat = new THREE.MeshPhysicalMaterial({ color: '#FFA21F', roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, sheen: 0.4, sheenColor: new THREE.Color('#ffd27a') });
    const yolkMesh = new THREE.Mesh(new THREE.SphereGeometry(0.0112, 32, 20), yolkMat);
    yolkMesh.castShadow = true;
    const yHolder = new THREE.Group();
    yHolder.add(yolkMesh);
    group.add(yHolder);
    const yp = new THREE.Vector3().setFromMatrixPosition(m);
    const yolk = new Prop(pw, { name: 'yolk', mesh: yHolder, collider: RAP.ColliderDesc.ball(0.0105), shape: null, position: yp, mass: 0.018, graspable: false, material: 'orange', friction: 0.9, restitution: 0.0, linearDamping: 0.6 });
    yolk.body.setLinvel({ x: vel.x * 0.5, y: Math.min(0, vel.y), z: vel.z * 0.5 }, true);
    // the yolk slips through the fingers: it only collides with the table and props
    for (const c of yolk.colliders) c.setCollisionGroups((0x0010 << 16) | 0x0005);
    const yd: Debris = { prop: yolk, mesh: yHolder, born: this.time, life: 3.6, kind: 'yolk' };
    this.debris.push(yd);
    yolk.onImpact = (speed) => {
      if (yolk.userData.landed) return;
      yolk.userData.landed = true;
      audio.impact('orange', Math.max(0.3, speed));
      const t = yolk.body.translation();
      // albumen spreads around the landing point
      const white = new THREE.Mesh(blobGeometry(0.032, this.broken * 13 + 5, 0.28), new THREE.MeshPhysicalMaterial({ color: '#fbf8ee', transparent: true, opacity: 0.62, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02, depthWrite: false }));
      white.position.set(t.x, 0.0006, t.z);
      white.scale.setScalar(0.05);
      white.renderOrder = 1;
      group.add(white);
      this.debris.push({ mesh: white, born: this.time, life: 3.4, kind: 'white' });
    };
    this.respawnAt = this.time + 2.2;
  }

  override postStep(_h: number) {
    const egg = this.egg;
    if (!egg) return;
    // success: resting in the cup
    const p = egg.body.translation();
    const dx = p.x - CUP.x, dz = p.z - CUP.z;
    const horiz = Math.hypot(dx, dz);
    const speed = Math.hypot(egg.body.linvel().x, egg.body.linvel().y, egg.body.linvel().z);
    if (!egg.held && horiz < 0.014 && p.y < 0.075 && p.y > 0.03 && speed < 0.05) this.inCupFor += 1 / 120;
    else this.inCupFor = 0;
    if (this.inCupFor > 0.7 && !this.done) this.win();
    // fell off the table area / rolled away
    if (p.y < -0.2 || Math.abs(p.x) > 0.6 || Math.abs(p.z) > 0.5) {
      egg.remove();
      this.egg = null;
      this.respawnAt = this.time + 0.6;
    }
  }

  private win() {
    this.done = true;
    audio.success();
    const t = this.elapsed;
    const hand = this.env.getHand().spec;
    const grade =
      this.broken === 0 && t < 12 ? ['外科医生', 'SURGEON'] : this.broken === 0 ? ['温柔的机器', 'GENTLE MACHINE'] : this.broken < 3 ? ['学徒', 'APPRENTICE'] : this.broken < 8 ? ['煎蛋师傅', 'OMELETTE CHEF'] : ['鸡蛋粉碎机', 'EGG CRUSHER'];
    this.env.finish({
      success: true,
      grade: grade[0],
      gradeEn: grade[1],
      headline: formatTime(t),
      headlineLabel: '用时',
      stats: [
        ['牺牲的鸡蛋', `${this.broken} 枚`],
        ['峰值握力', `${this.maxForce.toFixed(1)} N`],
        ['机械手', `${hand.code} · ${hand.dof} DOF`],
      ],
      insight: '拿起一枚鸡蛋只需要约 1 牛的力，捏碎它大约 30 牛。你的指尖时刻都在这道窄缝里调节，而你从未察觉。',
      shareLine: this.broken === 0 ? `我用 ${hand.code} 稳稳拿起了一枚鸡蛋，没打碎。` : `我用 ${hand.code} 拿起一枚鸡蛋，代价是 ${this.broken} 枚鸡蛋。`,
      score: Math.max(1, 1000 - t * 10 - this.broken * 60),
      record: this.broken ? `${formatTime(t).slice(0, 5)} / 碎${this.broken}` : formatTime(t).slice(0, 5),
    });
  }

  override update(dt: number) {
    super.update(dt);
    this.time += dt;
    // spawn pop-in
    if (this.spawnAnim < 1) {
      this.spawnAnim = Math.min(1, this.spawnAnim + dt * 4);
      const e = 1 - Math.pow(1 - this.spawnAnim, 3);
      this.eggMesh.scale.setScalar(0.4 + 0.6 * e);
    }
    if (this.respawnAt > 0 && this.time > this.respawnAt) {
      this.respawnAt = -1;
      this.clearDebris();
      if (!this.done) this.spawnEgg();
    }
    // debris lifecycle
    for (const d of this.debris) {
      const age = this.time - d.born;
      if (d.kind === 'yolk' && d.prop?.userData.landed) {
        const k = Math.min(1, (age - 0.15) * 5);
        const mesh = d.mesh.children[0] as THREE.Mesh;
        mesh.scale.set(1 + 0.45 * k, 1 - 0.55 * k, 1 + 0.45 * k);
        if (d.prop) d.prop.body.setLinvel({ x: 0, y: d.prop.body.linvel().y, z: 0 }, true);
      }
      if (d.kind === 'white') {
        const k = Math.min(1, age * 2.2);
        d.mesh.scale.setScalar(0.05 + 0.95 * (1 - Math.pow(1 - k, 3)));
      }
      const fade = clamp((d.life - age) / 0.6, 0, 1);
      if (fade < 1) d.mesh.scale.multiplyScalar(0.92 + 0.08 * fade);
    }
  }

  private clearDebris() {
    for (const d of this.debris) {
      d.prop?.remove();
      d.mesh.removeFromParent();
    }
    this.debris = [];
  }

  hud(): HudModel {
    const hand = this.env.getHand();
    const egg = this.egg;
    const squeeze = egg ? egg.squeeze : 0;
    let objective = '把鸡蛋从托架移进右侧的蛋杯';
    if (egg?.held) objective = '移到蛋杯上方，轻轻放下';
    else if (!egg) objective = '下一枚鸡蛋准备中…';
    return {
      objective,
      metrics: [
        { label: '用时', value: formatTime(this.elapsed) },
        { label: '碎蛋', value: String(this.broken), alert: this.broken > 0 },
      ],
      gauge: {
        value: squeeze,
        max: 30,
        unit: 'N',
        zones: [
          { from: 0.6, to: CRACK_N, kind: 'hold' },
          { from: CRACK_N, to: BREAK_N, kind: 'warn' },
          { from: BREAK_N, to: 30, kind: 'break' },
        ],
        sensing: hand.spec.sensing,
        label: '握力',
      },
      hint: !egg ? null : egg.held ? (this.stress > CRACK_N * 0.8 ? '太用力了——松一点' : null) : egg.contactCount > 0 && squeeze > 0 ? '再收紧一点…' : HAND_HINT[hand.spec.id],
    };
  }

  reset() {
    this.clearDebris();
    if (this.egg) {
      this.env.hp.release(this.egg, 'open');
      this.egg.remove();
      this.egg = null;
    }
    this.broken = 0;
    this.maxForce = 0;
    this.elapsed = 0;
    this.done = false;
    this.drops = 0;
    this.everLifted = false;
    this.spawnEgg();
  }
}
