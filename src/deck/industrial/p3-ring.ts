// P3 先说清楚，再让您投入. Flex 2 in the middle of a ring of eight small scenes.
// Four are solid and lit (worth validating first); four are grey wireframe (one
// hand alone cannot do them today), each with one physical cue for "why".
// The presenter steps the camera round the ring, one scene per key press.
// Sizes of the error sphere and force columns show relations only: no numbers.
import * as T from 'three';
import type { Ctx, Page } from '../pages';
import { type Actor, ORANGE } from '../engine';
import { sample } from '../../xynova/studio-rig';
import { MAT, workpiece, tote, box, shadows, ghostMaterial, ghostOf, wireframe, glowRing, orangeGlow, sstep, lerp, WIRE } from './kit';

const R = .95;
interface Station { key: string; name: string; sub?: string; solid: boolean }
const STATIONS: Station[] = [
  { key: 'sort', name: '分拣', solid: true },
  { key: 'load', name: '上下料', solid: true },
  { key: 'fragile', name: '轻拿易碎件', solid: true },
  { key: 'teach', name: '示教和数据采集', solid: true },
  { key: 'insert', name: '精密插装', sub: '要和视觉、机械臂、工装一起做', solid: false },
  { key: 'press', name: '压装、成型', sub: '需要的力远大于一只手', solid: false },
  { key: 'dust', name: '粉尘、潮湿', sub: 'Flex 2 主体 IP30', solid: false },
  { key: 'speed', name: '极限节拍', solid: false },
];
const angle = (i: number) => T.MathUtils.degToRad(-157.5 + 45 * i);

export const p3: Page = {
  id: 'i3', chapter: '3', title: '先说清楚，再让您投入', beats: 9,
  notes: '每按一次，镜头转到下一个小场景。左半圈四个亮着的，是现在适合先验证的；右半圈四个线框，是单靠一只手今天还做不到的。\n精密插装：误差球比孔的间隙大，引脚碰到孔边；加上相机、机械臂、工装，误差球缩小，才插得进去。误差球不标数字。\n讲完线框那半圈："这些不是说永远做不了，而是今天不能拿一只手单独去做。您的工位能不能做，我们看了现场、让研发评估以后再给结论。"\n最后一下镜头拉高，看到左半圈亮、右半圈暗。',
  html: () => `<div class="col narrow">
      <p class="kicker"><i></i>03<span>/</span>边界</p>
      <h1 data-at="0">先说清楚<br>再让您投入</h1>
      <div data-beat-hide="5"><p class="desc" data-at=".5"><b class="hl">亮着的</b>：适合先验证<br><b class="hl">线框的</b>：单靠一只手，今天还做不到</p></div>
      <div data-beat="5"><p class="desc" data-at="0">这些不是永远做不了，<br>而是今天不能只靠一只手。</p></div>
    </div>
    <p class="src"><span>场景、误差球和力柱均为示意，只表示大小关系</span><em>示意</em></p>`,
  enter(c) { buildRing(c); },
  beat(c, n) { (c as Ctx & { p3Go?: (n: number) => void }).p3Go?.(n); },
};

/** Set a rig to a clip pose and clone it as a translucent ghost. */
function ghost(a: Actor, clip: string, time: number, mat: T.Material, extra?: (clone: T.Object3D) => void) {
  const rig = a.rig;
  const pose = sample(rig.data.clips[clip], time);
  rig.control.setPose(pose); Object.assign(rig.control.values, rig.control.targets); rig.control.update(0);
  rig.root.updateMatrixWorld(true);
  const g = ghostOf(rig.root, mat);
  extra?.(g);
  const holder = new T.Group(); holder.add(g);
  return holder;
}

