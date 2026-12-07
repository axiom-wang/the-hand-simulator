import { flex, prima } from './facts';
export const chapters = ['指尖相触', '客户身份', 'Flex 2', 'Prima 1', '遥操作', '怎么选', '收尾'];
const common = [2, 3, 4, 5, 6];
export const personas = [
  {
    name: '通用',
    order: common,
    values: ['', '', '', '', ''],
    facts: [flex.palm, flex.touch, prima.back, prima.grasp],
  },
  {
    name: '高校科研',
    order: [3, 2, 4, 5, 6],
    values: [
      '把感知用于接触实验。',
      prima.control.value + '，让外力成为研究变量。',
      '为模仿学习采集操作轨迹。',
      prima.software.value,
      '把研究问题带回实验室。',
    ],
    facts: [prima.back, prima.resolution, prima.control, flex.touch],
  },
  {
    name: '具身大模型与数据采集',
    order: [4, 2, 3, 5, 6],
    values: [
      '在同一只手上观察多模态感知。',
      '让指尖的接触力可测。',
      '把遥操作过程变成训练数据。',
      '按训练任务选择感知通道。',
      '从一次操作开始积累样本。',
    ],
    facts: [flex.active, flex.zones, flex.rate, prima.resolution],
  },
  {
    name: '机器人整机厂',
    order: [2, 3, 5, 6],
    values: [
      '手掌 ' + flex.palm.value + '，把动力放进小臂。',
      '通过 ' + prima.bus.value + ' 接入整机。',
      '',
      '从末端负担和通信接口选型。',
      '按 ' + flex.life.value + ' 开合寿命评估使用周期。',
    ],
    facts: [flex.palm, flex.life, flex.bus, flex.rated, prima.bus],
  },
  {
    name: '工业落地',
    order: [2, 4, 5, 6],
    values: [
      '用全掌触觉观察接触。',
      '',
      '用预置动作复现作业流程。',
      '按额定负载和作业动作选型。',
      '从具体工件验证抓取动作。',
    ],
    facts: [flex.rated, flex.hook, flex.touch, flex.actions],
  },
  {
    name: '采购与商务',
    order: [2, 3, 5, 6],
    values: [
      '感知集成，适合部署评估。',
      '直驱关节，适合研究评估。',
      '',
      '按实际用途选择产品线。',
      '全栈自研自产，自有工厂。',
    ],
    facts: [flex.palm, flex.life, prima.grasp, prima.lift],
  },
];
