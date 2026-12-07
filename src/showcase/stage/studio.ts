import * as T from 'three';
import { lightBackdrop } from '../../xynova/cover';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { type HandRig } from '../hands/rig';
import { config } from '../config';

export class Studio {
  readonly scene = new T.Scene();
  readonly camera = new T.OrthographicCamera(-1, 1, 0.5, -0.5, 0.01, 15);
  readonly renderer: T.WebGLRenderer;
  readonly props = new T.Group();
  readonly ray = new T.Raycaster();
  readonly spark: T.Sprite;
  private contactPads = new Map<HandRig, T.Vector3>();
  aspect = 1;
  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly flex: HandRig,
    readonly prima: HandRig,
  ) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    lightBackdrop(this.scene,canvas);
    this.renderer.setPixelRatio(Math.min(1.25, devicePixelRatio));
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    const room = new RoomEnvironment(),
      pmrem = new T.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(room, 0.025).texture;
    room.dispose();
    pmrem.dispose();
    this.scene.environmentIntensity = 0.85;
    this.scene.add(new T.HemisphereLight(0xffffff, 0x66686b, 0.65));
    for (const [x, y, z, power] of [
      [-2, 3, 4, 2.15],
      [2, 2, -2, 2.8],
      [3, -1, 2, 0.6],
    ]) {
      const light = new T.DirectionalLight(0xffffff, power);
      light.position.set(x, y, z);
      this.scene.add(light);
    }
    this.camera.position.z = 4;
    this.scene.add(flex.group, prima.group, this.props);
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const ctx = c.getContext('2d')!,
      g = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
    g.addColorStop(0, 'white');
    g.addColorStop(0.13, 'rgba(255,255,255,.88)');
    g.addColorStop(0.42, 'rgba(255,255,255,.18)');
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 96, 96);
    this.spark = new T.Sprite(
      new T.SpriteMaterial({
        map: new T.CanvasTexture(c),
        color: config.accent,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: T.AdditiveBlending,
      }),
    );
    this.scene.add(this.spark);
    this.camera.updateMatrixWorld();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }
  resize() {
    this.aspect = this.canvas.clientWidth / this.canvas.clientHeight;
    this.camera.left = -this.aspect / 2;
    this.camera.right = this.aspect / 2;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.canvas.clientWidth, this.canvas.clientHeight, false);
  }
  reset() {
    this.props.clear();
    this.spark.visible = false;
    for (const h of [this.flex, this.prima]) {
      h.group.visible = false;
      h.explode(0);
      h.pose('neutral', true);
      h.finish();
      h.skin.strength.value = 0;
      h.skin.grid.value = 0;
    }
  }
  pair(t: number, contact = false) {
    const phase = (1 + Math.cos((t * Math.PI) / 4)) / 2;
    const gap = contact ? 0 : 0.005 + 0.02 * (1 - phase);
    const y = -0.032 + 0.004 * Math.sin(t * 0.7);
    for (const [h, side] of [
      [this.prima, -1],
      [this.flex, 1],
    ] as const) {
      h.control.setFingerCurl('RF', 0.92 + 0.08 * Math.sin(t * 1.3 + side));
      const roll = side * (1.4 + Math.sin(t * 0.65) * 0.014),
        yaw = h.isFlex ? -1.07 : -1.06;
      const scale = h.isFlex ? 2.21 : 2.83,
        pitch = h.isFlex ? 0.34 : 0.1;
      const link = h.node('FF1_Link');
      let pad = this.contactPads.get(h);
      if (!pad) {
        h.place(h.localAnchor(h.cfg.tips.FF), 0, 0, scale, roll, yaw, pitch);
        // The URDF tip frame sits inside the pad. Align the outermost visible
        // fingertip vertex instead, then reuse that rigid-link coordinate.
        let furthest = -Infinity;
        const point = new T.Vector3();
        for (const part of h.pieces.filter((p) => p.mesh.parent === link)) {
          const surface = part.shell ?? part.mesh,
            vertices = surface.geometry.attributes.position;
          for (let i = 0; i < vertices.count; i++) {
            surface.localToWorld(point.fromBufferAttribute(vertices, i));
            const projection = -side * point.x;
            if (projection > furthest) {
              furthest = projection;
              pad = link.worldToLocal(point.clone());
            }
          }
        }
        if (!pad) throw Error('模型缺少食指表面');
        this.contactPads.set(h, pad);
      }
      const anchor = h.group.worldToLocal(link.localToWorld(pad.clone()));
      h.place(anchor, side * gap, y, scale, roll, yaw, pitch);
    }
    this.spark.position.set(0, y, 0.6);
    this.spark.visible = contact || phase > 0.84;
    this.spark.scale.setScalar(contact ? 0.06 : 0.052);
    this.spark.material.opacity = contact ? 1 : Math.max(0, (phase - 0.84) / 0.16);
  }
  single(h: HandRig, t: number, scale: number, center: T.Vector3, x = 0.19, roll = -0.2, yaw = -1.2) {
    h.place(center, this.aspect * x, -0.005, scale, roll, yaw + Math.sin(t * 0.45) * 0.045, -0.09);
  }
  screen(world: T.Vector3) {
    const p = world.clone().project(this.camera);
    return { x: ((p.x + 1) * innerWidth) / 2, y: ((1 - p.y) * innerHeight) / 2 };
  }
  hit(x: number, y: number, meshes: T.Mesh[]) {
    this.ray.setFromCamera(new T.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), this.camera);
    return this.ray.intersectObjects(meshes, false)[0];
  }
  render(dt: number) {
    for (const h of [this.flex, this.prima]) if (h.group.visible) h.control.update(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
