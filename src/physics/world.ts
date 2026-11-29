import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { SdfBody, type Shape } from '../core/sdf';

export type R = typeof RAPIER;
export let RAP: R;

export async function initPhysics() {
  await RAPIER.init();
  RAP = RAPIER;
}

export const GRAVITY = new THREE.Vector3(0, -9.81, 0);

export type PropMaterial = 'shell' | 'ceramic' | 'wood' | 'peanut' | 'pen' | 'orange' | 'plastic' | 'metal' | 'peel';

export interface PropOpts {
  name: string;
  mesh: THREE.Object3D;
  /** collider description in body-local frame */
  collider: RAPIER.ColliderDesc | RAPIER.ColliderDesc[];
  /** analytic contact shape in body-local frame (null = hand ignores it) */
  shape: Shape | null;
  position: THREE.Vector3;
  quaternion?: THREE.Quaternion;
  mass: number;
  /** multiplier on the hand's friction coefficient */
  grip?: number;
  fixed?: boolean;
  /** if true, the hand can grasp it */
  graspable?: boolean;
  material?: PropMaterial;
  /** local-space points on the surface (used for held-object vs table checks) */
  samples?: THREE.Vector3[];
  restitution?: number;
  friction?: number;
  ccd?: boolean;
  linearDamping?: number;
  angularDamping?: number;
  contactForceThreshold?: number;
}

/** A physical object in the scene (egg, peanut, bowl…). */
export class Prop {
  name: string;
  body: RAPIER.RigidBody;
  colliders: RAPIER.Collider[] = [];
  mesh: THREE.Object3D;
  sdf: SdfBody | null;
  mass: number;
  grip: number;
  fixed: boolean;
  graspable: boolean;
  material: PropMaterial;
  samples: THREE.Vector3[];
  held = false;
  /** transform of the prop relative to the hand root while held */
  heldRel = new THREE.Matrix4();
  /** accumulated slip distance while held */
  slip = 0;
  /** last free-body linear speed (pre-step), for impact detection */
  lastSpeed = 0;
  lastVel = new THREE.Vector3();
  /** contact force reported by the physics engine this step (N) */
  engineForce = 0;
  /** squeeze force from the hand this step (N) */
  squeeze = 0;
  contactCount = 0;
  enabled = true;
  userData: Record<string, unknown> = {};
  onImpact?: (speed: number, other: Prop | null) => void;
  onForce?: (force: number, source: 'hand' | 'world', point?: THREE.Vector3) => void;
  /** hook invoked when grasp state changes */
  onGrasp?: (held: boolean) => void;

  constructor(public world: PhysicsWorld, o: PropOpts) {
    this.name = o.name;
    this.mesh = o.mesh;
    this.sdf = o.shape ? new SdfBody(o.shape) : null;
    this.mass = o.mass;
    this.grip = o.grip ?? 1;
    this.fixed = !!o.fixed;
    this.graspable = o.graspable ?? !o.fixed;
    this.material = o.material ?? 'plastic';
    this.samples = o.samples ?? [];
    const desc = o.fixed ? RAP.RigidBodyDesc.fixed() : RAP.RigidBodyDesc.dynamic();
    desc.setTranslation(o.position.x, o.position.y, o.position.z);
    if (o.quaternion) desc.setRotation(o.quaternion);
    if (!o.fixed) {
      desc.setCcdEnabled(o.ccd ?? true);
      desc.setLinearDamping(o.linearDamping ?? 0.05);
      desc.setAngularDamping(o.angularDamping ?? 0.12);
    }
    this.body = world.world.createRigidBody(desc);
    const colls = Array.isArray(o.collider) ? o.collider : [o.collider];
    // distribute mass across colliders through density so mass matches exactly
    const totalVol = colls.reduce((s, c) => s + Math.max(1e-9, shapeVolume(c)), 0);
    for (const c of colls) {
      if (!o.fixed) c.setDensity(o.mass / totalVol);
      c.setFriction(o.friction ?? 0.6);
      c.setRestitution(o.restitution ?? 0.1);
      if (!o.fixed) {
        c.setActiveEvents(RAP.ActiveEvents.COLLISION_EVENTS | RAP.ActiveEvents.CONTACT_FORCE_EVENTS);
        c.setContactForceEventThreshold(o.contactForceThreshold ?? 0.5);
      }
      const col = world.world.createCollider(c, this.body);
      this.colliders.push(col);
      world.colliderMap.set(col.handle, this);
    }
    world.props.push(this);
    this.syncSdf();
    this.syncMesh();
  }

  get position() {
    return this.body.translation();
  }

  syncSdf() {
    if (!this.sdf) return;
    this.sdf.setTransform(this.body.translation(), this.body.rotation());
  }

