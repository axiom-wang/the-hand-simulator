import * as T from 'three';
import { bindCover } from '../../xynova/cover';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HandController, type ControlConfig } from '../../xynova/controller';
import { silver, bearing, graphite, wire, glass, skinMaterial } from './materials';
export const fingers = ['TH', 'FF', 'MF', 'RF', 'LF'] as const;
export function region(link: string) {
  if (/^(TH|FF|MF|RF|LF)1_Link$/.test(link)) return '指尖';
  if (/^(TH|FF|MF|RF|LF)\d_Link$/.test(link)) return '指腹';
  return link === 'WR2_Link' ? '手掌' : undefined;
}
export class HandRig {
  readonly group = new T.Group();
  readonly control: HandController;
  readonly skin = skinMaterial();
  private cover: Awaited<ReturnType<typeof bindCover>> = [];
  private opacity = 1;
  readonly surfaces: T.Mesh[] = [];
  readonly pieces: { mesh: T.Mesh; metal: T.Material; shell?: T.Mesh; rest: T.Vector3; delta: T.Vector3 }[] =
    [];
  constructor(
    readonly model: T.Object3D,
    readonly cfg: ControlConfig,
    readonly isFlex: boolean,
    layers?: T.Object3D,
  ) {
    this.control = new HandController(model, cfg);
    this.group.add(model);
    const meshes: T.Mesh[] = [];
    model.traverse((obj) => {
      if (obj instanceof T.Mesh) meshes.push(obj);
    });
    model.updateMatrixWorld(true);
    for (const mesh of meshes) {
      const link = mesh.parent!.name;
      const metal = isFlex ? graphite : /[24]_Link/.test(link) ? bearing : silver;
      mesh.material = metal;
      mesh.geometry.computeBoundingSphere();
      const center = mesh.localToWorld(mesh.geometry.boundingSphere!.center.clone());
      center
        .sub(new T.Vector3(...cfg.view.center))
        .normalize()
        .multiplyScalar(0.065);
      const inverse = mesh.parent!.getWorldQuaternion(new T.Quaternion()).invert();
      const delta = center.applyQuaternion(inverse);
      let shell: T.Mesh | undefined;
      const cover = layers?.getObjectByName(link === 'WR1_Link' ? 'skin_wrist_sleeve' : 'skin_' + link);
      if (cover instanceof T.Mesh) {
        shell = cover;
        shell.material = this.skin.material;
        mesh.add(shell);
        const pad = layers?.getObjectByName('touch_' + link);
        if (pad instanceof T.Mesh) {
          pad.material = this.skin.material;
          pad.userData.link = link;
          shell.add(pad);
          this.surfaces.push(pad);
        }
      }
      this.pieces.push({ mesh, metal, shell, rest: mesh.position.clone(), delta });
    }
  }
  async dress() {
    this.cover = await bindCover(this.isFlex ? 'flex2' : 'prima1', this.model);
    if (this.isFlex) {
      for (const m of new Set(this.cover.map(o => o.material))) {
        m.onBeforeCompile = this.skin.material.onBeforeCompile;
      }
    }
    this.finish();
    return this;
  }
  node(name: string) {
    return this.model.getObjectByName(name)!;
  }
  world(name: string) {
    return this.node(name).getWorldPosition(new T.Vector3());
  }
  pose(name: string, instant = false) {
    this.control.setPose(this.cfg.presets[name]);
    if (instant) this.control.update(1);
  }
  finish(skin = 1, anatomy = false, glazed = false) {
    this.opacity = skin;
    for (const mesh of this.cover) {
      mesh.visible = skin > .005;
      mesh.material.transparent = skin < 1;
      mesh.material.depthWrite = skin >= 1;
      mesh.material.opacity = skin;
    }
    this.skin.material.transparent = skin < 1;
    this.skin.material.opacity = skin;
    this.skin.material.depthWrite = skin >= 1;
    for (const { mesh, metal, shell } of this.pieces) {
      mesh.visible = skin < 1;
      mesh.material = glazed ? glass : anatomy && mesh.parent!.name === 'base_link' ? wire : metal;
      if (shell) shell.visible = false;
    }
  }
  explode(amount: number) {
    for (const { mesh, rest, delta } of this.pieces) {
      mesh.position.copy(rest).addScaledVector(delta, amount);
      mesh.visible = this.opacity < 1 || amount > 0;
    }
    for (const mesh of this.cover) mesh.visible = this.opacity > .005 && amount === 0;
  }
  // Centre the specified model-space anchor on a point in the orthographic stage.
  place(anchor: T.Vector3, x: number, y: number, scale: number, roll: number, yaw: number, pitch = 0) {
    this.group.visible = true;
    this.group.rotation.set(pitch, yaw, roll, 'ZXY');
    this.group.scale.setScalar(scale);
    this.group.position
      .copy(anchor)
      .multiplyScalar(-scale)
      .applyQuaternion(this.group.quaternion)
      .add(new T.Vector3(x, y, 0));
    this.group.updateMatrixWorld(true);
  }
  localAnchor(name: string) {
    return this.group.worldToLocal(this.world(name));
  }
}
export async function loadRig(isFlex: boolean) {
  const model = isFlex ? 'flex2' : 'prima1',
    side = 'right';
  const stem = './xynova/' + model + '/' + model + '-' + side;
  const [asset, cfg, layers] = await Promise.all([
    new GLTFLoader().loadAsync(stem + '.glb'),
    fetch(stem + '.json').then((r) => {
      if (!r.ok) throw Error('关节配置加载失败');
      return r.json();
    }),
    isFlex ? new GLTFLoader().loadAsync('./xynova/studio/flex2-layers.glb') : undefined,
  ]);
  return new HandRig(asset.scene, cfg, isFlex, layers?.scene).dress();
}
