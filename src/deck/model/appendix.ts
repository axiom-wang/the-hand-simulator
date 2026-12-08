// Appendix of the model-company deck (A key). Shown when the CTO or an
// algorithm lead asks for details. Numbers: 参数口径表 part 一 only.
import type { Competitors } from '../pages';

export const modelTabs = ['A1 关键参数', 'A2 竞品对比', 'A3 开发与数据工具链', 'A4 来源与授权'];
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

type Row = [string, string, string, string];
const SPECS: Row[] = [
  ['自由度 / 驱动', '22 关节 · 全关节直驱', '23 自由度（19 主动含腕部 2 轴，4 被动）· 腱绳 + 直驱混合', '臂腕 7 轴（臂 5 轴 + 腕 2 轴）+ Flex 2 手'],
  ['重量', '850 g', '手掌 400 g · 整手含小臂 ≤2 kg', '本体 ≤11 kg'],
  ['尺寸 / 工作范围', '190 × 90.5 × 44 mm · 抓握直径 φ10–220 mm', '406 × 176 × 82.5 mm · 最小抓握 6 mm', '臂展 686.5 mm（J2 中心至腕轴中心）'],
  ['负载', '提拉 20 kg / 平举 10 kg · 额定抓握 ≥1.5 kg', '短时最大 12 kg · 额定 4 kg · 钩握 8 kg · 手掌向上 10 kg', '最大负载 3 kg'],
  ['速度 / 精度', '抓握时间 0.1 s · 重复定位精度 0.5 mm', '张开 0.5 s/次 · 手指重复定位精度 ≤±0.3 mm', '—'],
  ['力 / 柔顺', '最小反驱力 0.2 N · 最大指尖力 20 N · MIT 力位混合控制', '最大指尖力 ≥10 N · 手掌握力 ≥60 N · 位置控制', '—'],
  ['触觉', '五指指尖视触觉，三维力；触发 / 分辨率 0.1 N，量程 0.1–20 N；60 Hz', '压阻式，指尖与手掌三维、指腹一维，阵列间距 1 mm；法向 0.1 N；60 Hz', '同 Flex 2'],
  ['其他感知', '—', '掌心 ToF 8×8 分区；腕部 RGB-D 双目相机（选配）', '同 Flex 2'],
  ['寿命 / 防护', '视触觉按压寿命 200 万次 · 未做防水设计', '100 万次开合 · IP30（主体，不含腕部线缆接口）', '—'],
  ['电气', '24 V / 5 A', '48 V / 3 A（最大 5 A）', '见用户手册'],
];

const TOOLS: Row[] = [
  ['通信', 'CAN FD / EtherCAT（100 Mbps，支持 DC 同步）；视触觉走 USB 2.0', 'EtherCAT（CiA 402）/ CAN FD；腕部相机走 USB Type-C', '臂与腕 EtherCAT；手指、手掌、触觉 CAN FD；腕部相机走内置 USB'],
  ['开发', 'SDK、ROS 1/2、独立视触觉 SDK、运动学库 + 强化学习示例、在线升级、出厂预标定', 'SDK、ROS 1/2、预置动作（Home / Ready / Grasp / Pinch）、在线升级', '集成上位机、SDK（臂手协同、手部感知读取示例）'],
  ['仿真', 'URDF、MuJoCo / Isaac Lab', 'URDF、MuJoCo / Isaac Lab', '臂手 URDF'],
  ['遥操作 / 示教', '已在内部适配 Manus 手套', 'Studio 支持 Manus 等外部手套示教，可录制并在手上回放；其他手套可通过 SDK 指令接入', '—'],
  ['数据录制与同步', '关节、触觉、相机的同步录制与导出格式：按客户工作流验证（对外口径待研发确认）', '同左', '同左'],
];

