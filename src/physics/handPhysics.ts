import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { RAP, GRAVITY, type PhysicsWorld, type Prop } from './world';
import { SdfBody } from '../core/sdf';
import type { RobotHand } from '../hands/RobotHand';
import type { Chain } from '../hands/types';
import { clamp, damp, rotateTowards } from '../core/math';

export interface Contact {
  prop: Prop;
  point: THREE.Vector3;
  normal: THREE.Vector3; // outward normal of the prop surface
  force: number;
  chain: number; // -1 for palm
  link: number;
}

interface Obstacle {
  sdf: SdfBody;
  prop: Prop | null;
}

export const GROUP_PROP = (0x0001 << 16) | 0x0007;
export const GROUP_HAND = (0x0002 << 16) | 0x0001;
export const GROUP_FLOOR = (0x0004 << 16) | 0x0001;
export const GROUP_GHOST = (0x0008 << 16) | 0x0000;

const TOL = 0.0004; // allowed penetration during compliance
const CONTACT_TOL = 0.0016;

const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _v = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

export interface GraspInfo {
  prop: Prop;
  capacity: number;
  required: number;
  squeeze: number;
  sources: number;
}

/**
 * Couples a RobotHand to the physics world.
 *  - the hand root is a speed-limited kinematic "arm"
 *  - finger joints are position targets resolved against analytic SDFs, so links never
 *    tunnel into objects; the unresolved travel becomes contact force (series-elastic model)
 *  - opposing contacts whose friction can carry the load attach the object to the hand;
 *    insufficient grip makes it slip and drop
 *  - every link also exists as a kinematic Rapier collider so the hand can push things around
 */
export class HandPhysics {
  hand: RobotHand | null = null;
  private linkBodies: RAPIER.RigidBody[] = [];
  readonly rootPos = new THREE.Vector3(0, 0.2, 0);
  readonly rootQuat = new THREE.Quaternion();
  readonly rootVel = new THREE.Vector3();
  readonly rootAcc = new THREE.Vector3();
  readonly rootAngVel = new THREE.Vector3();
  /** target for the steered grasp point (world) */
  readonly targetPoint = new THREE.Vector3(0, 0.2, 0);
  readonly targetQuat = new THREE.Quaternion();
  maxSpeed = 1.4;
  maxAcc = 7;
  private armVel = new THREE.Vector3();
  maxAngSpeed = 7;
  /** workspace bounds for the grasp point */
  bounds = new THREE.Box3(new THREE.Vector3(-0.4, 0.0, -0.3), new THREE.Vector3(0.4, 0.45, 0.35));
  statics: SdfBody[] = [];
  contacts: Contact[] = [];
  grasps: GraspInfo[] = [];
  /** extra force pushing held objects into static geometry (N) */
  pressForce = 0;
  floor = new SdfBody({ kind: 'halfspace' });
  onGrasp?: (prop: Prop) => void;
  onRelease?: (prop: Prop, reason: 'open' | 'slip') => void;
  onTouch?: (prop: Prop | null, strength: number) => void;
  private touching = new Set<string>();
  private prevVel = new THREE.Vector3();
  private graspLocal = new THREE.Vector3();
  private _prevPos = new THREE.Vector3();
  /** recently released props that ignore the hand's colliders for a moment (clean letting-go) */
  private ghosts: { prop: Prop; until: number; groups: number[] }[] = [];
  private clock = 0;
  /** joints not owned by any compliant chain (thumb rotation, abduction…) */
  private freeJoints: number[] = [];
  private _prevQuat = new THREE.Quaternion();
  enabled = true;
  /** objects the hand will never grasp (still collides) */
  frozen = false;

  constructor(public pw: PhysicsWorld) {
    this.floor.setTransform(new THREE.Vector3(), new THREE.Quaternion());
  }

