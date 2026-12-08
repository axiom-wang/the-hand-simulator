import { describe, expect, test, vi } from 'vitest';
const { readFileSync } = await vi.importActual<{ readFileSync: (path: string) => Uint8Array }>('node:fs');
import { FLEX2_WHITE, FLEX2_ZONES } from '../src/xynova/studio-rig';
import { isArmLink } from '../src/xynova/cover';

// Parent link and material name of every mesh node in a GLB.
function meshes(file: string) {
  const b = readFileSync(file);
  const gltf = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + new DataView(b.buffer, b.byteOffset).getUint32(12, true))));
  const parent: Record<number, string> = {};
  gltf.nodes.forEach((n: { name: string; children?: number[] }) => n.children?.forEach(c => { parent[c] = n.name; }));
  return gltf.nodes.flatMap((n: { mesh?: number }, i: number) => n.mesh === undefined ? [] :
    [{ link: parent[i], material: gltf.materials[gltf.meshes[n.mesh].primitives[0].material].name as string }]);
}

describe('Flex 2 white appearance', () => {
  test('zones match the Studio material zoning of the asset library Flex 2', () => {
    const flex2 = meshes('public/xynova/flex2/flex2-right.glb');
    expect(Object.fromEntries(flex2.map((m: { link: string; material: string }) => [m.link, m.material]))).toEqual(FLEX2_ZONES);
  });
  test('every zone has a finish', () => {
    for (const zone of new Set(Object.values(FLEX2_ZONES))) expect(FLEX2_WHITE.finishes[zone]).toBeDefined();
  });
  test('covers the whole Flex 2 hand on Synca and none of its arm', () => {
    const hand = meshes('public/xynova/synca/synca-right.glb').map((m: { link: string }) => m.link).filter((l: string) => l !== 'world' && !isArmLink(l));
    expect(hand.map((l: string) => l.replace(/^R_/, '')).sort()).toEqual(Object.keys(FLEX2_ZONES).sort());
  });
});
