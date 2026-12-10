// 集成 · 换一双手，您的平台不用动. Design: 01_产品/模型公司客户介绍PPT_3D设计方案.md 第五节 P11.
// A generic, unbranded dual-arm platform with neutral grippers on both flanges. The grippers open,
// slide off and lift away; a pair of Prima 1 (left + right) come down, line up with the flanges and
// screw on with a short twist; fingertips light up orange; then interface tags float in, each with a
// thin line to a wrist: CAN FD · EtherCAT · SDK · ROS 1/2 · URDF · MuJoCo / Isaac Lab.
import * as T from 'three';
import type { Page, Ctx } from '../pages';
import type { Actor } from '../engine';
import { ease, smooth } from '../engine';
import { glowDot, lineMaterial, polyline, robotHandFrame, setLinePoints, useHands } from './kit';
import { loadProp, propNow, disposeTree } from './hall';
import './p11.css';

/** Tag anchors (world) and the wrist they point to ('L' = robot left = +X, viewer's right). */
const TAGS: { text: string; at: [number, number, number]; to: 'L' | 'R'; t: number }[] = [
  { text: 'CAN FD', at: [.56, 1.0, .5], to: 'L', t: 0 },
  { text: 'EtherCAT', at: [.6, .84, .5], to: 'L', t: .25 },
  { text: 'SDK', at: [.5, .6, .64], to: 'L', t: .5 },
  { text: 'ROS 1/2', at: [-.08, 1.0, .55], to: 'R', t: .75 },
  { text: 'URDF', at: [.2, 1.07, .55], to: 'R', t: 1 },
  { text: 'MuJoCo / Isaac Lab', at: [.08, .52, .72], to: 'R', t: 1.25 },
];
const T_GRIP_OPEN = 1.6, T_GRIP_OFF = 2.2, T_HAND = 3.3, T_SCREW = 4.5, T_SEATED = 5.4, T_TAGS = 6.0;
const TWIST = -1.1;

let warm = false;
function preload() { if (warm) return; warm = true; void loadProp('dual_arm'); void loadProp('gripper'); }
setTimeout(preload, 7500);

export const p11: Page = {
  id: 'm-p11', chapter: '9', title: '集成 · 换一双手',
  notes: [
    '模型公司都已经有自己的平台。我们的手是接进去，不是让您重来：把原来的末端卸下来，换上一对 Prima 1，接口和工具链都是现成的。',
    '通信有 CAN FD 和 EtherCAT；软件有 SDK、ROS 1/2；仿真用的 URDF、MuJoCo / Isaac Lab 模型都提供。',
    '边界：换手至少要换手的驱动和 URDF，所以不说"代码都不用动"（待确认前用"平台不用动"）。对接主流机械臂法兰的转接件（珞石、天机等）还在和研发确认，被问到就说按您的臂型号确认法兰对接图。画面里的双臂是通用示意，不代表任何一家的机械臂。',
  ].join('\n'),
  html: () => `<div class="col">
      <p class="kicker"><i></i>11<span>/</span>集成</p>
      <h1 data-at="0">换一双手，<br>您的平台不用动</h1>
      <p class="desc" data-at="5.4">卸下原来的末端，装上 Prima 1；<br>通信、SDK 和仿真模型都是现成的。</p></div>
      <p class="src">示意：双臂平台为通用造型；法兰转接以实际臂型号的对接图为准</p>`,
  enter(c) {
    preload();
    c.cast({}, 0); // clear at once: an exit tween slid the previous page's hand across the new view
    c.look({ target: [.02, .8, .3], az: .42, el: .16, dist: 2.05, shift: 330 }, 1.6);
    const run = (armSrc: T.Object3D, gripSrc: T.Object3D) => {
      const arm = c.add(armSrc.clone(true));
      arm.updateMatrixWorld(true);
      const flange = { L: arm.getObjectByName('flange_L')!, R: arm.getObjectByName('flange_R')! };
      const grippers = (['L', 'R'] as const).map(s => {
        const g = gripSrc.clone(true);
        flange[s].add(g);
        return { g, a: g.getObjectByName('finger_a')!, b: g.getObjectByName('finger_b')! };
      });
      c.every(() => {
        const t = c.t;
        const open = ease(smooth(t, T_GRIP_OPEN, T_GRIP_OPEN + .5));
        const off = ease(smooth(t, T_GRIP_OFF, T_GRIP_OFF + .6)), lift = ease(smooth(t, T_GRIP_OFF + .5, T_GRIP_OFF + 1.4));
        for (const { g, a, b } of grippers) {
          a.position.x = .026 + .006 * open; b.position.x = -.026 - .006 * open;
          g.position.set(0, .07 * off, .55 * lift); // flange local +Y = out of the face, +Z = world up
          g.visible = lift < .999;
        }
      });
      useHands(c, [{ model: 'prima1', side: 'left' }, { model: 'prima1', side: 'right' }], ([hl, hr]) => mountHands(c, { L: hl, R: hr }, flange));
    };
    const a = propNow('dual_arm'), g = propNow('gripper');
    if (a && g) run(a, g);
    else {
      let alive = true; c.exit(() => { alive = false; });
      void Promise.all([loadProp('dual_arm'), loadProp('gripper')]).then(([x, y]) => { if (alive) run(x, y); });
    }
  },
};

