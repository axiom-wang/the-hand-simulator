import * as T from 'three';
import { bindCover, isArmLink } from './cover';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HandController, type ControlConfig } from './controller';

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
const loader = new GLTFLoader();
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
  return new T.LineSegments(new T.BufferGeometry().setFromPoints(points), new T.LineBasicMaterial({color:0xff5a1f,transparent:true,opacity:.67}));
}

export class StudioRig {
  readonly mount = new T.Group();
  readonly control: HandController;
  private parts: {mesh:T.Mesh; meta:Piece; rest:T.Vector3}[]=[];
  private cover: Awaited<ReturnType<typeof bindCover>> = [];
  private originals: T.Mesh[] = [];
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
  constructor(readonly model:string,readonly root:T.Object3D, config:ControlConfig,readonly data:StudioData) {
    this.mount.add(root,this.stands);
    this.control = new HandController(root,config);
    root.traverse(obj => {
      if (!(obj instanceof T.Mesh)) return;
      const material = (obj.material as T.MeshStandardMaterial).clone();
      obj.material = material;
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
  static async load(model:string) {
    const base='./xynova/'+model+'/'+model+'-right';
    const [asset,config,data] = await Promise.all([loader.loadAsync(base+'.glb'),json<ControlConfig>(base+'.json'),json<StudioData>(dir+model+'.json')]);
    const rig=new StudioRig(model,asset.scene,config,data);
    rig.cover=await bindCover(model,rig.root);
    if (data.layers) {
      const layers=await loader.loadAsync(dir+data.layers);
      for (const [name,meta] of Object.entries(data.nodes!)) {
        if(meta.kind==='skin') continue; // Kept in the contact baseline; the knitted garment supplies the visible skin.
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
    rig.display(false,false,false,false);
    return rig;
  }
  display(glass:boolean, exploded:boolean, heat:boolean, sensors:boolean) {
    this.glass=glass; this.exploded=exploded;
    for (const mesh of this.originals) mesh.visible=(glass||exploded) && this.model!=='prima1';
    for (const mesh of this.cover) {
      const m=mesh.material;
      m.transparent=glass||exploded; m.depthWrite=!m.transparent;
      m.opacity=exploded?.065:glass?.14:1;
      m.userData.roughness ??= m.roughness;
      m.roughness=glass?.76:m.userData.roughness;
    }
    for (const mat of this.bodyMaterials) {
      mat.transparent=glass||exploded;mat.depthWrite=!mat.transparent;mat.opacity=exploded?.065:glass?.14:1;
      mat.roughness=glass?.72:.44;
    }
    for(const {mesh,meta} of this.parts) {
      const m=mesh.material as T.MeshStandardMaterial;
      mesh.visible=meta.kind==='internal' ? glass||exploded : heat&&!glass&&!exploded;
      if(meta.kind==='tactile') m.color.set(0xff5a1f);
    }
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
    if(!this.glass&&!this.exploded)return;
    for(const {mesh,meta,rest} of this.parts) {
      if(meta.kind!=='internal')continue;
      const curl=(this.control.values[(meta.finger??'')+'2']??0)/1.57;
      mesh.position.copy(rest);
      if(meta.travel)mesh.position.addScaledVector(new T.Vector3(...meta.travel),curl);
      if(meta.endpoints) {
        const [a,b]=meta.endpoints.map(({parent,xyz},i)=>{
          const pt=new T.Vector3(...xyz);
          if(i===0&&meta.drivenEnd)pt.y+=.0075*curl;
          return mesh.parent!.worldToLocal(this.node(parent).localToWorld(pt));
        });
        mesh.position.copy(a).lerp(b,.5);
        mesh.scale.y=a.distanceTo(b);
        mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),b.sub(a).normalize());
      }
    }
  }
  explode(amount:number) {
    for(const {mesh,meta} of this.parts) {
      if(!meta.group)continue;
      const g=this.data.explode![meta.group];
      const fraction=T.MathUtils.clamp(amount*2-(g.order-1)*.23,0,1);
      mesh.position.addScaledVector(new T.Vector3(...g.direction),g.distance*fraction);
    }
  }
}
