// Product copy and its provenance travel together, including values used in simulations.
const flexManual = 'Flex 2 用户手册 V2.6 / 产品手册 V1.3';
const primaManual = 'Prima 1 产品手册 V1.5 / 用户手册 V1.5';
const spec = (label: string, value: string, source: string) => ({
  kind: 'spec' as const,
  label,
  value,
  source,
});
const f = (label: string, value: string) => spec(label, value, flexManual);
const p = (label: string, value: string) => spec(label, value, primaManual);
const illustration = (label: string, value: string) => ({
  kind: 'illustration' as const,
  label,
  value,
  source: '展示原型 · 原理示意',
});
export type Fact = ReturnType<typeof spec> | ReturnType<typeof illustration>;
export const flex = {
  axes: f('自由度', '23'),
  active: f('主动关节', '19'),
  passive: f('被动关节', '4'),
  drive: f('驱动', '腱绳 + 直驱混合驱动'),
  motor: f('动力', '自研微型电缸、自研空心杯电机'),
  palm: f('手掌重量', '400g'),
  weight: f('整手含小臂', '≤2kg'),
  size: f('整手尺寸', '406 × 176 × 82.5mm'),
  open: f('张开速度', '0.5s/次'),
  tip: f('最大指尖力', '≥10N'),
  grip: f('手掌握力', '≥60N'),
  load: f('短时最大负载', '12kg'),
  rated: f('额定负载', '4kg'),
  hook: f('钩握负载', '8kg'),
  up: f('手掌向上负载', '10kg'),
  repeat: f('手指重复定位精度', '≤±0.3mm'),
  minGrip: f('最小抓握', '6mm'),
  life: f('开合寿命', '100 万次'),
  sensing: f('压阻式触觉', '指尖和手掌三维，指腹一维'),
  pitch: f('阵列间距', '1mm'),
  touch: f('法向触发力', '0.1N'),
  resolution: f('法向分辨率', '0.1N'),
  range: f('法向量程', '0.1–20N'),
  shear: f('切向触发力', '0.5N'),
  rate: f('触觉采样率', '60Hz'),
  response: f('触觉响应', '10ms'),
  depth: f('腕部 RGB-D 测距', '4–100cm'),
  field: f('深度视场角', '88° × 65°'),
  zones: f('掌心 ToF 分区', '8 × 8'),
  tofRange: f('最大测距', '350cm'),
  tofField: f('接近觉视场角', '90°'),
  bus: f('通信接口', 'EtherCAT / CAN FD'),
  power: f('供电', '48V'),
  software: f('软件', 'SDK、ROS 1/2、URDF、MuJoCo / Isaac Lab'),
  actions: f('预置动作', 'Home / Ready / Grasp / Pinch'),
};
export const prima = {
  axes: p('自由度', '22'),
  drive: p('驱动', '全关节直驱，零背隙，毫秒级响应'),
  weight: p('整手重量', '850g'),
  size: p('整手尺寸', '190 × 90.5 × 44mm'),
  diameter: p('抓握直径', 'φ10–220mm'),
  grasp: p('抓握时间', '0.1s'),
  tip: p('最大指尖力', '20N'),
  thumb: p('拇指力', '≥20N'),
  fingers: p('食指、中指、无名指力', '≥15N'),
  little: p('小指力', '≥12N'),
  grip: p('整手握力', '≥85N'),
  lift: p('抓握提拉负载', '20kg'),
  flat: p('平举负载', '10kg'),
  ratio: p('负载自重比', '≥20'),
  repeat: p('重复定位精度', '0.5mm'),
  back: p('最小反驱力', '0.2N'),
  sensing: p('五指指尖视触觉', '三维力'),
  trigger: p('触发力', '0.1N'),
  resolution: p('分辨率', '0.1N'),
  range: p('触觉量程', '0.1–20N'),
  rate: p('采样率', '60Hz'),
  response: p('响应时间', '40ms'),
  bus: p('通信接口', 'CAN FD / EtherCAT'),
  power: p('供电', '24V'),
  software: p('软件', 'SDK、ROS 1/2、URDF、MuJoCo / Isaac Lab'),
  control: p('控制', 'MIT 力位混合控制'),
  learning: p('训练', '强化学习示例'),
};
export const demo = {
  weight: illustration('每枚砝码', '5g'),
  threshold: illustration('近似等效重量', '20g'),
  lightTouch: illustration('近似等效重量', '10 克'),
  maxPress: illustration('模拟按压上限', '5N'),
  mass: illustration('比较质量', '500g'),
  far: illustration('远端距离', '40cm'),
  near: illustration('近端距离', '10cm'),
  ratio: illustration('转动惯量之比', '16 倍'),
  slow: illustration('时间放大', '20 倍'),
};
export const company = spec(
  '自研自产',
  '电机、电缸、减速器、丝杠、驱控、算法',
  '曦诺未来 · 展示需求公司资料',
);
export const numberOf = (fact: Fact) => parseFloat(fact.value);
export const units = { force: 'N', milliseconds: 'ms', seconds: '秒', grams: 'g' };
export const graspMs = numberOf(prima.grasp) * 1000;
