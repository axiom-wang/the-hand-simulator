// Run after npm run build. With no URL, start and close a local Vite preview.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
const output = fileURLToPath(new URL('../../docs/showcase/', import.meta.url));
const arg = process.argv.slice(2);
const supplied = arg.find((x) => /^https?:/.test(x));
const server = supplied ? null : await preview({ preview: { host: '127.0.0.1', port: 0, open: false } });
const url = supplied ?? server.resolvedUrls.local[0] + 'showcase.html';
const browser = await chromium.launch({
  channel: 'chrome',
  headless: !arg.includes('--headed'),
  args: [
    '--use-gl=angle',
    '--use-angle=metal',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ],
});
const size = { width: 1920, height: 1080 };
const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
const errors = [],
  remote = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && /shader|WebGL|THREE/i.test(m.text())) errors.push(m.text());
});
await page.route('**/*', (route) => {
  const address = new URL(route.request().url());
  if (address.protocol.startsWith('http') && address.origin !== new URL(url).origin) {
    remote.push(address.href);
    return route.abort();
  }
  return route.continue();
});
await page.addInitScript(() => {
  // Exercise the permission rejection branch on machines which do have a webcam.
  navigator.mediaDevices.getUserMedia = async () => {
    throw new DOMException('Denied for replay test', 'NotAllowedError');
  };
});
const pause = (ms) => page.waitForTimeout(ms);
const press = (k) => page.keyboard.press(k);
const scene = async (id, step = 0) => {
  if ((await page.locator('#overlay').getAttribute('data-chapter')) === '1') await press('Escape');
  await press(String(id + 1));
  for (let n = 0; n < step; n++) await press('PageDown');
  await at(id, step);
};
const at = (id, step) =>
  page.waitForFunction(
    ([c, s]) =>
      document.querySelector('#overlay').dataset.chapter === String(c) &&
      document.body.dataset.step === String(s),
    [id, step],
    { timeout: 5000 },
  );