  setHand(hand: RobotHand | null) {
    // release everything first
    for (const p of this.pw.props) if (p.held) this.release(p, 'open');
    for (const b of this.linkBodies) this.pw.world.removeRigidBody(b);
    this.linkBodies = [];
    this.hand = hand;
    if (!hand) return;
    const owned = new Set(hand.chains.flatMap((c) => c.joints));
    this.freeJoints = hand.joints.map((_, i) => i).filter((i) => !owned.has(i));
    const gc = hand.spec.graspCenter;
    this.graspLocal.set(gc[0], gc[1], gc[2]);
    this.placeRoot(true);
    hand.root.updateMatrixWorld(true);
    for (const link of hand.links) {
      const desc = RAP.RigidBodyDesc.kinematicPositionBased();
      const body = this.pw.world.createRigidBody(desc);
      let cd: RAPIER.ColliderDesc;
      if (link.collider.type === 'capsule') {
        const half = link.collider.a.distanceTo(link.collider.b) / 2;
        cd = RAP.ColliderDesc.capsule(Math.max(0.0005, half), Math.max(0.002, link.collider.r - 0.0008));
      } else {
        // rounded box whose corners stay inside the contact spheres the solver uses
        const h = link.collider.half;
        const r = Math.min(h.x, h.y, h.z) * 0.85;
        cd = RAP.ColliderDesc.roundCuboid(Math.max(1e-4, h.x - r - 0.0006), Math.max(1e-4, h.y - r - 0.0006), Math.max(1e-4, h.z - r - 0.0006), r);
      }
      cd.setCollisionGroups(GROUP_HAND).setFriction(hand.spec.friction).setRestitution(0.05);
      this.pw.world.createCollider(cd, body);
      this.linkBodies.push(body);
    }
    this.writeLinkBodies(true);
  }

  /** world-space position of the steered point */
  graspPoint(out = new THREE.Vector3()) {
    if (!this.hand) return out.copy(this.rootPos);
    _v.copy(this.graspLocal);
    _v.x *= this.hand.chirality;
    return out.copy(_v).applyQuaternion(this.rootQuat).add(this.rootPos);
  }

  private placeRoot(immediate: boolean) {
    if (!this.hand) return;
    if (immediate) {
      this.rootQuat.copy(this.targetQuat);
      _v.copy(this.graspLocal);
      _v.x *= this.hand.chirality;
      _v.applyQuaternion(this.rootQuat);
      this.rootPos.copy(this.targetPoint).sub(_v);
      this.rootVel.set(0, 0, 0);
      this.armVel.set(0, 0, 0);
    }
    this.hand.root.position.copy(this.rootPos);
    this.hand.root.quaternion.copy(this.rootQuat);
  }

  teleport(point: THREE.Vector3, quat: THREE.Quaternion) {
    this.targetPoint.copy(point);
    this.targetQuat.copy(quat);
    this.placeRoot(true);
    this.hand?.root.updateMatrixWorld(true);
    this.writeLinkBodies(true);
  }

