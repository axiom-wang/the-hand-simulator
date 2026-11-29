import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { damp } from '../core/math';
import { PALETTE } from './materials';

export interface CameraShot {
  target: THREE.Vector3;
  distance: number;
  yaw: number; // radians, 0 = looking along -Z
  pitch: number; // radians, positive = looking down
  fov?: number;
}

/**
 * Renderer, studio lighting, seamless floor and a damped "camera operator".
 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly composer: EffectComposer;
  readonly gtao: GTAOPass;
  readonly key: THREE.DirectionalLight;
  readonly floor: THREE.Mesh;
  private shot: CameraShot = { target: new THREE.Vector3(0, 0.12, 0), distance: 0.9, yaw: 0, pitch: 0.42, fov: 30 };
  private cur: CameraShot = { target: new THREE.Vector3(0, 0.12, 0), distance: 0.9, yaw: 0, pitch: 0.42, fov: 30 };
  private shake = 0;
  private time = 0;
  /** extra subtle drift for title screens */
  drift = 0.0;
  /** pointer parallax (−1..1) */
  parallax = new THREE.Vector2();
  quality: 'high' | 'low' = 'high';
  private frameTimes: number[] = [];

  constructor(public canvas: HTMLCanvasElement) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false, preserveDrawingBuffer: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = renderer;

    const bg = new THREE.Color(PALETTE.paper);
    this.scene.background = bg;
    this.scene.fog = new THREE.Fog(bg, 1.6, 4.2);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.62;

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.01, 30);

    // lights
    const key = new THREE.DirectionalLight('#fffaf2', 2.3);
    key.position.set(-0.55, 1.25, 0.75);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    sc.left = -0.5;
    sc.right = 0.5;
    sc.top = 0.5;
    sc.bottom = -0.5;
    sc.near = 0.2;
    sc.far = 3.5;
    key.shadow.bias = -0.00025;
    key.shadow.normalBias = 0.0012;
    key.shadow.radius = 4;
    this.scene.add(key, key.target);
    this.key = key;

    const rim = new THREE.DirectionalLight('#e8eefc', 0.9);
    rim.position.set(0.6, 0.7, -1.1);
    this.scene.add(rim);
    const hemi = new THREE.HemisphereLight('#ffffff', '#cbc4b8', 0.45);
    this.scene.add(hemi);

    // seamless floor
    const floorMat = new THREE.MeshStandardMaterial({ color: PALETTE.floor, roughness: 0.96, metalness: 0 });
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(12, 96), floorMat);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);

    // post
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.gtao = new GTAOPass(this.scene, this.camera, size.x, size.y);
    this.gtao.updateGtaoMaterial({ radius: 0.045, distanceExponent: 1.6, thickness: 0.03, scale: 1.15, samples: 12 });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    this.gtao.blendIntensity = 0.85;
    this.composer.addPass(this.gtao);
    this.composer.addPass(new OutputPass());

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setQuality(q: 'high' | 'low') {
    if (q === this.quality) return;
    this.quality = q;
    this.gtao.enabled = q === 'high';
    this.renderer.setPixelRatio(q === 'high' ? Math.min(window.devicePixelRatio, 2) : Math.min(window.devicePixelRatio, 1.25));
    this.key.shadow.mapSize.set(q === 'high' ? 2048 : 1024, q === 'high' ? 2048 : 1024);
    this.key.shadow.map?.dispose();
    this.key.shadow.map = null;
    this.resize();
  }

  setShot(shot: Partial<CameraShot>, immediate = false) {
    if (shot.target) this.shot.target.copy(shot.target);
    if (shot.distance !== undefined) this.shot.distance = shot.distance;
    if (shot.yaw !== undefined) this.shot.yaw = shot.yaw;
    if (shot.pitch !== undefined) this.shot.pitch = shot.pitch;
    if (shot.fov !== undefined) this.shot.fov = shot.fov;
    if (immediate) {
      this.cur.target.copy(this.shot.target);
      this.cur.distance = this.shot.distance;
      this.cur.yaw = this.shot.yaw;
      this.cur.pitch = this.shot.pitch;
      this.cur.fov = this.shot.fov;
    }
  }

  addShake(amount: number) {
    this.shake = Math.min(1, this.shake + amount);
  }

  /** Centre the key-light shadow frustum on the action. */
  focusShadow(center: THREE.Vector3, radius = 0.5) {
    const sc = this.key.shadow.camera;
    sc.left = -radius;
    sc.right = radius;
    sc.top = radius;
    sc.bottom = -radius;
    sc.updateProjectionMatrix();
    this.key.target.position.copy(center);
    this.key.position.copy(center).add(new THREE.Vector3(-0.55, 1.25, 0.75));
  }

  update(dt: number) {
    this.time += dt;
    const c = this.cur;
    const s = this.shot;
    const l = 3.2;
    c.target.x = damp(c.target.x, s.target.x, l, dt);
    c.target.y = damp(c.target.y, s.target.y, l, dt);
    c.target.z = damp(c.target.z, s.target.z, l, dt);
    c.distance = damp(c.distance, s.distance, l, dt);
    c.yaw = damp(c.yaw, s.yaw, l, dt);
    c.pitch = damp(c.pitch, s.pitch, l, dt);
    c.fov = damp(c.fov ?? 30, s.fov ?? 30, l, dt);
    const t = this.time;
    const yaw = c.yaw + Math.sin(t * 0.13) * 0.03 * this.drift + this.parallax.x * 0.035;
    const pitch = c.pitch + Math.sin(t * 0.21) * 0.012 * this.drift - this.parallax.y * 0.02;
    const cam = this.camera;
    cam.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(c.distance).add(c.target);
    if (this.shake > 0.001) {
      const k = this.shake * this.shake * 0.006;
      cam.position.x += (Math.random() - 0.5) * k;
      cam.position.y += (Math.random() - 0.5) * k;
      this.shake = damp(this.shake, 0, 6, dt);
    }
    cam.lookAt(c.target);
    if (Math.abs(cam.fov - (c.fov ?? 30)) > 1e-3) {
      cam.fov = c.fov ?? 30;
      cam.updateProjectionMatrix();
    }
  }

  render(dt: number) {
    if (this.quality === 'high') this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    // adaptive quality: if we're consistently slow, drop the expensive passes
    this.frameTimes.push(dt);
    if (this.frameTimes.length > 90) {
      this.frameTimes.shift();
      const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
      if (this.quality === 'high' && avg > 1 / 40) {
        this.setQuality('low');
        this.frameTimes.length = 0;
      }
    }
  }

  /** Render one frame into a canvas for posters / sharing. */
  capture(width: number, height: number): HTMLCanvasElement {
    const prev = this.renderer.getPixelRatio();
    const prevSize = this.renderer.getSize(new THREE.Vector2());
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.composer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (this.quality === 'high') this.composer.render(0);
    else this.renderer.render(this.scene, this.camera);
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    out.getContext('2d')!.drawImage(this.renderer.domElement, 0, 0, width, height);
    this.renderer.setPixelRatio(prev);
    this.renderer.setSize(prevSize.x, prevSize.y, false);
    this.composer.setSize(prevSize.x, prevSize.y);
    this.camera.aspect = prevSize.x / prevSize.y;
    this.camera.updateProjectionMatrix();
    return out;
  }
}
