import * as THREE from 'three';
import type { Materials } from '../hands/types';

export const PALETTE = {
  paper: '#E6E2DB',
  floor: '#D9D4CC',
  ink: '#141414',
  graphite: '#2B2C2E',
  mid: '#8C8881',
  accent: '#FF4F1A',
  accentDeep: '#E2400F',
  yolk: '#FFA51F',
};

let shared: Materials | null = null;

/** Brushed/bead-blasted noise used as roughness variation for metals. */
function noiseTexture(size = 256, seed = 7, stretch = 1) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const row = new Float32Array(size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) row[x] = rnd();
    for (let x = 0; x < size; x++) {
      let v = 0;
      for (let k = -stretch; k <= stretch; k++) v += row[(x + k + size) % size];
      v /= stretch * 2 + 1;
      const n = 150 + (v - 0.5) * 90;
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = n;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}

export function getMaterials(): Materials {
  if (shared) return shared;
  const rough = noiseTexture(256, 11, 6);
  const fine = noiseTexture(128, 3, 0);
  shared = {
    shell: new THREE.MeshPhysicalMaterial({
      color: '#EEECE7',
      roughness: 0.5,
      metalness: 0,
      clearcoat: 0.35,
      clearcoatRoughness: 0.45,
      sheen: 0.2,
      sheenRoughness: 0.8,
      sheenColor: new THREE.Color('#ffffff'),
    }),
    shellDark: new THREE.MeshPhysicalMaterial({ color: '#2E2F31', roughness: 0.55, metalness: 0.0, clearcoat: 0.25, clearcoatRoughness: 0.5 }),
    metal: new THREE.MeshStandardMaterial({ color: '#C8CACC', roughness: 0.34, metalness: 1.0, roughnessMap: rough }),
    metalDark: new THREE.MeshStandardMaterial({ color: '#4A4D52', roughness: 0.4, metalness: 0.72, roughnessMap: fine }),
    rubber: new THREE.MeshStandardMaterial({ color: '#2A2A2B', roughness: 0.9, metalness: 0 }),
    accent: new THREE.MeshStandardMaterial({ color: PALETTE.accent, roughness: 0.48, metalness: 0 }),
    silicone: new THREE.MeshPhysicalMaterial({
      color: '#F3EEE6',
      roughness: 0.42,
      metalness: 0,
      transmission: 0.55,
      thickness: 0.012,
      ior: 1.41,
      attenuationColor: new THREE.Color('#F2C8A8'),
      attenuationDistance: 0.03,
      clearcoat: 0.6,
      clearcoatRoughness: 0.3,
    }),
    siliconeInner: new THREE.MeshStandardMaterial({ color: '#FBFAF7', roughness: 0.75 }),
    pin: new THREE.MeshStandardMaterial({ color: '#9EA2A6', roughness: 0.22, metalness: 1.0 }),
    sensor: new THREE.MeshStandardMaterial({ color: '#C9C5BE', roughness: 0.78, metalness: 0 }),
    softTouch: new THREE.MeshStandardMaterial({ color: '#D3CEC6', roughness: 0.82, metalness: 0 }),
    tendon: new THREE.MeshStandardMaterial({ color: PALETTE.accent, roughness: 0.55, metalness: 0.1 }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.05, transmission: 1, thickness: 0.004, ior: 1.5 }),
    led: new THREE.MeshStandardMaterial({ color: '#2a2a2a', emissive: new THREE.Color(PALETTE.accent), emissiveIntensity: 1.6, roughness: 0.4 }),
  };
  return shared;
}
