// Builds the deck's brand web fonts (曦诺 VI V2.0: Altone Variable for Latin/numbers, Noto Sans SC for Chinese).
//
//   node tools/deck/build-fonts.ts "<path to 曦诺未来品牌字体 folder>"
//
// The source folder is the unzipped 曦诺未来品牌字体.zip from the brand wiki (not committed: large + licensed).
// Noto Sans SC is subset to: every character in the deck sources (src/deck, src/brand, public/deck/*.json, deck.html)
// + GB2312 level-1 (3755 common hanzi) + ASCII / CJK punctuation, so copy edits rarely miss a glyph.
// Re-run it after adding copy with unusual characters. Output: src/brand/fonts/*.woff2
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import subsetFont from 'subset-font';

const root = new URL('../../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const src = process.argv[2];
if (!src) { console.error('usage: node tools/deck/build-fonts.ts "<曦诺未来品牌字体 folder>"'); process.exit(1); }
const out = join(root, 'src/brand/fonts');
mkdirSync(out, { recursive: true });

// ── character set ──
const chars = new Set<string>();
const addText = (t: string) => { for (const c of t) chars.add(c); };
const walk = (dir: string) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (['.ts', '.css', '.json', '.html', '.md'].includes(extname(p))) addText(readFileSync(p, 'utf8'));
  }
};
walk(join(root, 'src/deck'));
walk(join(root, 'src/brand'));
walk(join(root, 'public/deck'));
addText(readFileSync(join(root, 'deck.html'), 'utf8'));
for (let c = 0x20; c < 0x7f; c++) chars.add(String.fromCharCode(c));
addText('，。、；：？！“”‘’（）【】《》〈〉「」『』…—–·・～￥％＋－×÷＝≤≥±°℃→←↑↓✓✕•　');
const gb = new TextDecoder('gb18030');
for (let hi = 0xb0; hi <= 0xd7; hi++) for (let lo = 0xa1; lo <= 0xfe; lo++) {
  if (hi === 0xd7 && lo > 0xf9) break;
  addText(gb.decode(new Uint8Array([hi, lo])));
}
const text = [...chars].filter(c => c !== '\n' && c !== '\r' && c !== '\t').join('');
console.log('subset chars:', [...text].length);

// ── Noto Sans SC (static weights) ──
const cn: [string, number][] = [['Light', 300], ['Regular', 400], ['Medium', 500], ['Bold', 700]];
for (const [name, w] of cn) {
  const file = join(src, '中文品牌字体', `NotoSansSC-${name}.otf`);
  const buf = await subsetFont(readFileSync(file), text, { targetFormat: 'woff2' });
  const dst = join(out, `NotoSansSC-${w}.woff2`);
  writeFileSync(dst, buf);
  console.log(dst, (buf.length / 1024).toFixed(0) + 'KB');
}

// ── Altone Variable (wght 100–900) — Latin only, keep the variation axis ──
let latin = '';
for (let c = 0x20; c < 0x7f; c++) latin += String.fromCharCode(c);
for (let c = 0xa0; c < 0x180; c++) latin += String.fromCharCode(c);
latin += '‘’“”–—…•·€™≤≥±×÷→←↑↓°';
const alt = await subsetFont(readFileSync(join(src, '英文品牌字体', 'Altone-VF.ttf')), latin, { targetFormat: 'woff2' });
writeFileSync(join(out, 'Altone-VF.woff2'), alt);
console.log('Altone-VF.woff2', (alt.length / 1024).toFixed(0) + 'KB');
