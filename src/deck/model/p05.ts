// 第一关 · 动作空间：人手能做的，它跟得上. Design: 01_产品/模型公司客户介绍PPT_3D设计方案.md 第五节 P5.
// The ghost hand (人手虚影) does twist_cap → thumb_little_pinch → cylinder_wrap. Prima 1 slides in from
// the right and follows live (retarget); near-black mapping lines appear one by one between matching
// joints, then Prima 1 slides onto the ghost until the lines are short stitches. At cylinder_wrap the
// camera pushes into the palm and the palm-arch joint (LF5, little-finger metacarpal) lights alone.
import * as T from 'three';
import type { Page } from '../pages';
import { type Cam, ease, smooth } from '../engine';
import {
  MappingLines, gateBadge, gateDone, lineMaterial, overlayGhost, preloadModelKit, retarget, retargetReady,
  robotHandFrame, robotJointWorld, segments, setSegments, useGhosts, whenLoaded, INK, type GhostHand,
} from './kit';
import './p05.css';

void preloadModelKit();

// timeline (seconds after the assets are ready, normally = after enter)
const CYCLE: [number, string][] = [[0, 'twist_cap'], [3.4, 'thumb_little_pinch'], [6.1, 'cylinder_wrap'], [9.9, 'relaxed']];
const T_FIRST = .5, T_LOOP = 13.2, LOOP = 11.4;
// SLIDE_FROM: just past the right edge of the frame (holder ≈ 1.45 NDC). It used to be 3.5 m, ~10 screen
// widths out, so Prima 1 shot across the frame in a fraction of a second.
const SLIDE_IN: [number, number] = [1.3, 2.9], SLIDE_FROM = .48, SIDE = .17, MERGE: [number, number] = [5.1, 6.6];
const LINES: [number, number] = [3.7, 5.6];
const WRAP_SQUEEZE = T_FIRST + 6.1 + 2.05; // cylinder_wrap squeezes 2.05 s in
const PALM_IN = WRAP_SQUEEZE - 1.5, ARCH_ON = WRAP_SQUEEZE - .25, PALM_OUT = WRAP_SQUEEZE + 2.8;

const ringGeo = new T.RingGeometry(.0068, .0082, 48);
const dotGeo = new T.SphereGeometry(.0026, 16, 12);
const inkMat = (o = 1) => new T.MeshBasicMaterial({ color: INK, transparent: true, opacity: o, depthTest: false, depthWrite: false });

