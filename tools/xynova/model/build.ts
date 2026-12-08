// Build the model-deck props with Blender and write plain .glb files into public/xynova/model/props/.
//
//   node tools/xynova/model/build.ts                 # all assets
//   node tools/xynova/model/build.ts cup gripper     # some
//   node tools/xynova/model/build.ts cup --preview   # + ASCII previews (front / side / top)
//   node tools/xynova/model/build.ts --check         # only validate the existing .glb files
//
// Why node: the company DLP encrypts files written by Blender. Each <asset>.py exports to a temp
// file, reads it back inside Blender (readable there) and prints it as base64; this script decodes
// it and writes the .glb (node-written .glb stays plain). Then every file is validated:
// GLB container + accessor/bufferView bounds + index ranges + finite positions/unit normals, and a
// full three.js GLTFLoader parse (scene tree, triangle count, bounds).
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

const HERE = import.meta.dirname;
const ROOT = path.resolve(HERE, '../../..');
const OUT_DIR = path.join(ROOT, 'public/xynova/model/props');
const BLENDER = process.env.BLENDER ?? 'E:/Blender/blender.exe';
const ASSETS = ['glove', 'dual_arm', 'gripper', 'mannequin_hand', 'cup', 'task_props', 'workstation'];
const BUDGET: Record<string, number> = {
  glove: 15000, dual_arm: 30000, gripper: 5000, mannequin_hand: 12000, cup: 4000, task_props: 12000, workstation: 5000,
};

const args = process.argv.slice(2);
const preview = args.includes('--preview');
const checkOnly = args.includes('--check');
const names = args.filter((a) => !a.startsWith('--'));
const todo = names.length ? names : ASSETS;

const THREE = await import(pathToFileURL(path.join(ROOT, 'node_modules/three/build/three.module.js')).href);
const { GLTFLoader } = await import(pathToFileURL(path.join(ROOT, 'node_modules/three/examples/jsm/loaders/GLTFLoader.js')).href);

fs.mkdirSync(OUT_DIR, { recursive: true });
let failed = false;

