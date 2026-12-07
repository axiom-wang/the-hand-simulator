// Independently read the delivered GLBs, sample the stage player, and verify the driven nodes.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'vite';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Quaternion, Vector3 } from 'three';
import validator from 'gltf-validator';

const base='public/xynova';
const read=async p=>JSON.parse(await fs.readFile(path.join(base,p),'utf8'));
const report={gltf:{},animation:{},contacts:{},sampleHz:120};
for(const dir of ['studio','synca']){
  for(const file of (await fs.readdir(path.join(base,dir))).filter(f=>f.endsWith('.glb'))){
    const rel=dir+'/'+file;
    const r=await validator.validateBytes(await fs.readFile(path.join(base,rel)),{uri:file});
    report.gltf[rel]={errors:r.issues.numErrors,warnings:r.issues.numWarnings,validator:r.validatorVersion};
    assert.equal(r.issues.numErrors+r.issues.numWarnings,0,JSON.stringify(r.issues));
  }
}
const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false},appType:'custom'});
try {
  const {sample}=await server.ssrLoadModule('/src/xynova/studio-rig.ts');
  const {HandController}=await server.ssrLoadModule('/src/xynova/controller.ts');
  for(const model of ['flex2','prima1','synca']){
    const cfg=await read(model+'/'+model+'-right.json'),studio=await read('studio/'+model+'.json');
    const bytes=await fs.readFile(path.join(base,model,model+'-right.glb'));
    const {scene}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
    const hand=new HandController(scene,cfg);
    const active=Object.keys(hand.targets).sort();
    for(const [name,clip] of Object.entries(studio.clips)){
      const times=new Set(clip.keys.map(k=>k.t));
      const end=clip.keys.at(-1).t;
      assert.equal(clip.keys[0].t,0);assert(end>0);
      for(const [i,k] of clip.keys.entries()){
        assert.deepEqual(Object.keys(k.q).sort(),active);
        assert(i===0||k.t>clip.keys[i-1].t);
      }
      for(let i=0;i<=Math.ceil(end*report.sampleHz);i++)times.add(Math.min(end,i/report.sampleHz));
      if(clip.loop)for(const n of active)assert(Math.abs(clip.keys[0].q[n]-clip.keys.at(-1).q[n])<1e-10);
      for(const t of times){
        const q=sample(clip,t);
        hand.setPose(q);Object.assign(hand.values,hand.targets);hand.update(0);
        for(const j of cfg.joints.filter(j=>j.limit)){
          const angle=j.mimic?q[j.mimic.joint]*j.mimic.multiplier+j.mimic.offset:q[j.name];
          assert(Number.isFinite(angle)&&angle>=j.limit.lower-1e-9&&angle<=j.limit.upper+1e-9,model+' '+name+' '+t+' '+j.name);
          assert(Math.abs(hand.values[j.name]-angle)<1e-9);
          const expected=new Quaternion().setFromAxisAngle(new Vector3(...j.gltfAxis),angle);
          assert(scene.getObjectByName(j.child).quaternion.angleTo(expected)<1e-6);
        }
      }
      report.animation[model+'/'+name]={frames:times.size,durationSeconds:end,limits:true,mimic:true};
    }
    report.contacts[model]=await read('studio/'+model+'-contact.json');
    for(const [n,c] of Object.entries(studio.clips)){
      if(c.prop){
        assert(c.placement && scene.getObjectByName(c.placement.parent));
        const r=report.contacts[model][n];
        assert(r.frames>1 && r.maxPenetrationMm<=1 && Math.abs(r.closestAtHoldMm)<=1);
      }
    }
    for(const item of Object.values(studio.nodes??{}))assert(scene.getObjectByName(item.parent));
  }
} finally {await server.close();}
const checks=await Promise.all(['wrist','flex2','prima1','synca'].map(async key=>[key,JSON.parse(await fs.readFile('docs/xynova/cover-'+key+'-validation.json','utf8'))]));
report.appearance=Object.fromEntries(checks);
for(const model of ['flex2','prima1','synca']) for(const c of Object.values(report.appearance[model]))assert.equal(c.intersectingFrames,0);
for(const k of ['gestures','workspace_sweep','jointLimitGrid'])assert.equal(report.appearance.wrist[k].exposedProbeSamples,0);
// Preserve the existing baselines byte-for-byte, including their numeric representation.
const reportFile=path.join(base,'validation.json');
const original=(await fs.readFile(reportFile,'utf8')).trimEnd();
const at=original.indexOf(',\n  "studio":');
const prefix=at===-1?original.slice(0,-1).trimEnd():original.slice(0,at);
const tail=JSON.stringify({studio:report},null,2).slice(1);
const merged=prefix+','+tail+'\n';
assert.deepEqual(JSON.parse(merged),{...JSON.parse(original),studio:report});
await fs.writeFile(reportFile,merged);
console.log(Object.keys(report.gltf).length+' GLBs, '+Object.keys(report.animation).length+' clips passed');
