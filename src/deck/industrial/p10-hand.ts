// A translucent human hand for P10's teach-and-collect beat: capsules on a simple
// joint chain, driven by the same joint angles as Flex 2 (the built-in gesture
// recording). Local frame: origin at the wrist, +y along the fingers, +z towards
// the palm side (fingers flex towards +z), +x towards the thumb.
import * as T from 'three';

type Angles = Record<string, number>;
const FINGERS: { id: string; x: number; lens: [number, number, number]; base: number }[] = [
  { id: 'FF', x: .029, lens: [.046, .027, .022], base: .094 },
  { id: 'MF', x: .009, lens: [.051, .031, .024], base: .097 },
  { id: 'RF', x: -.011, lens: [.047, .029, .022], base: .094 },
  { id: 'LF', x: -.03, lens: [.037, .022, .019], base: .088 },
];

export class HumanHand {
  readonly group = new T.Group();
  readonly wrist = new T.Object3D();
  private joints: Record<string, T.Group[]> = {};
  private thumbBase = new T.Group();
  readonly mat: T.MeshStandardMaterial;

  constructor(opacity = .38) {
    this.mat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: .35, metalness: 0, transparent: true, opacity, depthWrite: false, emissive: 0xffffff, emissiveIntensity: .12 });
    const m = this.mat;
    const seg = (r: number, len: number) => { const s = new T.Mesh(new T.CapsuleGeometry(r, Math.max(.001, len - 2 * r), 6, 14), m); s.position.y = len / 2; s.renderOrder = 5; return s; };
    // Forearm stub and palm.
    const arm = new T.Mesh(new T.CapsuleGeometry(.026, .09, 6, 16), m); arm.position.y = -.06; arm.scale.z = .75; arm.renderOrder = 5;
    const palm = new T.Mesh(new T.CapsuleGeometry(.036, .05, 6, 18), m); palm.position.y = .05; palm.scale.set(1.2, 1, .42); palm.renderOrder = 5;
    this.group.add(arm, palm, this.wrist);
    for (const f of FINGERS) {
      const chain: T.Group[] = [];
      let parent: T.Object3D = this.group;
      f.lens.forEach((len, i) => {
        const j = new T.Group();
        if (i === 0) j.position.set(f.x, f.base, .002); else j.position.y = f.lens[i - 1];
        j.add(seg(i === 0 ? .0095 : i === 1 ? .0088 : .008, len));
        parent.add(j); parent = j; chain.push(j);
      });
      this.joints[f.id] = chain;
    }
    // Thumb: from the base of the palm, out to the thumb side.
    this.thumbBase.position.set(.03, .018, .012);
    this.group.add(this.thumbBase);
    const tl = [.044, .032, .026];
    let parent: T.Object3D = this.thumbBase;
    const chain: T.Group[] = [];
    tl.forEach((len, i) => {
      const j = new T.Group(); if (i > 0) j.position.y = tl[i - 1];
      j.add(seg(i === 0 ? .013 : i === 1 ? .0105 : .0095, len));
      parent.add(j); parent = j; chain.push(j);
    });
    this.joints.TH = chain;
    this.set({});
  }

  /** Flex 2 joint angles (radians, its own names) → hand pose. */
  set(a: Angles) {
    const g = (k: string) => a[k] ?? 0;
    for (const f of FINGERS) {
      const [mcp, pip, dip] = this.joints[f.id];
      const abd = f.id === 'LF' ? g('LF4') + g('LF5') * .5 : g(f.id + '4');
      mcp.rotation.set(g(f.id + '3'), 0, (f.id === 'FF' ? 1 : f.id === 'MF' ? .2 : -1) * Math.abs(abd) * .6, 'ZXY');
      pip.rotation.set(g(f.id + '2'), 0, 0);
      dip.rotation.set(g(f.id + '2') * .8, 0, 0);
    }
    // Thumb: TH4 swings it across the palm, TH3 lifts it, TH2/TH1 bend it.
    const [t0, t1, t2] = this.joints.TH;
    this.thumbBase.rotation.set(.35 + g('TH3') * .6, -.25 - g('TH4') * .9, -.75 + g('TH4') * .35, 'YXZ');
    t0.rotation.set(g('TH4') * .25, 0, 0);
    t1.rotation.set(g('TH2') * .9, 0, 0);
    t2.rotation.set(g('TH1') * .9, 0, 0);
  }
}
