import './viewer.css';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { HandController, type ControlConfig } from './controller';

const $ = <E extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<E>(selector)!;
const canvas = $('canvas') as HTMLCanvasElement;
const status = $('#loading');
const groupNames: Record<string, string> = { WR:'腕部', TH:'拇指', FF:'食指', MF:'中指', RF:'无名指', LF:'小指' };
const models = { flex2: 'Flex 2', prima1: 'Prima 1' };
const select = $<HTMLSelectElement>('#joint');
const slider = $<HTMLInputElement>('#angle');
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(31, 1, 0.001, 12);
let renderer: T.WebGLRenderer;
try {
  renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
} catch (error) {
  status.textContent = '当前浏览器无法创建 WebGL 2 视口，请启用图形加速。';
  throw error;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.8));
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.setClearColor(0, 0);
const room = new RoomEnvironment();
const pmrem = new T.PMREMGenerator(renderer);
const environment = pmrem.fromScene(room, 0.018);
scene.environment = environment.texture;
room.dispose(); pmrem.dispose();
const key = new T.DirectionalLight(0xfff8e6, 2.2);
key.position.set(-1, 1.8, 1);
scene.add(key, new T.HemisphereLight(0xf8fff9, 0x7c857c, 0.62));
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.autoRotateSpeed = 1.2;
controls.maxPolarAngle = Math.PI * 0.94;
const grid = new T.GridHelper(2, 80, 0x899680, 0xa1ab99);
grid.material.transparent = true; grid.material.opacity = 0.105; grid.material.depthWrite = false;
scene.add(grid);
const shadowCanvas = document.createElement('canvas');
shadowCanvas.width = shadowCanvas.height = 128;
const painter = shadowCanvas.getContext('2d')!;
const grad = painter.createRadialGradient(64,64,1,64,64,64);
grad.addColorStop(0,'rgba(37,47,29,.36)'); grad.addColorStop(0.45,'rgba(50,65,45,.14)'); grad.addColorStop(1,'rgba(50,65,45,0)');
painter.fillStyle=grad; painter.fillRect(0,0,128,128);
const shadow = new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:new T.CanvasTexture(shadowCanvas),transparent:true,depthWrite:false}));
shadow.rotation.x = -Math.PI/2; scene.add(shadow);
const marker = new T.ArrowHelper(new T.Vector3(0,1,0), new T.Vector3(), 0.025, 0xff651f);
for(const part of [marker.line,marker.cone]) {
  (part.material as T.Material).depthTest = false;
  part.renderOrder = 10;
}
let axisOn = false;
let model: keyof typeof models = 'flex2', side = 'right', finish = 'studio';
let generation = 0;
let hand: HandController | undefined;
let materialSets: {mesh:T.Mesh; studio:T.MeshStandardMaterial; original:T.MeshStandardMaterial; wire:T.MeshBasicMaterial}[] = [];
const loader = new GLTFLoader();
let reference: T.Object3D | undefined;
let sourceVisible = false;
const optimized = new Map<T.Mesh, T.BufferGeometry>();
const refButton = $<HTMLButtonElement>('#reference');

