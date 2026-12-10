// 曦诺未来 · Xynova brand tokens (VI 规范手册 V2.0 · 色彩系统 / 字体).
// CSS mirrors these in src/brand/brand.css; 3D materials and canvas textures import them from here.

// ── 品牌色 (≤35%) ──
/** Xynova 脉冲蓝 — online / UI / keynote accent. */
export const PULSE = 0x1c75f7;
/** Xynova 智核蓝 — deep brand blue (gradients, dark accents). */
export const CORE = 0x0032a0;

// ── 主色 (≥50%) ──
/** 微白 — backgrounds. */
export const WHITE = 0xfafafa;
/** 浅银 — secondary surfaces. */
export const SILVER = 0xe8e8e8;

// ── 辅助色 (≤15%, small accents; 70/50/30/10% tints allowed) ──
export const INK = 0x161616;
/** Brand orange — in the decks it means one thing only: force / touch / contact. */
export const ORANGE = 0xfe5000;
export const ORANGE_70 = 0xfe854c;
export const ORANGE_50 = 0xfea880;
export const ORANGE_30 = 0xffcbb3;
export const ORANGE_10 = 0xffeee6;
export const SKY = 0xd4e3f4;
export const VIOLET = 0x8290fe;
export const SAND = 0xefe3ce;
export const STONE = 0x9e9a94;

/** Ink tints over 微白 (text greys). */
export const INK_70 = 0x5c5c5c;
export const INK_50 = 0x888888;

export const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

// ── 字体 ──
export const FONT_CN = '"Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
/** Altone (Latin + numbers) falling back to Noto Sans SC for any Chinese in the same run. */
export const FONT_EN = '"Altone Variable", ' + FONT_CN;
export const FONT_MONO = '"IBM Plex Mono", ui-monospace, monospace';
