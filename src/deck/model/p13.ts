// 结尾 · 人把经验交到机器手里 (P13 ★). Design: 01_产品/模型公司客户介绍PPT_3D设计方案.md 第五节 P13.
//
// Close-up: the 人手虚影 reaches in from the upper left (fingertip_reach), Prima 1 from the lower right
// with its index extended; slowly, fingertips meet. A ring of orange light expands from the contact. Then
// the picture fades (studio-colour veil) to the three products together under the P1 lighting, with
// "您的模型，我们的手。", the contact block of the general P14 and one endorsement line.
import * as T from 'three';
import type { Page } from '../pages';
import { ORANGE, ease } from '../engine';
import { glowDot, preloadModelKit, retargetReady, robotHandFrame, useGhosts, whenLoaded } from './kit';
import './p13.css';

type V3 = [number, number, number];
const C = new T.Vector3(0, .2, 0);                       // contact point
const DG = new T.Vector3(1, -.42, -.12).normalize();     // ghost index direction (down-right)
const DP = new T.Vector3(-1, .5, .1).normalize();        // Prima 1 index direction (up-left)
const GAP = .0025;                                       // each fingertip stops this short of C
const CLOSE = { target: [0, .2, 0] as V3, az: 0, el: .05, dist: .55, shift: 0 };
const LINEUP_PLACES = { flex2: { pos: [-.52, 0, .3] as V3 }, prima1: { pos: [-.12, 0, .38] as V3 }, synca: { pos: [.42, 0, -.3] as V3 } };
const LINEUP = { target: [.06, .36, 0] as V3, az: .05, el: .1, dist: 3.4, shift: 400 };

// timeline (seconds after t0)
const APPROACH = [.4, 4.6], POINT = [.4, 2.4], REACH = 1.0, TOUCH = 4.6, VEIL = 7.3, SWITCH = 7.95, TEXT = 8.4;

/** Hand frame basis: Y along the fingers, Z out of the palm (bent toward `palm`), X = Y × Z. */
function basis(y: T.Vector3, palm: T.Vector3) {
  const Y = y.clone().normalize();
  const Z = palm.clone().addScaledVector(Y, -palm.dot(Y)).normalize();
  const X = Y.clone().cross(Z);
  return new T.Matrix4().makeBasis(X, Y, Z);
}
const OPEN = { TH5: .17, TH3: .13, TH1: .16, FF4: .09, FF2: .11, FF1: .09, MF4: .13, MF2: .15, MF1: .13, RF4: .16, RF2: .18, RF1: .16, LF4: .2, LF2: .24, LF1: .2 };
const POINTING = { TH5: 1.05, TH3: .62, TH1: .55, FF4: .04, FF2: .06, FF1: .05, MF4: 1.3, MF2: 1.55, MF1: 1.2, RF4: 1.38, RF2: 1.6, RF1: 1.25, LF4: 1.45, LF2: 1.65, LF1: 1.3 };

const ringGeo = new T.RingGeometry(.93, 1, 96);