async function toggleReference() {
  if (!hand || refButton.disabled) return;
  const token = generation;
  refButton.disabled = true;
  try {
    if (!reference) {
      const gltf = await loader.loadAsync('./xynova/'+model+'/'+model+'-'+side+'.reference.glb');
      if (generation !== token) { disposeModel(gltf.scene); return; }
      reference = gltf.scene;
    }
    const pairs = materialSets.map(({ mesh }) => {
      const original = reference!.getObjectByName(mesh.name);
      if (!(original instanceof T.Mesh)) throw Error('找不到源网格 '+mesh.name);
      return {mesh, original};
    });
    sourceVisible = !sourceVisible;
    for (const {mesh, original} of pairs) mesh.geometry = sourceVisible ? original.geometry : optimized.get(mesh)!;
    refButton.setAttribute('aria-pressed', String(sourceVisible));
  } catch (error) {
    if (generation === token) {
      status.textContent = '源网格载入失败，点击重试';
      status.hidden = false;
      status.onclick = () => { status.hidden = true; void toggleReference(); };
    }
  } finally {
    if (generation === token) refButton.disabled = false;
  }
}
refButton.onclick = () => void toggleReference();
function mark(attr: string, value: string) {
  document.querySelectorAll<HTMLButtonElement>('[data-'+attr+']').forEach(button => {
    const selected = button.getAttribute('data-'+attr) === value;
    button.classList.toggle('selected',selected);
    button.setAttribute('aria-pressed',String(selected));
  });
}
function frame() {
  if (!hand) return;
  const view = hand.config.view;
  const center = new T.Vector3(...view.center);
  // Reserve room for the viewport toolbar; retain metric scale in the actual scene.
  const distance = view.height * (camera.aspect < 0.7 ? 2.55 : 2.22);
  camera.position.copy(center).addScaledVector(new T.Vector3(...view.direction), distance);
  controls.target.copy(center);
  controls.minDistance = view.height * 0.23;
  controls.maxDistance = view.height * 5;
  controls.update();
}
function size() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w,h,false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(size).observe(canvas);
function applyFinish() {
  for (const m of materialSets) m.mesh.material = finish === 'wire' ? m.wire : finish === 'urdf' ? m.original : m.studio;
  mark('finish',finish);
}
function jointDetails() {
  if (!hand) return;
  const j = hand.config.joints.find(j => j.name === select.value)!;
  const l = j.limit!;
  slider.disabled = Boolean(j.mimic);
  slider.min = String(l.lower); slider.max = String(l.upper);
  slider.value = String(hand.targets[j.name] ?? hand.values[j.name]);
  $('#min').textContent = l.lower.toString(); $('#max').textContent = l.upper.toString();
  const rows = [['父 → 子',j.parent + ' → ' + j.child],['局部轴 · URDF',j.axis!.join('  ')],
    ['速度上限',l.velocity.toString()+' rad/s'],['力矩上限',l.effort+' N·m'],['驱动',j.mimic ? '跟随 '+j.mimic.joint+' × '+j.mimic.multiplier : '独立控制']];
  if (hand.config.model === 'flex2' && j.name.startsWith('WR')) {
    rows.push(['双轴联动', '此处显示单轴行程。实物双轴联动范围见官方手册。']);
  }
  $('#joint-data').replaceChildren(...rows.flatMap(([label,value]) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent=label; dd.textContent=value; return [dt,dd];
  }));
  hand.model.getObjectByName(j.child)!.add(marker);
  marker.setDirection(new T.Vector3(...j.gltfAxis!));
  marker.setLength(hand.config.view.height * 0.12);
  marker.visible = axisOn;
}
function disposeModel(root:T.Object3D) {
  const materials = new Set<T.Material>();
  root.traverse(obj => {
    if (obj instanceof T.Mesh) {
      obj.geometry.dispose();
      for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) materials.add(m);
    }
  });
  for (const m of materials) m.dispose();
}
async function load() {
  const token = ++generation;
  const dir = './xynova/'+model+'/';
  const stem = model+'-'+side;
  refButton.disabled = true; status.onclick = null;
  status.hidden = false; status.textContent = '正在载入 '+models[model]+'…';
  mark('model',model); mark('side',side);
  const panel = $('aside'); panel.inert = true;
  try {
    const response = await fetch(dir+stem+'.json');
    if (!response.ok) throw Error('控制配置载入失败');
    const config:ControlConfig = await response.json();
    if(token !== generation) return;
    const gltf = await loader.loadAsync(dir+stem+'.glb');
    if(token !== generation) { disposeModel(gltf.scene); return; }
    const next = new HandController(gltf.scene, config);
    marker.removeFromParent();
    if(hand) {
      scene.remove(hand.model);
      for (const [mesh, geometry] of optimized) mesh.geometry = geometry;
      optimized.clear();
      if (reference) disposeModel(reference);
      reference = undefined; sourceVisible = false;
      refButton.setAttribute('aria-pressed','false');
      for (const m of materialSets) { m.mesh.material=m.studio; m.original.dispose(); m.wire.dispose(); }
      disposeModel(hand.model);
    }
    hand=next; scene.add(hand.model); materialSets=[];
    hand.model.traverse(obj => {
      if (!(obj instanceof T.Mesh)) return;
      optimized.set(obj, obj.geometry);
      const studio = obj.material as T.MeshStandardMaterial;
      const rgb = obj.userData.urdfRGBA as number[];
      const original = new T.MeshStandardMaterial({color:new T.Color().setRGB(rgb[0],rgb[1],rgb[2],T.SRGBColorSpace),roughness:0.5});
      const wire = new T.MeshBasicMaterial({color:0x495849,wireframe:true});
      materialSets.push({mesh:obj,studio,original,wire});
    });
    applyFinish(); size(); frame(); mark('pose','neutral');
    const box = new T.Box3().setFromObject(hand.model,true);
    grid.position.y = box.min.y - 0.0006;
    shadow.position.set(0,grid.position.y+0.0002,0);
    shadow.scale.set(config.view.height*0.67,config.view.height*0.54,1);
    select.replaceChildren();
    const movable = config.joints.filter(j=>j.limit);
    for (const j of movable) select.add(new Option(groupNames[j.name.slice(0,2)]+'  /  '+j.name+(j.mimic?'  ·  从动':''),j.name));
    select.value='FF2';
    jointDetails();
    $('#counts').textContent=Object.keys(hand.targets).length+' 主动 · '+movable.filter(j=>j.mimic).length+' 从动';
    $('h1').textContent=models[model]; $('#edition').textContent='URDF '+config.release.split('-').pop()?.toUpperCase();
    const assets = [['GLB 模型',stem+'.glb'],['Blender 工程',stem+'.blend'],['URDF 与网格','urdf.zip'],['控制配置',stem+'.json'],['制作记录','PROVENANCE.json'],['包内许可','LICENSE'],['几何与运动校验','../validation.json'],['官方仿真发布 ↗',config.release],['官方产品图 ↗','https://www.xynova.com.cn/xynova-'+(model==='flex2'?'flex-2':'prima-1')]];
    $('#downloads').replaceChildren(...assets.map(([name,path])=>{
      const a=document.createElement('a'); a.textContent=name;
      if(path.startsWith('https:')) {a.href=path;a.target='_blank';a.rel='noopener';}
      else {a.href=dir+path;a.download=path;}
      return a;
    }));
    status.hidden=true; panel.inert=false; refButton.disabled=false;
  } catch(e) {
    if(token!==generation) return;
    status.textContent=String(e)+' · 点击重试';
    status.onclick=()=>void load();
  }
}
document.querySelectorAll<HTMLButtonElement>('button[data-model]').forEach(b=>b.onclick=()=>{model=b.dataset.model as keyof typeof models; void load();});
document.querySelectorAll<HTMLButtonElement>('button[data-side]').forEach(b=>b.onclick=()=>{side=b.dataset.side!;void load();});
document.querySelectorAll<HTMLButtonElement>('button[data-finish]').forEach(b=>b.onclick=()=>{finish=b.dataset.finish!;applyFinish();});
document.querySelectorAll<HTMLButtonElement>('button[data-pose]').forEach(b=>b.onclick=()=>{
  if(!hand) return;
  const pose=b.dataset.pose!;hand.setPose(hand.config.presets[pose]);mark('pose',pose);jointDetails();
});
select.onchange=jointDetails;
slider.oninput=()=>{if(hand){hand.setPose({[select.value]:Number(slider.value)});mark('pose','');}};
$('#home').onclick=frame;
$('#axis').onclick=()=>{axisOn=!axisOn; marker.visible=axisOn; $('#axis').setAttribute('aria-pressed',String(axisOn));};
$('#turn').onclick=()=>{controls.autoRotate=!controls.autoRotate;$('#turn').setAttribute('aria-pressed',String(controls.autoRotate));};
let prev=performance.now(), period=prev, count=0;
renderer.setAnimationLoop((now:number)=>{
  const dt=Math.max(0,Math.min((now-prev)/1000,0.1)); prev=now;
  if(hand){
    hand.update(dt);
    const current=hand.values[select.value];
    if(current!==undefined){$('#value').textContent=current.toFixed(3); if(slider.disabled)slider.value=String(current);}
  }
  controls.update(dt);renderer.render(scene,camera);
  count++;
  if(now-period>=650){
    $('#fps').textContent=String(Math.round(1000*count/(now-period)));
    $('#tri').textContent=(renderer.info.render.triangles/1000).toFixed(1)+'k';
    $('#calls').textContent=String(renderer.info.render.calls);
    period=now;count=0;
  }
});
void load();