function buildRing(c: Ctx) {
  const f = c.a.flex2;
  c.cast({ flex2: { pos: [0, 0, 0] } }, 1.2);
  f.set({}); f.play([]);
  const root = c.add(new T.Group());
  const ghostMat = ghostMaterial(0xffffff, .5);
  const ghostWire = new T.MeshBasicMaterial({ color: 0x9a9994, wireframe: true, transparent: true, opacity: .25 });

  // Ghost poses, cut from the real rig (clips are restored by the actor next frame).
  const gFist = () => ghost(f, 'grasp_power', 2.5, ghostMat);
  const gOpen = () => ghost(f, 'open_sequence', 3, ghostMat);
  const tactileNames = new Set(f.tactile.map(m => m.name));
  const gEgg = ghost(f, 'grasp_egg', 2.5, ghostMat, cl => {
    cl.traverse(o => { if (o instanceof T.Mesh && tactileNames.has(o.name)) { o.visible = true; o.material = orangeGlow(.75); } });
    const pl = f.rig.data.clips.grasp_egg.placement!;
    const egg = new T.Mesh(new T.SphereGeometry(.021, 32, 24).scale(1.18, .95, 1), new T.MeshStandardMaterial({ color: 0xf1e6d6, roughness: .6 }));
    cl.getObjectByName(pl.parent)!.add(egg); egg.position.set(...pl.translation);
  });

  const stations: { group: T.Group; tick: (t: number, active: boolean) => void; label: HTMLElement; onArrive?: () => void }[] = [];
  STATIONS.forEach((st, i) => {
    const th = angle(i);
    const group = new T.Group();
    group.position.set(R * Math.sin(th), 0, R * Math.cos(th));
    group.rotation.y = th;
    root.add(group);
    const disc = new T.Mesh(new T.CylinderGeometry(.27, .28, .02, 72), st.solid ? MAT.paper : MAT.light);
    disc.position.y = .01;
    if (st.solid) { group.add(shadows(disc)); const ring = glowRing(.283, 0xffffff); ring.position.y = .021; group.add(ring); }
    else { group.add(wireframe(new T.Group().add(disc), 40)); }
    const built = BUILD[st.key](group, { gFist, gOpen, gEgg, ghostMat, ghostWire, f, c });
    const anchor = c.add(new T.Object3D(), group); anchor.position.set(0, built.labelY ?? .42, 0);
    const label = c.label(anchor, `${st.name}${st.sub ? `<small>${st.sub}</small>` : ''}`, 'ring' + (st.solid ? '' : ' no'));
    stations.push({ group, label, tick: built.tick, onArrive: built.onArrive });
  });

  let current = -1;
  c.look({ target: [0, .05, .1], az: -.15, el: .7, dist: 5, shift: 330 }, 0);
  c.look({ target: [0, .1, .05], az: .1, el: .55, dist: 4.4, shift: 330 }, 2.4);
  c.textStart = 1;
  (c as Ctx & { p3Go?: (n: number) => void }).p3Go = n => {
    if (n >= 1 && n <= 8) {
      current = n - 1;
      const th = angle(current), st = stations[current];
      const p = st.group.position;
      c.look({ target: [p.x, .17, p.z], az: th + .3, el: .4, dist: 1.7, shift: 330 }, 1.6);
      st.onArrive?.();
      if (STATIONS[current].key === 'teach') f.play(['gestures', 'gestures'], 'idle_breath'); else f.play([]);
    } else {
      current = -1; f.play([]);
      c.look({ target: [0, 0, 0], az: -.35, el: 1.1, dist: 4.6, shift: 330 }, 2.4);
    }
    // At a stop only that scene's label shows; in the overviews all of them do.
    stations.forEach((s, i) => s.label.classList.toggle('off', current >= 0 && i !== current));
  };

  c.every(() => { stations.forEach((s, i) => s.tick(c.t, i === current)); });
}

interface Kit { gFist: () => T.Group; gOpen: () => T.Group; gEgg: T.Group; ghostMat: T.Material; ghostWire: T.Material; f: Actor; c: Ctx }
type Built = { tick: (t: number, active: boolean) => void; labelY?: number; onArrive?: () => void };