  /** One fixed physics step for the hand (call before world.step). */
  step(h: number) {
    const hand = this.hand;
    if (!hand) return;
    this.clock += h;
    if (this.ghosts.length) {
      this.ghosts = this.ghosts.filter((gh) => {
        if (!gh.prop.enabled) return false;
        if (gh.prop.held) {
          gh.prop.colliders.forEach((c, i) => c.setCollisionGroups(gh.groups[i]));
          return false;
        }
        // stay a ghost until the timer ran out AND no part of the hand still overlaps it,
        // otherwise re-enabling collisions would explode the overlap apart
        if (this.clock < gh.until || this.handOverlaps(gh.prop)) return true;
        gh.prop.colliders.forEach((c, i) => c.setCollisionGroups(gh.groups[i]));
        return false;
      });
    }
    // ── 1. move root (speed limited) ──
    const prevPos = this._prevPos.copy(this.rootPos);
    const prevQuat = this._prevQuat.copy(this.rootQuat);
    this.targetPoint.clamp(this.bounds.min, this.bounds.max);
    rotateTowards(this.rootQuat, this.targetQuat, this.maxAngSpeed * h);
    _v.copy(this.graspLocal);
    _v.x *= hand.chirality;
    _v.applyQuaternion(this.rootQuat);
    // acceleration-limited approach (an arm has inertia; abrupt jerks would fling objects)
    const desired = _p.copy(this.targetPoint).sub(_v);
    const delta = desired.sub(this.rootPos);
    const dl = delta.length();
    const vWant = dl > 1e-6 ? delta.multiplyScalar(Math.min(this.maxSpeed, Math.sqrt(2 * this.maxAcc * dl), dl / h) / dl) : delta.set(0, 0, 0);
    const dv = vWant.sub(this.armVel);
    const dvMax = this.maxAcc * h;
    if (dv.length() > dvMax) dv.setLength(dvMax);
    this.armVel.add(dv);
    this.rootPos.addScaledVector(this.armVel, h);

    // ── 2. keep hand & held objects out of static geometry ──
    this.pressForce = this.pushOutOfStatics();

    hand.root.position.copy(this.rootPos);
    hand.root.quaternion.copy(this.rootQuat);
    hand.root.updateMatrixWorld(true);

    // velocities
    const vel = _v.copy(this.rootPos).sub(prevPos).divideScalar(h);
    this.prevVel.copy(this.rootVel);
    this.rootVel.lerp(vel, 0.5);
    const acc = _n.copy(this.rootVel).sub(this.prevVel).divideScalar(h);
    this.rootAcc.x = damp(this.rootAcc.x, acc.x, 12, h);
    this.rootAcc.y = damp(this.rootAcc.y, acc.y, 12, h);
    this.rootAcc.z = damp(this.rootAcc.z, acc.z, 12, h);
    const dq = prevQuat.invert().premultiply(this.rootQuat);
    const angle = 2 * Math.acos(clamp(dq.w, -1, 1));
    if (angle > 1e-6) {
      const s = Math.sqrt(1 - dq.w * dq.w) || 1;
      this.rootAngVel.set(dq.x / s, dq.y / s, dq.z / s).multiplyScalar((angle > Math.PI ? angle - 2 * Math.PI : angle) / h);
    } else this.rootAngVel.set(0, 0, 0);

    // ── 3. held props follow the hand ──
    for (const p of this.pw.props) {
      if (!p.held) continue;
      _m.multiplyMatrices(hand.root.matrixWorld, p.heldRel);
      _m.decompose(_p, _q, _s);
      p.body.setNextKinematicTranslation(_p);
      p.body.setNextKinematicRotation(_q);
      p.sdf?.setTransform(_p, _q);
    }

    // ── 4. obstacles near the hand ──
    const center = this.graspPoint(_n);
    const obstacles: Obstacle[] = [];
    for (const s of this.statics) obstacles.push({ sdf: s, prop: null });
    obstacles.push({ sdf: this.floor, prop: null });
    for (const p of this.pw.props) {
      if (!p.sdf || !p.enabled) continue;
      if (p.sdf.center.distanceTo(center) > p.sdf.bound + 0.3) continue;
      obstacles.push({ sdf: p.sdf, prop: p.fixed ? null : p });
    }

    // ── 5. resolve compliant chains ──
    for (const j of this.freeJoints) hand.setJoint(j, hand.qTarget[j]);
    if (this.enabled) for (let ci = 0; ci < hand.chains.length; ci++) this.resolveChain(hand.chains[ci], obstacles);
    else for (let j = 0; j < hand.joints.length; j++) hand.setJoint(j, hand.qTarget[j]);
    hand.root.updateMatrixWorld(true);

    // ── 6. contacts, forces, grasps ──
    this.computeContacts(obstacles);
    this.applyForcesAndGrasps(h);

    // ── 7. kinematic colliders ──
    this.writeLinkBodies(false);
  }

