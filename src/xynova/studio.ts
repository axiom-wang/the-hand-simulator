import './viewer.css';
import './studio.css';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { lightBackdrop } from './cover';
import { StudioRig } from './studio-rig';

const models = ['flex2','prima1','synca'];
const titles=['Flex 2','Prima 1','Synca XFS'];
const labels:Record<string,string>={
  open_sequence:'逐指张开',gestures:'四组手势',grasp_power:'包络握',grasp_hook:'钩握',grasp_palm_up:'掌心托举',
  grasp_egg:'轻握鸡蛋',fast_fist:'快速握拳 · 慢放',fingertip_yield:'指尖顺从',lift_heavy:'钩握提起',
  idle_breath:'待机微动',reach_grasp_place:'伸手、抓取与放置',workspace_sweep:'工作空间巡游'
};
// Kept in the data for reference but withheld from external views (2026-12-07).
const withheld=new Set(['tendon_drive']);
document.body.className='studio';
document.body.innerHTML=`<header class="mast"><a class="brand" href="./xynova.html">Hand Atlas</a>
<span class="division">右手演示舞台</span><nav aria-label="镜头"><button data-view="all">全景</button>${models.map((m,i)=>'<button data-view="'+m+'">'+titles[i]+'</button>').join('')}</nav><a class="back" href="./xynova.html">资产检查台 ↗</a></header>
<main><section class="stage"><canvas aria-label="拖动旋转，滚轮缩放"></canvas><div class="heading"><h1>全景</h1></div><div id="loading" role="status">正在载入三款右手机型…</div></section>
<aside><section class="block"><label for="clip">动作片段</label><select id="clip"></select>
<label id="orientation" hidden>负载朝向 <select id="carry"><option value="hang">向下钩提</option><option value="upright">原朝向</option></select></label>
<div class="playback"><button id="play">播放</button><input id="timeline" type="range" aria-label="时间轴" min="0" step="0.001"><output id="time"></output></div></section>
<section class="block"><label><input type="checkbox" id="glass"> 磨砂透视 · 动力区示意</label><label><input type="checkbox" id="explode"> 核心件展示</label><label><input type="checkbox" id="joints"> 关节标记</label><label><input type="checkbox" id="touch"> 触觉区域</label><label><input type="checkbox" id="sensor"> 感知视锥示意</label></section>
<section class="block"><div class="label">舞台性能</div><div class="metrics"><div><b id="fps">—</b><small>FPS</small></div><div><b id="calls">—</b><small>绘制调用</small></div></div></section></aside></main>`;
const $=<E extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<E>(s)!;
const canvas=$<HTMLCanvasElement>('canvas');
const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=T.PCFShadowMap;
renderer.toneMapping=T.ACESFilmicToneMapping;
const scene=new T.Scene();lightBackdrop(scene,canvas);
const pmrem=new T.PMREMGenerator(renderer),room=new RoomEnvironment();
scene.environment=pmrem.fromScene(room,.025).texture;room.dispose();pmrem.dispose();
scene.environmentIntensity=.64;
const key=new T.DirectionalLight(0xfffaf5,1.55);
key.position.set(-2.1,3.6,.85);key.shadow.radius=2.8;key.castShadow=true;key.shadow.mapSize.set(1024,1024);
Object.assign(key.shadow.camera,{left:-1.65,right:1.65,top:1.35,bottom:-1.35,near:.05,far:6});key.shadow.normalBias=.0008;
scene.add(key,new T.HemisphereLight(0xffffff,0xdbd8d2,.46));
const floor=new T.Mesh(new T.PlaneGeometry(200,200),new T.ShadowMaterial({opacity:.12}));
floor.receiveShadow=true;floor.rotation.x=-Math.PI/2;scene.add(floor);
const camera=new T.PerspectiveCamera(32,1,.002,15);
const controls=new OrbitControls(camera,canvas);controls.enableDamping=true;controls.maxPolarAngle=Math.PI*.495;
const rigs=await Promise.all(models.map(m=>StudioRig.load(m))).catch(e=>{$('#loading').textContent=String(e);throw e;});
const mounts=[-.47,-.18,.38];
rigs.forEach((r,i)=>{
  r.mount.position.set(mounts[i],.004,0);
  if(i!==2)r.mount.rotation.y=-Math.PI*.48;
  scene.add(r.mount);
  r.overlay.position.set(mounts[i],.004,0);scene.add(r.overlay);
  r.choose(i===2?'workspace_sweep':'idle_breath');
});
const target=new T.Vector3(),eye=new T.Vector3();
let moving=true,active=0,view='all',current='',elapsed=0,playing=false;
const toggles=['glass','explode','joints','touch','sensor'];
const clipSelect=$<HTMLSelectElement>('#clip'),timeline=$<HTMLInputElement>('#timeline');
const check=(id:string)=>$<HTMLInputElement>('#'+id);
function materialState(){
  rigs[active].display(check('glass').checked,check('explode').checked,check('touch').checked,check('sensor').checked);
  rigs[active].showJoints(check('joints').checked);
}
function frameLoad() {
  if (active!==1 || view==='all') return;
  const hanging=current==='lift_heavy' && $<HTMLSelectElement>('#carry').value==='hang';
  const y=hanging?.135:.11;
  eye.y+=y-target.y;
  target.y=y;
  moving=true;
}
$('#carry').onchange=frameLoad;
function setClip(){
  current=clipSelect.value;
  $('#orientation').hidden=current!=='lift_heavy';
  frameLoad();
  rigs[active].choose(current);
  materialState();
  elapsed=0;playing=true;
  timeline.max=String(rigs[active].data.clips[current].keys.at(-1)!.t);
}
function select(viewName:string){
  view=viewName;active=Math.max(0,models.indexOf(view));
  const all=view==='all';
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b=>{b.classList.toggle('selected',b.dataset.view===view);b.setAttribute('aria-pressed',String(b.dataset.view===view));});
  $('h1').textContent=all?'全景':titles[active];
  const r=rigs[active];
  const span=all?1.23:active===0?.49:active===1?.25:1.2;
  target.set(all?-.01:mounts[active],all?.50:span*.44,0);
  eye.copy(target).addScaledVector(new T.Vector3(.16,.15,1).normalize(),span*Math.max(1.97,2.3/camera.aspect));
  moving=true;
  for(const id of toggles){
    const el=check(id);el.checked=false;el.disabled=active===2||((id==='sensor'||id==='explode')&&active!==0);
  }
  rigs.forEach((rig,i)=>{rig.display(false,false,false,false);rig.showJoints(false);rig.mount.rotation.set(0,i===2?0:-Math.PI*.48,0,'XYZ');rig.mount.position.y=.004;if(i!==active||all)rig.choose(i===2?'workspace_sweep':'idle_breath');});
  clipSelect.replaceChildren(...Object.keys(r.data.clips).filter(n=>!withheld.has(n)).map(n=>new Option(labels[n],n)));
  clipSelect.disabled=all;timeline.disabled=all;$<HTMLButtonElement>('#play').disabled=all;
  for(const id of toggles)if(all)check(id).disabled=true;
  if(all) {$('#orientation').hidden=true;playing=false;current='';timeline.value='0';$('#time').textContent='';}
  else setClip();
}
clipSelect.onchange=setClip;
$('#play').onclick=()=>{if(elapsed>=Number(timeline.max))elapsed=0;playing=!playing;};
timeline.oninput=()=>{elapsed=Number(timeline.value);playing=false;};
for(const id of toggles)check(id).onchange=materialState;
document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b=>b.onclick=()=>select(b.dataset.view!));
controls.addEventListener('start',()=>{moving=false;});
function resize(){renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);camera.aspect=canvas.clientWidth/canvas.clientHeight;camera.updateProjectionMatrix();}
new ResizeObserver(resize).observe(canvas);resize();select('all');
camera.position.copy(eye);controls.target.copy(target);
$('#loading').hidden=true;
let prev=performance.now(),period=prev,count=0;
renderer.setAnimationLoop(now=>{
  const dt=Math.max(0,Math.min((now-prev)/1000,.1));prev=now;
  for(const [i,r] of rigs.entries()){
    if(view!=='all'&&i===active)continue;
    const c=r.data.clips[i===2?'workspace_sweep':'idle_breath'];
    r.play((now/1000)%c.keys.at(-1)!.t);
  }
  if(current){
    const r=rigs[active],clip=r.data.clips[current],end=clip.keys.at(-1)!.t;
    if(playing)elapsed+=dt*(clip.previewRate??1);
    if(elapsed>=end){elapsed=clip.loop?elapsed%end:end;playing=Boolean(clip.loop)&&playing;}
    // Stage mounts orient free-standing hands for these two specific demonstrations.
    const w=T.MathUtils.smoothstep(elapsed,0,1.35);
    if(active===0)r.mount.rotation.set(current==='grasp_palm_up'?-.77*w:0,-Math.PI*.48,0,'XYZ');
    const hanging=current==='lift_heavy' && $<HTMLSelectElement>('#carry').value==='hang';
    if(active===1)r.mount.rotation.set(0,-Math.PI*.48,hanging?Math.PI:0,'ZYX');
    r.mount.position.y=(hanging?.198:.004)+(current==='lift_heavy'?.046*T.MathUtils.smoothstep(elapsed,1.2,2.4):0);
    r.play(elapsed);
    timeline.value=String(elapsed);$('#time').textContent=elapsed.toFixed(2)+' s';
    $('#play').textContent=playing?'暂停':elapsed>=end?'重播':'播放';
  }
  for(const r of rigs)r.animate(now/1000,dt);
  if(moving){
    const w=1-Math.exp(-6*dt);camera.position.lerp(eye,w);controls.target.lerp(target,w);
    if(camera.position.distanceTo(eye)<.0005)moving=false;
  }
  controls.update(dt);renderer.render(scene,camera);
  if(++count && now-period>650){$('#fps').textContent=String(Math.round(count*1000/(now-period)));$('#calls').textContent=String(renderer.info.render.calls);period=now;count=0;}
});
