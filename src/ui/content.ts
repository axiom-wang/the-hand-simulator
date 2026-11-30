import type { HandId } from '../hands/types';

export const HUMAN_REF = {
  title: '对照组 · 你的手',
  line: '27 块骨头 · 约 27 个自由度 · 约 17,000 个触觉感受器 · 指甲',
};

/** How each hand is driven, phrased for the player. */
export const CONTROL_HINT: Record<HandId, { camera: string; mouse: string; short: string }> = {
  pincer: {
    camera: '捏合拇指和食指：两指间的距离就是夹爪的开口。别的手指它看不见。',
    mouse: '滚轮或按住左键收紧，右键松开。它没有力觉，只知道开口宽度。',
    short: '捏合 = 夹紧',
  },
  soft: {
    camera: '握拳给三根硅胶手指充气，张开手掌放气。它很温柔，也很慢。',
    mouse: '按住左键充气，右键放气。气压建立需要时间。',
    short: '握拳 = 充气',
  },
  bionic: {
    camera: '五根手指各自弯曲，但每根手指只有一个电机——三个关节只能一起动。',
    mouse: '滚轮 / 左键整手收紧，数字键 1–5 单独弯曲一根手指。',
    short: '每指 1 个电机',
  },
  tendon: {
    camera: '你的每一个关节都会被复制——包括你的手抖。',
    mouse: '滚轮 / 左键整手收紧，数字键 1–5 单独弯曲一根手指。',
    short: '逐关节复制',
  },
};

export const SENSING_LABEL: Record<string, string> = {
  none: '无力觉传感器',
  pressure: '只知道气压',
  current: '电机电流估算',
  tactile: '指尖触觉',
};

export const MOUSE_LEGEND: [string, string][] = [
  ['移动', '鼠标'],
  ['收紧 / 松开', '左键 · 右键'],
  ['微调握力', '滚轮'],
  ['前后', 'W · S'],
  ['手腕旋转', 'Q · E'],
  ['单指', '1–5'],
  ['拇指+食指捏合', 'X'],
];

export const ABOUT = {
  title: '关于这件作品',
  body: [
    '1988 年，机器人学家汉斯·莫拉维克指出：让计算机下棋相对容易，让它拥有一岁孩子的感知与行动能力却极其困难。这被称为“莫拉维克悖论”。',
    '这里的四只机械手对应真实世界里的四类设计：工业夹爪、气动软体手、连杆仿生手、腱驱灵巧手。它们的自由度、驱动方式、力量与感知各不相同——你会在游戏里亲手感受到这些差别。',
    '摄像头画面只在你的浏览器里处理（MediaPipe 手部关键点模型），不会上传到任何地方。',
  ],
};
