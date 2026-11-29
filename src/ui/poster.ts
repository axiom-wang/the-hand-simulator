import type { Stage } from '../render/stage';
import type { TaskMeta, TaskResult } from '../tasks/Task';
import type { HandSpec } from '../hands/types';

const SANS = '"IBM Plex Sans", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif';
const MONO = '"IBM Plex Mono", ui-monospace, monospace';

function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number) {
  // CJK-friendly wrapping (per character, keeps latin words together)
  const tokens = text.match(/[A-Za-z0-9.,%·:\-–—/]+|\s+|./gu) ?? [];
  let line = '';
  let yy = y;
  for (const t of tokens) {
    const test = line + t;
    if (g.measureText(test).width > maxW && line) {
      g.fillText(line.trimEnd(), x, yy);
      line = t.trimStart();
      yy += lh;
    } else line = test;
  }
  if (line) g.fillText(line, x, yy);
  return yy + lh;
}

/**
 * 1080×1350 share poster: hero render of the scene, the result in large type,
 * and the human-vs-robot comparison line. Returns an object URL (PNG).
 */
export async function makePoster(o: { stage: Stage; result: TaskResult; task: TaskMeta; hand: HandSpec; video: HTMLVideoElement | null }): Promise<string> {
  await document.fonts?.ready;
  const W = 1080, H = 1350;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#E9E6E0';
  g.fillRect(0, 0, W, H);
  // hero render
  const shotH = 820;
  const shot = o.stage.capture(W, shotH);
  g.drawImage(shot, 0, 0);
  // top title block
  const m = 60;
  g.fillStyle = '#141414';
  g.font = `500 20px ${MONO}`;
  g.fillText('THE HAND SIMULATOR', m, m + 6);
  g.textAlign = 'right';
  g.fillText(`N°${o.task.index}  ${o.task.titleEn}`, W - m, m + 6);
  g.textAlign = 'left';
  g.font = `600 40px ${SANS}`;
  g.fillText('给你一只机械手', m, m + 58);
  // you vs it inset
  if (o.video && o.video.readyState >= 2) {
    const pw = 240, ph = 180;
    const x = W - m - pw, y = shotH - m - ph;
    g.save();
    g.beginPath();
    g.rect(x, y, pw, ph);
    g.clip();
    g.filter = 'grayscale(1) contrast(1.05)';
    g.translate(x + pw, y);
    g.scale(-1, 1);
    const vr = o.video.videoWidth / o.video.videoHeight;
    const dw = Math.max(pw, ph * vr);
    g.drawImage(o.video, (pw - dw) / 2, 0, dw, dw / vr);
    g.restore();
    g.strokeStyle = '#141414';
    g.lineWidth = 2;
    g.strokeRect(x, y, pw, ph);
    g.fillStyle = '#141414';
    g.fillRect(x, y - 30, 150, 30);
    g.fillStyle = '#F3F1EC';
    g.font = `500 16px ${MONO}`;
    g.fillText('你 · 27 DOF', x + 10, y - 9);
  }
  // hand tag on render
  g.fillStyle = '#141414';
  g.fillRect(m, shotH - m - 30, 230, 30);
  g.fillStyle = '#F3F1EC';
  g.font = `500 16px ${MONO}`;
  g.fillText(`它 · ${o.hand.code} · ${o.hand.dof} DOF`, m + 10, shotH - m - 9);

  // lower block
  let y = shotH + 76;
  g.fillStyle = '#141414';
  g.font = `600 92px ${SANS}`;
  g.fillText(o.result.grade, m, y);
  g.font = `500 18px ${MONO}`;
  g.fillStyle = '#8a867f';
  g.fillText(o.result.gradeEn.split('').join(' '), m + 4, y + 36);
  // headline value right
  g.textAlign = 'right';
  g.fillStyle = '#141414';
  g.font = `500 64px ${MONO}`;
  g.fillText(o.result.headline, W - m, y);
  g.font = `500 16px ${MONO}`;
  g.fillStyle = '#8a867f';
  g.fillText(o.result.headlineLabel, W - m, y + 34);
  g.textAlign = 'left';
  y += 84;
  g.fillStyle = '#141414';
  g.fillRect(m, y, W - 2 * m, 2);
  y += 52;
  g.font = `500 32px ${SANS}`;
  y = wrap(g, o.result.shareLine, m, y, W - 2 * m, 44);
  y += 4;
  g.font = `400 21px ${SANS}`;
  g.fillStyle = '#4f4c47';
  y = wrap(g, o.result.insight, m, y, W - 2 * m - 40, 34);
  // footer
  g.fillStyle = '#FF4F1A';
  g.fillRect(m, H - m - 10, 14, 14);
  g.fillStyle = '#141414';
  g.font = `500 18px ${MONO}`;
  g.fillText('人类习以为常的每一次指尖动作，都是机器人仍在攻克的难题。', m + 26, H - m + 3);
  void y;
  return await new Promise((res) => c.toBlob((b) => res(b ? URL.createObjectURL(b) : c.toDataURL('image/png')), 'image/png'));
}