function grid(rows: Row[]) {
  return `<table class="full"><thead><tr><th></th><th class="ours">Prima 1</th><th class="ours">Flex 2</th><th>Synca XFS</th></tr></thead>
    <tbody>${rows.map(r => `<tr><th>${esc(r[0])}</th>${r.slice(1).map((v, i) => `<td class="${i < 2 ? 'ours' : ''}">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

const PUBLIC = [
  ['自然意志 Natura-1 技术报告（2026-10）', 'https://www.naturewill.com/blog/natura-1?lang=zh-CN'],
  ['EgoScale（UT Austin，2026-02）', 'https://arxiv.org/abs/2602.16710'],
  ['Genesis AI GENE-26.5（2026-05）', 'https://www.therobotreport.com/genesis-ai-introduces-gene-foundation-model-more-dexterous-manipulation/'],
  ['Sharpa CraftNet', 'https://www.webull.com/news/14156305648665600'],
  ['具身数采行业动态', 'http://news.10jqka.com.cn/20261031/c681322582.shtml'],
];

export function renderModelAppendix(c: Competitors, tab: number) {
  const head = `<header><p class="kicker"><i></i>附录<span>/</span>APPENDIX</p>
    <nav>${modelTabs.map((t, i) => `<button data-tab="${i}" class="${i === tab ? 'on' : ''}">${t}</button>`).join('')}</nav>
    <button class="close" aria-label="关闭附录">A · 关闭</button></header>`;
  let body = '';
  if (tab === 0) {
    body = grid(SPECS) + `<p class="note">参数以最新版产品手册为准：Prima 1 产品手册 V1.5 / 用户手册 V1.5，Flex 2 用户手册 V2.6 / 产品手册 V1.3，Synca XFS 用户手册 V1.3。负载按工况报，重量按部件范围报，口径不同的数字不直接横比。</p>`;
  } else if (tab === 1) {
    body = `<table class="full"><thead><tr><th></th>${c.columns.map(col => `<th class="${col.ours ? 'ours' : ''}"><small>${col.maker}</small>${col.name}</th>`).join('')}</tr></thead>
      <tbody>${c.rows.map(r => `<tr><th>${r.label}</th>${r.values.map((v, j) => `<td class="${c.columns[j].ours ? 'ours' : ''}">${esc(v)}</td>`).join('')}</tr>`).join('')}
      <tr class="best"><th>${c.bestFor.label}</th>${c.bestFor.values.map((v, j) => `<td class="${c.columns[j].ours ? 'ours' : ''}">${esc(v)}</td>`).join('')}</tr></tbody></table>
      <p class="note">${esc(c.footnote.replace('，完整对比与来源见附录（按 A 键）', ''))}。只用公开资料；建议在客户自己的平台和任务上对测后再下结论。</p>`;
  } else if (tab === 2) {
    body = grid(TOOLS) + `<p class="note">询价时确认 CAN 适配器、EtherCAT 接线、相机选配和视触觉模块。视触觉在仿真中的建模仍在和合作方联合开发。</p>`;
  } else {
    body = `<div class="sources">
      <section><h3>曦诺产品</h3><ul>
        <li><b>Prima 1 产品手册 V1.5 / 用户手册 V1.5</b><span>https://github.com/xynova-tech/Prima1</span></li>
        <li><b>Flex 2 用户手册 V2.6 / 产品手册 V1.3</b><span>https://github.com/xynova-tech/Flex2</span></li>
        <li><b>Synca XFS 用户手册 V1.3</b><span>https://github.com/xynova-tech/Synca-XFS</span></li></ul></section>
      <section><h3>行业公开资料（讲稿引用）</h3><ul>${PUBLIC.map(([l, u]) => `<li><b>${esc(l)}</b><span>${esc(u)}</span></li>`).join('')}</ul></section>
      ${c.sources.map(s => `<section><h3>${s.product}</h3><ul>${s.items.map(i => `<li><b>${esc(i.label)}</b><span>${esc(i.url)}</span></li>`).join('')}</ul></section>`).join('')}
      <section><h3>素材授权</h3><ul>
        <li><b>人手虚影模型：WebXR Input Profiles「generic-hand」（MIT）</b><span>https://github.com/immersive-web/webxr-input-profiles</span></li>
        <li><b>人手动作为示意编排，不是动作捕捉数据</b><span>—</span></li></ul></section></div>
      <p class="note">网页资料获取日期：${c.sourcesRetrieved}（竞品）、2026-12-08（行业资料）。</p>`;
  }
  return `<div class="sheet">${head}<div class="body">${body}</div><footer>← → 切换　·　A 关闭</footer></div>`;
}