function mountHands(c: Ctx, hands: { L: Actor; R: Actor }, flange: { L: T.Object3D; R: T.Object3D }) {
  const Y = new T.Vector3(0, 1, 0);
  const yaw: Record<'L' | 'R', number> = { L: 0, R: 0 };
  const M = new T.Matrix4(), R = new T.Matrix4(), O = new T.Matrix4(), U = new T.Matrix4();
  const place = (s: 'L' | 'R', out: number, up: number, twist: number) => {
    const a = hands[s];
    M.copy(flange[s].matrixWorld)
      .multiply(R.makeRotationAxis(Y, yaw[s] + twist))
      .multiply(O.makeTranslation(0, out, 0))
      .premultiply(U.makeTranslation(0, up, 0));
    M.decompose(a.holder.position, a.holder.quaternion, a.holder.scale);
  };
  // pick the yaw about the flange axis that turns each palm inward and a little down
  for (const s of ['L', 'R'] as const) {
    const a = hands[s];
    a.place({ pos: [0, 0, 0] }, 0); a.update(0);
    a.rig.mount.quaternion.setFromAxisAngle(Y, -Math.PI * .48); a.rig.mount.position.y = .004; // Actor's upright mount
    const want = new T.Vector3(s === 'L' ? -1 : 1, -.5, 0).normalize();
    let best = -2;
    for (let k = 0; k < 24; k++) {
      const th = k / 24 * Math.PI * 2;
      yaw[s] = th; place(s, 0, 0, 0); a.holder.updateMatrixWorld(true);
      const z = new T.Vector3().setFromMatrixColumn(robotHandFrame(a), 2);
      const d = z.dot(want);
      if (d > best) { best = d; yaw[s] = th; }
    }
    a.holder.visible = false;
  }
  // fingertip glow (orange = contact/force: "connected, ready"), children of the tip links
  const dots: T.Object3D[] = [];
  for (const a of [hands.L, hands.R]) for (const tip of ['TH1_tip', 'FF1_tip', 'MF1_tip', 'RF1_tip', 'LF1_tip']) {
    const n = a.rig.root.getObjectByName(tip);
    if (!n) continue;
    const d = c.add(glowDot(.0055), n); dots.push(d);
  }
  c.exit(() => { for (const d of dots) { disposeTree(d); d.traverse(o => { if (o instanceof T.Mesh) (o.material as T.Material).dispose(); }); } });
  // interface tags + thin lines to the wrists
  const wrist = (s: 'L' | 'R') => new T.Vector3().setFromMatrixPosition(flange[s].matrixWorld).add(new T.Vector3(0, 0, .03));
  const mat = lineMaterial({ width: 1.2, opacity: .85 });
  c.exit(() => mat.dispose());
  const tags = TAGS.map(tag => {
    const from = new T.Vector3(...tag.at), to = wrist(tag.to);
    const line = c.add(polyline([from, from.clone()], mat));
    c.exit(() => line.geometry.dispose());
    const el = c.label(() => from, tag.text, 'm11-tag');
    el.style.opacity = '0';
    return { tag, from, to, line, el, shown: false };
  });
  const tmp = new T.Vector3();
  c.every(() => {
    const t = c.t;
    for (const s of ['L', 'R'] as const) {
      const a = hands[s];
      const down = ease(smooth(t, T_HAND, T_SCREW)), screw = ease(smooth(t, T_SCREW, T_SEATED));
      a.holder.visible = t >= T_HAND;
      place(s, .06 * (1 - screw) + .05 * (1 - down), .5 * (1 - down), TWIST * (1 - screw));
    }
    const g = smooth(t, T_SEATED, T_SEATED + .35), settle = 1 - .35 * smooth(t, T_SEATED + .35, T_SEATED + 1.2);
    for (const d of dots) d.scale.setScalar(Math.max(1e-4, g * settle));
    for (const x of tags) {
      const k = ease(smooth(t, T_TAGS + x.tag.t, T_TAGS + x.tag.t + .7));
      if (k > 0 && !x.shown) { x.shown = true; x.el.style.opacity = '1'; }
      if (k <= 0 && x.shown) { x.shown = false; x.el.style.opacity = '0'; }
      x.line.visible = k > .001;
      if (x.line.visible) setLinePoints(x.line, [x.from, tmp.lerpVectors(x.from, x.to, k).clone()]);
    }
  });
}
