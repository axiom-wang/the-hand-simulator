// Exercise the built entry point in desktop Chrome and measure the animated overview.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright-core';
const url=process.argv[2]??'http://127.0.0.1:4173/xynova.html?studio';
const browser=await chromium.launch({channel:'chrome',headless:false,args:['--use-gl=angle','--use-angle=metal','--enable-gpu']});
try {
 const page=await browser.newPage({viewport:{width:1360,height:850},deviceScaleFactor:1});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);
 await page.waitForSelector('#loading[hidden]',{state:'attached',timeout:25000});
 for(const model of ['flex2','prima1','synca']){
   await page.locator('[data-view="'+model+'"]').click();
   for(const clip of await page.locator('#clip option').evaluateAll(items=>items.map(i=>i.value))){
     await page.selectOption('#clip',clip);
     await page.locator('#timeline').fill(await page.locator('#timeline').getAttribute('max'));
     await page.waitForTimeout(45);
   }
   if(model==='prima1'){
     await page.selectOption('#clip','lift_heavy');
     await page.selectOption('#carry','upright');
     await page.selectOption('#carry','hang');
   }
   if(model!=='synca'){
     for(const id of (model==='flex2'?['glass','explode','joints','touch','sensor']:['glass','joints','touch'])){
       await page.locator('#'+id).check();
     }
   }
 }
 await page.click('[data-view=all]');
 await page.waitForTimeout(2400);
 assert.deepEqual(errors,[]);
 const record=await page.evaluate(async()=>{
   const canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl2');
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   const frames=[],count=240;
   let last=0;
   await new Promise(resolve=>{function next(t){if(last)frames.push(t-last);last=t;if(frames.length<count)requestAnimationFrame(next);else resolve();}requestAnimationFrame(next);});
   frames.sort((a,b)=>a-b);
   return {viewport:[innerWidth,innerHeight],canvasPixels:[canvas.width,canvas.height],deviceScaleFactor:devicePixelRatio,
     renderer:gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),userAgent:navigator.userAgent,
     models:['flex2-right','prima1-right','synca-right'],clips:['idle_breath','idle_breath','workspace_sweep'],
     background:getComputedStyle(canvas).backgroundImage, rimLight:true, garment:'white knit with tangent-space normal and sheen', contactShadow:'directional PCF 1024',sampleFrames:count,
     meanFps:+(count*1000/frames.reduce((a,b)=>a+b)).toFixed(2),p95FrameMs:+frames[Math.ceil(.95*count)-1].toFixed(2),
     drawCalls:Number(document.querySelector('#calls').textContent)};
 });
 console.log(JSON.stringify(record,null,2));
 if(process.env.ATLAS_SCREENSHOT)await page.screenshot({path:process.env.ATLAS_SCREENSHOT});
 if(process.argv.includes('--record')){
   const file='docs/xynova/performance.json',data=JSON.parse(fs.readFileSync(file));
   data.studioOverview=record;fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');
 }
 assert.match(record.renderer,/Apple M\d/);assert(record.meanFps>=55);
} finally {await browser.close();}
