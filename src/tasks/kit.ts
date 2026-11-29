import * as THREE from 'three';
import { RAP, type PhysicsWorld, Prop, type PropOpts } from '../physics/world';
import { GROUP_FLOOR, GROUP_PROP } from '../physics/handPhysics';
import type { Shape } from '../core/sdf';

/** Shared props & materials used by several tasks. */
export const mats = {
  ceramic: () => new THREE.MeshPhysicalMaterial({ color: '#F4F2EE', roughness: 0.22, clearcoat: 0.8, clearcoatRoughness: 0.12, metalness: 0 }),
  ceramicDark: () => new THREE.MeshPhysicalMaterial({ color: '#2C2D2F', roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.15 }),
  wood: () => new THREE.MeshStandardMaterial({ color: '#C9A27A', roughness: 0.62 }),
  steel: () => new THREE.MeshStandardMaterial({ color: '#CFD2D4', roughness: 0.28, metalness: 1 }),
  matte: (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }),
};

export function latheGeometry(profile: [number, number][], segments = 64) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  g.computeVertexNormals();
  return g;
}

/** Fixed prop whose collider is a triangle mesh of the given geometry. */
export function fixedMeshProp(pw: PhysicsWorld, name: string, mesh: THREE.Mesh, position: THREE.Vector3, shape: Shape | null, opts: Partial<PropOpts> = {}) {
  const g = mesh.geometry.index ? mesh.geometry : mesh.geometry;
  const pos = g.attributes.position.array as Float32Array;
  let idx: Uint32Array;
  if (g.index) idx = new Uint32Array(g.index.array);
  else {
    idx = new Uint32Array(pos.length / 3);
    for (let i = 0; i < idx.length; i++) idx[i] = i;
  }
  const verts = new Float32Array(pos);
  if (mesh.scale.x !== 1 || mesh.scale.y !== 1 || mesh.scale.z !== 1)
    for (let i = 0; i < verts.length; i += 3) {
      verts[i] *= mesh.scale.x;
      verts[i + 1] *= mesh.scale.y;
      verts[i + 2] *= mesh.scale.z;
    }
  const cd = RAP.ColliderDesc.trimesh(verts, idx).setCollisionGroups(GROUP_PROP);
  const wrapper = new THREE.Group();
  wrapper.add(mesh);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return new Prop(pw, { name, mesh: wrapper, collider: cd, shape, position, mass: 1, fixed: true, graspable: false, material: opts.material ?? 'ceramic', friction: opts.friction ?? 0.6, ...opts });
}

export function setPropGroups(p: Prop, groups = GROUP_PROP) {
  for (const c of p.colliders) c.setCollisionGroups(groups);
}
export { GROUP_FLOOR, GROUP_PROP };

/** Sample points on a lathe-like surface for held-object vs table checks. */
export function samplesFromGeometry(g: THREE.BufferGeometry, count = 40) {
  const pos = g.attributes.position;
  const out: THREE.Vector3[] = [];
  const step = Math.max(1, Math.floor(pos.count / count));
  for (let i = 0; i < pos.count; i += step) out.push(new THREE.Vector3().fromBufferAttribute(pos, i));
  return out;
}

/** Soft, irregular flat blob geometry (liquids, stains). */
export function blobGeometry(radius: number, seed: number, wobble = 0.22, segments = 48) {
  const shape = new THREE.Shape();
  const f1 = 2 + (seed % 3), f2 = 5 + (seed % 4);
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const r = radius * (1 + wobble * 0.6 * Math.sin(a * f1 + seed) + wobble * 0.4 * Math.sin(a * f2 + seed * 2.3));
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  const g = new THREE.ShapeGeometry(shape, 1);
  g.rotateX(-Math.PI / 2);
  return g;
}

/** A tiny camera-facing ring that marks a target zone on the table. */
export function targetMarker(radius: number) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.985, radius, 96), new THREE.MeshBasicMaterial({ color: '#1a1a1a', transparent: true, opacity: 0.35, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.0004;
  g.add(ring);
  for (let i = 0; i < 4; i++) {
    const t = new THREE.Mesh(new THREE.PlaneGeometry(radius * 0.12, 0.0007), new THREE.MeshBasicMaterial({ color: '#1a1a1a', transparent: true, opacity: 0.5, depthWrite: false }));
    t.rotation.x = -Math.PI / 2;
    const a = (i * Math.PI) / 2;
    t.rotation.z = a;
    t.position.set(Math.cos(a) * radius * 1.1, 0.0005, -Math.sin(a) * radius * 1.1);
    g.add(t);
  }
  return g;
}
