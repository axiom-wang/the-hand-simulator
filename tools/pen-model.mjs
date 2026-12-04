// Offline replica of the pen spin ODE for calibration: node tools/pen-model.mjs f0 f2 drag
const [f0 = 24, f2 = 0.105, drag = 0.5] = process.argv.slice(2).map(Number);
const h = 1 / 120, full = Math.PI * 2;
function run(w0, mu) {
  let th = 0.3, w = w0, t = 0;
  while (w > 0.25 && th < full - 0.06 && t < 3) { w -= (mu * (f0 + f2 * w * w) + drag * w) * h; th += w * h; t += h; }
  return { deg: Math.round((th * 180) / Math.PI), w: +w.toFixed(1), t: +t.toFixed(2) };
}
for (const [name, mu, ws] of [['Prima 1', 0.72, [15, 16, 17, 18, 19, 20, 21, 22]], ['Flex 2', 0.85, [26, 28, 30, 32, 34, 36, 38, 40]]])
  console.log(name, ws.map((w) => `${w}:${JSON.stringify(run(w, mu))}`).join('  '));
