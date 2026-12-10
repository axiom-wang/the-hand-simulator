// 第二关 · 仿真迁移：仿真里训出来的，就是真机跑的. Design: 01_产品/模型公司客户介绍PPT_3D设计方案.md 第五节 P6.
// Prima 1 splits: a wireframe twin (线框孪生) steps left onto a grid floor, the solid hand moves right.
// Both are driven by ONE pose source (a human clip retargeted to Prima 1, then the fingertip_yield
// clip), so they move together; index and thumb fingertips draw trails, which are then projected to
// the middle where they lie almost on top of each other (示意). A small weight drops onto both index
// fingertips at once; both yield the same way and come back. Finally both slide together into one hand.
import * as T from 'three';
import type { Line2 } from 'three/addons/lines/Line2.js';
import type { Page } from '../pages';
import { type Cam, ease, smooth } from '../engine';
import { sample } from '../../xynova/studio-rig';
import {
  ClipPlayer, gateBadge, gateDone, glowDot, gridFloor, humanClipsNow, lineMaterial, polyline, preloadModelKit,
  retarget, retargetReady, robotHandFrame, setLinePoints, useTwins, whenLoaded, INK, type Twin,
} from './kit';
import './p06.css';

void preloadModelKit({ twins: [{ model: 'prima1' }] });

type Pose = Record<string, number>;
const D = .16;                     // half the distance between the twin and the solid hand
const SPLIT: [number, number] = [1, 2.7];
const MOVE = 2.9;                  // human clips start (fist_open, then thumb_little_pinch)
const TRAIL: [number, number] = [3, 8];
const PROJECT: [number, number] = [5.4, 6.8];
const TO_OPEN: [number, number] = [8.1, 8.9];
const YIELD = 9.1, CONTACT = YIELD + .45, YIELD_END = YIELD + 1.72;
const MERGE: [number, number] = [12, 13.6];
const QUOTE = 13.4;
const TWIN_INK = 0x4a4a46, TRAIL_SIM = 0x77776f;
/** The sim trail in the middle is drawn this far off the real one (示意: "almost", never "identical"). */
const SIM_OFFSET = new T.Vector3(.0016, -.0012, 0);

// small weight (no mass written anywhere): solid graphite for the real hand, wire for the twin
const bodyGeo = new T.CylinderGeometry(.0085, .0085, .016, 32);
const knobGeo = new T.CylinderGeometry(.0035, .0035, .007, 20).translate(0, .0115, 0);
const weightMat = new T.MeshStandardMaterial({ color: 0x3a3c40, roughness: .35, metalness: .5 });
const edges = [new T.EdgesGeometry(bodyGeo, 20), new T.EdgesGeometry(knobGeo, 20)];
const W_HALF = .008;

const TIPS = ['FF1_tip', 'TH1_tip'] as const;
const MAX = 170;