const shot = async (name) => {
  await pause(650);
  await page.screenshot({ path: output + 'screens/' + name + '.png' });
};
async function timing() {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        let last;
        const times = [];
        function frame(t) {
          if (last !== undefined) times.push(t - last);
          last = t;
          if (times.length === 120) {
            times.sort((a, b) => a - b);
            const mean = times.reduce((a, b) => a + b) / 120;
            resolve({
              frames: times.length,
              meanMs: +mean.toFixed(2),
              p95Ms: +times[113].toFixed(2),
              meanFps: +(1000 / mean).toFixed(1),
            });
          } else requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      }),
  );
}
async function autoplay() {
  // Observe real chapter changes and a return to the first shot. No simulated frame clock.
  for (const [id, count] of [
    [0, 1],
    [1, 1],
    [2, 8],
    [3, 6],
    [4, 2],
    [5, 5],
    [6, 1],
  ]) {
    await scene(id);
    if (id === 0) await press('r');
    await press('r');
    assert(await page.locator('#auto').innerText());
    if (count === 1) {
      if (id === 0) {
        const before = await page.locator('#line').innerText();
        await page.waitForFunction((x) => document.querySelector('#line').textContent !== x, before);
      }
      if (id === 1) {
        await page.waitForSelector('.choices button.selected:nth-child(5)');
      }
      if (id === 6) {
        await page.waitForFunction(
          () => Number(document.querySelector('.finale-brand').style.opacity) > 0.95,
        );
        await page.waitForFunction(() => Number(document.querySelector('.finale-brand').style.opacity) === 0);
      }
    } else {
      for (let s = 1; s <= count; s++)
        await page.waitForFunction((n) => Number(document.body.dataset.step) === n, s % count, {
          timeout: 25000,
        });
    }
    console.log('Autoplay passed C' + id);
  }
}
async function endurance() {
  const result = await page.evaluate(
    () =>
      new Promise((resolve) => {
        let start,
          last,
          frames = 0,
          longest = 0,
          windows = [],
          windowStart = 0,
          windowFrames = 0;
        function frame(t) {
          if (start === undefined) {
            start = last = windowStart = t;
          } else {
            frames++;
            windowFrames++;
            longest = Math.max(longest, t - last);
            last = t;
          }
          if (t - windowStart >= 5000) {
            windows.push((windowFrames * 1000) / (t - windowStart));
            windowStart = t;
            windowFrames = 0;
          }
          if (t - start >= 600000) {
            resolve({
              elapsedSeconds: (t - start) / 1000,
              frames,
              meanFps: +((frames * 1000) / (t - start)).toFixed(1),
              slowestFiveSecondFps: +Math.min(...windows).toFixed(1),
              longestFrameMs: +longest.toFixed(1),
            });
          } else requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      }),
  );
  await at(0, 0);
  return result;
}
async function checkRoutes() {
  for (const [index, route] of [
    [1, [3, 2, 4, 5, 6]],
    [2, [4, 2, 3, 5, 6]],
    [3, [2, 3, 5, 6]],
    [4, [2, 4, 5, 6]],
    [5, [2, 3, 5, 6]],
  ]) {
    await press('Escape');
    await press('p');
    await page.locator('[data-persona="' + index + '"]').click();
    for (const id of route) {
      await at(id, 0);
      if (id === 6) break;
      if (id === 5) {
        for (const v of [-1, 1, -1, 1]) await page.locator('[data-answer="' + v + '"]').click();
        assert.equal(await page.locator('#content h1').innerText(), 'Prima 1 × Flex 2');
        await press('PageDown');
      } else {
        const count = { 2: 8, 3: 6, 4: 2 }[id];
        for (let i = 0; i < count; i++) await press('PageDown');
      }
    }
  }
}
async function capture() {
  const results = {};
  await shot('c0-attract');
  results.c0 = await timing();
  await scene(1);
  await shot('c1-persona');
  await press('3');
  await at(2, 0); // integrator route
  await press('PageUp');
  await at(1, 0);
  await press('PageDown');
  await at(2, 0);
  await scene(2, 1);
  await shot('c2-camera');
  await press('PageDown');
  await shot('c2-proximity');
  await press('PageDown');
  await shot('c2-grid');
  await scene(2, 4);
  await pause(2200);
  await shot('c2-anatomy');
  await scene(2, 5);
  await pause(600);
  let contact = false;
  for (let y = 0.45; y < 0.7 && !contact; y += 0.025)
    for (let x = 0.52; x < 0.64 && !contact; x += 0.015) {
      await page.mouse.move(size.width * x, size.height * y);
      await page.mouse.down();
      await pause(35);
      contact = (await page.locator('#region').innerText()) === '手掌';
      if (!contact) await page.mouse.up();
    }
  assert(contact, 'Palm raycast');
  await page.mouse.move(size.width * 0.6, size.height * 0.49);
  await pause(1200);
  assert(parseFloat(await page.locator('#force').innerText()) > 1);
  await shot('c2-touch');
  await page.mouse.up();
  await pause(400);
  assert.equal(parseFloat(await page.locator('#force').innerText()), 0);
  await press('PageDown');
  await shot('c2-inertia');
  await press('PageDown');
  await shot('c2-specs');
  await scene(3, 1);
  await pause(3200);
  await shot('c3-glass');
  await press('PageDown');
  await pause(650);
  for (let i = 0; i < 3; i++) await press('=');
  await page.waitForFunction(() => document.querySelector('#load-caption').textContent === '15g　/　指尖保持');
  const target = await page.locator('.tip-target').boundingBox(),
    canvas = page.locator('#stage');
  await page
    .locator('.tokens button')
    .first()
    .dragTo(canvas, { targetPosition: { x: target.x + target.width / 2, y: target.y + target.height / 2 } });
  await page.waitForFunction(() => document.querySelector('#load-caption').textContent.includes('指尖退让'));
  await press('=');
  await press('=');
  await shot('c3-push');
  for (let i = 0; i < 6; i++) await press('-');
  await press('PageDown');
  await page.locator('#ruler').fill('54');
  await pause(100);
  assert.equal(await page.locator('#clock').innerText(), '54ms');
  await shot('c3-time');
  await press('PageDown');
  await pause(1200);
  await shot('c3-fingertip');
  await press('PageDown');
  await shot('c3-specs');
  await scene(4);
  await page.waitForFunction(() => document.querySelector('#source').textContent === '内置手势回放');
  await pause(600);
  await shot('c4-teleop');
  await press('PageDown');
  await shot('c4-episode');
  await scene(5);
  await page.locator('[data-answer="1"]').click();
  await shot('c5-balance');
  for (const answer of [-1, 1, 1]) await page.locator('[data-answer="' + answer + '"]').click();
  assert.equal(await page.locator('#content h1').innerText(), 'Flex 2');
  await shot('c5-result');
  await scene(6);
  await pause(2500);
  await shot('c6-finale');
  results.c6 = await timing();
  await page.evaluate(() => {
    window.print = () => (document.documentElement.dataset.printed = 'true');
  });
  await press('s');
  assert.match(await page.locator('#print-sheet').textContent(), /Flex 2/);
  assert.equal(await page.locator('html').getAttribute('data-printed'), 'true');
  const paper = await page.pdf({ preferCSSPageSize: true });
  assert.equal(
    paper.toString('latin1').match(/\/Type \/Page\b/g)?.length,
    1,
    'A4 summary fits a single page',
  );
  await press('h');
  assert.equal(await page.locator('#overlay').evaluate((el) => getComputedStyle(el).visibility), 'hidden');
  await press('h');
  await press('b');
  assert(await page.locator('body.black').count());
  await press('b');
  await press('?');
  assert(await page.locator('dialog[open]').count());
  await press('?');
  await press('f');
  await page.waitForFunction(() => !!document.fullscreenElement);
  await press('f');
  await press('Escape');
  await at(0, 0);
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [c, s] of [
    [0, 0],
    [1, 0],
    [2, 5],
    [2, 7],
    [3, 2],
    [3, 5],
    [4, 0],
    [5, 0],
    [6, 0],
  ]) {
    await scene(c, s);
    await pause(150);
    const overflow = await page
      .locator('#content h1,#content p,#content button,.metrics,#page,#value')
      .evaluateAll((els) =>
        els
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width && (r.left < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight);
          })
          .map((el) => el.textContent),
      );
    assert.deepEqual(overflow, []);
    if (c === 2 && s === 5) await shot('laptop-touch');
  }
  await checkRoutes();
  return results;
}
try {
  await mkdir(output + 'screens', { recursive: true });
  await page.goto(url);
  await page.locator('#loading').waitFor({ state: 'hidden' });
  await pause(700);
  if (arg.includes('--autoplay')) await autoplay();
  else if (arg.includes('--soak')) {
    const data = await endurance();
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    const report = JSON.parse(await readFile(output + 'performance.json', 'utf8'));
    report.c0Endurance = data;
    await writeFile(output + 'performance.json', JSON.stringify(report, null, 2) + '\n');
    console.log(data);
  } else {
    const device = await page.evaluate(() => {
      const gl = document.querySelector('canvas').getContext('webgl2'),
        ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        renderer: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
        userAgent: navigator.userAgent,
      };
    });
    const results = await capture();
    const previous = await readFile(output + 'performance.json', 'utf8')
      .then(JSON.parse)
      .catch(() => null);
    const report = { viewport: size, deviceScaleFactor: 1, device, results };
    if (previous?.device?.renderer === device.renderer && previous.c0Endurance)
      report.c0Endurance = previous.c0Endurance;
    await writeFile(output + 'performance.json', JSON.stringify(report, null, 2) + '\n');
    console.log(results);
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(remote, []);
} finally {
  await browser.close();
  if (server) await server.close();
}
