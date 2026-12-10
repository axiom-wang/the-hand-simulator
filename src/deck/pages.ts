// The 14 pages of the customer deck. Every number on these pages comes from the
// parameter table (参数口径表 part 1) or the competitor comparison; anything
// that is only illustrative is labelled 示意 on the page.
import * as T from 'three';
import { type Actor, type Model, type Stage, type Cam, ORANGE, smooth, ease } from './engine';
import { logoSvg } from '../brand/logo';
import { ORANGE_30 } from '../brand/tokens';

export interface Competitors {
  footnote: string; columns: { id: string; name: string; maker: string; ours?: boolean }[];
  rows: { id: string; label: string; main: boolean; values: string[] }[];
  bestFor: { label: string; values: string[] }; conclusion: string;
  sources: { product: string; items: { label: string; url: string }[] }[]; sourcesRetrieved: string;
  synca: { columns: string[]; rows: { label: string; values: string[] }[] };
}
/** photo / qr: image paths relative to the deck folder (e.g. "media/qr.png"); empty = not shown. */
export interface Contact { name: string; title: string; phone: string; email: string; photo?: string; qr: string }
/** Contact block of the closing pages. With a photo: photo · details · QR (if any). Without: QR (or its placeholder) · details, as before. */
export const contactCard = (k: Contact) => {
  const details = `<div><b>${k.name}</b><span>${k.title}</span><span>${k.phone}</span><span>${k.email}</span></div>`;
  const qr = k.qr ? `<div class="qr"><img src="${k.qr}" alt="二维码"></div>` : '';
  return k.photo ? `<div class="photo"><img src="${k.photo}" alt="${k.name}"></div>${details}${qr}` : (qr || '<div class="qr">二维码</div>') + details;
};

export interface Ctx {
  stage: Stage; a: Record<Model, Actor>;
  /** Seconds since the page (or replay) started. */
  t: number; beat: number;
  layer: HTMLElement;
  comp: Competitors; contact: Contact;
  at(time: number, fn: () => void): void;
  every(fn: (dt: number) => void): void;
  label(target: T.Object3D | (() => T.Vector3 | null), html: string, cls?: string): HTMLElement;
  /** Add an object to the scene (or under a parent) for this page only. */
  add<O extends T.Object3D>(obj: O, parent?: T.Object3D): O;
  /** Run when the page is left (or replayed): undo changes made to shared rigs. */
  exit(fn: () => void): void;
  /** Seconds after enter at which [data-at] text starts its clock. */
  textStart: number;
  /** Reveal all timed text now (used when → is pressed mid-reveal). */
  revealAll(): void;
  /** Lay out the actors: those not listed go offstage. */
  cast(places: Partial<Record<Model, { pos: [number, number, number]; yaw?: number; scale?: number }>>, dur?: number): void;
  look(cam: Cam, dur?: number): number;
}

export interface Page {
  id: string; chapter: string; title: string; notes: string;
  /** Extra key presses handled inside the page before moving on. */
  beats?: number;
  /** Text keeps revealing until this many seconds after textStart; → completes it first. */
  revealEnd?: number;
  /** Brand theme (cover / closing): 智核蓝→脉冲蓝 gradient behind the stage, white type and logo. */
  theme?: 'brand';
  html(ctx: Ctx): string;
  enter(ctx: Ctx): void;
  beat?(ctx: Ctx, n: number): void;
}

const node = (a: Actor, name: string) => {
  const n = a.rig.root.getObjectByName(name);
  if (!n) throw Error('缺少节点 ' + name);
  return n;
};
const kicker = (n: string, s: string) => `<p class="kicker"><i></i>${n}<span>/</span>${s}</p>`;
const src = (s: string) => `<p class="src">${s}</p>`;
const big = (n: string, unit = '', at?: number, extra = '') => `<div class="big"${at !== undefined ? ` data-at="${at}"` : ''}${extra}><b>${n}</b>${unit ? `<small>${unit}</small>` : ''}</div>`;

function glowDot(radius = .006) {
  const g = new T.Group();
  const core = new T.Mesh(new T.SphereGeometry(radius, 24, 16), new T.MeshBasicMaterial({ color: ORANGE, transparent: true, depthTest: false }));
  const halo = new T.Mesh(new T.SphereGeometry(radius * 2.6, 24, 16), new T.MeshBasicMaterial({ color: ORANGE, transparent: true, opacity: .22, depthWrite: false, depthTest: false }));
  core.renderOrder = halo.renderOrder = 12;
  g.add(halo, core); g.scale.setScalar(.0001);
  return g;
}
function triad() {
  const g = new T.Group();
  const dirs: [number, number, number][] = [[0, 0, 1], [1, 0, 0], [0, 1, 0]];
  for (const [i, d] of dirs.entries()) {
    const arrow = new T.ArrowHelper(new T.Vector3(...d), new T.Vector3(), i === 0 ? .026 : .016, ORANGE, .005, .003);
    arrow.traverse(o => { if (o instanceof T.Mesh || o instanceof T.Line) { (o.material as T.Material).depthTest = false; o.renderOrder = 11; } });
    g.add(arrow);
  }
  return g;
}