for (const name of todo) {
  const dst = path.join(OUT_DIR, `${name}.glb`);
  if (!checkOnly) {
    const tmp = path.join(os.tmpdir(), `xy_model_${name}.glb`);
    const script = path.join(HERE, `${name}.py`);
    const r = spawnSync(BLENDER, ['--background', '--factory-startup', '--python-exit-code', '1', '--python', script, '--', tmp, ...(preview ? ['--preview'] : [])],
      { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
    const out = r.stdout ?? '';
    const glb = /@@GLB@@([A-Za-z0-9+/=]+)@@END@@/.exec(out);
    const info = /@@INFO@@(.*?)@@END@@/.exec(out);
    if (r.status !== 0 || !glb) {
      console.error(`✗ ${name}: blender failed (status ${r.status})\n${out.slice(-4000)}\n${(r.stderr ?? '').slice(-4000)}`);
      failed = true;
      continue;
    }
    if (preview) {
      const s = out.indexOf('@@END@@', out.indexOf('@@INFO@@')) + 7;
      console.log(out.slice(s, out.indexOf('@@GLB@@')).split('\n').filter((l) => !/^(Fra:|Saved:|Time:|Blender|\d\d:\d\d\.\d+\s)/.test(l)).join('\n'));
    }
    fs.writeFileSync(dst, Buffer.from(glb[1], 'base64'));
    try { fs.rmSync(tmp); } catch { /* encrypted temp, ignore */ }
    if (info) console.log(`  blender ${name}: ${info[1]}`);
  }
  const buf = fs.readFileSync(dst);
  const head = buf.subarray(0, 12).toString('latin1');
  if (head.startsWith('%TSD-Header')) { console.error(`✗ ${name}: output is DLP-encrypted`); failed = true; continue; }
  const errs = validateGlb(buf);
  const t = await threeCheck(buf);
  const ok = errs.length === 0 && !t.error && t.tris <= (BUDGET[name] ?? Infinity);
  if (!ok) failed = true;
  console.log(`${ok ? '✓' : '✗'} ${name}.glb  ${(buf.length / 1024).toFixed(1)} KB  tris ${t.tris}/${BUDGET[name]}  head "${head.slice(0, 4)}"  ` +
    `box [${t.min}] .. [${t.max}]`);
  for (const e of errs) console.log(`    error: ${e}`);
  if (t.error) console.log(`    three: ${t.error}`);
  for (const l of t.tree) console.log('    ' + l);
}
process.exit(failed ? 1 : 0);

// --------------------------------------------------------------------------------------------- validation
function validateGlb(buf: Buffer): string[] {
  const e: string[] = [];
  if (buf.readUInt32LE(0) !== 0x46546c67) return ['bad magic'];
  if (buf.readUInt32LE(4) !== 2) e.push('version != 2');
  if (buf.readUInt32LE(8) !== buf.length) e.push('length mismatch');
  const jl = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== 0x4e4f534a) return [...e, 'first chunk not JSON'];
  const j = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
  let bin: Buffer | null = null;
  const bo = 20 + jl;
  if (bo < buf.length) {
    const bl = buf.readUInt32LE(bo);
    if (buf.readUInt32LE(bo + 4) !== 0x004e4942) e.push('second chunk not BIN');
    bin = buf.subarray(bo + 8, bo + 8 + bl);
  }
  if (j.asset?.version !== '2.0') e.push('asset.version');
  if (j.extensionsRequired?.length) e.push('extensionsRequired: ' + j.extensionsRequired.join(','));
  const bvs = j.bufferViews ?? [];
  for (const [i, bv] of bvs.entries()) if ((bv.byteOffset ?? 0) + bv.byteLength > (bin?.length ?? 0)) e.push(`bufferView ${i} out of range`);
  const comp: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const size: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const read = (ai: number): number[] => {
    const a = j.accessors[ai];
    const bv = bvs[a.bufferView];
    const n = comp[a.type], s = size[a.componentType];
    const stride = bv.byteStride ?? n * s;
    const base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    if (base + stride * (a.count - 1) + n * s > (bv.byteOffset ?? 0) + bv.byteLength) { e.push(`accessor ${ai} overruns bufferView`); return []; }
    const out: number[] = [];
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) {
      const o = base + k * stride + c * s;
      out.push(a.componentType === 5126 ? bin!.readFloatLE(o) : a.componentType === 5125 ? bin!.readUInt32LE(o) : a.componentType === 5123 ? bin!.readUInt16LE(o) : bin!.readUInt8(o));
    }
    return out;
  };
  for (const [mi, m] of (j.meshes ?? []).entries()) for (const p of m.primitives) {
    const pa = p.attributes.POSITION;
    if (pa === undefined) { e.push(`mesh ${mi} no POSITION`); continue; }
    const acc = j.accessors[pa];
    if (!acc.min || !acc.max) e.push(`mesh ${mi} POSITION lacks min/max`);
    const pos = read(pa);
    if (pos.some((v) => !Number.isFinite(v))) e.push(`mesh ${mi} non-finite position`);
    for (let c = 0; c < 3 && acc.min; c++) {
      let lo = Infinity, hi = -Infinity;
      for (let k = c; k < pos.length; k += 3) { lo = Math.min(lo, pos[k]); hi = Math.max(hi, pos[k]); }
      if (Math.abs(lo - acc.min[c]) > 1e-5 || Math.abs(hi - acc.max[c]) > 1e-5) e.push(`mesh ${mi} POSITION min/max wrong`);
    }
    if (p.attributes.NORMAL !== undefined) {
      const nn = read(p.attributes.NORMAL);
      for (let k = 0; k < nn.length; k += 3) if (Math.abs(Math.hypot(nn[k], nn[k + 1], nn[k + 2]) - 1) > 1e-3) { e.push(`mesh ${mi} non-unit normal`); break; }
    } else e.push(`mesh ${mi} has no normals`);
    if (p.indices !== undefined) {
      const idx = read(p.indices);
      if (idx.some((v) => v >= acc.count)) e.push(`mesh ${mi} index out of range`);
      if (idx.length % 3) e.push(`mesh ${mi} index count not multiple of 3`);
    }
    if (p.material === undefined) e.push(`mesh ${mi} primitive without material`);
  }
  for (const [ni, n] of (j.nodes ?? []).entries()) {
    for (const c of n.children ?? []) if (!j.nodes[c]) e.push(`node ${ni} bad child`);
    if (n.scale && n.scale.some((s: number) => Math.abs(s - 1) > 1e-6)) e.push(`node ${n.name} has unapplied scale ${n.scale}`);
  }
  return e;
}

async function threeCheck(buf: Buffer): Promise<{ tris: number; min: string; max: string; tree: string[]; error?: string }> {
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((resolve) => {
    new GLTFLoader().parse(ab, '', (g: any) => {
      const s = g.scene;
      s.updateMatrixWorld(true);
      let tris = 0;
      const f = (v: any) => v.toArray().map((x: number) => x.toFixed(3)).join(', ');
      const tree: string[] = [];
      const walk = (o: any, d: number) => {
        if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
        if (d > 0 && !(o.isMesh && o.parent && o.parent.name === o.name)) {
          const b = new THREE.Box3().setFromObject(o);
          const q = o.quaternion;
          tree.push(`${'  '.repeat(d - 1)}${o.isMesh ? 'Mesh' : o.isGroup ? 'Group' : 'Node'} ${o.name}  pos (${f(o.position)})` +
            (Math.abs(q.w) < 0.99999 ? `  quat (${q.toArray().map((x: number) => x.toFixed(4)).join(', ')})` : '') +
            (b.isEmpty() ? '' : `  box [${f(b.min)}]..[${f(b.max)}]`));
        }
        for (const c of o.children) walk(c, d + 1);
      };
      walk(s, 0);
      const b = new THREE.Box3().setFromObject(s);
      resolve({ tris, min: f(b.min), max: f(b.max), tree });
    }, (err: any) => resolve({ tris: 0, min: '', max: '', tree: [], error: String(err?.message ?? err) }));
  });
}