export const p05: Page = {
  id: 'm-p05', chapter: '4', title: '第一关 · 动作空间',
  notes: [
    '先看这只半透明的手，它是人手。它在做几个日常动作：拧瓶盖、拇指和小指对捏、握住一根圆柱。',
    'Prima 1 从右边进来，跟着人手实时做同样的动作。每出现一根细线，就是一对对应上的关节：人手这个关节怎么动，Prima 1 对应的关节就怎么动。线越来越多，最后整只手被"缝"在人手上。',
    '握圆柱的时候镜头推进掌心：掌心能往里收拢，靠的是小指根部这个关节，握圆柱、拇指对小指的时候更贴合。【待确认，研发/汪旭：掌心收拢具体靠哪个关节、实际能做到什么程度；演哪几个动作也请研发挑。确认前可以只讲拧瓶盖和对捏】',
    '一句话：人类的经验要变成机器手的动作，手越像人，中间损失越少。Prima 1 是 22 个关节，全部直驱。',
    '边界：不说"和人手完全一样"；人手动作是示教片段，映射线是示意；不和任何别家的手比。',
  ].join('\n'),
  html: () => `<div class="col">
      <p class="kicker"><i></i>05<span>/</span>第一关 · 动作空间</p>
      <h1 data-at="0">人手做什么<br>它跟着做什么</h1>
      <div class="big" data-at=".5"><b>22</b><small>关节 · 全直驱</small></div>
      <p class="desc" data-at="1">手越像人，<br>人手动作映射过来损失越少。</p>
    </div>
    <p class="src"><span data-at="1.4">人手虚影与关节映射线为示意 · 人手动作为示教片段</span><em data-at="1.4">示意</em></p>`,

  enter(c) {
    const p = c.a.prima1;
    const badge = gateBadge(c, 1);
    // clear the stage at once: a 1 s exit tween slid P4's Flex 2 / Synca across the new camera view
    c.cast({}, 0);
    c.look({ target: [0, .11, 0], az: .9, el: .14, dist: .62, shift: 300 }, 1.4);

    whenLoaded(c, [retargetReady('prima1') ? true : undefined], () => preloadModelKit().then(() => [true]), () =>
      useGhosts(c, [{ side: 'right', onTop: true }], ([g]) => ready(g)));

    function ready(g: GhostHand) {
      const T0 = c.t;
      const lt = () => c.t - T0;
      // Prima 1 at its final spot (hidden until it slides in); its hand frame sets up the cameras
      p.place({ pos: [0, 0, 0] }, 0); p.set({}); p.play([], null);
      p.frozen = true; p.holder.visible = false;
      const F = robotHandFrame(p);
      const o = new T.Vector3().setFromMatrixPosition(F), X = new T.Vector3(), Y = new T.Vector3(), Z = new T.Vector3();
      F.extractBasis(X, Y, Z);
      const palmAz = Math.atan2(Z.x, Z.z);
      const az = palmAz + .62;
      const right = new T.Vector3(Math.cos(az), 0, -Math.sin(az));
      const mid = o.clone().addScaledVector(Y, .08);
      const cam = (t: T.Vector3, extra: Partial<Cam>): Cam => ({ target: t.toArray() as [number, number, number], az, el: .14, dist: .5, shift: 300, ...extra });
      const CAM_SIDE = cam(mid.clone().addScaledVector(right, SIDE * .45), { dist: .66 });
      const CAM_MAIN = cam(mid, { dist: .5 });
      const palm = o.clone().addScaledVector(Y, .055);
      const CAM_PALM = cam(palm, { az: palmAz + .3, el: .22, dist: .27 });
      c.stage.look(CAM_SIDE, T0 > .05 ? 1.2 : 0);

      // the ghost: clips on a schedule (first pass, then a loop)
      g.skin = .55; g.lineWidth = 1.8;
      const plays: [number, string][] = [];
      for (let k = 0; k < 6; k++) for (const [dt, clip] of CYCLE) plays.push([(k ? T_LOOP + (k - 1) * LOOP : T_FIRST) + dt, clip]);
      let next = 0;
      g.player.set({});
      g.play('relaxed', { idle: 'relaxed', blend: 0 });

      const lines = new MappingLines(32, { width: 1.3, onTop: true });
      c.add(lines.object);
      c.exit(() => lines.dispose());
      // the palm-arch joint: ring + dot + one bold line, and a tag
      const ringMat = inkMat(), dotMat = inkMat(), boldMat = lineMaterial({ width: 3, onTop: true });
      const ring = c.add(new T.Mesh(ringGeo, ringMat)), dot = c.add(new T.Mesh(dotGeo, dotMat));
      ring.renderOrder = dot.renderOrder = 13;
      const bold = c.add(segments(1, boldMat));
      bold.renderOrder = 12;
      c.exit(() => { ringMat.dispose(); dotMat.dispose(); boldMat.dispose(); bold.geometry.dispose(); });
      const tag = c.label(dot, '掌心收拢', 'm5tag');
      tag.style.opacity = '0';
      let archOn = false, done = false;
      (window as unknown as { __p05?: unknown }).__p05 = { g, p, lines };
      c.exit(() => { delete (window as unknown as { __p05?: unknown }).__p05; });

      const off = new T.Vector3(), a = new T.Vector3(), b = new T.Vector3();
      let lastStage = -1;
      c.every(dt => {
        const t = lt();
        while (next < plays.length && t >= plays[next][0]) {
          const clip = plays[next++][1];
          g.play(clip, { idle: clip === 'relaxed' ? 'relaxed' : null, blend: .5 });
        }
        g.update(dt);
        // Prima 1 follows live
        const res = retarget(g.pose, 'prima1', 'right');
        p.frozen = true;
        p.rig.control.setPose(res.targets);
        Object.assign(p.rig.control.values, p.rig.control.targets); p.rig.control.update(0);
        // slide in from the right, stand beside the ghost, then onto it
        const s = t < SLIDE_IN[0] ? SLIDE_FROM : t < MERGE[0] ? T.MathUtils.lerp(SLIDE_FROM, SIDE, ease(smooth(t, ...SLIDE_IN))) : SIDE * (1 - ease(smooth(t, ...MERGE)));
        p.holder.visible = t >= SLIDE_IN[0];
        off.copy(right).multiplyScalar(s);
        p.holder.position.copy(off);
        overlayGhost(g, p);
        g.holder.position.sub(off);
        g.skin = .68 - .38 * ease(smooth(t, MERGE[0], MERGE[1]));
        // mapping lines, one by one
        const n = t < LINES[0] ? 0 : Math.floor(1 + 21 * smooth(t, ...LINES));
        lines.update(g, p, res, p.holder.visible ? n : 0);
        // palm arch: only in the first pass (camera in the palm), the rest of the lines step back
        const arch = t >= ARCH_ON && t < PALM_OUT - .3;
        const k = T.MathUtils.damp(lines.material.opacity, arch ? .16 : 1, 6, dt);
        lines.material.opacity = k;
        const hk = 1 - k; // 0 … ~.84
        robotJointWorld(p, 'LF5', a); g.joint('pinky-finger-metacarpal', b);
        ring.position.copy(a); dot.position.copy(a);
        ring.quaternion.copy(c.stage.camera.quaternion);
        ring.scale.setScalar(1 + .25 * Math.sin(t * 5));
        ringMat.opacity = dotMat.opacity = boldMat.opacity = Math.min(1, hk * 1.2);
        ring.visible = dot.visible = bold.visible = hk > .02;
        setSegments(bold, [a, b]);
        if (arch !== archOn) { archOn = arch; tag.style.opacity = arch ? '1' : '0'; }
        // camera beats
        const stage = t < MERGE[0] ? 0 : t < PALM_IN ? 1 : t < PALM_OUT ? 2 : 3;
        if (stage !== lastStage) {
          if (lastStage >= 0 || stage > 0) c.stage.look(stage === 2 ? CAM_PALM : CAM_MAIN, stage === 2 ? 1.3 : 1.6);
          lastStage = stage;
        }
        if (!done && t > ARCH_ON + 1) { done = true; gateDone(badge); }
      });
    }
  },
};
