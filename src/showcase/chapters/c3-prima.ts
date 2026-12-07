import * as T from 'three';
import { Shots, type Context } from './chapter';
import { prima, demo, units, numberOf, graspMs } from '../facts';
import { config } from '../config';
import { metrics } from '../ui/view';
import { fingers } from '../hands/rig';
import { PresetSource } from '../sources/motion';
const center = new T.Vector3(0, 0.092, 0.012);
export class PrimaChapter extends Shots {
  private motion: PresetSource;
  private weigh = 0;
  private scrub: number | null = null;
  private markers: { node: T.Object3D; dot: T.Mesh; label: HTMLElement }[] = [];
  private flows: { track: T.Line; bead: T.Mesh; nodes: T.Object3D[] }[] = [];
  private weights: T.Mesh[] = [];
  constructor(ctx: Context) {
    super(ctx, [4, 9, 10, 8, 5, 6]);
    this.motion = new PresetSource(this.s.prima.cfg);
  }
  shot() {
    const i = this.step,
      h = this.s.prima;
    this.cleanup.push(this.motion.subscribe((j) => h.control.setPose(j)));
    let html = '',
      tag = '';
    if (i === 0) html = this.ui.copy('PRIMA 1　/　骨', 'Prima 1', '直驱透明　智感无界');
    if (i === 1) {
      html =
        this.ui.copy(
          'PRIMA 1　/　力透明',
          '玻璃手',
          '全关节直驱，零背隙。力，原原本本。',
          `<div class="reading">${prima.axes.value}</div><span class="hint">独立关节</span>`,
        ) + '<div id="joints"></div>';
      h.finish(0, false, true);
    }
    if (i === 2) {
      h.pose('point', true);
      this.weigh = 0;
      html =
        this.ui.copy(
          'PRIMA 1　/　反驱体验',
          '推一下',
          `最小反驱力 ${prima.back.value}，约 ${demo.threshold.value} 的重量，就能让它的手指顺从。`,
          `<div id="load" class="reading force"></div><span class="hint" id="load-caption"></span><div class="tools"><button id="minus">− 取下</button><button id="plus">＋ 添加</button></div>`,
        ) +
        `<div class="tip-target"></div><div class="tokens">${Array.from({ length: 4 }, () => `<button draggable="true" aria-label="拖到食指指尖">${demo.weight.value}</button>`).join('')}<span class="hint">拖至指尖</span></div>`;
      tag = '原理示意。量产版可以亲手体验。';
    }
    if (i === 3) {
      this.scrub = null;
      html = this.ui.copy(
        'PRIMA 1　/　抓握动作',
        '时间放大镜',
        `一次抓握 ${prima.grasp.value}，比眨一下眼还快。`,
        `<div id="clock" class="reading"></div><label class="hint" for="ruler" id="speed"></label><input id="ruler" class="range" type="range" min="0" max="${graspMs}" value="0"><div class="ends"><span>0</span><span>${graspMs}${units.milliseconds}</span></div><div class="tools"><button id="again">重播</button></div>`,
      );
    }
    if (i === 4) {
      html =
        this.ui.copy(
          'PRIMA 1　/　指尖视触觉',
          '指尖视界',
          `${prima.sensing.value} · 分辨率 ${prima.resolution.value} · 采样率 ${prima.rate.value}`,
        ) + '<figure class="panel"><div class="video-box">视触觉演示视频（待提供）</div></figure>';
    }
    if (i === 5)
      html = `<section class="deck"><div class="kicker">PRIMA 1　/　参数</div><h2>透明与可测</h2>${metrics([prima.axes, prima.grasp, prima.back, prima.lift])}</section>`;
    this.ui.show(html, tag);
    if (i === 1) this.glass();
    if (i === 2) {
      this.ui.el('#minus').onclick = () => this.adjust(-1);
      this.ui.el('#plus').onclick = () => this.adjust(1);
      const canvas = this.s.canvas;
      const events = new AbortController(),
        opts = { signal: events.signal };
      this.cleanup.push(() => events.abort());
      for (const token of this.ui.root.querySelectorAll<HTMLButtonElement>('.tokens button')) {
        token.ondragstart = (e) => {
          e.dataTransfer!.setData('text/plain', 'showcase-weight');
        };
      }
      canvas.addEventListener('dragover', (e) => e.preventDefault(), opts);
      canvas.addEventListener(
        'drop',
        (e) => {
          e.preventDefault();
          if (e.dataTransfer?.getData('text/plain') !== 'showcase-weight') return;
          const p = this.s.screen(h.world(h.cfg.tips.FF));
          if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < innerHeight * 0.065) this.adjust(1);
        },
        opts,
      );
      this.weights = Array.from({ length: 10 }, () =>
        this.own(
          new T.Mesh(
            new T.CylinderGeometry(0.017, 0.021, 0.009, 24),
            new T.MeshStandardMaterial({ color: 0x707479, metalness: 0.67, roughness: 0.4 }),
          ),
        ),
      );
    }
    if (i === 3) {
      this.ui.el<HTMLInputElement>('#ruler').oninput = (e) =>
        (this.scrub = Number((e.target as HTMLInputElement).value) / graspMs);
      this.ui.el('#again').onclick = () => {
        this.scrub = null;
        this.time = 0;
      };
    }
    if (i === 4 && config.fingertipVideo) {
      const url = new URL(config.fingertipVideo, document.baseURI);
      if (url.origin === location.origin) {
        const video = document.createElement('video');
        video.autoplay = video.loop = video.muted = video.playsInline = true;
        const box = this.ui.el('.video-box');
        video.onerror = () => video.replaceWith(box);
        box.replaceWith(video);
        video.src = url.href;
        this.cleanup.push(() => {
          video.pause();
          video.removeAttribute('src');
          video.load();
        });
      }
    }
    this.animate(0);
  }
  glass() {
    const h = this.s.prima;
    this.markers = h.cfg.joints
      .filter((j) => j.limit)
      .map((j, i) => {
        const label = document.createElement('span');
        label.className = 'joint-id';
        label.textContent = String(i + 1).padStart(2, '0');
        this.ui.el('#joints').append(label);
        const dot = this.own(
          new T.Mesh(
            new T.SphereGeometry(0.006, 12, 8),
            new T.MeshBasicMaterial({ color: config.accent, depthTest: false }),
          ),
        );
        dot.renderOrder = 2;
        return { node: h.node(j.child), dot, label };
      });
    this.flows = fingers.map((f) => {
      const nodes = [
        h.node(h.cfg.tips[f]),
        ...h.cfg.joints
          .filter((j) => j.limit && j.name.startsWith(f))
          .reverse()
          .map((j) => h.node(j.child)),
        h.node('base_link'),
      ];
      const geom = new T.BufferGeometry();
      geom.setAttribute('position', new T.BufferAttribute(new Float32Array(nodes.length * 3), 3));
      const track = this.own(
        new T.Line(
          geom,
          new T.LineBasicMaterial({
            color: config.accent,
            transparent: true,
            opacity: 0.48,
            depthTest: false,
          }),
        ),
      );
      const bead = this.own(
        new T.Mesh(
          new T.SphereGeometry(0.005, 12, 8),
          new T.MeshBasicMaterial({ color: config.accent, depthTest: false }),
        ),
      );
      track.frustumCulled = false;
      track.renderOrder = 2;
      bead.renderOrder = 3;
      return { nodes, track, bead };
    });
  }
  adjust(delta: number) {
    this.weigh = Math.max(0, Math.min(this.weights.length, this.weigh + delta));
  }
  key(k: string) {
    if (this.step === 2 && ['+', '=', '-', '_'].includes(k)) {
      this.adjust(k === '-' || k === '_' ? -1 : 1);
      return true;
    }
    return false;
  }
  animate(dt: number) {
    const t = this.time,
      h = this.s.prima,
      i = this.step;
    if (i <= 3)
      this.s.single(
        h,
        i === 2 ? 0 : t,
        i === 2 ? 3.05 : 3.65,
        center,
        0.18,
        i === 2 ? -1.22 : -0.24,
        i === 1 ? 1.25 : -1.14,
      );
    if (i === 1) {
      this.motion.blend('neutral', 'curl', 0.16 + 0.12 * Math.sin(t), t * 1000);
      const placed: { x: number; y: number }[] = [];
      this.markers.forEach(({ node, dot, label }, k) => {
        node.getWorldPosition(dot.position);
        dot.visible = t * 7 >= k;
        label.hidden = !dot.visible;
        const p = this.s.screen(dot.position);
        while (
          placed.some(
            (l) => Math.abs(l.x - p.x) < innerWidth * 0.014 && Math.abs(l.y - p.y) < innerHeight * 0.019,
          )
        )
          p.x += innerWidth * 0.016;
        placed.push(p);
        label.style.left = p.x + 'px';
        label.style.top = p.y + 'px';
      });
      this.flows.forEach(({ nodes, track, bead }, k) => {
        const pos = track.geometry.attributes.position;
        const points = nodes.map((node, j) => {
          const p = node.getWorldPosition(new T.Vector3());
          pos.setXYZ(j, p.x, p.y, p.z);
          return p;
        });
        pos.needsUpdate = true;
        const phase = ((t * 0.45 + k * 0.1) % 1) * (points.length - 1),
          j = Math.floor(phase);
        bead.position.copy(points[j]).lerp(points[j + 1], phase - j);
      });
    }
    if (i === 2) {
      if (this.auto) this.weigh = Math.round((1 - Math.cos((t * Math.PI) / 5)) * 4);
      const grams = this.weigh * numberOf(demo.weight),
        force = grams * 0.01,
        threshold = numberOf(prima.back);
      const curl = force < threshold ? 0 : Math.min(0.85, 0.09 + 2.9 * (force - threshold));
      // Ease the compliance as weights are placed or lifted.
      const weight = 1 - Math.exp(-dt * 6);
      h.control.setFingerCurl(
        'FF',
        T.MathUtils.lerp(h.control.targets.FF2 / h.cfg.presets.curl.FF2, curl, weight),
      );
      this.ui.el('#load').textContent = force.toFixed(2) + units.force;
      this.ui.el('#load-caption').textContent =
        grams + units.grams + '　/　' + (curl ? '指尖退让' : '指尖保持');
      const tip = h.world(h.cfg.tips.FF),
        p = this.s.screen(tip),
        target = this.ui.el('.tip-target');
      target.style.left = p.x + 'px';
      target.style.top = p.y + 'px';
      this.weights.forEach((m, k) => {
        m.visible = k < this.weigh;
        m.position.copy(tip);
        m.position.y += 0.023 + k * 0.0105;
        m.position.z += 0.025;
      });
    }
    if (i === 3) {
      const duration = graspMs / 1000,
        realStart = 0.65,
        slowStart = 1.6,
        slowLength = duration * numberOf(demo.slow);
      const slow = t >= slowStart;
      const amount =
        this.scrub ??
        T.MathUtils.clamp(slow ? (t - slowStart) / slowLength : (t - realStart) / duration, 0, 1);
      this.motion.blend('neutral', 'curl', amount, t * 1000);
      // The ruler samples the authored trajectory exactly, even during a backwards seek.
      h.control.update(1);
      this.ui.el('#clock').textContent = Math.round(amount * graspMs) + units.milliseconds;
      this.ui.el('#speed').textContent =
        this.scrub !== null ? '手动逐帧' : slow ? '慢放 · ' + demo.slow.value : '实际速度';
      this.ui.el<HTMLInputElement>('#ruler').value = String(Math.round(amount * graspMs));
    }
    if (i === 4) {
      h.pose('point');
      const zoom = T.MathUtils.smoothstep(t, 0, 1.8);
      h.place(h.localAnchor(h.cfg.tips.FF), -this.s.aspect * 0.2, -0.16, 3.25 + 3.1 * zoom, -0.92, -1.1);
    }
    if (i === 5) h.place(center, 0, -0.174, 2.55, -1.37, 1.07);
  }
}