export const p13: Page = {
  id: 'm-p13', chapter: '0', title: '结尾 · 人把经验交到机器手里', theme: 'brand',
  notes: '指尖相触时不说话，等橙色光圈散开、三款产品同台。\n然后一句："您的模型，我们的手。"\n收在下一步：先给评测样机，在您的平台上用您的基准对测；数据和模型，我们愿意一起做。最后一行背书：杭州新八骏里唯一的具身智能企业；今年参加了 ICRA、IROS、WAIC、WRC。',
  html: c => `<div class="m13-veil"></div>
    <div class="col m13-end">
      <h1 data-at="0">您的模型，<br>我们的手。</h1>
      <p class="trust" data-at=".6">杭州新八骏，其中唯一的具身智能企业 ｜ 2026 年参加 ICRA、IROS、WAIC、WRC 等展会</p>
      <div class="contact" data-at="1">
        <div class="qr">${c.contact.qr ? `<img src="${c.contact.qr}" alt="二维码">` : '二维码'}</div>
        <div><b>${c.contact.name}</b><span>${c.contact.title}</span><span>${c.contact.phone}</span><span>${c.contact.email}</span></div>
      </div></div>`,
  enter(c) {
    const { flex2, prima1: p, synca } = c.a;
    const veil = c.layer.querySelector<HTMLElement>('.m13-veil')!;
    c.textStart = 1e9;
    c.look({ ...CLOSE, dist: .52 }, 0);
    c.look(CLOSE, 6);
    c.cast({ prima1: { pos: [.4, 0, 0] } }, 0);
    p.set({}); p.holder.visible = false;
    c.exit(() => { p.frozen = false; p.holder.quaternion.identity(); });

    const lineup = () => {
      c.cast(LINEUP_PLACES, 0);
      p.frozen = false; p.holder.quaternion.identity(); p.holder.position.set(...LINEUP_PLACES.prima1.pos);
      for (const x of [flex2, p, synca]) x.set({});
      flex2.play([]); p.play([]); synca.play([], { name: 'workspace_sweep', rate: .4 });
      c.look({ ...LINEUP, dist: 3.0, el: .08 }, 0);
      c.look(LINEUP, 9);
    };
    let started = false;
    c.at(12, () => { if (!started) { lineup(); c.textStart = c.t; } }); // assets never arrived: still end on the lineup

    whenLoaded(c, [retargetReady('prima1') ? true : undefined], () => preloadModelKit().then(() => [true]), () =>
    useGhosts(c, [{ side: 'right' }], ([g]) => {
      started = true;
      const t0 = c.t;
      c.textStart = t0 + TEXT;
      // ── Prima 1: pointing pose, orientation so its index runs along DP with the palm up toward the camera
      p.frozen = true;
      const setPose = (k: number) => {
        const q: Record<string, number> = {};
        for (const [j, v] of Object.entries(POINTING)) q[j] = T.MathUtils.lerp(OPEN[j as keyof typeof OPEN], v, k);
        p.rig.control.setPose(q); Object.assign(p.rig.control.values, p.rig.control.targets); p.rig.control.update(0);
      };
      setPose(1);
      p.holder.position.set(0, 0, 0); p.holder.quaternion.identity(); p.holder.updateMatrixWorld(true);
      const R0 = new T.Matrix4().extractRotation(robotHandFrame(p));
      const Q = new T.Quaternion().setFromRotationMatrix(basis(DP, new T.Vector3(0, 1, .7)).multiply(R0.transpose()));
      p.holder.quaternion.copy(Q); p.holder.updateMatrixWorld(true);
      const tipNode = p.rig.root.getObjectByName('FF1_tip')!;
      const pFinal = C.clone().addScaledVector(DP, -GAP).sub(tipNode.getWorldPosition(new T.Vector3()));
      // ── ghost: holder frame along DG, palm turned down toward the camera; fingertip_reach ends at C
      const Qg = new T.Quaternion().setFromRotationMatrix(basis(DG, new T.Vector3(0, -1, .8)));
      g.holder.quaternion.copy(Qg);
      g.player.hold('fingertip_reach', g.player.duration('fingertip_reach'));
      g.setPose(g.player.pose);
      g.holder.position.set(0, 0, 0);
      const gFinal = C.clone().addScaledVector(DG, -GAP).sub(g.joint('index-finger-tip'));
      g.player.hold('fingertip_reach', 0); g.setPose(g.player.pose);
      g.skin = 0; g.skeleton = 0; g.jointDots = 0;
      let reaching = false, switched = false, veiled = false;

      // ── contact light
      const dot = c.add(glowDot(.0035)); dot.position.copy(C);
      const rings = [0, .45].map(delay => {
        const m = new T.Mesh(ringGeo, new T.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
        m.renderOrder = 13; m.position.copy(C); m.userData.delay = delay; c.add(m);
        c.exit(() => (m.material as T.Material).dispose());
        return m;
      });

      c.every(dt => {
        const t = c.t - t0;
        if (!switched) {
          const k = ease(T.MathUtils.smoothstep(t, APPROACH[0], APPROACH[1]) ** .8);
          setPose(T.MathUtils.smoothstep(t, POINT[0], POINT[1]));
          p.holder.position.copy(pFinal).addScaledVector(DP, -.11 * (1 - k));
          p.holder.quaternion.copy(Q);
          p.holder.visible = true;
          g.holder.position.copy(gFinal).addScaledVector(DG, -.065 * (1 - k));
          const gin = T.MathUtils.smoothstep(t, 0, 1.3);
          g.skin = .7 * gin; g.skeleton = .85 * gin; g.jointDots = .85 * gin;
          if (!reaching && t >= REACH) { reaching = true; g.play('fingertip_reach', { idle: null, blend: .2 }); }
          g.update(dt);
        }
        // contact glow + expanding rings
        const touch = t - TOUCH;
        dot.scale.setScalar(Math.max(1e-4, T.MathUtils.smoothstep(touch, 0, .35) * (1 - T.MathUtils.smoothstep(t, VEIL, SWITCH))));
        for (const r of rings) {
          const u = T.MathUtils.clamp((touch - r.userData.delay) / 1.8, 0, 1);
          r.visible = touch > r.userData.delay && u < 1 && !switched;
          r.scale.setScalar(.004 + .085 * (1 - (1 - u) ** 3));
          (r.material as T.MeshBasicMaterial).opacity = .85 * (1 - u) ** 1.5;
          r.quaternion.copy(c.stage.camera.quaternion);
        }
        if (!veiled && t >= VEIL) { veiled = true; veil.classList.add('on'); }
        if (!switched && t >= SWITCH) {
          switched = true;
          g.holder.visible = false;
          lineup();
          veil.classList.remove('on');
        }
      });
    }));
  },
};
