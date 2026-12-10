// P13 合作. Starts from where P12 ended (the row of stations along the floor lines):
// the camera rises to a top view, the floor lines join into a net, the row sinks away
// and the stage fades back to the white studio; Flex 2 turns palm-sideways and reaches
// toward the camera like a handshake. Text: contact (like the general deck's last page)
// and the one-line credential. There is no handshake clip: the pose is set on the joints
// and the hand is turned through rig.mount (the Actor is frozen so it does not overwrite it).
import * as T from 'three';
import './customer.css';
import type { Ctx, Page } from '../pages';
import { smooth, ease, type Cam } from '../engine';
import { keepStation } from './station';
import { floorLines, SLOTS } from './floor-lines';
import { sstep } from './kit';
import { p12Extras, p12Row, p12StationWorking } from './p12-roadmap';
import { p11Reach } from './p11-customer';

const ROW_CAM: Cam = { target: [3.7, -.5, .3], az: -.6, el: .55, dist: 15, shift: 340 };
const TOP_CAM: Cam = { target: [4.2, 0, .2], az: -.15, el: 1.38, dist: 19, shift: 340 };
const STUDIO_CAM: Cam = { target: [0, .45, .1], az: .85, el: .13, dist: .85, shift: 330 };
const HAND_YAW = -Math.PI * .48;
const HAND_AT: [number, number, number] = [0, .4, -.12];

/** Relaxed, open hand for a handshake (values inside the joint limits). */
const SHAKE: Record<string, number> = {
  WR1: .05, WR2: 0, TH4: .35, TH3: .15, TH2: .25, TH1: .3,
  FF4: 0, FF3: .18, FF2: .18, MF4: 0, MF3: .2, MF2: .2, RF4: 0, RF3: .24, RF2: .24, LF5: 0, LF4: 0, LF3: .3, LF2: .3,
};

export const p13: Page = {
  id: 'i13', chapter: '0', title: '合作 · 从一次握手开始', theme: 'brand',
  notes: '镜头从一排工位升到俯瞰，地坪线连成一张网，然后画面淡回白棚，Flex 2 转过来掌心朝侧、向您伸出手。\n收尾："第一步很小：先选一个工位，我们一起去现场看，评估之后给您结论。"\n背书一行：杭州新八骏，其中唯一的具身智能企业；2026 年参加 ICRA、IROS、WAIC、WRC 等展会。',
  html: c => `<div class="col">
      <p class="kicker"><i></i>13<span>/</span>合作</p>
      <h1 data-at="0">从一次握手开始</h1>
      <p class="trust small-trust" data-at=".6">杭州新八骏，其中唯一的具身智能企业<br>2026 年参加 ICRA、IROS、WAIC、WRC 等展会</p>
      <div class="contact" data-at="1.2">
        <div class="qr">${c.contact.qr ? `<img src="${c.contact.qr}" alt="二维码">` : '二维码'}</div>
        <div><b>${c.contact.name}</b><span>${c.contact.title}</span><span>${c.contact.phone}</span><span>${c.contact.email}</span></div>
      </div>
    </div>
    <p class="src"><span>画面为示意</span><em>示意</em></p>`,
  enter(c: Ctx) {
    p11Reach(c);
    const st = keepStation(c);
    const fl = floorLines(c, 1);
    const f = c.a.flex2, rig = f.rig;
    const ex = p12Extras(st); c.add(ex.group); ex.tint(1);
    c.cast({}, 0);
    p12StationWorking(c, st);
    const row = p12Row(c, st, ex, SLOTS - 1);
    for (let k = 0; k < SLOTS - 1; k++) fl.highlightSlot(k, 1);
    c.look(ROW_CAM, 0);

    // the hand: frozen on a handshake pose, turned through the mount
    f.frozen = true;
    const apply = (pose: Record<string, number>) => {
      rig.control.setPose(pose); Object.assign(rig.control.values, rig.control.targets); rig.control.update(0);
    };
    apply({ ...rig.control.targets, ...SHAKE });
    const qFront = new T.Quaternion().setFromEuler(new T.Euler(0, HAND_YAW, 0));
    // Palm forward (default) → fingers toward the camera (+z), thumb up, palm to the side.
    const qSide = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3(0, 1, 0), new T.Vector3(0, 0, 1), new T.Vector3(1, 0, 0)))
      .multiply(qFront);
    rig.mount.quaternion.copy(qFront);
    c.exit(() => { rig.mount.quaternion.copy(qFront); rig.mount.position.y = .004; st.group.scale.set(1, 1, 1); f.frozen = false; });

    // → pressed mid-reveal: nothing to skip, the camera and the hand keep their own clocks
    c.textStart = 6.6;
    c.at(.5, () => c.look(TOP_CAM, 3.4));
    c.at(4.4, () => c.look(STUDIO_CAM, 3.4));
    c.at(5.0, () => { c.cast({ flex2: { pos: HAND_AT } }, 1.3); });
    let handIn = false;
    c.every(() => {
      const t = c.t;
      // net grows, then the ink retracts and the stage is the white studio again
      fl.setNet(sstep(t, 1.2, 3.6));
      fl.highlight('lane', .6 * sstep(t, 2.6, 3.8)); fl.highlight('ring', .35 * sstep(t, 2.6, 3.8));
      fl.setReveal(1 - sstep(t, 4.6, 7.4));
      // the row sinks away; the station and Synca go with it
      row.forEach((g, i) => { const k = sstep(t, 3.9 + i * .18, 4.9 + i * .18); g.scale.y = Math.max(.001, 1 - k); g.visible = k < 1; });
      const k0 = sstep(t, 4.7, 5.6);
      st.group.scale.set(1, Math.max(.001, 1 - k0), 1); st.group.visible = k0 < 1;
      ex.group.visible = k0 < 1;
      if (t > 4.7 && !handIn) { handIn = true; c.cast({}, 1.0); }
      // the turn: palm forward → palm sideways, fingers toward the camera
      const turn = ease(smooth(t, 6.3, 8.2));
      rig.mount.quaternion.slerpQuaternions(qFront, qSide, turn);
      // lift the wrist a little as the hand extends
      rig.mount.position.y = .004 + .04 * turn;
    });
  },
};