export const p06: Page = {
  id: 'm-p06', chapter: '5', title: '第二关 · 仿真迁移',
  notes: [
    '左边网格上的线框手，是仿真里的 Prima 1；右边是真机。两只手跑同一条轨迹，食指和拇指指尖拖出的线投到中间叠在一起，几乎重合。',
    '再看一个小砝码同时落到两只手的食指指尖：两只手顺从后退的幅度一样，然后回位。Prima 1 全关节直驱，最小反驱力 0.2N，没有中间传动，仿真里"要猜的参数"就少。',
    '对老板讲成本：仿真和真机差得越少，训练就越多在仿真里完成，真机采集和调试的钱就越省。我们提供 URDF、MuJoCo / Isaac Lab 模型，出厂预标定，MIT 力位混合控制。',
    '两只手合成一只时说："您刚才看到的这只手，就是您拿到 SDK 后在仿真里跑的那只手。"',
    '边界：不说"仿真和真机完全一致"；轨迹重合和砝码都是示意，砝码不报重量；现场样机不能推手指，"力透明"只讲不演；不比腱绳和直驱。同一动作的真机视频和仿真录屏还缺，补齐前放附录或口头带过。',
  ].join('\n'),
  html: () => `<div class="col">
      <p class="kicker"><i></i>06<span>/</span>第二关 · 仿真迁移</p>
      <h1 data-at="0">在仿真里训<br>到真机上跑</h1>
      <div class="big" data-at="${CONTACT - .3}"><b>0.2</b><small>N 最小反驱力</small></div>
      <div class="m6swap">
        <p class="desc" data-at="1.2" data-until="${QUOTE - .3}">全直驱，没有中间传动：<br>仿真里要猜的参数少。</p>
        <p class="desc strong" data-at="${QUOTE}">您刚才看到的这只手，就是您拿到 SDK 后<br>在仿真里跑的那只手。</p>
      </div>
    </div>
    <p class="src"><span data-at="1.5">线框孪生、轨迹叠加与砝码均为示意，不代表实测；砝码不代表具体重量</span><em data-at="1.5">示意</em></p>`,

  enter(c) {
    const p = c.a.prima1;
    const badge = gateBadge(c, 2);
    c.cast({}, 1);
    c.look({ target: [0, .12, 0], az: .9, el: .16, dist: .9, shift: 300 }, 1.2);
    c.textStart = .3;

    whenLoaded(c, [retargetReady('prima1') && humanClipsNow() ? true : undefined], () => preloadModelKit().then(() => [true]), () =>
      useTwins(c, [{ model: 'prima1' }], ([tw]) => ready(tw)));

    function ready(tw: Twin) {
      const T0 = c.t;
      const lt = () => c.t - T0;
      // solid hand at the centre to start with
      p.place({ pos: [0, 0, 0] }, T0 > .05 ? .8 : 0); p.set({}); p.play([], null); p.frozen = true;
      p.holder.updateWorldMatrix(true, true);
      const F = robotHandFrame(p);
      const o = new T.Vector3().setFromMatrixPosition(F).setX(0).setZ(0), Y = new T.Vector3(), Z = new T.Vector3();
      F.extractBasis(new T.Vector3(), Y, Z);
      const az = Math.atan2(Z.x, Z.z) + .78;
      const right = new T.Vector3(Math.cos(az), 0, -Math.sin(az));
      const mid = o.clone().addScaledVector(Y, .1);
      const CAM: Cam = { target: mid.toArray() as [number, number, number], az, el: .16, dist: .86, shift: 340 };
      c.stage.look(CAM, T0 > .05 ? 1.2 : 0);

      // the twin: darker lines so it reads against the white studio (restored on exit)
      const mats = new Set<T.LineBasicMaterial>();
      tw.holder.traverse(x => { if (x instanceof T.LineSegments) mats.add(x.material as T.LineBasicMaterial); });
      const saved = [...mats].map(m => [m, m.color.getHex()] as const);
      for (const m of mats) m.color.setHex(TWIN_INK);
      c.exit(() => { for (const [m, col] of saved) m.color.setHex(col); tw.opacity = 1; });
      tw.opacity = 0;
      const grid = c.add(gridFloor(.4, { color: 0x8f8f8a }));
      const gridU = (grid.material as T.ShaderMaterial).uniforms.uOpacity;
      c.exit(() => { grid.geometry.dispose(); (grid.material as T.Material).dispose(); });

      // one pose source for both hands
      const player = new ClipPlayer(humanClipsNow()!.clips);
      player.play('relaxed', { idle: 'relaxed', blend: 0 });
      let moved = false;
      const yieldClip = p.rig.data.clips.fingertip_yield;
      const open = sample(yieldClip, 0);
      const q: Pose = {};
      const apply = (pose: Pose) => {
        p.frozen = true;
        p.rig.control.setPose(pose); Object.assign(p.rig.control.values, p.rig.control.targets); p.rig.control.update(0);
        tw.setPose(pose);
      };

      // fingertip trails (hand-relative points), drawn at each hand and projected to the middle
      const mk = (color: number, onTop: boolean, width = 1.5) => { const m = lineMaterial({ color, width, onTop }); c.exit(() => m.dispose()); return m; };
      const realMat = mk(INK, false), simMat = mk(TRAIL_SIM, false), realMid = mk(INK, true, 1.6), simMid = mk(TRAIL_SIM, true, 1.6);
      const trails = (['real', 'sim'] as const).flatMap(side => TIPS.map(tip => {
        const at = side === 'real' ? realMat : simMat, md = side === 'real' ? realMid : simMid;
        const line = c.add(polyline([new T.Vector3(), new T.Vector3()], at));
        const midLine = c.add(polyline([new T.Vector3(), new T.Vector3()], md));
        line.visible = midLine.visible = false;
        c.exit(() => { line.geometry.dispose(); midLine.geometry.dispose(); });
        return { side, tip, pts: [] as T.Vector3[], line, midLine };
      }));
      const tipNode = (side: 'real' | 'sim', name: string) => (side === 'real' ? p.rig.root : tw.holder).getObjectByName(name)!;
      const buf = new Float32Array(MAX * 3);
      const draw = (line: Line2, pts: T.Vector3[], off: T.Vector3) => {
        if (pts.length < 2) { line.visible = false; return; }
        for (let i = 0; i < pts.length; i++) { buf[i * 3] = pts[i].x + off.x; buf[i * 3 + 1] = pts[i].y + off.y; buf[i * 3 + 2] = pts[i].z + off.z; }
        setLinePoints(line, buf.subarray(0, pts.length * 3));
        line.visible = true;
      };

      // weights and contact dots
      const wReal = new T.Group(); wReal.add(new T.Mesh(bodyGeo, weightMat), new T.Mesh(knobGeo, weightMat));
      wReal.traverse(x => { x.castShadow = true; });
      const wSim = new T.Group(); for (const e of edges) wSim.add(new T.LineSegments(e, [...mats][0] ?? new T.LineBasicMaterial({ color: TWIN_INK })));
      const weights = [{ g: c.add(wReal), side: 'real' as const, local: new T.Vector3(), top: new T.Vector3() }, { g: c.add(wSim), side: 'sim' as const, local: new T.Vector3(), top: new T.Vector3() }];
      for (const w of weights) w.g.visible = false;
      const dots = weights.map(w => c.add(glowDot(.0042), tipNode(w.side, 'FF1_tip')));

      const hp = new T.Vector3(), tp = new T.Vector3(), inv = new T.Matrix4();
      let lastSample = -1, merged = false, lit = false;
      c.every(dt => {
        const t = lt();
        // positions: split, then merge
        const k = t < MERGE[0] ? ease(smooth(t, ...SPLIT)) : 1 - ease(smooth(t, ...MERGE));
        p.holder.position.copy(right).multiplyScalar(D * k);
        tw.holder.position.copy(right).multiplyScalar(-D * k);
        tw.opacity = t < MERGE[0] ? smooth(t, SPLIT[0], SPLIT[0] + .7) : 1 - smooth(t, MERGE[1] - .7, MERGE[1]);
        grid.position.set(tw.holder.position.x, .0005, tw.holder.position.z);
        gridU.value = tw.opacity;

        // pose: human clips retargeted → open hand → fingertip_yield → idle
        if (!moved && t >= MOVE) { moved = true; player.play(['fist_open', 'thumb_little_pinch'], { idle: null, blend: .5 }); }
        player.update(dt);
        if (t < YIELD) {
          const r = retarget(player.pose, 'prima1', 'right').targets;
          const w = ease(smooth(t, ...TO_OPEN));
          for (const j of Object.keys(open)) q[j] = T.MathUtils.lerp(r[j] ?? 0, open[j], w);
          apply(q);
        } else if (t < MERGE[1]) apply(sample(yieldClip, Math.min(t - YIELD, yieldClip.keys.at(-1)!.t)));
        else if (!merged) { merged = true; p.frozen = false; p.play([], 'idle_breath'); }

        // trails
        p.holder.updateWorldMatrix(true, true); tw.holder.updateWorldMatrix(true, true);
        if (t >= TRAIL[0] && t < TRAIL[1] && t - lastSample >= 1 / 30) {
          lastSample = t;
          for (const tr of trails) {
            const h = tr.side === 'real' ? p.holder : tw.holder;
            tipNode(tr.side, tr.tip).getWorldPosition(tp);
            tr.pts.push(tp.clone().sub(h.position));
            if (tr.pts.length > MAX) tr.pts.shift();
          }
        }
        const fade = 1 - smooth(t, TO_OPEN[0] + .6, YIELD - .1);
        const pk = ease(smooth(t, ...PROJECT));
        realMat.opacity = simMat.opacity = fade * (1 - .45 * pk);
        realMid.opacity = simMid.opacity = fade * smooth(t, PROJECT[0], PROJECT[0] + .4);
        for (const tr of trails) {
          const h = tr.side === 'real' ? p.holder : tw.holder;
          if (fade <= .01) { tr.line.visible = tr.midLine.visible = false; continue; }
          draw(tr.line, tr.pts, h.position);
          // projected copy: slides from its hand to the middle
          hp.copy(h.position).multiplyScalar(1 - pk);
          if (tr.side === 'sim') hp.addScaledVector(SIM_OFFSET, pk);
          if (t >= PROJECT[0]) draw(tr.midLine, tr.pts, hp); else tr.midLine.visible = false;
        }

        // the weight drops onto both index fingertips at once and rides the yield
        for (const w of weights) {
          const link = tipNode(w.side, 'FF1_Link');
          if (t < YIELD - .05 || t > YIELD_END + 1) { w.g.visible = false; continue; }
          tipNode(w.side, 'FF1_tip').getWorldPosition(tp);
          w.g.visible = true;
          if (t < CONTACT) {
            const f = (t - YIELD) / (CONTACT - YIELD);
            w.g.position.set(tp.x, tp.y + W_HALF + .07 * (1 - f * f), tp.z);
            w.g.scale.setScalar(1);
            link.updateWorldMatrix(true, false);
            w.local.set(tp.x, tp.y + W_HALF, tp.z).applyMatrix4(inv.copy(link.matrixWorld).invert());
          } else {
            w.g.position.copy(w.local).applyMatrix4(link.matrixWorld);
            const lift = smooth(t, YIELD_END + .2, YIELD_END + 1);
            w.g.position.y += .05 * lift;
            w.g.scale.setScalar(Math.max(.0001, 1 - lift));
          }
        }
        // contact: orange dot on both fingertips (force), fading after the return
        const dk = t < CONTACT ? 0 : smooth(t, CONTACT, CONTACT + .15) * (1 - smooth(t, YIELD_END, YIELD_END + .6));
        for (const d of dots) { d.scale.setScalar(Math.max(.0001, dk)); d.children[0].scale.setScalar(1 + .2 * Math.sin(t * 8)); }
        if (!lit && t >= QUOTE) { lit = true; gateDone(badge); }
      });
      (window as unknown as { __p06?: unknown }).__p06 = { p, tw, trails };
      c.exit(() => { delete (window as unknown as { __p06?: unknown }).__p06; });
    }
  },
};