  /**
   * Keep the hand (and anything it holds) out of static geometry. Free objects underneath the
   * hand also block it vertically, like pressing down on them: the arm's position error then
   * becomes a pressing force on that object (per-hand stiffness). Returns the press force on
   * held objects (N).
   */
  private pushOutOfStatics(): number {
    const hand = this.hand!;
    const statics = [this.floor, ...this.statics];
    const soft: Prop[] = [];
    for (const p of this.pw.props) if (!p.held && !p.fixed && p.enabled && p.graspable && p.sdf) soft.push(p);
    const press = new Map<Prop, number>();
    const pressPoint = new Map<Prop, THREE.Vector3>();
    const wn = new THREE.Vector3();
    for (let iter = 0; iter < 3; iter++) {
      hand.root.position.copy(this.rootPos);
      hand.root.quaternion.copy(this.rootQuat);
      hand.root.updateMatrixWorld(true);
      let worst = 0;
      let src: Prop | null = null;
      let srcPoint: THREE.Vector3 | null = null;
      for (const link of hand.links) {
        for (const s of link.spheres) {
          _p.copy(s.c).applyMatrix4(link.node.matrixWorld);
          for (const st of statics) {
            if (st.bound !== Infinity && _p.distanceTo(st.center) > st.bound + s.r) continue;
            const d = st.distance(_p) - s.r;
            if (d < -worst) {
              worst = -d;
              st.normal(_p, wn);
              src = null;
            }
          }
          for (const p of soft) {
            const sd = p.sdf!;
            if (_p.distanceTo(sd.center) > sd.bound + s.r) continue;
            const d = sd.distance(_p) - s.r;
            if (d < -worst - 0.0005) {
              sd.normal(_p, _n);
              if (_n.y < 0.55) continue; // only block when pressing down from above
              worst = -d;
              wn.copy(_n);
              src = p;
              srcPoint = _p.clone();
            }
          }
        }
      }
      for (const p of this.pw.props) {
        if (!p.held || !p.samples.length) continue;
        _m.multiplyMatrices(hand.root.matrixWorld, p.heldRel);
        for (const sp of p.samples) {
          _p.copy(sp).applyMatrix4(_m);
          for (const st of statics) {
            if (st.bound !== Infinity && _p.distanceTo(st.center) > st.bound) continue;
            const d = st.distance(_p);
            if (d < -worst) {
              worst = -d;
              st.normal(_p, wn);
              src = p;
              srcPoint = _p.clone();
            }
          }
        }
      }
      if (worst < 1e-5) break;
      this.rootPos.addScaledVector(wn, worst + 1e-5);
      if (src) {
        press.set(src, (press.get(src) ?? 0) + worst);
        if (srcPoint) pressPoint.set(src, srcPoint);
      }
    }
    let heldPress = 0;
    const spec = hand.spec;
    for (const [p, depth] of press) {
      const f = Math.min(spec.pressMax, depth * spec.pressStiffness);
      p.onForce?.(f, 'hand', pressPoint.get(p));
      if (p.held) heldPress = Math.max(heldPress, f);
    }
    return heldPress;
  }

  private closureOf(chain: Chain, q: (j: number) => number) {
    const hand = this.hand!;
    let s = 0;
    for (let k = 0; k < chain.joints.length; k++) {
      const j = hand.joints[chain.joints[k]];
      s += chain.weights[k] * ((q(chain.joints[k]) - j.min) / (j.max - j.min || 1));
    }
    return s;
  }

  /** minimum clearance of chain links at depth ≥ fromDepth against obstacles */
  private clearance(chain: Chain, fromDepth: number, obstacles: Obstacle[]): number {
    const hand = this.hand!;
    const root = fromDepth === 0 ? chain.root : hand.joints[chain.joints[fromDepth]].node;
    root.updateWorldMatrix(true, true);
    let min = Infinity;
    for (const li of chain.links) {
      const link = hand.links[li];
      if (link.depth < fromDepth) continue;
      const mw = link.node.matrixWorld;
      for (let si = 0; si < link.spheres.length; si++) {
        const s = link.spheres[si];
        _p.copy(s.c).applyMatrix4(mw);
        for (const o of obstacles) {
          if (o.sdf.bound !== Infinity && _p.distanceTo(o.sdf.center) > o.sdf.bound + s.r + 0.01) continue;
          const d = o.sdf.distance(_p) - s.r;
          if (d < min) min = d;
        }
      }
    }
    return min;
  }

