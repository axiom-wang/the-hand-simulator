import { describe, expect, test, vi } from 'vitest';
import { parseAst } from 'rolldown/parseAst';
import { flex, prima, demo, company } from '../src/showcase/facts';
const files = import.meta.glob<string>(
  ['../src/showcase/**/*.ts', '../src/showcase/**/*.css', '../showcase.html'],
  { eager: true, query: '?raw', import: 'default' },
);
const unit =
  /(?<![a-zA-Z0-9_])\d+(?:\.\d+)?\s*(?:万次|自由度|克|千克|毫米|厘米|毫秒|秒|倍|°|(?:kHz|Hz|ms|kg|mm|cm|[gsNV])\b)/iu;
const banned = [
  /0\.0(?:5\s*N|8\s*s)|0\.25\s*s|±\s*0\.[12]\s*mm|每秒\s*2\s*次握拳/i,
  /1\s*kHz|1000\s*Hz|力控精度\s*0\.5\s*N|\bIP\s*\d{2}\b|MTBF/i,
  /Flex\s*2\s*力控|仿真与真机完全一致|完全对得上|唯一/i,
  /舞肌|Wuji|Sharpa|灵心巧手|因时|傲意|帕西尼|强脑|灵巧智能|兆威|智元|临界点|AGILINK|中科硅纪|(?<![-\w])Shadow(?![-\w])|Allegro/i,
  /潮湿|油污|粉尘|防水|防尘/,
];
// Inspect cooked literals and template segments, excluding comments and implementation identifiers.
function literals(value: unknown, output: string[] = []): string[] {
  if (!value || typeof value !== 'object') return output;
  const node = value as Record<string, unknown>;
  if (node.type === 'Literal' && typeof node.value === 'string') output.push(node.value);
  if (node.type === 'TemplateElement') output.push((node.value as { cooked: string }).cooked);
  for (const child of Object.values(node)) literals(child, output);
  return output;
}
describe('showcase copy', () => {
  for (const path of Object.keys(files)) {
    test(path, async () => {
      const fs = await vi.importActual<{ readFileSync: (path: string, encoding: string) => string }>(
        'node:fs',
      );
      const source = fs.readFileSync(path.slice(3), 'utf8');
      const text = path.endsWith('.ts')
        ? literals(parseAst(source, { lang: 'ts' }, path))
        : [source.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '')];
      for (const line of text) {
        for (const pattern of banned) expect(line).not.toMatch(pattern);
        if (path.endsWith('.css')) {
          // A CSS transition duration is not customer copy. Quoted CSS content is.
          for (const match of line.matchAll(/(['"])(.*?)\1/g)) expect(match[2]).not.toMatch(unit);
        } else if (!path.endsWith('/facts.ts')) expect(line).not.toMatch(unit);
      }
    });
  }
  test('manufacturer facts are attributed and illustration values are separate', () => {
    for (const fact of [...Object.values(flex), ...Object.values(prima), company]) {
      expect(fact.kind).toBe('spec');
      expect(fact.source.trim()).not.toBe('');
    }
    for (const fact of Object.values(demo)) expect(fact.kind).toBe('illustration');
    for (const fact of Object.values(flex)) {
      if (/指尖力/.test(fact.label)) expect(fact.value).not.toMatch(/20\s*N/i);
      if (/负载/.test(fact.label)) expect(fact.value).not.toMatch(/20\s*kg/i);
    }
  });
});
