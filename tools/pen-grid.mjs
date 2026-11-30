// Compose screenshots into a grid: node tools/pen-grid.mjs out.png cols cropX,cropY,cropW,cropH a.png b.png ...
import { chromium } from 'playwright-core';
import fs from 'fs';
const [out, cols, crop, ...files] = process.argv.slice(2);
const [cx, cy, cw, ch] = crop.split(',').map(Number);
const C = +cols, R = Math.ceil(files.length / C), S = 0.5;
const imgs = files.map((f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: Math.round(cw * S * C), height: Math.round(ch * S * R) } });
await page.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${C},${cw * S}px)">${imgs.map((src, i) => `<div style="width:${cw * S}px;height:${ch * S}px;overflow:hidden;position:relative;outline:1px solid #999"><img src="${src}" style="position:absolute;left:${-cx * S}px;top:${-cy * S}px;width:${1440 * S}px"><span style="position:absolute;left:4px;top:2px;font:12px monospace">${files[i].split('/').pop()}</span></div>`).join('')}</body>`);
await page.waitForTimeout(200);
await page.screenshot({ path: out });
await browser.close();