  syncMesh() {
    const t = this.body.translation();
    const r = this.body.rotation();
    this.mesh.position.set(t.x, t.y, t.z);
    this.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }

  worldMatrix(out = new THREE.Matrix4()) {
    const t = this.body.translation();
    const r = this.body.rotation();
    return out.compose(_v.set(t.x, t.y, t.z), _q.set(r.x, r.y, r.z, r.w), _one);
  }

  setPose(p: THREE.Vector3, q?: THREE.Quaternion) {
    this.body.setTranslation(p, true);
    if (q) this.body.setRotation(q, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.syncSdf();
    this.syncMesh();
  }

  setKinematic(k: boolean) {
    this.body.setBodyType(k ? RAP.RigidBodyType.KinematicPositionBased : RAP.RigidBodyType.Dynamic, true);
  }

  remove() {
    if (!this.enabled) return;
    this.enabled = false;
    for (const c of this.colliders) this.world.colliderMap.delete(c.handle);
    this.world.world.removeRigidBody(this.body);
    this.world.props.splice(this.world.props.indexOf(this), 1);
    this.mesh.removeFromParent();
  }
}

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);

function shapeVolume(c: RAPIER.ColliderDesc): number {
  const s = c.shape as any;
  switch (s.type) {
    case RAP.ShapeType.Ball:
      return (4 / 3) * Math.PI * s.radius ** 3;
    case RAP.ShapeType.Cuboid:
    case RAP.ShapeType.RoundCuboid:
      return 8 * s.halfExtents.x * s.halfExtents.y * s.halfExtents.z;
    case RAP.ShapeType.Capsule:
      return Math.PI * s.radius ** 2 * (2 * s.halfHeight) + (4 / 3) * Math.PI * s.radius ** 3;
    case RAP.ShapeType.Cylinder:
    case RAP.ShapeType.RoundCylinder:
      return Math.PI * s.radius ** 2 * 2 * s.halfHeight;
    default:
      return 1e-4;
  }
}

/**
 * Thin wrapper around a Rapier world with a fixed timestep, prop registry and
 * event dispatch (impacts & contact forces).
 */
export class PhysicsWorld {
  world: RAPIER.World;
  events: RAPIER.EventQueue;
  props: Prop[] = [];
  colliderMap = new Map<number, Prop>();
  readonly h = 1 / 120;
  floorCollider: RAPIER.Collider;
  onImpact?: (prop: Prop, speed: number, other: Prop | null) => void;

  constructor() {
    this.world = new RAP.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = this.h;
    const ip = this.world.integrationParameters as any;
    if ('lengthUnit' in ip) ip.lengthUnit = 0.05;
    this.world.numSolverIterations = 8;
    this.events = new RAP.EventQueue(true);
    const floorBody = this.world.createRigidBody(RAP.RigidBodyDesc.fixed().setTranslation(0, -0.05, 0));
    this.floorCollider = this.world.createCollider(RAP.ColliderDesc.cuboid(4, 0.05, 4).setFriction(0.7).setRestitution(0.15), floorBody);
  }

  step() {
    for (const p of this.props) {
      p.engineForce = 0;
      if (!p.fixed && !p.held) {
        const v = p.body.linvel();
        p.lastVel.set(v.x, v.y, v.z);
        p.lastSpeed = p.lastVel.length();
      }
    }
    this.world.step(this.events);
    this.events.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      const a = this.colliderMap.get(h1) ?? null;
      const b = this.colliderMap.get(h2) ?? null;
      // relative speed
      const va = a && !a.fixed ? a.lastVel : _zero;
      const vb = b && !b.fixed ? b.lastVel : _zero;
      const speed = _v.copy(va).sub(vb).length();
      if (speed < 0.05) return;
      if (a && !a.fixed) {
        a.onImpact?.(speed, b);
        this.onImpact?.(a, speed, b);
      }
      if (b && !b.fixed) {
        b.onImpact?.(speed, a);
        this.onImpact?.(b, speed, a);
      }
    });
    this.events.drainContactForceEvents((e) => {
      const f = e.totalForceMagnitude();
      const a = this.colliderMap.get(e.collider1());
      const b = this.colliderMap.get(e.collider2());
      if (a) a.engineForce = Math.max(a.engineForce, f);
      if (b) b.engineForce = Math.max(b.engineForce, f);
    });
    for (const p of this.props) {
      if (p.engineForce > 0) p.onForce?.(p.engineForce, 'world');
      if (!p.fixed) {
        p.syncSdf();
        p.syncMesh();
      }
    }
  }

  clear() {
    for (const p of [...this.props]) p.remove();
  }
}
const _zero = new THREE.Vector3();