const HAND = (x = 0): { pos: [number, number, number] } => ({ pos: [x, 0, 0] });
// Framing presets. Subjects sit right of centre so the left third stays for text.
const FLEX: Cam = { target: [0, .21, 0], az: .16, el: .13, dist: 1.02, shift: 300 };
const PRIMA: Cam = { target: [0, .1, 0], az: .2, el: .16, dist: .56, shift: 300 };
const LINEUP: Cam = { target: [.04, .2, 0], az: .05, el: .08, dist: 2.6, shift: 120 };
const LINEUP_PLACES = { flex2: { pos: [-.52, 0, .3] as [number, number, number] }, prima1: { pos: [-.12, 0, .38] as [number, number, number] }, synca: { pos: [.42, 0, -.3] as [number, number, number] } };

export const pages: Page[] = [
  // ───────────────────────── P1 开场 ─────────────────────────
  {
    id: 'p1', chapter: '1', title: '开场 · 品牌主张', theme: 'brand',
    notes: '不说话，等三行品牌主张出完再开口。第一行出现时指尖亮起橙色：之后整场橙色都代表力和感知。',
    html: () => `<div class="col center-left opening">
      <p class="claim" data-at="0">执灵巧之手</p>
      <p class="claim" data-at=".8">入生产之精微</p>
      <p class="claim" data-at="1.6">平生活之繁杂</p>
      <div class="logo" data-at="2.8">${logoSvg()}</div></div>`,
    enter(c) {
      const f = c.a.flex2;
      c.cast({ flex2: HAND() }, 0);
      f.play(['open_sequence']);
      c.look({ ...FLEX, el: -.05, dist: 1.1, target: [0, .17, 0] }, 0);
      c.look({ ...FLEX }, 3.4);
      c.textStart = 3.1;
      const dot = c.add(glowDot(), node(f, 'FF1_tip'));
      let on = 0;
      c.at(3.1, () => { on = 1; });
      c.every(dt => { const k = T.MathUtils.damp(dot.scale.x, on, 5, dt); dot.scale.setScalar(Math.max(k, .0001)); dot.children[0].scale.setScalar(1 + .15 * Math.sin(c.t * 3)); });
    },
  },
  // ───────────────────────── P2 公司 ─────────────────────────
  {
    id: 'p2', chapter: '2', title: '公司 · 全栈自研', beats: 1,
    notes: '第一拍：成立两年，融资近 15 亿元。强调投资方都是产业方，本身就是机器人未来的大买家和应用方。\n第二拍（再按一次）：五类核心件全部自研。只讲类别，不讲数量和位置。新八骏、展会放在最后一页；媒体报道和客户评价口头提。',
    html: () => `<div class="col">
      ${kicker('02', '公司')}
      <div data-beat-hide="1"><h1 data-at="0">产业资本加持的<br>灵巧手公司</h1>
        <p class="desc" data-at=".4">投资方本身就是机器人未来的大买家和应用方。</p></div>
      <div data-beat="1"><h1 data-at="0">核心部件<br>全栈自研</h1>
        <p class="desc" data-at=".4">从电机、减速器到运动控制算法，<br>五类核心件都在自己手里。</p></div>
    </div>
    <div class="cards" data-beat-hide="1">
      <div data-at=".6"><b>2024.12</b><span>杭州成立</span></div>
      <div data-at=".9"><b>近 15 亿元</b><span>累计融资</span></div>
      <div data-at="1.2"><b>近 500 人</b><span>研发 300+</span></div>
      <div data-at="1.5"><b>5,400㎡</b><span>杭州工厂 · 2026.9 量产</span></div>
    </div>
    <div class="investors" data-beat-hide="1" data-at="2"><span>投资方</span>宁德时代<i></i>京东<i></i>小米<i></i>美团<i></i>理想<i></i>蔚来<i></i>滴滴</div>
    <div data-beat="1">${src('<span data-at=".8">70+ 项专利 ｜ 200+ 项产品测试与验证 ｜ 自建可靠性实验室</span><em data-at=".8">核心件为通用造型示意，不对应产品内部数量与位置</em>')}</div>`,
    enter(c) {
      const f = c.a.flex2;
      c.cast({ flex2: { pos: [.08, 0, -.12] } });
      f.play([]); f.set({});
      c.look({ target: [0, .24, 0], az: .12, el: .1, dist: 1.5, shift: 300 });
    },
    beat(c) {
      const f = c.a.flex2;
      c.cast({ flex2: { pos: [.12, 0, 0] } }, 1.2);
      c.look({ target: [-.02, .27, 0], az: .16, el: .1, dist: 1.25, shift: 330 }, 1.4);
      f.patch({ cores: true });
      const labels: Record<string, string> = { motor_electronics: '电机与电控', joint_module: '减速器 / 关节模组', lead_screw: '丝杠', linear_actuator: '微型电缸', motion_control: '运动控制算法' };
      for (const g of f.rig.overlay.children) {
        if (!labels[g.name]) continue;
        const el = c.label(g, `<b>自研</b>${labels[g.name]}`, 'core');
        el.style.opacity = '0';
        c.at(c.t + 1.2 + .25 * Object.keys(labels).indexOf(g.name), () => { el.style.opacity = '1'; });
      }
    },
  },
  // ───────────────────────── P3 产品家族 ─────────────────────────
  {
    id: 'p3', chapter: '3', title: '产品家族',
    notes: '三款产品，三种用法：Flex 2 面向真实任务和数据采集；Prima 1 面向研究和力控；Synca XFS 是装上就能用的单侧上肢。下面逐款展开。',
    html: () => `<div class="col narrow">
      ${kicker('03', '产品家族')}
      <h1 data-at="0">三款产品<br>覆盖三种用法</h1></div>
      <div class="family">
        <div data-at=".5"><b>Flex 2</b><span>多模态感知的仿生手，<br>面向真实任务和数据采集</span></div>
        <div data-at="1.4"><b>Prima 1</b><span>全关节直驱，<br>面向研究和力控</span></div>
        <div data-at="2.3"><b>Synca XFS</b><span>臂、腕、手一体，<br>装上就能用的单侧上肢</span></div>
      </div>`,
    enter(c) {
      const { flex2, prima1, synca } = c.a;
      c.cast(LINEUP_PLACES);
      for (const x of [flex2, prima1, synca]) { x.set({}); x.disc.visible = true; }
      flex2.play([]); prima1.play([]); synca.play([], { name: 'workspace_sweep', rate: .6 });
      c.look({ ...LINEUP, target: [-.45, .3, 0], dist: 1.6, az: -.25 }, 1.6);
      c.at(1.6, () => c.look({ ...LINEUP }, 4));
      c.textStart = 1.4;
      c.every(dt => { for (const x of [flex2, prima1]) x.spin += dt * .25; });
    },
  },
  // ───────────────────────── P4 Flex 2 仿生 ─────────────────────────
  {
    id: 'p4', chapter: '4', title: 'Flex 2 · 仿生',
    notes: '23 个自由度，按官方 URDF 逐个点亮：橙色是主动关节，灰色是 4 个被动关节，它们跟随相邻关节耦合运动。腕部 2 轴也算在 19 个主动里。然后看一组手势：握拳、捏取、OK、侧握。',
    html: () => `<div class="col">
      ${kicker('04', 'Flex 2 · 仿生')}
      <h1 data-at="0">接近人手的<br>关节结构</h1>
      ${big('23', '自由度', .4)}
      <p class="desc" data-at=".8">19 个主动关节，其中腕部 2 轴；<br>4 个被动关节与相邻关节耦合。</p>
      <p class="legend" data-at="1.2"><i class="dot on"></i>主动关节<i class="dot off"></i>被动关节</p></div>
      ${src('关节数据：Flex 2 官方 URDF V1.1.0 · 动画按 URDF 关节限位与耦合关系驱动')}`,
    enter(c) {
      const f = c.a.flex2;
      c.cast({ flex2: HAND() });
      f.set({ joints: 0 }); f.play([]);
      c.look({ ...FLEX, az: .5, el: .18, dist: .95 });
      const n = f.markers.length;
      f.markers.forEach((m, i) => {
        const el = c.label(m, String(i + 1), 'joint' + (m.userData.passive ? ' passive' : ''));
        el.style.opacity = '0';
        c.at(1.8 + i * .11, () => { f.patch({ joints: i + 1 }); el.style.opacity = '1'; });
      });
      c.at(1.8 + n * .11 + 1, () => { f.play(['gestures']); });
    },
  },
  // ───────────────────────── P5 Flex 2 驱动 ─────────────────────────
  {
    id: 'p5', chapter: '4', title: 'Flex 2 · 驱动',
    notes: '动力放在小臂里，经腱绳传到手指，所以手掌只有 400g。重点：同样的质量放在小臂，比放在指尖时机械臂腕部要承担的力矩小得多。400g 和"整手含小臂 ≤2kg"一起讲，不偷换口径。整页是原理示意，不讲电缸数量和走线。',
    html: () => `<div class="col">
      ${kicker('05', 'Flex 2 · 驱动')}
      <h1 data-at="0">动力后置在小臂<br>手掌更轻</h1>
      ${big('400', 'g 手掌', .4)}
      <p class="desc strong" data-at=".6">整手含小臂 ≤2kg</p>
      <p class="desc" data-at="1">动力集中在小臂，经腱绳传到手指。</p></div>
      <div class="torque" data-at="2.4">
        <p class="t-title">同样的质量，放在哪里？</p>
        <div class="bars"><div><i style="--h:.92"></i><span>放在指尖</span></div><div><i style="--h:.34"></i><span>放在小臂</span></div></div>
        <p class="t-cap">机械臂腕部需承担的力矩 · 原理示意</p>
      </div>
      <p class="badge" data-at="0">原理示意</p>
      ${src('动力区与光路为原理示意，不代表内部部件数量、位置与走线')}`,
    enter(c) {
      const f = c.a.flex2;
      c.cast({ flex2: HAND() });
      f.set({ glass: true });
      f.play([], 'idle_breath');
      c.look({ target: [0, .19, 0], az: .55, el: .1, dist: 1.0, shift: 180 });
      c.at(2, () => f.play([{ name: 'gestures' }], { name: 'open_sequence', rate: .7 }));
    },
  },
  // ───────────────────────── P6 Flex 2 感知 ─────────────────────────
  {
    id: 'p6', chapter: '4', title: 'Flex 2 · 感知', revealEnd: 7,
    notes: '三层感知依次展开：看（腕部相机，选配）→ 靠近（掌心 ToF 8×8 分区）→ 摸（全掌触觉，阵列间距 1mm，法向分辨率 0.1N）。最后抓鸡蛋：接触点亮起是按接触时序做的示意，不是实测压力数据。',
    html: () => `<div class="col">
      ${kicker('06', 'Flex 2 · 感知')}
      <h1 data-at="0">看、靠近、摸<br>三层感知</h1>
      <ol class="layers">
        <li data-at=".6"><b>看</b>腕部 RGB-D 相机<em>选配</em></li>
        <li data-at="2.4"><b>靠近</b>掌心 ToF · 8×8 分区</li>
        <li data-at="4.2"><b>摸</b>全掌压阻触觉</li>
      </ol>
      <div data-at="4.6">${big('1', 'mm 阵列间距')}</div>
      <p class="desc" data-at="5">法向分辨率 0.1N</p></div>
      ${src('相机视锥、ToF 分区与接触亮起均为示意 · 腕部 RGB-D 相机为选配')}`,
    enter(c) {
      const f = c.a.flex2;
      c.cast({ flex2: HAND() });
      f.set({ data: true }); f.play([]);
      c.look({ target: [0, .22, .02], az: .95, el: .22, dist: 1.05, shift: 280 });
      c.at(2.2, () => f.patch({ sensors: 'camera' }));
      c.at(4, () => f.patch({ sensors: 'both' }));
      c.at(5.8, () => { f.patch({ heat: true }); });
      c.at(7.6, () => { f.patch({ sensors: 'none' }); f.play(['grasp_egg'], null); c.look({ target: [0, .26, .02], az: 1.1, el: .2, dist: .8, shift: 300 }, 1.6); });
      // Contact brightness: illustrative, from distance to the egg surface.
      const light = new T.Color(ORANGE_30), hot = new T.Color(ORANGE);
      const box = new T.Box3(), p = new T.Vector3(), q = new T.Vector3();
      c.every(() => {
        if (!f.state.heat) return;
        const egg = (f.rig as unknown as { props: Map<string, T.Object3D> }).props.get('grasp_egg');
        const has = f.clip === 'grasp_egg' && egg?.parent;
        if (has) box.setFromObject(egg!);
        for (const m of f.tactile) {
          let k = 0;
          if (has) {
            m.geometry.computeBoundingSphere();
            p.copy(m.geometry.boundingSphere!.center); m.localToWorld(p);
            box.clampPoint(p, q);
            k = 1 - T.MathUtils.clamp((p.distanceTo(q) - .004) / .016, 0, 1);
          }
          (m.material as T.MeshStandardMaterial).color.copy(light).lerp(hot, k);
          (m.material as T.MeshStandardMaterial).emissive?.copy(hot).multiplyScalar(k * .5);
        }
      });
    },
  },
  // ───────────────────────── P7 Flex 2 性能 ─────────────────────────
  {
    id: 'p7', chapter: '4', title: 'Flex 2 · 性能',
    notes: '三种抓法：包络握短时最大 12kg、额定 4kg；钩握 8kg；手掌向上 10kg。都是单手、不借助手臂的口径。寿命做了 100 万次开合验证。\n红线：不说"每秒 2 次握拳"、20N、20kg；Flex 2 目前只提供位置控制，不说有力控。',
    html: () => `<div class="col">
      ${kicker('07', 'Flex 2 · 性能')}
      <h1 data-at="0">轻手掌<br>也能扛重活</h1>
      ${big('12', 'kg 短时最大', .4)}
      <ul class="specs" data-at=".8">
        <li class="g1"><b>包络握</b>额定 4kg</li>
        <li class="g2"><b>钩握</b>8kg</li>
        <li class="g3"><b>手掌向上</b>10kg</li>
      </ul>
      <p class="desc small" data-at="1.2">单手负载，均不借助手臂</p></div>
      <div class="counter" data-at="1"><b id="count">0</b><span>次开合验证</span></div>
      ${src('负载物与动作为展示示意，动作时长不代表产品速度')}`,
    enter(c) {
      const f = c.a.flex2;
      c.cast({ flex2: HAND() });
      f.set({}); f.play([]);
      c.look({ target: [0, .22, .02], az: .4, el: .16, dist: 1.05, shift: 290 });
      const seq = ['grasp_power', 'grasp_hook', 'grasp_palm_up'];
      seq.forEach((s, i) => c.at(1.8 + i * 4.2, () => {
        f.play([s], null);
        c.look({ target: [0, .22, .02], az: [.45, 1.25, .95][i], el: .16, dist: 1.05, shift: 290 }, 1.2);
        c.layer.querySelectorAll('.specs li').forEach((li, j) => li.classList.toggle('on', j === i));
      }));
      c.at(1.8 + 3 * 4.2 + .5, () => { f.play([]); c.layer.querySelectorAll('.specs li').forEach(li => li.classList.remove('on')); });
      const el = () => c.layer.querySelector<HTMLElement>('#count');
      c.every(() => {
        const k = ease(smooth(c.t, c.textStart + 1, c.textStart + 7.5));
        const e = el(); if (e) e.textContent = Math.round(1e6 * (1 - Math.pow(1 - k, 2))).toLocaleString('en-US');
      });
    },
  },
  // ───────────────────────── P8 Prima 1 直驱 ─────────────────────────
  {
    id: 'p8', chapter: '5', title: 'Prima 1 · 直驱',
    notes: 'Prima 1 是另一条路线：全关节直驱，22 个关节每个都有自己的电机。光点就是 22 个关节的位置。好处是力透明：最小反驱力 0.2N，很小的力就能推动手指。砝码只是示意，不是实测演示。现场样机不能推手指，"力透明"只讲不演。',
    html: () => `<div class="col">
      ${kicker('08', 'Prima 1 · 直驱')}
      <h1 data-at="0">每个关节<br>一个电机</h1>
      ${big('22', '关节全直驱', .4)}
      <p class="desc" data-at="4.4">最小反驱力 <b class="hl">0.2N</b>：<br>很小的力就能推动手指。</p></div>
      ${src('关节光点按官方 URDF 位置标注 · 砝码动画为示意，不代表实测')}`,
    enter(c) {
      const p = c.a.prima1;
      c.cast({ prima1: HAND() }, 1.6);
      p.set({ joints: 0 }); p.play([]);
      c.look({ ...PRIMA, az: .55, el: .2 });
      p.markers.forEach((_, i) => c.at(1.6 + i * .08, () => p.patch({ joints: i + 1 })));
      c.at(4.4, () => { p.patch({ joints: false }); p.play([{ name: 'fingertip_yield', rate: .5 }, { name: 'fingertip_yield', rate: .5 }]); c.look({ ...PRIMA, target: [0, .12, 0], az: .9, el: .22, dist: .55, shift: 320 }, 1.4); });
    },
  },
  // ───────────────────────── P9 Prima 1 感知与速度 ─────────────────────────
  {
    id: 'p9', chapter: '5', title: 'Prima 1 · 感知与速度',
    notes: '五个指尖都是视触觉，能读三维力，分辨率 0.1N。握拳只要 0.1 秒（画面慢放 20 倍）。抓握提拉 20kg，是垂直腕屈指提拉的口径。\n红线：不说 1kHz、0.08s；不报 IP 等级；不说"仿真和真机完全一致"。现场样机没有装视触觉。',
    html: () => `<div class="col">
      ${kicker('09', 'Prima 1 · 感知与速度')}
      <div class="stack">
      <div data-at="0" data-until="5.6"><h1>指尖能读<br>三维力</h1>${big('0.1', 'N 分辨率')}<p class="desc">五指指尖视触觉</p></div>
      <div data-at="6" data-until="10.6"><h1>一次握拳<br>只要</h1>${big('0.1', 's 抓握时间')}<p class="desc">画面慢放 20 倍</p></div>
      <div data-at="11"><h1>抓握提拉</h1>${big('20', 'kg')}<p class="desc">垂直腕屈指提拉</p></div></div></div>
      ${src('力箭头为示意 · 动作时长为视觉节奏，速度以参数口径表为准')}`,
    enter(c) {
      const p = c.a.prima1;
      c.cast({ prima1: HAND() }, .8);
      p.set({ data: true, heat: true }); p.play([]);
      const tip = node(p, 'FF1_tip');
      c.look({ ...PRIMA }, .01);
      // Where the fingertip will be once the hand has arrived at the origin (it may still be entering).
      p.holder.updateMatrixWorld(true);
      const at = p.holder.worldToLocal(tip.getWorldPosition(new T.Vector3()));
      c.look({ target: at.toArray(), az: .75, el: .32, dist: .3, shift: 470 }, 1.8);
      const arrows = (['TH1_tip', 'FF1_tip', 'MF1_tip', 'RF1_tip', 'LF1_tip']).map(n => c.add(triad(), node(p, n)));
      c.every(() => arrows.forEach((a, i) => { a.visible = c.t < 5.8 + c.textStart; a.scale.setScalar(.75 + .25 * Math.sin(c.t * 2.2 + i)); }));
      c.at(c.textStart + 5.6, () => {
        p.set({}); c.look({ ...PRIMA, az: .35 }, 1.2);
        p.play([{ name: 'fast_fist', rate: .05 }], null);
      });
      c.at(c.textStart + 10.6, () => {
        p.play(['lift_heavy'], null);
        c.look({ ...PRIMA, target: [0, .17, 0], dist: .78, az: .4, el: .1 }, 1.2);
      });
    },
  },
  // ───────────────────────── P10 Synca XFS ─────────────────────────
  {
    id: 'p10', chapter: '6', title: 'Synca XFS',
    notes: 'Synca XFS 把五轴机械臂、两轴腕和 Flex 2 集成成一条单侧上肢。臂 5 轴加腕 2 轴，一共 7 轴；本体 ≤11kg，最大负载 3kg。臂展 686.5mm 是 J2 中心到腕轴中心。已有工作台或整机平台要加一条上肢，直接看它。',
    html: () => `<div class="col">
      ${kicker('10', 'Synca XFS')}
      <h1 data-at="0">臂、腕、手<br>装上就能用</h1>
      ${big('7', '轴 臂腕', .4)}
      <p class="desc" data-at=".8">臂 5 轴 + 腕 2 轴，手部自由度另计</p>
      <ul class="specs plain" data-at="1.2"><li><b>≤11kg</b>本体</li><li><b>3kg</b>最大负载</li><li><b>686.5mm</b>臂展</li></ul></div>
      ${src('臂展测量基准：J2 中心至腕轴中心（Synca XFS 用户手册 V1.3）')}`,
    enter(c) {
      const { flex2: f, synca: s } = c.a;
      const sp = new T.Vector3(.12, 0, 0);
      c.cast({ synca: { pos: sp.toArray() as [number, number, number] }, flex2: { pos: [-.5, .25, .25] } }, 1.4);
      s.set({}); f.set({});
      s.showHand(false);
      s.hold('workspace_sweep', 0);
      f.play([], 'idle_breath');
      c.look({ target: [-.08, .45, 0], az: .25, el: .14, dist: 2.55, shift: 260 }, 1.6);
      c.textStart = 3.6;
      c.at(1.5, () => {
        // Fly the free Flex 2 onto the arm flange (Synca's hand base frame).
        s.holder.updateMatrixWorld(true);
        const flange = node(s, 'R_base_link');
        f.holder.updateMatrixWorld(true);
        const inner = f.holder.matrixWorld.clone().invert().multiply(node(f, 'base_link').matrixWorld);
        const target = flange.matrixWorld.clone().multiply(inner.invert());
        const pos = new T.Vector3(), quat = new T.Quaternion(), scl = new T.Vector3();
        target.decompose(pos, quat, scl);
        f.play([], null); f.hold('idle_breath', 0);
        f.flyTo(pos, quat, 1.9);
      });
      c.at(3.5, () => {
        s.copyHandPose(f); s.showHand(true); f.place(null, 0); f.holder.visible = false;
        s.play([{ name: 'workspace_sweep' }, 'reach_grasp_place'], { name: 'workspace_sweep', rate: .5 });
      });
    },
  },
  // ───────────────────────── P11 竞品 ─────────────────────────
  {
    id: 'p11', chapter: '7', title: '竞品对比', revealEnd: 9,
    notes: '只用公开资料。我们输的维度照实放：最小抓握直径和防护，曦诺都不是最优。Flex 2 的重量一定带"含小臂 ≤2kg"。结论：按场景选，而不是按单项参数选，引出下一页选型。客户要看完整 8 项和来源，按 A 打开附录。',
    html: c => {
      const rows = c.comp.rows.filter(r => r.main);
      return `<div class="compare">
      ${kicker('11', '竞品对比')}
      <table><thead><tr><th></th>${c.comp.columns.map(col => `<th class="${col.ours ? 'ours' : ''}"><small>${col.maker}</small>${col.name}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r, i) => `<tr data-at="${.4 + i * 1.2}" data-row="${r.id}"><th>${r.label}</th>${r.values.map((v, j) => `<td class="${c.comp.columns[j].ours ? 'ours' : ''}">${v}</td>`).join('')}</tr>`).join('')}
      <tr class="best" data-at="${.4 + rows.length * 1.2}"><th>${c.comp.bestFor.label}</th>${c.comp.bestFor.values.map((v, j) => `<td class="${c.comp.columns[j].ours ? 'ours' : ''}">${v}</td>`).join('')}</tr></tbody></table>
      <p class="conclusion" data-at="${1.6 + rows.length * 1.2}">${c.comp.conclusion}</p></div>
      ${src(c.comp.footnote)}`;
    },
    enter(c) {
      const { flex2: f, prima1: p } = c.a;
      // Both hands at true relative scale.
      c.cast({ flex2: { pos: [0, 0, 0] }, prima1: { pos: [.2, 0, .08] } });
      f.set({}); p.set({}); f.play([]); p.play([]);
      c.look({ target: [.1, .2, 0], az: .2, el: .12, dist: 1.45, shift: 640 });
      // Touch row → sensing areas light up on both hands.
      const touchAt = .4 + 2 * 1.2;
      c.at(1.6 + touchAt, () => { f.patch({ heat: true }); p.patch({ heat: true }); });
      c.at(1.6 + touchAt + 1.2, () => { f.patch({ heat: false }); p.patch({ heat: false }); });
      c.textStart = 1.6;
    },
  },
  // ───────────────────────── P12 选型 ─────────────────────────
  {
    id: 'p12', chapter: '8', title: '选型',
    notes: '请客户一起回答三个问题，点选后舞台切到推荐型号。两题意见不一致时，推荐两款对测。',
    html: () => `<div class="col wide picker">
      ${kicker('12', '选型')}
      <h1 data-at="0">三个问题<br>找到适合您的那只手</h1>
      <div class="qs" data-at=".5">
        <div class="q" data-q="0"><p>1　您主要做？</p><button data-v="prima1">研究、力控</button><button data-v="flex2">真实任务、数据采集</button></div>
        <div class="q" data-q="1"><p>2　您更需要？</p><button data-v="prima1">指尖力透明</button><button data-v="flex2">多模态感知</button></div>
        <div class="q" data-q="2"><p>3　您现在？</p><button data-v="hand">已经有机械臂</button><button data-v="synca">需要整套单侧上肢</button></div>
      </div>
      <div class="result"></div></div>`,
    enter(c) {
      const { flex2, prima1, synca } = c.a;
      const lineup = () => {
        c.cast(LINEUP_PLACES);
        for (const x of [flex2, prima1, synca]) x.set({});
        flex2.play([]); prima1.play([]); synca.play([], { name: 'workspace_sweep', rate: .5 });
        c.look({ ...LINEUP, shift: 380, dist: 2.4 });
      };
      lineup();
      const answers: (string | undefined)[] = [];
      c.layer.querySelectorAll<HTMLButtonElement>('.q button').forEach(b => b.onclick = () => {
        const q = Number(b.parentElement!.dataset.q);
        answers[q] = b.dataset.v;
        b.parentElement!.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
        if (answers.filter(Boolean).length < 3) return;
        const res = c.layer.querySelector<HTMLElement>('.result')!;
        let pick: Model | 'both';
        if (answers[2] === 'synca') pick = 'synca';
        else if (answers[0] === answers[1]) pick = answers[0] as Model;
        else pick = 'both';
        const why: Record<string, [string, string]> = {
          flex2: ['Flex 2', '腕部视觉、掌心接近觉和全掌触觉接进同一任务，适合真实任务和数据采集。'],
          prima1: ['Prima 1', '22 关节全直驱，最小反驱力 0.2N，适合多关节独立控制和指尖接触研究。'],
          synca: ['Synca XFS', '臂、腕、手一体，减少单侧上肢的装配和联调。'],
          both: ['Flex 2 + Prima 1 对测', '两项需求各偏一边，建议用您的任务在两款上各跑一遍再定。'],
        };
        res.innerHTML = `<p class="rk">推荐</p><p class="rn">${why[pick][0]}</p><p class="rw">${why[pick][1]}</p>`;
        res.classList.add('in');
        for (const x of [flex2, prima1, synca]) x.disc.visible = false;
        if (pick === 'synca') {
          c.cast({ synca: { pos: [.1, 0, 0] } });
          synca.play(['reach_grasp_place'], { name: 'workspace_sweep', rate: .5 });
          c.look({ target: [0, .45, 0], az: .25, el: .14, dist: 2.4, shift: 380 });
        } else if (pick === 'both') {
          c.cast({ flex2: { pos: [-.05, 0, 0] }, prima1: { pos: [.22, 0, .05] } });
          flex2.play(['gestures']); prima1.play([{ name: 'fast_fist', rate: .05 }]);
          c.look({ target: [.08, .18, 0], az: .2, el: .14, dist: 1.1, shift: 400 });
        } else if (pick === 'flex2') {
          c.cast({ flex2: HAND() });
          flex2.set({ heat: true }); flex2.play(['grasp_egg']);
          c.look({ ...FLEX, az: 1, shift: 400 });
        } else {
          c.cast({ prima1: HAND() });
          prima1.play(['fingertip_yield']);
          c.look({ ...PRIMA, az: .7, shift: 400 });
        }
      });
    },
  },
  // ───────────────────────── P13 仿真到真机 ─────────────────────────
  {
    id: 'p13', chapter: '9', title: '从仿真到真机',
    notes: '点破这一句：您刚才看到的这只手，就是您拿到 SDK 后在仿真里跑的那只手。前面每个动作都由官方开源 URDF 按真实自由度驱动。提供 SDK、ROS 1/2、URDF、MuJoCo / Isaac Lab。不说"仿真和真机完全一致"。',
    html: () => `<div class="sim">
      ${kicker('13', '从仿真到真机')}
      <h1 data-at="0">您刚才看到的这只手，<br>就是您拿到 SDK 后在仿真里跑的那只手。</h1>
      <div class="panes">
        <div class="pane code" data-at=".8"><p class="ph">URDF · Python</p><pre><span class="c"># 示例：加载官方 URDF，驱动同一组关节</span>
