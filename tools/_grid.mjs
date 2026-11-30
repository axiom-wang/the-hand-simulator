// compose PNGs into a grid: node grid.mjs out.png cols cropX cropY cropW cropH scale files...
import { chromium } from 'playwright-core';
import fs from 'fs';
const [out, cols, cx, cy, cw, ch, scale, ...files] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', headless: true });
const n = files.length, C = +cols, R = Math.ceil(n / C);
const W = Math.round(+cw * +scale), H = Math.round(+ch * +scale);
const p = await b.newPage({ viewport: { width: W * C, height: H * R } });
const imgs = files.map((f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64'));
await p.setContent(`<body style="margin:0;background:#fff"><canvas id=c width=${W * C} height=${H * R}></canvas></body>`);
await p.evaluate(async ([imgs, C, cx, cy, cw, ch, W, H]) => {
  const g = document.getElementById('c').getContext('2d');
  for (let i = 0; i < imgs.length; i++) {
    const im = new Image(); im.src = imgs[i]; await im.decode();
    g.drawImage(im, cx, cy, cw, ch, (i % C) * W, Math.floor(i / C) * H, W, H);
    g.fillStyle = '#000'; g.font = '14px monospace'; g.fillText(String(i), (i % C) * W + 6, Math.floor(i / C) * H + 16);
  }
}, [imgs, C, +cx, +cy, +cw, +ch, W, H]);
await p.screenshot({ path: out });
await b.close();