  private resolveChain(chain: Chain, obstacles: Obstacle[]) {
    const hand = this.hand!;
    const n = chain.joints.length;
    const q0 = chain.joints.map((j) => hand.joints[j].q);
    const qT = chain.joints.map((j) => hand.qTarget[j]);
    if (chain.mode === 'coupled') {
      const set = (t: number) => {
        for (let k = 0; k < n; k++) hand.setJoint(chain.joints[k], q0[k] + (qT[k] - q0[k]) * t);
      };
      set(1);
      const cT = this.clearance(chain, 0, obstacles);
      const opening = this.closureOf(chain, (j) => hand.qTarget[j]) <= this.closureOf(chain, (j) => q0[chain.joints.indexOf(j)]) + 1e-6;
      if (cT < -TOL && !opening) {
        set(0);
        const c0 = this.clearance(chain, 0, obstacles);
        if (c0 < -TOL) {
          // already penetrating (object moved into us) – hold still
        } else {
          let lo = 0;
          let hi = 1;
          for (let it = 0; it < 7; it++) {
            const mid = (lo + hi) / 2;
            set(mid);
            if (this.clearance(chain, 0, obstacles) >= -TOL) lo = mid;
            else hi = mid;
          }
          set(lo);
        }
      }
    } else {
      let excess = 0;
      for (let k = 0; k < n; k++) {
        const ji = chain.joints[k];
        const j = hand.joints[ji];
        const target = Math.min(j.max, qT[k] + (chain.adaptive ? excess : 0));
        const cur = j.q;
        if (target <= cur) {
          hand.setJoint(ji, target);
          continue;
        }
        hand.setJoint(ji, target);
        if (this.clearance(chain, k, obstacles) >= -TOL) continue;
        hand.setJoint(ji, cur);
        if (this.clearance(chain, k, obstacles) < -TOL) {
          if (chain.adaptive) excess += target - cur;
          continue;
        }
        let lo = cur;
        let hi = target;
        for (let it = 0; it < 6; it++) {
          const mid = (lo + hi) / 2;
          hand.setJoint(ji, mid);
          if (this.clearance(chain, k, obstacles) >= -TOL) lo = mid;
          else hi = mid;
        }
        hand.setJoint(ji, lo);
        if (chain.adaptive) excess += (target - lo) * 0.85;
      }
    }
    // closure deficit → force
    let def = 0;
    let wsum = 0;
    for (let k = 0; k < n; k++) {
      const w = chain.weights[k];
      if (!w) continue;
      const j = hand.joints[chain.joints[k]];
      def += (w * Math.max(0, qT[k] - j.q)) / (j.max - j.min || 1);
      wsum += w;
    }
    chain.deficit = wsum ? (def / wsum) * (chain.adaptive ? 1.6 : 1) : 0;
    chain.force = Math.min(chain.maxForce, chain.stiffness * chain.deficit);
  }

  private computeContacts(obstacles: Obstacle[]) {
    const hand = this.hand!;
    this.contacts.length = 0;
    const props = obstacles.filter((o) => o.prop && o.prop.graspable);
    for (let li = 0; li < hand.links.length; li++) {
      const link = hand.links[li];
      const mw = link.node.matrixWorld;
      for (let si = 0; si < link.spheres.length; si++) link.world[si].copy(link.spheres[si].c).applyMatrix4(mw);
      for (const o of props) {
        let best = Infinity;
        let bi = -1;
        for (let si = 0; si < link.spheres.length; si++) {
          const pw = link.world[si];
          if (pw.distanceTo(o.sdf.center) > o.sdf.bound + link.spheres[si].r + 0.01) continue;
          const d = o.sdf.distance(pw) - link.spheres[si].r;
          if (d < best) {
            best = d;
            bi = si;
          }
        }
        if (bi < 0 || best > CONTACT_TOL) continue;
        const c = link.world[bi];
        const normal = o.sdf.normal(c, new THREE.Vector3());
        const point = c.clone().addScaledVector(normal, -(best + link.spheres[bi].r));
        this.contacts.push({ prop: o.prop!, point, normal, force: 0, chain: link.chain, link: li });
      }
    }
    // distribute chain forces over that chain's contacts
    for (let ci = 0; ci < hand.chains.length; ci++) {
      const chain = hand.chains[ci];
      const mine = this.contacts.filter((c) => c.chain === ci);
      if (!mine.length) {
        chain.sensed = 0;
        continue;
      }
      // keep the deepest contact per prop (fingertip dominates)
      for (const c of mine) c.force = chain.force / mine.length;
      chain.sensed = chain.force;
    }
  }