<span class="k">import</span> mujoco

model = mujoco.MjModel.from_xml_path(
    <span class="s">"xynova_flex2_right.urdf"</span>)
data = mujoco.MjData(model)

<span class="c"># 关节名与官方 URDF 一致</span>
data.joint(<span class="s">"FF2"</span>).qpos = <span class="n">1.2</span>
data.joint(<span class="s">"MF2"</span>).qpos = <span class="n">1.2</span>
data.joint(<span class="s">"TH2"</span>).qpos = <span class="n">0.6</span>
mujoco.mj_step(model, data)</pre><p class="pf">示意代码，接口以 SDK 文档为准</p></div>
        <div class="pane mid" data-at="1.2"><p class="ph">仿真</p><video muted playsinline loop data-src="media/p13-sim.mp4"></video><p class="pf missing">仿真录屏待补 · 当前为 URDF 实时渲染</p></div>
        <div class="pane" data-at="1.6"><p class="ph">真机</p><video muted playsinline loop data-src="media/p13-real.mp4"></video><div class="slot">真机视频待补</div></div>
      </div>
      <p class="tags" data-at="2.2"><span>SDK</span><span>ROS 1/2</span><span>URDF</span><span>MuJoCo / Isaac Lab</span></p></div>`,
    enter(c) {
      const f = c.a.flex2;
      c.cast({ flex2: HAND() });
      f.set({}); f.play([], 'gestures');
      c.look({ target: [0, .19, 0], az: .55, el: .14, dist: 1.5, shift: 0 });
      c.layer.querySelectorAll<HTMLVideoElement>('video').forEach(v => {
        v.onloadeddata = () => { v.closest('.pane')!.classList.add('has-video'); v.currentTime = 0; void v.play(); };
        v.src = v.dataset.src!;
      });
    },
  },
  // ───────────────────────── P14 下一步 ─────────────────────────
  {
    id: 'p14', chapter: '0', title: '下一步', theme: 'brand',
    notes: '合作四步：需求沟通 → 演示 → 签 NDA 拿 SDK、图纸和法兰对接图 → 样机试用或整套方案落地。最后一行背书：杭州新八骏里唯一的具身智能企业；今年参加了 ICRA、IROS、WAIC、WRC。',
    html: c => `<div class="col">
      ${kicker('14', '下一步')}
      <h1 data-at="0">从一次沟通开始</h1>
      <ol class="steps">
        <li data-at=".4"><b>01</b>需求沟通<span>场景、阶段、预算</span></li>
        <li data-at=".7"><b>02</b>现场或线上演示</li>
        <li data-at="1"><b>03</b>签 NDA<span>提供 SDK、图纸和法兰对接图</span></li>
        <li data-at="1.3"><b>04</b>样机试用<span>或整套方案落地</span></li>
      </ol>
      <p class="trust" data-at="1.8">杭州新八骏，其中唯一的具身智能企业 ｜ 2026 年参加 ICRA、IROS、WAIC、WRC 等展会</p>
      <div class="contact" data-at="2.2">
        ${contactCard(c.contact)}
      </div></div>`,
    enter(c) {
      const { flex2, prima1, synca } = c.a;
      c.cast(LINEUP_PLACES);
      for (const x of [flex2, prima1, synca]) x.set({});
      flex2.play([]); prima1.play([]); synca.play([], { name: 'workspace_sweep', rate: .4 });
      c.look({ ...LINEUP, target: [.06, .36, 0], shift: 400, dist: 3.4, el: .1 });
    },
  },
];

/** Number keys → first page of each chapter. */
export const chapterIndex = (key: string) => pages.findIndex(p => p.chapter === key);
