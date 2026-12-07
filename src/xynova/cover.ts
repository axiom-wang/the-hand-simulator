import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const isArmLink = (link: string) => /^R_(base_Link|joint\d_Link)$/.test(link);

// Skin inverse binds are in the neutral Flex forearm frame. Resolve palette
// entries onto the actual links so both FK controllers drive the same garment.
export async function bindCover(model: string, root: T.Object3D) {
  const prefix = model === 'synca' ? 'R_' : '';
  const family = model === 'prima1' ? 'prima1' : 'flex2';
  const { scene } = await new GLTFLoader().loadAsync('./xynova/studio/' + family + '-cover.glb');
  const meshes: T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>[] = [];
  scene.traverse(o => { if (o instanceof T.Mesh) meshes.push(o); });
  const skeletons = new Map<T.Skeleton,T.Skeleton>();
  function link(name: string) {
    const target = root.getObjectByName(prefix + name);
    if (!target) throw Error('外观缺少连杆 ' + prefix + name);
    return target;
  }
  for (const mesh of meshes) {
    if (mesh instanceof T.SkinnedMesh) {
      let live = skeletons.get(mesh.skeleton);
      if (!live) {
        const bones = mesh.skeleton.bones.map(b => {
          const follower = new T.Bone();
          link(b.userData.link).add(follower);
          return follower;
        });
        live = new T.Skeleton(bones, mesh.skeleton.boneInverses);
        skeletons.set(mesh.skeleton, live);
      }
      link('base_link').add(mesh);
      mesh.bind(live, new T.Matrix4());
      mesh.frustumCulled = false;
    } else {
      link(mesh.userData.parentLink).add(mesh);
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  }
  return meshes;
}

export function lightBackdrop(scene: T.Scene, canvas: HTMLCanvasElement) {
  canvas.style.background = 'linear-gradient(to top, #DCDCDA 0%, #DCDCDA 48%, #F3F2EF 100%)';
  const rim = new T.DirectionalLight(0xffffff, 2.15);
  rim.position.set(-1.4, 1.8, -2.1);
  scene.add(rim);
}