const BUILD: Record<string, (g: T.Group, k: Kit) => Built> = {
  // Two totes; a ghost hand carries a part from one to the other.
  sort(g, k) {
    const a = tote(.16, .055, .13), b = tote(.16, .055, .13);
    a.position.set(-.1, .02, .02); b.position.set(.1, .02, .02); g.add(a, b);
    for (const [j, w] of (['block', 'cylinder', 'box'] as const).entries()) { const p = workpiece(w); p.position.set(-.13 + j * .03, .045, .02 + (j % 2) * .03); g.add(p); }
    const part = workpiece('lbracket', MAT.wood); g.add(part);
    const hand = k.gFist(); hand.scale.setScalar(.5); hand.rotation.x = Math.PI; g.add(hand);
    return {
      tick(t) {
        const u = (t % 3.2) / 3.2, s = sstep(u, .15, .75);
        const x = lerp(-.1, .1, s), y = .07 + Math.sin(s * Math.PI) * .09 + (u < .15 ? (1 - u / .15) * .02 : u > .75 ? (u - .75) * .08 : 0);
        hand.position.set(x, y + .2, .02);
        part.position.set(x, y + .012, .02); part.visible = u < .92;
      },
    };
  },
  // A generic machine; the door opens, a ghost hand puts a part in, the door closes.
  load(g, k) {
    const body = box(.24, .2, .16, MAT.white, .008); body.position.set(0, .12, -.07); g.add(shadows(body));
    const win = box(.16, .1, .005, MAT.graphite); win.position.set(0, .14, .012); g.add(win);
    const door = box(.17, .11, .008, MAT.light, .003); door.position.set(0, .14, .02); g.add(shadows(door));
    const tray = box(.1, .01, .06, MAT.light); tray.position.set(.13, .03, .12); g.add(shadows(tray));
    const part = workpiece('cylinder', MAT.wood); g.add(part);
    const hand = k.gFist(); hand.scale.setScalar(.5); hand.rotation.set(Math.PI / 2, 0, 0); g.add(hand);
    return {
      tick(t) {
        const u = (t % 4.4) / 4.4;
        door.position.y = .14 + .11 * (sstep(u, .05, .2) - sstep(u, .75, .9));
        const s = sstep(u, .2, .62), back = sstep(u, .62, .8);
        const p = new T.Vector3(lerp(.13, 0, s), lerp(.05, .14, s), lerp(.12, -.04, s));
        part.position.copy(p); part.visible = u < .95;
        const hp = p.clone().add(new T.Vector3(0, .0, .12 * 1));
        if (back > 0) hp.z += back * .15;
        hand.position.copy(hp); hand.visible = u > .12 && u < .86;
      },
    };
  },
  // A ghost hand holding an egg; its tactile zones glow.
  fragile(g, k) {
    const hand = k.gEgg; hand.scale.setScalar(.55); hand.position.set(0, .03, 0); hand.rotation.y = -Math.PI * .48 + .6; g.add(hand);
    return { tick(t) { hand.position.y = .035 + .012 * Math.sin(t * 1.6); }, labelY: .36 };
  },
  // A stylised human hand drives Flex 2 (the real one in the middle mirrors it).
  teach(g, k) {
    const hand = mannequin(); hand.position.set(0, .07, .04); hand.scale.setScalar(1.25); g.add(hand);
    // pulses from the human hand to the robot hand in the centre
    const center = new T.Vector3();
    const dots = [0, 1, 2, 3].map(() => { const d = new T.Mesh(new T.SphereGeometry(.006, 12, 8), new T.MeshBasicMaterial({ color: ORANGE })); k.c.add(d); return d; });
    const line = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]), new T.LineDashedMaterial({ color: ORANGE, dashSize: .02, gapSize: .015, transparent: true, opacity: .7 }));
    k.c.add(line);
    const from = new T.Vector3(), to = new T.Vector3();
    return {
      tick(t, active) {
        const v = k.f.rig.control.values;
        hand.userData.pose(v);
        hand.getWorldPosition(from); from.y += .1;
        k.f.holder.getWorldPosition(center); to.copy(center).setY(.3);
        line.geometry.setFromPoints([from, to]); line.computeLineDistances();
        line.visible = active;
        dots.forEach((d, i) => { const u = ((t * .6) + i / dots.length) % 1; d.position.lerpVectors(from, to, u); d.visible = active; });
      },
      labelY: .5,
    };
  },
  // Pin over a hole: the error sphere is wider than the clearance, so the pin hits
  // the edge. Camera, arm and fixture join one by one and the sphere shrinks.
  insert(g, k) {
    const s = new T.Group(); g.add(s);
    const hole = .022, W = .14, Hh = .05;
    const blk = new T.Group();
    for (const [x, z, w, d] of [[-(W + hole) / 4, 0, (W - hole) / 2, W], [(W + hole) / 4, 0, (W - hole) / 2, W], [0, -(W + hole) / 4, hole, (W - hole) / 2], [0, (W + hole) / 4, hole, (W - hole) / 2]] as const) {
      const b = box(w, Hh, d, MAT.light); b.position.set(x, .02 + Hh / 2, z); blk.add(b);
    }
    s.add(wireframe(blk, 30));
    const pin = wireframe(new T.Group().add(new T.Mesh(new T.CylinderGeometry(.0085, .0085, .09, 24), MAT.light)), 30);
    s.add(pin);
    const sphere = new T.Mesh(new T.SphereGeometry(.03, 32, 20), new T.MeshBasicMaterial({ color: 0xffb08a, transparent: true, opacity: .32, depthWrite: false }));
    s.add(sphere);
    // helpers, wireframe
    const cam = wireframe(new T.Group().add(box(.05, .035, .04, MAT.light), (() => { const l = new T.Mesh(new T.CylinderGeometry(.012, .012, .02, 20).rotateX(Math.PI / 2), MAT.light); l.position.z = .028; return l; })()), 30);
    cam.position.set(-.16, .2, 0); cam.lookAt(0, .07, 0);
    const armG = new T.Group();
    const a1 = box(.03, .16, .03, MAT.light); a1.position.set(.17, .1, -.04);
    const a2 = box(.13, .025, .025, MAT.light); a2.position.set(.11, .18, -.04);
    armG.add(a1, a2); wireframe(armG, 30);
    const fix = wireframe(new T.Group().add(...[-1, 1].map(sx => { const b = box(.02, .03, .1, MAT.light); b.position.set(sx * .055, .085, 0); return b; })), 30);
    const helpers = [cam, armG, fix];
    helpers.forEach(h => { h.visible = false; s.add(h); });
    const tags = ['相机', '机械臂', '工装'].map((txt, i) => { const a = k.c.add(new T.Object3D(), helpers[i]); a.position.y = .06; return k.c.label(a, txt, 'tiny'); });
    let t0 = -99;
    return {
      onArrive() { t0 = k.c.t; },
      tick(t, active) {
        // 0–3 s: miss; then each helper (2.2 s each) shrinks the sphere; finally the pin goes in.
        // Until the camera arrives, the pin just keeps missing.
        const u = t0 < 0 ? t : t - t0 - 1.4;
        const stage = t0 < 0 || u < 2.6 ? 0 : Math.min(3, Math.floor((u - 2.6) / 2.2) + 1);
        helpers.forEach((h, i) => { h.visible = i < stage; });
        tags.forEach((el, i) => { el.style.opacity = active && i < stage ? '1' : '0'; });
        const radius = [.03, .022, .015, .009][stage];
        const r = lerp(sphere.scale.x * .03, radius, .08) / .03;
        sphere.scale.setScalar(r);
        const off = stage === 3 ? 0 : .016;
        const cyc = stage === 3 ? Math.min(1, Math.max(0, (u - 2.6 - 2 * 2.2) / 1.6)) : ((Math.max(0, u) % 2.2) / 2.2);
        const top = .02 + Hh;
        let tipY: number;
        if (stage === 3) tipY = lerp(top + .06, top - .035, sstep(cyc, .1, .8));
        else { const d = sstep(cyc, .1, .45) - sstep(cyc, .6, .95); tipY = lerp(top + .06, top + .0015, d); }
        pin.position.set(off, tipY + .045, 0);
        sphere.position.set(off, tipY, 0);
      },
      labelY: .36,
    };
  },
  // Required force (tall) vs what a hand gives (short).
  press(g, k) {
    const anvil = wireframe(new T.Group().add(box(.14, .06, .12, MAT.light)), 30); anvil.position.y = .05; g.add(anvil);
    const head = wireframe(new T.Group().add(box(.1, .05, .1, MAT.light), (() => { const r = new T.Mesh(new T.CylinderGeometry(.012, .012, .18, 16), MAT.light); r.position.y = .11; return r; })()), 30);
    g.add(head);
    const col = (color: number, opacity: number) => { const m = new T.Mesh(new T.BoxGeometry(.04, 1, .04).translate(0, .5, 0), new T.MeshBasicMaterial({ color, transparent: true, opacity })); return m; };
    const need = col(ORANGE, .78), have = col(0xbdbcb7, .9);
    need.position.set(.13, .02, .06); have.position.set(.19, .02, .06); g.add(need, have);
    const tag = (col: T.Mesh, txt: string) => { const a = k.c.add(new T.Object3D(), col); a.position.y = 1.08; return k.c.label(a, txt, 'tiny'); };
    const tags = [tag(need, '需要的力'), tag(have, '一只手')];
    let t0 = -99;
    return {
      onArrive() { t0 = k.c.t; },
      tick(t, active) {
        const u = t - t0;
        need.scale.y = Math.max(.001, .36 * sstep(u, .8, 2.4));
        have.scale.y = Math.max(.001, .07 * sstep(u, .8, 1.6));
        tags[0].style.opacity = active && u > 2 ? '1' : '0';
        tags[1].style.opacity = active && u > 1.4 ? '1' : '0';
        head.position.y = .16 + .03 * Math.sin(t * 2);
      },
      labelY: .48,
    };
  },
  // Dust and mist drift through a translucent shell around the hand.
  dust(g, k) {
    const hand = k.gOpen(); hand.scale.setScalar(.42); hand.position.y = .02; hand.rotation.y = -Math.PI * .48 + .5; g.add(hand);
    hand.traverse(o => { if (o instanceof T.Mesh) o.material = k.ghostWire; });
    const shell = new T.Mesh(new T.SphereGeometry(.17, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), new T.MeshBasicMaterial({ color: 0xb8b7b2, transparent: true, opacity: .12, depthWrite: false, side: T.DoubleSide }));
    shell.position.y = .02; g.add(shell);
    const shellWire = new T.LineSegments(new T.EdgesGeometry(new T.SphereGeometry(.17, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), 1), WIRE); shellWire.position.y = .02; g.add(shellWire);
    const N = 420, pos = new Float32Array(N * 3), seed: number[] = [];
    for (let i = 0; i < N; i++) seed.push(Math.random(), Math.random(), Math.random());
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    const pts = new T.Points(geo, new T.PointsMaterial({ color: 0x8a8984, size: .006, transparent: true, opacity: .75, depthWrite: false }));
    g.add(pts);
    return {
      tick(t) {
        for (let i = 0; i < N; i++) {
          const a = seed[i * 3] * Math.PI * 2 + t * (.25 + seed[i * 3 + 1] * .35), r = .05 + seed[i * 3 + 2] * .23;
          pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 2] = Math.sin(a) * r;
          pos[i * 3 + 1] = .03 + ((seed[i * 3 + 1] * .3 + t * .02 * (1 + seed[i * 3])) % .3);
        }
        geo.attributes.position.needsUpdate = true;
      },
      labelY: .4,
    };
  },
  // A metronome swings fast; the hand opens and closes at its own slower pace.
  speed(g, k) {
    const met = new T.Group(); met.position.set(-.1, .02, 0); g.add(met);
    const bodyG = new T.Mesh(new T.CylinderGeometry(.025, .055, .16, 4).rotateY(Math.PI / 4).translate(0, .08, 0), MAT.light);
    met.add(wireframe(new T.Group().add(bodyG), 20));
    const armM = new T.Group(); armM.position.set(0, .03, .03); met.add(armM);
    armM.add(wireframe(new T.Group().add(box(.004, .17, .004, MAT.light).translateY(.085), box(.016, .016, .01, MAT.light).translateY(.13)), 20));
    const open = k.gOpen(), fist = k.gFist();
    for (const h of [open, fist]) {
      h.scale.setScalar(.45); h.position.set(.1, .02, 0); h.rotation.y = -Math.PI * .48 + .4; g.add(h);
      h.traverse(o => { if (o instanceof T.Mesh) o.material = k.ghostWire; });
    }
    return {
      tick(t) {
        armM.rotation.z = Math.sin(t * 11) * .55;
        const closed = Math.sin(t * 2.2) > 0;
        open.visible = !closed; fist.visible = closed;
      },
      labelY: .4,
    };
  },
};