  private applyForcesAndGrasps(h: number) {
    const hand = this.hand!;
    this.grasps.length = 0;
    const byProp = new Map<Prop, Contact[]>();
    for (const c of this.contacts) {
      let a = byProp.get(c.prop);
      if (!a) byProp.set(c.prop, (a = []));
      a.push(c);
    }
    const mu = hand.spec.friction;
    const nowTouching = new Set<string>();
    for (const [prop, cs] of byProp) {
      nowTouching.add(prop.name);
      if (!this.touching.has(prop.name)) this.onTouch?.(prop, cs.reduce((s, c) => s + c.force, 0));
      // net force on prop from actuated contacts
      const net = new THREE.Vector3();
      let total = 0;
      const sources = new Set<number>();
      let palm: Contact | null = null;
      for (const c of cs) {
        if (c.chain < 0) {
          palm = palm ?? c;
          continue;
        }
        if (c.force <= 1e-4) continue;
        net.addScaledVector(c.normal, -c.force);
        total += c.force;
        sources.add(c.chain);
      }
      if (palm && total > 0) {
        const into = net.dot(palm.normal); // >0: fingers push the object toward the palm
        if (into > 0) {
          palm.force = into;
          net.addScaledVector(palm.normal, -into);
          total += into;
          sources.add(-1);
        }
      }
      const netMag = net.length();
      const squeeze = Math.max(0, (total - netMag) / 2);
      prop.squeeze = squeeze;
      prop.contactCount = cs.length;
      if (squeeze > 0 || total > 0) prop.onForce?.(Math.max(squeeze, 0), 'hand', cs[0].point);
      const capacity = mu * prop.grip * (total - netMag);
      const g = _v.copy(GRAVITY).sub(this.rootAcc);
      const required = prop.mass * g.length() * 1.05 + 0.02;
      this.grasps.push({ prop, capacity, required, squeeze, sources: sources.size });

      if (!prop.held) {
        if (!this.frozen && prop.graspable && sources.size >= 2 && squeeze > 0.03 && capacity >= required) {
          this.attach(prop);
        } else if (!prop.fixed) {
          // Push the free prop. Fingers are position-controlled, so they can shove an object at most
          // about as fast as they move: cap the resulting normal velocity instead of applying raw force.
          for (const c of cs) {
            if (c.chain < 0 || c.force <= 0) continue;
            const chain = hand.chains[c.chain];
            const vMax = 0.012 + 0.05 * Math.min(1, c.force / chain.maxForce);
            const lv = prop.body.linvel();
            const vn = -(lv.x * c.normal.x + lv.y * c.normal.y + lv.z * c.normal.z); // speed along push dir
            if (vn >= vMax) continue;
            const j = Math.min(c.force * h, prop.mass * (vMax - vn));
            prop.body.applyImpulseAtPoint(c.normal.clone().multiplyScalar(-j), c.point, true);
          }
        }
      } else {
        if (sources.size < 2 || squeeze < 0.015) {
          this.release(prop, 'open');
        } else if (capacity < required) {
          const deficit = 1 - capacity / required;
          const rate = 0.05 + 0.5 * deficit;
          // slide along gravity expressed in root frame
          const gl = _n.set(0, -1, 0).applyQuaternion(_q.copy(this.rootQuat).invert());
          _m2.makeTranslation(gl.x * rate * h, gl.y * rate * h, gl.z * rate * h);
          prop.heldRel.premultiply(_m2);
          prop.slip += rate * h;
          if (prop.slip > 0.018 || deficit > 0.75) this.release(prop, 'slip');
        } else {
          prop.slip = Math.max(0, prop.slip - h * 0.01);
        }
      }
    }
    for (const p of this.pw.props) {
      if (p.held && !byProp.has(p)) this.release(p, 'open');
      if (!byProp.has(p)) {
        p.squeeze = 0;
        p.contactCount = 0;
      }
    }
    this.touching = nowTouching;
  }

