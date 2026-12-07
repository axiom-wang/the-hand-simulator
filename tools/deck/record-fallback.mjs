// Records one fallback video per page (deck key V) by stepping the deck clock
// frame by frame and encoding with ffmpeg. Run after tools/deck/package.mjs, then
// package again so the videos are copied into the offline folder.
//
//   node tools/deck/record-fallback.mjs [p1 p2 …]   → public/deck/media/fallback/pN.mp4
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const deckFile = join(root, 'deliverables', '曦诺客户介绍PPT', '客户介绍.html');
const outDir = join(root, 'public', 'deck', 'media', 'fallback');
mkdirSync(outDir, { recursive: true });
const FPS = 25;
// seconds per page; beats = times to press → (at those seconds)
const plan = {
  p1: { s: 8 }, p2: { s: 13, beats: [6] }, p3: { s: 9 }, p4: { s: 11 }, p5: { s: 10 }, p6: { s: 13 }, p7: { s: 16 },
  p8: { s: 9 }, p9: { s: 16 }, p10: { s: 15 }, p11: { s: 12 }, p12: { s: 7 }, p13: { s: 9 }, p14: { s: 7 },
};
const only = process.argv.slice(2);

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(deckFile).href);
await page.waitForFunction(() => document.querySelector('.loading.done') && window.deck, null, { timeout: 120000 });
await page.addStyleTag({ content: '[data-at]{transition:none!important} .pager{display:none}' });

const ids = await page.evaluate(() => window.deck.pages.map(p => p.id));
for (const [i, id] of ids.entries()) {
  if (only.length && !only.includes(id)) continue;
  const { s, beats = [] } = plan[id];
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '20', '-movflags', '+faststart', join(outDir, id + '.mp4')]);
  await page.evaluate(i => { window.deck.show(i); window.deck.advance(0); }, i);
  const pending = [...beats];
  for (let f = 0; f < s * FPS; f++) {
    const t = f / FPS;
    if (pending.length && t >= pending[0]) { pending.shift(); await page.evaluate(() => window.deck.next()); }
    await page.evaluate(dt => window.deck.advance(dt, 1 / dt), 1 / FPS);
    const jpg = await page.screenshot({ type: 'jpeg', quality: 92 });
    if (!ff.stdin.write(jpg)) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await new Promise((res, rej) => ff.on('close', c => c === 0 ? res() : rej(Error('ffmpeg ' + c))));
  console.log('✓', id, s + 's');
}
await browser.close();
