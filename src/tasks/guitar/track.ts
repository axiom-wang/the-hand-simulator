import * as THREE from 'three';
import { clamp01, smoothstep } from '../../core/math';

export type Judge = 'perfect' | 'good' | 'miss';

export interface Target {
  /** beat index from bar 1 beat 1 (0) */
  beat: number;
  /** +1 = downstroke (low E → high e, sweep toward +X), −1 = upstroke */
  dir: 1 | -1;
  judge: Judge | null;
  /** timing error (s), + = late */
  err: number;
  /** wall time the judgement happened (for the flash) */
  at: number;
}

const INK = '#141414';
const MID = '#8C8881';
const ACCENT = '#FF4F1A';

interface Item {
  beat: number;
  obj: THREE.Object3D;
  mat: THREE.MeshBasicMaterial;
  alpha: number;
  kind: 'tick' | 'label' | 'target';
  target?: Target;
}

function labelTexture(text: string) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = INK;
  g.font = '500 40px "IBM Plex Mono", ui-monospace, monospace';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText(text, 6, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * A printed timing strip on the table beside the guitar, like a lead sheet laid flat.
 * Beats scroll toward the player along −Z → +Z and pass a fixed "now" line level with the sound hole.
 * Targets are small arrows pointing the way the hand should sweep (→ downstroke, ← upstroke).
 */
export class BeatTrack {
  readonly group = new THREE.Group();
  private items: Item[] = [];
  private now: THREE.Mesh;
  private nowMat: THREE.MeshBasicMaterial;
  private flashes: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number }[] = [];
  private disposables: { dispose(): void }[] = [];
  private pulse = 0;
  private time = 0;

  constructor(
    private x: number,
    private zNow: number,
    private spb: number,
    opts: { ticks: number[]; bars: number[]; labels: { beat: number; text: string }[]; targets: Target[]; ahead?: number },
  ) {
    const y = 0.0006;
    const basic = (color: string, opacity = 1) => {
      const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
      this.disposables.push(m);
      return m;
    };
    const flat = (w: number, d: number) => {
      const g = new THREE.PlaneGeometry(w, d);
      g.rotateX(-Math.PI / 2);
      this.disposables.push(g);
      return g;
    };
    const ahead = opts.ahead ?? 4.6;
    // rail
    const railLen = ahead * spb + 0.06;
    const rail = new THREE.Mesh(flat(0.0007, railLen), basic(INK, 0.28));
    rail.position.set(x, y, zNow - ahead * spb + railLen / 2);
    rail.renderOrder = 1;
    this.group.add(rail);
    // now line
    this.nowMat = basic(INK, 0.9);
    this.now = new THREE.Mesh(flat(0.064, 0.0012), this.nowMat);
    this.now.position.set(x, y + 0.0001, zNow);
    this.now.renderOrder = 2;
    this.group.add(this.now);
    // ticks & bar lines
    const tickG = flat(0.011, 0.0006);
    const barG = flat(0.026, 0.0008);
    for (const b of opts.ticks) {
      const isBar = opts.bars.includes(b);
      const mat = basic(INK, 1);
      const m = new THREE.Mesh(isBar ? barG : tickG, mat);
      m.renderOrder = 1;
      this.group.add(m);
      this.items.push({ beat: b, obj: m, mat, alpha: b < 0 ? 0.3 : isBar ? 0.75 : 0.45, kind: 'tick' });
    }
    // chord labels
    const texCache = new Map<string, THREE.Texture>();
    const labelG = flat(0.026, 0.013);
    for (const l of opts.labels) {
      let tex = texCache.get(l.text);
      if (!tex) {
        tex = labelTexture(l.text);
        texCache.set(l.text, tex);
        this.disposables.push(tex);
      }
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
      this.disposables.push(mat);
      const m = new THREE.Mesh(labelG, mat);
      m.renderOrder = 1;
      this.group.add(m);
      this.items.push({ beat: l.beat, obj: m, mat, alpha: 0.9, kind: 'label' });
    }
    // targets: arrow heads pointing along the sweep
    const tri = new THREE.Shape();
    tri.moveTo(-0.0042, -0.0036);
    tri.lineTo(0.0046, 0);
    tri.lineTo(-0.0042, 0.0036);
    tri.lineTo(-0.0026, 0);
    tri.closePath();
    const triG = new THREE.ShapeGeometry(tri);
    triG.rotateX(-Math.PI / 2);
    this.disposables.push(triG);
    for (const t of opts.targets) {
      const mat = basic(INK, 1);
      const m = new THREE.Mesh(triG, mat);
      m.rotation.y = t.dir > 0 ? 0 : Math.PI;
      m.renderOrder = 3;
      this.group.add(m);
      this.items.push({ beat: t.beat, obj: m, mat, alpha: 1, kind: 'target', target: t });
    }
    // flash rings (pool)
    const ringG = new THREE.RingGeometry(0.0075, 0.0085, 48);
    ringG.rotateX(-Math.PI / 2);
    this.disposables.push(ringG);
    for (let i = 0; i < 4; i++) {
      const mat = basic(INK, 0);
      const mesh = new THREE.Mesh(ringG, mat);
      mesh.position.set(x, y + 0.0002, zNow);
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.group.add(mesh);
      this.flashes.push({ mesh, mat, t: 1 });
    }
    this.ahead = ahead;
  }
  private ahead: number;

  beat() {
    this.pulse = 1;
  }

  flash(kind: Judge) {
    const f = this.flashes.find((q) => q.t >= 1) ?? this.flashes[0];
    f.t = 0;
    f.mat.color.set(kind === 'perfect' ? INK : kind === 'good' ? MID : ACCENT);
    f.mesh.visible = true;
  }

  /** songBeat: current position in beats (bar 1 beat 1 = 0) */
  update(dt: number, songBeat: number) {
    this.time += dt;
    this.pulse = Math.max(0, this.pulse - dt / 0.16);
    const p = this.pulse * this.pulse;
    this.now.scale.set(1 + 0.08 * p, 1, 1 + 1.6 * p);
    this.nowMat.opacity = 0.75 + 0.25 * p;
    for (const it of this.items) {
      const d = it.beat - songBeat;
      const vis = d > -0.9 && d < this.ahead;
      it.obj.visible = vis;
      if (!vis) continue;
      const fade = smoothstep(this.ahead, this.ahead - 0.7, d) * (d < 0 ? smoothstep(-0.9, -0.1, d) : 1);
      const z = this.zNow - d * this.spb;
      const t = it.target;
      if (t) {
        it.obj.position.set(this.x, 0.0008, z);
        let a = 0.92;
        let s = 1;
        if (t.judge === 'perfect') {
          it.mat.color.set(INK);
          const k = clamp01((this.time - t.at) / 0.25);
          s = 1 + 0.6 * (1 - k) * (1 - k);
        } else if (t.judge === 'good') {
          it.mat.color.set(MID);
        } else if (t.judge === 'miss') {
          it.mat.color.set(ACCENT);
          a = 0.85;
          s = 0.8;
        } else {
          it.mat.color.set(INK);
        }
        it.obj.scale.setScalar(s);
        it.mat.opacity = a * fade;
      } else if (it.kind === 'label') {
        it.obj.position.set(this.x - 0.03, 0.0006, z + 0.0005);
        it.mat.opacity = it.alpha * fade;
      } else {
        it.obj.position.set(this.x, 0.0006, z);
        it.mat.opacity = it.alpha * fade;
      }
    }
    for (const f of this.flashes) {
      if (f.t >= 1) continue;
      f.t = Math.min(1, f.t + dt / 0.35);
      const e = 1 - Math.pow(1 - f.t, 3);
      f.mesh.scale.setScalar(1 + 1.8 * e);
      f.mat.opacity = 0.8 * (1 - f.t);
      if (f.t >= 1) f.mesh.visible = false;
    }
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.group.removeFromParent();
  }
}