  /** true if any hand link sphere is within ~2 mm of the prop's surface */
  private handOverlaps(prop: Prop): boolean {
    const hand = this.hand;
    const sdf = prop.sdf;
    if (!hand || !sdf) return false;
    for (const link of hand.links) {
      for (let i = 0; i < link.spheres.length; i++) {
        const p = link.world[i];
        if (p.distanceTo(sdf.center) > sdf.bound + link.spheres[i].r + 0.005) continue;
        if (sdf.distance(p) - link.spheres[i].r < 0.002) return true;
      }
    }
    return false;
  }

  attach(prop: Prop) {
    const hand = this.hand!;
    prop.worldMatrix(_m);
    prop.heldRel.copy(hand.root.matrixWorld).invert().multiply(_m);
    prop.held = true;
    prop.slip = 0;
    prop.setKinematic(true);
    prop.onGrasp?.(true);
    this.onGrasp?.(prop);
  }

  release(prop: Prop, reason: 'open' | 'slip') {
    if (!prop.held) return;
    prop.held = false;
    prop.setKinematic(false);
    // opening fingers would otherwise kick the object they just let go of
    if (prop.enabled && !this.ghosts.some((g) => g.prop === prop)) {
      const groups = prop.colliders.map((c) => c.collisionGroups());
      prop.colliders.forEach((c, i) => {
        const g = groups[i];
        const membership = g >>> 16;
        const filter = g & 0xffff & ~0x0002; // drop the hand group from the filter
        c.setCollisionGroups(((membership << 16) | filter) >>> 0);
      });
      this.ghosts.push({ prop, until: this.clock + 0.3, groups });
    }
    if (prop.enabled) {
      const t = prop.body.translation();
      const r = _v.set(t.x, t.y, t.z).sub(this.rootPos);
      const w = this.rootAngVel;
      const v = new THREE.Vector3().crossVectors(w, r).add(this.rootVel);
      if (v.length() > 3) v.setLength(3);
      prop.body.setLinvel(v, true);
      prop.body.setAngvel(w.clone().clampLength(0, 12), true);
    }
    prop.onGrasp?.(false);
    this.onRelease?.(prop, reason);
  }

  private writeLinkBodies(immediate: boolean) {
    const hand = this.hand;
    if (!hand) return;
    for (let i = 0; i < hand.links.length; i++) {
      const link = hand.links[i];
      const body = this.linkBodies[i];
      if (!body) continue;
      const mw = link.node.matrixWorld;
      if (link.collider.type === 'capsule') {
        const a = _p.copy(link.collider.a).applyMatrix4(mw);
        const b = _n.copy(link.collider.b).applyMatrix4(mw);
        const mid = _s.copy(a).add(b).multiplyScalar(0.5);
        const dir = b.sub(a).normalize();
        _q.setFromUnitVectors(_up, dir);
        if (immediate) {
          body.setTranslation(mid, true);
          body.setRotation(_q, true);
        } else {
          body.setNextKinematicTranslation(mid);
          body.setNextKinematicRotation(_q);
        }
      } else {
        mw.decompose(_p, _q, _s);
        const c = _n.copy(link.collider.center).applyMatrix4(mw);
        if (immediate) {
          body.setTranslation(c, true);
          body.setRotation(_q, true);
        } else {
          body.setNextKinematicTranslation(c);
          body.setNextKinematicRotation(_q);
        }
      }
    }
  }

  dispose() {
    this.setHand(null);
  }
}
