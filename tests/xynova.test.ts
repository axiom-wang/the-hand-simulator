import { describe, expect, test } from 'vitest';
import { Object3D, Vector3 } from 'three';
import flexJson from '../public/xynova/flex2/flex2-right.json?raw';
import primaJson from '../public/xynova/prima1/prima1-left.json?raw';
import { HandController, type ControlConfig } from '../src/xynova/controller';

const flex: ControlConfig = JSON.parse(flexJson);
const prima: ControlConfig = JSON.parse(primaJson);

function rig(config: ControlConfig) {
  const root = new Object3D();
  for (const joint of config.joints) {
    const link = new Object3D();
    link.name = joint.child;
    root.add(link);
  }
  return new HandController(root, config);
}
describe('Xynova command adapter', () => {
  test('commands use local glTF axes, rate limits, and the released distal coupling', () => {
    const hand = rig(flex);
    hand.setPose({ FF2: 99 });
    hand.update(0.01);
    expect(hand.values.FF2).toBeCloseTo(8.25 * 0.01);
    expect(hand.values.FF1).toBe(hand.values.FF2);
    hand.update(1);
    expect(hand.values.FF1).toBe(1.57);
    const side = new Vector3(1,0,0).applyQuaternion(hand.model.getObjectByName('FF1_Link')!.quaternion);
    expect(side.z).toBeCloseTo(-Math.sin(1.57));
    expect(() => hand.setPose({ FF2: 0, FF1: 1 })).toThrow();
    expect(hand.targets.FF2).toBe(1.57);
  });
  test('gesture input affects only the mapped finger and preserves independent Prima joints', () => {
    const hand = rig(prima);
    hand.setPose({ MF2: 0.45 });
    hand.setFingerCurl('FF', 0.5);
    hand.update(1);
    expect(hand.values.FF2).toBeCloseTo(prima.presets.curl.FF2 / 2);
    expect(hand.values.MF2).toBe(0.45);
    hand.setPose({ FF1: -0.1 });
    hand.update(1);
    expect(hand.values.FF1).toBeCloseTo(-0.1);
    expect(() => hand.setFingerCurl('TH', Infinity)).toThrow();
  });
});
