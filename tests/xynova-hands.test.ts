import { describe, expect, it } from 'vitest';
import prima1 from '../public/xynova/prima1/prima1-right.json';
import flex2 from '../public/xynova/flex2/flex2-right.json';
import { classifyJoints } from '../src/hands/xynova';

describe.each([['prima1',22], ['flex2',19]] as const)('%s joint roles', (model,count) => {
  const config = { prima1, flex2 }[model];
  const roles = classifyJoints({ joints: [...config.joints], presets: config.presets });
  it('identifies all five flexion chains and independent axes', () => {
    expect(roles.active).toHaveLength(count);
    expect(roles.fingers).toHaveLength(5);
    for (const f of roles.fingers) {
      expect(f.flex.length).toBeGreaterThanOrEqual(2);
      expect(f.abd).toBeDefined();
    }
    expect(roles.locked.map(j => j.name)).toEqual(model === 'flex2' ? ['WR1', 'WR2'] : []);
  });
  it('assigns distal followers to the middle joint of the same finger', () => {
    const pairs = roles.fingers.flatMap(f => f.mimic.map(j => [j.name, 'mimic' in j ? j.mimic?.joint : undefined]));
    expect(pairs).toEqual(model === 'flex2' ? ['FF','MF','RF','LF'].map(p => [p+'1',p+'2']) : []);
  });
});
