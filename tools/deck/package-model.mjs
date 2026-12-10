// Builds the model-company deck into a folder that opens by double-clicking the
// HTML (file://, no server, no network). Same approach as package.mjs: JS/CSS
// inlined, 3D assets packed into assets.js and served to fetch() from memory.
// The page opens straight into the model variant (window.__XYNOVA_VARIANT__).
//
//   node tools/deck/package-model.mjs      → deliverables/曦诺模型公司介绍PPT/
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, existsSync, cpSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const out = join(root, 'deliverables', '曦诺模型公司介绍PPT');
const pub = join(root, 'public');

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

const shim = `<script>window.__XYNOVA_VARIANT__='model';(function(){var A=window.__XYNOVA_ASSETS__||{},D=window.__XYNOVA_DATA__||{},F=window.fetch,C={};
function dec(s){var b=atob(s),u=new Uint8Array(b.length);for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u}
window.fetch=function(input,init){var url=String(typeof input==='string'?input:input&&input.url||input).split(/[?#]/)[0];
for(var k in D){if(url.slice(-k.length)===k)return Promise.resolve(new Response(JSON.stringify(D[k]),{headers:{'Content-Type':'application/json'}}))}
for(var k in A){if(url.slice(-k.length)===k){C[k]=C[k]||dec(A[k]);return Promise.resolve(new Response(C[k],{headers:{'Content-Type':/json$/.test(k)?'application/json':'application/octet-stream'}}))}}
return F.apply(this,arguments)}})();</script>`;
html = html.replace('<head>', `<head>\n<script src="data/competitors.js"></script><script src="data/contact.js"></script><script src="assets.js"></script>${shim}`);
html = html.replace(/<title>[^<]*<\/title>/, '<title>曦诺未来 · 模型公司客户介绍</title>');

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'data'), { recursive: true });
mkdirSync(join(out, 'media', 'fallback'), { recursive: true });
writeFileSync(join(out, '模型公司客户介绍.html'), html);

// 3D assets: right and left hands, studio data/props/overlays, and everything under public/xynova/model.
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]);
const files = [
  ...['flex2', 'prima1', 'synca'].flatMap(m => [`xynova/${m}/${m}-right.glb`, `xynova/${m}/${m}-right.json`]),
  ...['flex2', 'prima1'].flatMap(m => [`xynova/${m}/${m}-left.glb`, `xynova/${m}/${m}-left.json`]),
  ...readdirSync(join(pub, 'xynova/studio')).filter(f => /\.(glb|json)$/.test(f) && !f.endsWith('-contact.json')).map(f => `xynova/studio/${f}`),
  ...(existsSync(join(pub, 'xynova/model')) ? walk(join(pub, 'xynova/model')).filter(f => /\.(glb|json|bin)$/.test(f)).map(f => relative(pub, f).replace(/\\/g, '/')) : []),
].filter(f => existsSync(join(pub, f)));
let js = 'window.__XYNOVA_ASSETS__={\n', bytes = 0;
for (const f of files) {
  const buf = readFileSync(join(pub, f)); bytes += buf.length;
  if (buf.subarray(0, 12).toString('latin1') === '%TSD-Header-') throw Error('资产被加密，无法打包：' + f);
  js += `${JSON.stringify('/' + f)}:"${buf.toString('base64')}",\n`;
}
writeFileSync(join(out, 'assets.js'), js + '};\n');

for (const [name, file] of [['competitors', 'competitors.json'], ['contact', 'contact.json']]) {
  const data = readFileSync(join(pub, 'deck', file), 'utf8');
  writeFileSync(join(out, 'data', name + '.js'),
    `// 改这里的内容即可更新 PPT（保持 JSON 格式，改完刷新浏览器）\nwindow.__XYNOVA_DATA__=window.__XYNOVA_DATA__||{};\nwindow.__XYNOVA_DATA__["/deck/${file}"]=${data.trim()};\n`);
}
const media = join(pub, 'deck', 'media');
if (existsSync(media)) cpSync(media, join(out, 'media'), { recursive: true });

writeFileSync(join(out, '使用说明.txt'), `曦诺未来 · 模型公司客户介绍 PPT（3D 网页版）

打开：双击「模型公司客户介绍.html」，用 Chrome 或 Edge 打开（推荐 Chrome）。不需要联网。
全屏：按 F。

翻页
  → / 空格 / 翻页笔      下一页。有几页要多按：第 2 页按 3 次（核心件 → 公司 → 三只手），第 7 页按 2 次（Prima 1 杯子 → Flex 2 三层感知），第 12 页按 4 次（合作四步）
  ←                       上一页
  鼠标拖动 / 滚轮          旋转、缩放模型；再翻页时自动回到预设机位
  R                       重播当前页动画
  1–9、0                  跳章节：1 开场 2 公司 3 判断 4 动作空间 5 仿真 6 触觉 7 数据采集 8 长期稳定 9 验证与集成 0 合作与结尾
  A                       打开 / 关闭附录（附录里 ← → 切换 A1–A4）
  S                       打开演讲者视图（讲稿、计时、下一页）
  V                       切换兜底视频（电脑带不动 3D 时用，需要 media/fallback/ 里有视频）

页内按键
  第 8 页（数据采集）  L：打开摄像头，请客户举起一只手，屏幕里的手跟着动，约 6 秒生成一条"他自己的数据"；再按 L 再录一条。
                        没有摄像头、没授权或看不到手时，自动播放内置示范。翻页时摄像头自动关闭。
  第 10 页（对测）      1–4：切换任务卡（抓取 / 精细操作 / 双手协作 / 工具使用）。这一页数字键不跳章节。

要替换的素材
  data/contact.js         最后一页的姓名、电话、邮箱和照片（media/contact-photo.jpg）；二维码图片放 media/qr.png，并把 qr 改成 "media/qr.png"
  data/competitors.js     附录 A2 的竞品对比数据
  media/fallback/<页id>.mp4  每页兜底视频（m-p01.mp4 … m-p13.mp4）

页面上的人手、映射线、数据带、车间等都是示意；产品数字以产品手册为准。
`);

const mb = n => (n / 1048576).toFixed(1) + ' MB';
console.log(`✓ ${out}\n  3D 资产 ${files.length} 个，原始 ${mb(bytes)}，assets.js ${mb(statSync(join(out, 'assets.js')).size)}`);
rmSync(dist, { recursive: true, force: true });
