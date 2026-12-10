import * as T from 'three';
import { bindCover, isArmLink } from './cover';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HandController, type ControlConfig } from './controller';
import { ORANGE, ORANGE_50, STONE } from '../brand/tokens';

type Vec = [number, number, number];
type Pose = Record<string, number>;
type Anchor = { parent: string; xyz: Vec };
type Piece = { parent: string; kind: 'internal' | 'tactile' | 'skin'; group?: string; finger?: string; endpoints?: Anchor[]; drivenEnd?: boolean; travel?: Vec };
export interface Clip {
  keys: { t: number; q: Pose }[];
  interpolation?: string; loop?: boolean; previewRate?: number; prop?: string;
  placement?: { parent: string; translation: Vec; rotation: [number,number,number,number] };
  attachAt?: number; releaseAt?: number;
}
interface StudioData {
  clips: Record<string, Clip>; layers?: string; nodes?: Record<string, Piece>;
  explode?: Record<string, {direction: Vec; distance: number; order: number}>;
  illustrativeSensors?: {parent: string; kind: string; forward: Vec; up: Vec; grid?: [number,number]}[];
}
interface AbstractData {
  glb: string;
  nodes: Record<string,{parent?:string; kind:'powerZone'|'corePart'; group?:string}>;
  flex2: {drivePath:{parent:string; points:Vec[]}[]};
  coreParts: {labels:Record<string,string>; groups:Record<string,{order:number}>};
  jointMarkers: Record<string,{joint:string; parent:string; passive:boolean; axis:Vec; group:string}[]>;
}
/** A surface finish. Colours are sRGB hex. */
export interface Finish { color: number; roughness: number; metalness: number }
/**
 * How a rig is dressed. Without one (the default, used by the studio stage) a
 * model wears the knitted studio cover over a neutral grey body. A `shell`
 * appearance instead shows the asset's own moulded shell (the shape the asset
 * library shows) with no cover, finished zone by zone. Only the links listed
 * in `zones` are dressed this way, so Synca's arm keeps its studio finish.
 */
export interface Appearance {
  surface: 'shell';
  /** Zone per link name (an `R_` prefix, as on Synca, is ignored). */
  zones: Record<string, string>;
  /** Finish per zone. */
  finishes: Record<string, Finish>;
  /** Shell opacity in the frosted (glass) view. */
  glassOpacity: number;
}
/**
 * The Studio material zoning of flex2-right.glb (the asset library's Flex 2),
 * per link. Synca's hand is the same Flex 2 geometry under one material, so it
 * takes its zoning from here. tests/xynova.test.ts keeps it in step with the GLB.
 */
export const FLEX2_ZONES: Record<string, string> = Object.fromEntries([
  ...['TH1','TH2','TH3','TH4','FF1','FF2','FF3','MF1','MF2','MF3','RF1','RF2','RF3','LF1','LF2','LF3','LF5'].map(l => [l+'_Link','Studio | Satin polymer']),
  ...['FF4','MF4','RF4','LF4','WR1'].map(l => [l+'_Link','Studio | Graphite inserts']),
  ...['base_link','WR2_Link','TCP_Link'].map(l => [l,'Studio | Graphite']),
  ...['Proximity_Sensor_Link','Wrist_Camera_Link'].map(l => [l,'Studio | Sensor marker']),
]);
/**
 * Flex 2, white edition, on the asset's own Studio material zoning: satin
 * polymer body, a pearl-white palm and forearm casing, dark graphite knuckle and
 * wrist inserts, dark sensor windows. Used for the Flex 2 and for the Flex 2
 * hand on Synca. Tuned for the deck's light backdrop
 * (微白 #FAFAFA / 浅银 #E8E8E8 — 曦诺 VI V2.0; tuned on the earlier #F3F2EF / #DCDCDA) after ACES tone mapping: under the deck's lights these
 * albedos render as a warm white with visible form; lighter ones wash out
 * into the backdrop, darker ones read as grey.
 */
