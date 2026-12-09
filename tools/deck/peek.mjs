// Prints a coarse character picture of deck pages (no image files are written):
// useful for checking framing and layout from a terminal.
//   node tools/deck/peek.mjs <url> <page:seconds[:beats]> … [--cols=150] [--eval=<js expr>] [--no-art]
// Characters: ' .:-=+*#%@' light→dark; 'o' signal orange.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const cols = Number((args.find(a => a.startsWith('--cols=')) ?? '--cols=150').slice(7));
const evalFile = (args.find(a => a.startsWith('--eval-file=')) ?? '').slice(12);
const evalExpr = evalFile ? readFileSync(evalFile, 'utf8') : (args.find(a => a.startsWith('--eval=')) ?? '').slice(7);
const noArt = args.includes('--no-art');
const [url, ...specs] = args.filter(a => !a.startsWith('--'));
const gl = process.platform === 'win32' ? 'd3d11' : 'metal';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', `--use-angle=${gl}`, '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url);
await page.waitForFunction(() => document.querySelector('.loading.done') && window.deck, null, { timeout: 180000 });
await page.addStyleTag({ content: '[data-at]{transition:none!important}' });
for (const spec of specs) {
  const [p, s, b = '0'] = spec.split(':');
  await page.evaluate(([i, t, beats]) => window.deck.go(i, t, beats), [Number(p) - 1, Number(s), Number(b)]);
  if (evalExpr) console.log(`eval p${p} t=${s} b=${b}:`, JSON.stringify(await page.evaluate(evalExpr)));
  if (noArt) continue;
  const png = await page.screenshot();
  const art = await page.evaluate(async ([b64, cols]) => {
    const blob = await (await fetch('data:image/png;base64,' + b64)).blob();
    const bmp = await createImageBitmap(blob);
    const rows = Math.round(cols * bmp.height / bmp.width / 2.1);
    const cv = new OffscreenCanvas(cols, rows), cx = cv.getContext('2d');
    cx.drawImage(bmp, 0, 0, cols, rows);
    const d = cx.getImageData(0, 0, cols, rows).data, ramp = ' .:-=+*#%@';
    let out = '';
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4, r = d[i], g = d[i + 1], bl = d[i + 2];
        if (r > 200 && g < 150 && bl < 120 && r - g > 80) { out += 'o'; continue; }
        const lum = (.299 * r + .587 * g + .114 * bl) / 255;
        const k = Math.max(0, Math.min(1, (0.93 - lum) / 0.75));
        out += ramp[Math.min(ramp.length - 1, Math.floor(k * ramp.length))];
      }
      out += '\n';
    }
    return out;
  }, [png.toString('base64'), cols]);
  console.log(`── page ${p} t=${s}s beats=${b} ──\n` + art);
}
if (errors.length) console.log('ERRORS:\n' + [...new Set(errors)].slice(0, 20).join('\n'));
await browser.close();
