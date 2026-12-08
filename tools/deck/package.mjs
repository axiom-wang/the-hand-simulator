// Builds the customer deck into a folder that opens by double-clicking the HTML
// (file://, no server, no network): JS/CSS are inlined, 3D assets are packed into
// assets.js and served to fetch() from memory. Editable data stays in data/*.js.
//
//   node tools/deck/package.mjs            → deliverables/曦诺客户介绍PPT/
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, existsSync, cpSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const out = join(root, 'deliverables', '曦诺客户介绍PPT');
const pub = join(root, 'public');

// Run vite through node directly: execFileSync('npx') fails on Windows (npx is a .cmd shim).
execFileSync(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', 'vite.deck.config.ts', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit' });

const dist = join(root, 'dist-deck');
let html = readFileSync(join(dist, 'deck.html'), 'utf8');
const assetsDir = join(dist, 'assets');
for (const f of readdirSync(assetsDir)) {
  const body = readFileSync(join(assetsDir, f), 'utf8');
  if (f.endsWith('.css')) {
    html = html.replace(new RegExp(`<link[^>]+href="\\./assets/${f.replace('.', '\\.')}"[^>]*>`), () => `<style>${body}</style>`);
  } else if (f.endsWith('.js')) {
    html = html.replace(new RegExp(`<script[^>]+src="\\./assets/${f.replace('.', '\\.')}"[^>]*></script>`),
      () => `<script type="module">${body.replace(/<\/script/gi, '<\\/script')}</script>`);
  }
}
if (/\.\/assets\//.test(html)) throw Error('未能内联全部资源');

// fetch() shim: answers asset URLs from memory, falls through otherwise.
const shim = `<script>(function(){var A=window.__XYNOVA_ASSETS__||{},D=window.__XYNOVA_DATA__||{},F=window.fetch,C={};
function dec(s){var b=atob(s),u=new Uint8Array(b.length);for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u}
window.fetch=function(input,init){var url=String(typeof input==='string'?input:input&&input.url||input).split(/[?#]/)[0];
for(var k in D){if(url.slice(-k.length)===k)return Promise.resolve(new Response(JSON.stringify(D[k]),{headers:{'Content-Type':'application/json'}}))}
for(var k in A){if(url.slice(-k.length)===k){C[k]=C[k]||dec(A[k]);return Promise.resolve(new Response(C[k],{headers:{'Content-Type':/json$/.test(k)?'application/json':'application/octet-stream'}}))}}
return F.apply(this,arguments)}})();</script>`;
html = html.replace('<head>', `<head>\n<script src="data/competitors.js"></script><script src="data/contact.js"></script><script src="assets.js"></script>${shim}`);

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'data'), { recursive: true });
mkdirSync(join(out, 'media', 'fallback'), { recursive: true });
writeFileSync(join(out, '客户介绍.html'), html);

// 3D assets used by the stage (right hands, studio data, covers, props, overlays).
const files = [
  ...['flex2', 'prima1', 'synca'].flatMap(m => [`xynova/${m}/${m}-right.glb`, `xynova/${m}/${m}-right.json`]),
  ...readdirSync(join(pub, 'xynova/studio')).filter(f => /\.(glb|json)$/.test(f) && !f.endsWith('-contact.json')).map(f => `xynova/studio/${f}`),
];
let js = 'window.__XYNOVA_ASSETS__={\n', bytes = 0;
for (const f of files) {
  const buf = readFileSync(join(pub, f)); bytes += buf.length;
  js += `${JSON.stringify('/' + f)}:"${buf.toString('base64')}",\n`;
}
writeFileSync(join(out, 'assets.js'), js + '};\n');

for (const [name, file] of [['competitors', 'competitors.json'], ['contact', 'contact.json']]) {
  const data = readFileSync(join(pub, 'deck', file), 'utf8');
  writeFileSync(join(out, 'data', name + '.js'),
    `// 改这里的内容即可更新 PPT（保持 JSON 格式，改完刷新浏览器）\nwindow.__XYNOVA_DATA__=window.__XYNOVA_DATA__||{};\nwindow.__XYNOVA_DATA__["/deck/${file}"]=${data.trim()};\n`);
}
// Optional media already prepared in the repo (P13 videos, QR code, fallback videos).
const media = join(pub, 'deck', 'media');
if (existsSync(media)) cpSync(media, join(out, 'media'), { recursive: true });

writeFileSync(join(out, '使用说明.txt'), `曦诺未来 · 客户介绍 PPT（3D 网页版）

打开：双击「客户介绍.html」，用 Chrome 或 Edge 打开（推荐 Chrome）。不需要联网。
全屏：按 F。

翻页
  → / 空格 / 翻页笔      下一页（第 2 页要按两次：先公司，再全栈自研）
  ←                       上一页
  鼠标拖动 / 滚轮          旋转、缩放模型；再翻页时自动回到预设机位
  R                       重播当前页动画
  1–9、0                  跳章节：1 开场 2 公司 3 产品家族 4 Flex 2 5 Prima 1 6 Synca 7 竞品 8 选型 9 仿真到真机 0 下一步
  A                       打开 / 关闭附录（附录里 ← → 切换 A1–A3）
  S                       打开演讲者视图（讲稿、计时、下一页）
  V                       切换兜底视频（电脑带不动 3D 时用，需要 media/fallback/ 里有视频）

要替换的素材
  data/contact.js         第 14 页的姓名、电话、邮箱；二维码图片放 media/qr.png，并把 qr 改成 "media/qr.png"
  data/competitors.js     竞品对比数据（第 11 页和附录）
  media/p13-sim.mp4       第 13 页仿真录屏
  media/p13-real.mp4      第 13 页真机视频（与仿真录屏是同一动作）
  media/fallback/pNN.mp4  每页兜底视频（p1.mp4 … p14.mp4）
`);

const mb = n => (n / 1048576).toFixed(1) + ' MB';
console.log(`✓ ${out}\n  3D 资产 ${files.length} 个，原始 ${mb(bytes)}，assets.js ${mb(statSync(join(out, 'assets.js')).size)}`);
rmSync(dist, { recursive: true, force: true });