export const FLEX2_WHITE: Appearance = {
  surface: 'shell',
  zones: FLEX2_ZONES,
  finishes: {
    'Studio | Satin polymer': { color: 0xcdc9c1, roughness: .44, metalness: .04 },
    'Studio | Graphite': { color: 0xc8c6c1, roughness: .36, metalness: .18 },
    'Studio | Graphite inserts': { color: 0x2e3135, roughness: .38, metalness: .4 },
    'Studio | Sensor marker': { color: 0x1f2022, roughness: .3, metalness: .12 },
  },
  glassOpacity: .24,
};
const loader = new GLTFLoader();
// Shared, abstract overlays (see tools/xynova/studio/abstract.py). They show the
// power path, the in-house part categories and the published joint count without
// revealing internal count, position or routing.
let abstractAsset: Promise<{data:AbstractData; scene:T.Object3D}> | undefined;
function loadAbstract() {
  abstractAsset ??= (async()=>{
    const data=await json<AbstractData>(dir+'abstract.json');
    const {scene}=await loader.loadAsync(dir+data.glb);
    return {data,scene};
  })();
  return abstractAsset;
}
const glow=(opacity:number)=>new T.MeshStandardMaterial({color:ORANGE,emissive:ORANGE,emissiveIntensity:.85,roughness:.55,transparent:true,opacity,depthWrite:false});
const dir = './xynova/studio/';
async function json<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw Error(url + ' ' + r.status);
  return r.json();
}
export function sample(clip: Clip, time: number) {
  const keys = clip.keys;
  const last = keys.length - 1;
  let end = keys.findIndex((k,i) => i > 0 && k.t >= time);
  if (end < 0) end = last;
  const a = keys[end-1], b = keys[end];
  const t = T.MathUtils.clamp((time-a.t)/(b.t-a.t),0,1);
  const w = t*t*(3-2*t);
  const pose: Pose = {};
  for (const n of Object.keys(a.q)) {
    pose[n] = T.MathUtils.lerp(a.q[n],b.q[n],w);
    if (clip.interpolation === 'periodicHermite') {
      const before = keys[(end-2+last)%last], after = keys[(end+1)%last];
      pose[n] += .5*t*(1-t)*((1-t)*(b.q[n]-before.q[n])-t*(after.q[n]-a.q[n]));
    }
  }
  return pose;
}

// All dimensions are illustrative drawing controls in metres, in the sensor's local frame.
export function sensorGuide(forward: Vec, up: Vec, divisions = 1, depth=.07, width=.056, height=.044) {
  const z = new T.Vector3(...forward).normalize(), x = new T.Vector3(...up).cross(z).normalize();
  const y = z.clone().cross(x);
  const point = (u:number,v:number) => z.clone().multiplyScalar(depth).addScaledVector(x,u*width).addScaledVector(y,v*height);
  const points: T.Vector3[] = [];
  for (const u of [-.5,.5]) for (const v of [-.5,.5]) points.push(new T.Vector3(),point(u,v));
  for (let i=0;i<=divisions;i++) {
    const k=i/divisions-.5;
    points.push(point(k,-.5),point(k,.5),point(-.5,k),point(.5,k));
  }
  return new T.LineSegments(new T.BufferGeometry().setFromPoints(points), new T.LineBasicMaterial({color:ORANGE,transparent:true,opacity:.67}));
}

