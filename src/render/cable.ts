import * as THREE from 'three';

/**
 * A heavy, softly sagging cable from the robot wrist up and out of frame.
 * Geometry is a tube rebuilt in place every frame (cheap: 48×10 verts).
 */
export class Cable {
  readonly mesh: THREE.Mesh;
  private readonly seg = 48;
  private readonly rad = 10;
  private readonly radius: number;
  private pts: THREE.Vector3[] = [];
  private curve = new THREE.CubicBezierCurve3(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, 3, 0));
  private geo: THREE.BufferGeometry;
  private sag = new THREE.Vector3();
  private sagVel = new THREE.Vector3();
  private prevStart = new THREE.Vector3();

  constructor(material: THREE.Material, radius = 0.0075) {
    this.radius = radius;
    const count = (this.seg + 1) * (this.rad + 1);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const idx: number[] = [];
    for (let i = 0; i < this.seg; i++)
      for (let j = 0; j < this.rad; j++) {
        const a = i * (this.rad + 1) + j;
        const b = (i + 1) * (this.rad + 1) + j;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, material);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    for (let i = 0; i < 4; i++) this.pts.push(new THREE.Vector3());
  }

  /**
   * @param start wrist exit point
   * @param dir direction the cable leaves the wrist
   * @param anchor far end (out of frame)
   */
  update(start: THREE.Vector3, dir: THREE.Vector3, anchor: THREE.Vector3, dt: number) {
    // inertial sag: the cable lags hand motion a little
    const v = start.clone().sub(this.prevStart).divideScalar(Math.max(dt, 1e-3));
    this.prevStart.copy(start);
    const target = v.multiplyScalar(-0.012).clampLength(0, 0.05).add(new THREE.Vector3(0, -0.03, 0));
    this.sagVel.addScaledVector(target.sub(this.sag), 60 * dt);
    this.sagVel.multiplyScalar(Math.exp(-6 * dt));
    this.sag.addScaledVector(this.sagVel, dt);
    const len = start.distanceTo(anchor);
    // cubic Bézier: leaves the wrist along its axis (never diving under the table) and arrives
    // at the anchor with a gentle sag — always smooth, no kinks
    const c1 = start.clone().addScaledVector(dir, Math.min(0.18, len * 0.2)).add(new THREE.Vector3(0, 0.04, 0));
    if (c1.y < start.y + 0.015) c1.y = start.y + 0.015;
    const c2 = anchor.clone().lerp(start, 0.45).add(this.sag).add(new THREE.Vector3(0, -len * 0.04, 0));
    if (c2.y < 0.01) c2.y = 0.01;
    this.curve.v0.copy(start);
    this.curve.v1.copy(c1);
    this.curve.v2.copy(c2);
    this.curve.v3.copy(anchor);
    const frames = this.curve.computeFrenetFrames(this.seg, false);
    const pos = this.geo.attributes.position as THREE.BufferAttribute;
    const nor = this.geo.attributes.normal as THREE.BufferAttribute;
    const P = new THREE.Vector3();
    const N = new THREE.Vector3();
    for (let i = 0; i <= this.seg; i++) {
      const t = i / this.seg;
      this.curve.getPointAt(t, P);
      const n = frames.normals[i];
      const b = frames.binormals[i];
      const r = this.radius * (i === 0 ? 0.92 : 1);
      for (let j = 0; j <= this.rad; j++) {
        const a = (j / this.rad) * Math.PI * 2;
        N.copy(n).multiplyScalar(Math.cos(a)).addScaledVector(b, Math.sin(a));
        const k = i * (this.rad + 1) + j;
        pos.setXYZ(k, P.x + N.x * r, P.y + N.y * r, P.z + N.z * r);
        nor.setXYZ(k, N.x, N.y, N.z);
      }
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
    this.geo.computeBoundingSphere();
  }
}