/** A simple stylised human hand (palm + capsule fingers) posed from Flex 2 joint values. */
function mannequin() {
  const mat = new T.MeshStandardMaterial({ color: 0xe9dfd2, roughness: .75, transparent: true, opacity: .85 });
  const g = new T.Group();
  const palm = new T.Mesh(new T.BoxGeometry(.075, .085, .022).translate(0, .0425, 0), mat); g.add(palm);
  type Finger = { segs: T.Group[]; names: string[] };
  const fingers: Finger[] = [];
  const spec: [string, number, number[]][] = [['FF', -.027, [.034, .022, .018]], ['MF', -.009, [.037, .024, .019]], ['RF', .009, [.034, .022, .018]], ['LF', .027, [.027, .018, .015]]];
  const seg = (len: number) => { const s = new T.Group(); const m = new T.Mesh(new T.CapsuleGeometry(.0078, len - .0156, 4, 10).translate(0, len / 2, 0), mat); s.add(m); return s; };
  for (const [name, x, lens] of spec) {
    let parent: T.Object3D = palm, y = .085;
    const segs: T.Group[] = [];
    for (const len of lens) { const s = seg(len); s.position.set(parent === palm ? x : 0, y, 0); parent.add(s); segs.push(s); parent = s; y = len; }
    fingers.push({ segs, names: [name + '3', name + '2', name + '1'] });
  }
  // thumb
  const thumbBase = new T.Group(); thumbBase.position.set(-.04, .02, .005); thumbBase.rotation.z = .9; palm.add(thumbBase);
  const tsegs: T.Group[] = []; let tp: T.Object3D = thumbBase; let ty = 0;
  for (const len of [.032, .026, .02]) { const s = seg(len); s.position.y = ty; tp.add(s); tsegs.push(s); tp = s; ty = len; }
  fingers.push({ segs: tsegs, names: ['TH3', 'TH2', 'TH1'] });
  g.userData.pose = (v: Record<string, number>) => {
    for (const fg of fingers) fg.segs.forEach((s, i) => { s.rotation.x = (v[fg.names[i]] ?? 0) * .9; });
    thumbBase.rotation.y = -(v.TH4 ?? 0) * .5;
  };
  shadows(g);
  return g;
}