export class StudioRig {
  readonly mount = new T.Group();
  readonly control: HandController;
  private parts: {mesh:T.Mesh; meta:Piece; rest:T.Vector3}[]=[];
  private cover: Awaited<ReturnType<typeof bindCover>> = [];
  private originals: T.Mesh[] = [];
  /** Meshes dressed by a shell appearance: always the visible surface. */
  private shell: T.Mesh[] = [];
  private bodyMaterials = new Set<T.MeshStandardMaterial>();
  private guides: T.Object3D[] = [];
  private props = new Map<string,T.Object3D>();
  private clipName = '';
  private prop?: T.Object3D;
  private stands = new T.Group();
  private parked = [new T.Matrix4(),new T.Matrix4()];
  private rods = new T.CylinderGeometry(.00068,.00068,1,8);
  private glass = false;
  private exploded = false;
  /** Scene-level group for overlays that must not inherit the hand's demo rotation. */
  readonly overlay = new T.Group();
  private zone: T.Mesh[] = [];
  private path: {node:T.Object3D; points:T.Vector3[]}[] = [];
  private pulse?: T.Mesh;
  private cores: {group:T.Group; order:number}[] = [];
  private markers: T.Mesh[] = [];
  private coreAmount = 0;
  constructor(readonly model:string,readonly root:T.Object3D, config:ControlConfig,readonly data:StudioData,readonly appearance?:Appearance) {
    this.mount.add(root,this.stands);
    this.control = new HandController(root,config);
    root.traverse(obj => {
      if (!(obj instanceof T.Mesh)) return;
      const material = (obj.material as T.MeshStandardMaterial).clone();
      obj.material = material;
      const finish=appearance?.finishes[appearance.zones[obj.parent!.name.replace(/^R_/,'')]];
      if (finish) {
        material.color.set(finish.color);
        material.roughness=finish.roughness;
        material.metalness=finish.metalness;
        material.userData.roughness=finish.roughness;
        material.userData.glassOpacity=appearance!.glassOpacity;
        this.shell.push(obj);
        this.bodyMaterials.add(material);
        obj.castShadow=true; obj.receiveShadow=true;
        return;
      }
      const arm = model==='synca' && isArmLink(obj.parent!.name);
      if (!arm) this.originals.push(obj);
      material.color.set(arm ? 0xbabbb8 : model==='prima1' ? (/TH3|[FMLR]F4/.test(obj.name)?0x676769:0x444446) : 0x47474a);
      material.roughness = arm?.39:.44;
      material.metalness = arm?.38:model==='prima1'?.52:.24;
      this.bodyMaterials.add(material);
      obj.castShadow=true; obj.receiveShadow=true;
    });
    for (const s of data.illustrativeSensors??[]) {
      const guide=sensorGuide(s.forward,s.up,s.grid?.[0]);
      guide.name='illustrative_'+s.kind; guide.visible=false;
      this.node(s.parent).add(guide);
      this.guides.push(guide);
    }
  }
  private node(name:string) {
    const node=this.root.getObjectByName(name);
    if (!node) throw Error('缺少连杆 '+name);
    return node;
  }
  /** `appearance` omitted: the studio look (knitted cover over a grey body). */
  static async load(model:string, appearance?:Appearance) {
    const base='./xynova/'+model+'/'+model+'-right';
    const [asset,config,data] = await Promise.all([loader.loadAsync(base+'.glb'),json<ControlConfig>(base+'.json'),json<StudioData>(dir+model+'.json')]);
    const rig=new StudioRig(model,asset.scene,config,data,appearance);
    // A shell appearance is the asset's own complete outer shape: no garment over it.
    if (!appearance) rig.cover=await bindCover(model,rig.root);
    if (data.layers) {
      const layers=await loader.loadAsync(dir+data.layers);
      for (const [name,meta] of Object.entries(data.nodes!)) {
        // Kept in the contact baseline only: the visible skin is the knitted garment or, for a shell appearance, the asset's own shell.
        if(meta.kind==='skin') continue;
        const mesh=layers.scene.getObjectByName(name);
        if (!(mesh instanceof T.Mesh)) throw Error('缺少展示网格 '+name);
        rig.node(meta.parent).add(mesh);
        mesh.material=(mesh.material as T.MeshStandardMaterial).clone();
        if(meta.endpoints) mesh.geometry=rig.rods;
        mesh.castShadow=false;
        rig.parts.push({mesh,meta,rest:mesh.position.clone()});
      }
    }
    await Promise.all(Object.values(data.clips).filter(c=>c.prop).map(async c=>{
      const prop=(await loader.loadAsync(dir+c.prop+'.glb')).scene;
      prop.traverse(m=>{if(m instanceof T.Mesh){m.castShadow=true;m.receiveShadow=true;}});
      rig.props.set(c.prop!,prop);
    }));
    await rig.attachAbstract();
    rig.display(false,false,false,false);
    return rig;
  }
  private async attachAbstract() {
    const {data,scene}=await loadAbstract();
    const markers=data.jointMarkers[this.model];
    if (markers) {
      const geo=new T.SphereGeometry(.0034,20,12);
      const active=new T.MeshBasicMaterial({color:ORANGE,depthTest:false,transparent:true});
      const passive=new T.MeshBasicMaterial({color:STONE,depthTest:false,transparent:true});
      for (const m of markers) {
        const dot=new T.Mesh(geo,m.passive?passive:active);
        dot.name='marker_'+m.joint; dot.renderOrder=10;
        dot.userData={passive:m.passive,joint:m.joint};
        dot.visible=false;
        this.node(m.parent).add(dot);
        this.markers.push(dot);
      }
    }
    if (this.model!=='flex2') return;
    for (const [name,meta] of Object.entries(data.nodes)) {
      const src=scene.getObjectByName(name);
      if (!(src instanceof T.Mesh)) throw Error('缺少示意网格 '+name);
      const mesh=src.clone();
      mesh.castShadow=false;
      if (meta.kind==='powerZone') {
        mesh.material=glow(name==='abstract_power_zone'?.42:.68);
        this.node(meta.parent!).add(mesh);
        mesh.visible=false;
        this.zone.push(mesh);
      } else {
        let entry=this.cores.find(c=>c.group.name===meta.group);
        if (!entry) {
          const group=new T.Group();group.name=meta.group!;
          entry={group,order:data.coreParts.groups[meta.group!].order};
          this.cores.push(entry);this.overlay.add(group);
        }
        mesh.material=(mesh.material as T.MeshStandardMaterial).clone();
        mesh.position.set(0,0,0);
        entry.group.add(mesh);
      }
    }
    // A loose staggered grid beside the hand, never inside it, with no two parts
    // sharing an axis (a straight stack would read as an assembly). Layout only.
    const slots:[number,number,number][]=[[-.215,.405,.01],[-.115,.365,.03],[-.225,.290,.02],[-.120,.250,.0],[-.175,.165,.02]];
    for (const c of this.cores.sort((a,b)=>a.order-b.order)) {
      c.group.position.set(...slots[c.order-1]);
      c.group.scale.setScalar(0);
      c.group.visible=false;
    }
    this.path=data.flex2.drivePath.map(seg=>({node:this.node(seg.parent),points:seg.points.map(p=>new T.Vector3(...p))}));
    this.pulse=new T.Mesh(new T.SphereGeometry(.0052,24,16),new T.MeshBasicMaterial({color:ORANGE_50,transparent:true,opacity:.95,depthWrite:false}));
    this.pulse.visible=false;
  }
  /** P4/P8: one marker per published revolute joint; passive (mimic) joints in grey. */
  showJoints(on:boolean){ for(const m of this.markers) m.visible=on; }
  /** Abstract power path: moves a pulse from the forearm volume to the palm. t in [0,1). */
  private flow(t:number){
    if(!this.pulse||!this.path.length)return;
    const lengths=this.path.map(s=>s.points.slice(1).reduce((sum,p,i)=>sum+p.distanceTo(s.points[i]),0));
    let d=t*lengths.reduce((a,b)=>a+b);
    for(const [k,seg] of this.path.entries()){
      if(d>lengths[k]&&k<this.path.length-1){d-=lengths[k];continue;}
      for(let i=1;i<seg.points.length;i++){
        const step=seg.points[i].distanceTo(seg.points[i-1]);
        if(d<=step||i===seg.points.length-1){
          seg.node.add(this.pulse);
          this.pulse.position.lerpVectors(seg.points[i-1],seg.points[i],Math.min(1,d/step));
          return;
        }
        d-=step;
      }
    }
  }
  /** Called every frame by the stage: pulse travel and core-part reveal. */
  animate(seconds:number, dt:number){
    const zoneOn=this.glass&&this.zone.length>0;
    if(this.pulse){this.pulse.visible=zoneOn;if(zoneOn)this.flow((seconds/1.8)%1);}
    for(const m of this.zone)(m.material as T.MeshStandardMaterial).emissiveIntensity=.7+.25*Math.sin(seconds*3.2);
    this.coreAmount=T.MathUtils.damp(this.coreAmount,this.exploded?1:0,4,dt);
    for(const c of this.cores){
      const k=T.MathUtils.smoothstep(this.coreAmount*1.8-(c.order-1)*.2,0,1);
      c.group.visible=k>.001;
      c.group.scale.setScalar(1.55*k);
      c.group.rotation.set(.5+.35*Math.sin(c.order*1.7),seconds*.45+c.order*1.3,.3*Math.cos(c.order*2.1));
    }
  }
  display(glass:boolean, exploded:boolean, heat:boolean, sensors:boolean) {
    this.glass=glass; this.exploded=exploded;
    // Under the garment the bare body only shows through the frosted view; a shell is always the visible surface.
    for (const mesh of this.originals) mesh.visible=glass && this.model!=='prima1' && !/^R?_?base_link/.test(mesh.parent?.name??'');
    for (const mesh of this.shell) mesh.visible=true;
    for (const mesh of this.cover) {
      const m=mesh.material;
      m.transparent=glass; m.depthWrite=!m.transparent;
      m.opacity=glass?.14:1;
      m.userData.roughness ??= m.roughness;
      m.roughness=glass?.76:m.userData.roughness;
    }
    for (const mat of this.bodyMaterials) {
      mat.transparent=glass;mat.depthWrite=!mat.transparent;mat.opacity=glass?mat.userData.glassOpacity??.14:1;
      mat.roughness=glass?.72:mat.userData.roughness??.44;
    }
    for(const {mesh,meta} of this.parts) {
      const m=mesh.material as T.MeshStandardMaterial;
      // Per-finger illustrative actuators and tendons are withheld from every
      // external view (product department, 2026-12-07); they stay in the data only.
      mesh.visible=meta.kind==='internal' ? false : heat&&!glass;
      if(meta.kind==='tactile') m.color.set(ORANGE);
    }
    for(const m of this.zone) m.visible=glass;
    for(const guide of this.guides) guide.visible=sensors;
  }
  private setPose(pose:Pose) {
    this.control.setPose(pose);
    Object.assign(this.control.values,this.control.targets);
    this.control.update(0);
    this.mount.updateMatrixWorld(true);
  }
  choose(name:string) {
    this.clipName=name;
    this.prop?.removeFromParent();
    this.stands.visible=false;
    const c=this.data.clips[name];
    this.prop=c.prop?this.props.get(c.prop):undefined;
    if(this.prop && c.placement) {
      const anchor=this.node(c.placement.parent);
      const local=new T.Matrix4().compose(new T.Vector3(...c.placement.translation),new T.Quaternion(...c.placement.rotation),new T.Vector3(1,1,1));
      for(const [i,time] of [c.attachAt??0,c.releaseAt??0].entries()) {
        this.setPose(sample(c,time));
        this.parked[i].copy(this.mount.matrixWorld).invert().multiply(anchor.matrixWorld).multiply(local);
      }
      if(c.attachAt!==undefined){
        // Support both stationary endpoints. Dimensions are derived from the actual prop bounds.
        if(!this.stands.children.length){
          const mat=new T.MeshStandardMaterial({color:0xcecbc4,roughness:.65});
          for(const parked of this.parked){
            const bounds=new T.Box3().setFromObject(this.prop).applyMatrix4(parked);
            const stand=new T.Mesh(new T.CylinderGeometry(.038,.045,1,48),mat);
            const center=bounds.getCenter(new T.Vector3());
            stand.scale.y=Math.max(.001,bounds.min.y);
            stand.position.set(center.x,stand.scale.y/2,center.z);
            stand.castShadow=true;stand.receiveShadow=true;
            this.stands.add(stand);
          }
        }
        this.stands.visible=true;
      }
    }
    this.play(0);
  }
  play(time:number) {
    const c=this.data.clips[this.clipName];
    if (!c) return;
    this.setPose(sample(c,time));
    if(this.prop && c.placement) {
      if ((c.attachAt!==undefined && time<c.attachAt)||(c.releaseAt!==undefined && time>c.releaseAt)) {
        this.mount.add(this.prop);
        this.parked[time<(c.attachAt??0)?0:1].decompose(this.prop.position,this.prop.quaternion,this.prop.scale);
      } else {
        this.node(c.placement.parent).add(this.prop);
        this.prop.position.set(...c.placement.translation);
        this.prop.quaternion.set(...c.placement.rotation);
      }
    }
  }
}
