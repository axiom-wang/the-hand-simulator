// Run against the built site. Chrome + WebGL2 required. Prints measurements as JSON.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const address = process.argv[2] ?? 'http://127.0.0.1:5182/xynova.html';
const headed = process.argv.includes('--headed');
const browser = await chromium.launch({channel:'chrome',headless:!headed,args:['--use-gl=angle','--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']});
try {
  const page = await browser.newPage({viewport:{width:1360,height:850},deviceScaleFactor:1});
  const errors=[];
  page.on('pageerror', e=>errors.push(e.message));
  await page.goto(address);
  const ready=()=>page.waitForFunction(()=>document.querySelector('#loading').hidden && !document.querySelector('aside').inert);
  await ready();
  const results={};
  for(const model of ['flex2','prima1']){
    await page.locator('[data-model="'+model+'"]').click();
    await ready();
    for(const side of ['right','left']){
      await page.locator('[data-side="'+side+'"]').click();
      await ready();
      assert.equal(await page.locator('#joint option').count(),model==='flex2'?23:22);
      await page.locator('[data-pose="curl"]').click();
      await page.waitForFunction(()=>Number(document.querySelector('#value').textContent)>.5);
      const active=Number(await page.locator('#value').textContent());
      if(model==='flex2'){
        await page.locator('#joint').selectOption('FF1');
        assert(await page.locator('#angle').isDisabled());
        await page.waitForFunction(()=>Number(document.querySelector('#value').textContent)>.84);
        assert(active>0);
      }
      await page.locator('#joint').selectOption('FF2');
      await page.locator('#angle').fill('0.42');
      await page.waitForFunction(()=>Math.abs(Number(document.querySelector('#value').textContent)-.42)<.001);
      await page.locator('#axis').click();
      await page.locator('[data-finish="urdf"]').click();
      await page.locator('[data-finish="wire"]').click();
      await page.locator('[data-finish="studio"]').click();
      await page.locator('#axis').click();
      await page.locator('[data-pose="neutral"]').click();
      await page.locator('#turn').click();
      await page.waitForTimeout(1200);
      results[model+'-'+side] = await page.evaluate(()=>({
        hudFps:Number(document.querySelector('#fps').textContent),
        renderedTriangles:document.querySelector('#tri').textContent,drawCalls:Number(document.querySelector('#calls').textContent)
      }));
      const timings = await page.evaluate(async () => {
        const deltas = [];
        let last = 0;
        await new Promise(done => {
          function frame(t) {
            if (last) deltas.push(t-last);
            last=t;
            if (deltas.length===120) done(); else requestAnimationFrame(frame);
          }
          requestAnimationFrame(frame);
        });
        deltas.sort((a,b)=>a-b);
        return {sampleFrames:deltas.length, meanFps:+(120000/deltas.reduce((a,b)=>a+b,0)).toFixed(1),
          medianFrameMs:+deltas[59].toFixed(1),p95FrameMs:+deltas[113].toFixed(1)};
      });
      Object.assign(results[model+'-'+side],timings);
      await page.locator('#turn').click();
      await page.locator('#reference').click();
      await page.waitForFunction(()=>document.querySelector('#reference').getAttribute('aria-pressed')==='true');
      await page.waitForTimeout(800);
      assert(parseFloat(await page.locator('#tri').textContent())>parseFloat(results[model+'-'+side].renderedTriangles));
      await page.locator('#reference').click();
      await page.locator('#home').click();
      const urls=await page.locator('#downloads a[download]').evaluateAll(links=>links.map(a=>a.href));
      for (const url of urls) assert((await page.request.head(url)).ok(),url);
    }
  }
  await page.setViewportSize({width:390,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.locator('[data-model="flex2"]').click();
  await ready();
  await page.locator('[data-side="right"]').click();
  await ready();
  await page.locator('[data-pose="point"]').click();
  await page.waitForTimeout(600);
  const device=await page.evaluate(()=>{
    const gl=document.querySelector('canvas').getContext('webgl2');
    const ext=gl.getExtension('WEBGL_debug_renderer_info');
    return {renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),userAgent:navigator.userAgent};
  });
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({headed,viewport:[1360,850],deviceScaleFactor:1,device,results},null,2));
} finally {await browser.close();}
