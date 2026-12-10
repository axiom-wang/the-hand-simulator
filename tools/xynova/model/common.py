"""Shared helpers for the model-deck prop builders (Blender 5.3, headless).

Every builder models in *glTF coordinates* ("M space": metres, +Y up, +Z toward the viewer,
+X to the viewer's right). `Builder.build()` / `empty()` convert to Blender's Z-up space so the
glTF exporter (export_yup=True) writes exactly the M-space numbers back out.

Run through `build.ts` (node), never directly: the company DLP encrypts files Blender writes,
so `run()` reads the exported .glb back inside Blender and streams it to stdout as base64;
build.ts decodes it and writes the plain .glb into public/xynova/model/props/.

    blender --background --factory-startup --python tools/xynova/model/<asset>.py -- <tmp.glb> [--preview]
"""
import base64
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

C = Matrix.Rotation(math.radians(90.0), 4, 'X')  # M (glTF) -> Blender
CI = C.inverted()
PI = math.pi

# ----------------------------------------------------------------------------------------- materials
PALETTE = {
    # key: (sRGB hex, roughness)
    'white': ('#E8E7E3', 0.42),      # satin white shell
    'light': ('#D9D8D4', 0.50),      # light grey shell
    'grey': ('#C9C8C4', 0.55),       # joint grey
    'graphite': ('#3A3C40', 0.48),   # accents
    'mannequin': ('#9C9B97', 0.78),  # matte mid grey (P10 "your current hand")
    'wood': ('#CDB89A', 0.75),
    'ceramic': ('#EEEDE8', 0.66),    # matte off-white ceramic
}
_mats = {}


def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def mat(key):
    if key in _mats:
        return _mats[key]
    hexc, rough = PALETTE[key]
    rgb = [_lin(int(hexc[i:i + 2], 16) / 255.0) for i in (1, 3, 5)]
    m = bpy.data.materials.new('xy_' + key)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF') if nt else None
    if nt and bsdf is None:
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        out = nt.nodes.get('Material Output') or nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(bsdf.outputs[0], out.inputs[0])
    bsdf.inputs['Base Color'].default_value = (*rgb, 1.0)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = 0.0
    m.diffuse_color = (*rgb, 1.0)
    m.roughness = rough
    _mats[key] = m
    return m


# ----------------------------------------------------------------------------------------- matrices
def rot(r):
    """r: Euler degrees (x, y, z) in M space, a 3x3/4x4 Matrix, or None."""
    if r is None:
        return Matrix.Identity(4)
    if isinstance(r, Matrix):
        return r.to_4x4() if len(r) == 3 else r.copy()
    return Euler([math.radians(a) for a in r], 'XYZ').to_matrix().to_4x4()


def trs(loc=(0, 0, 0), r=None, scale=None):
    m = Matrix.Translation(Vector(loc)) @ rot(r)
    if scale is not None:
        s = scale if hasattr(scale, '__len__') else (scale, scale, scale)
        m = m @ Matrix.Diagonal((s[0], s[1], s[2], 1.0))
    return m


def align_y(d):
    """Rotation (4x4) taking +Y onto direction d."""
    return Vector((0, 1, 0)).rotation_difference(Vector(d).normalized()).to_matrix().to_4x4()


def xf(bm, loc=(0, 0, 0), r=None, scale=None, m=None):
    bmesh.ops.transform(bm, matrix=m if m is not None else trs(loc, r, scale), verts=bm.verts[:])
    return bm


# ----------------------------------------------------------------------------------------- 2D profiles
def fillet(pts, radii, seg=4):
    """Round the interior corners of an open polyline. radii: number or list per point (ends ignored)."""
    if not hasattr(radii, '__len__'):
        radii = [radii] * len(pts)
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        r = radii[i]
        P = Vector(pts[i])
        A, B = Vector(pts[i - 1]), Vector(pts[i + 1])
        d1, d2 = (A - P), (B - P)
        l1, l2 = d1.length, d2.length
        if r <= 0 or l1 < 1e-9 or l2 < 1e-9:
            out.append(pts[i])
            continue
        d1.normalize()
        d2.normalize()
        th = d1.angle(d2)
        if th < 1e-3 or abs(th - PI) < 1e-3:
            out.append(pts[i])
            continue
        t = r / math.tan(th / 2)
        tmax = 0.49 * min(l1, l2)
        if t > tmax:
            t = tmax
            r = t * math.tan(th / 2)
        T1, T2 = P + d1 * t, P + d2 * t
        bis = (d1 + d2).normalized()
        Cc = P + bis * (r / math.sin(th / 2))
        a1 = math.atan2(T1.y - Cc.y, T1.x - Cc.x)
        a2 = math.atan2(T2.y - Cc.y, T2.x - Cc.x)
        da = a2 - a1
        while da > PI:
            da -= 2 * PI
        while da < -PI:
            da += 2 * PI
        for k in range(seg + 1):
            a = a1 + da * k / seg
            out.append((Cc.x + r * math.cos(a), Cc.y + r * math.sin(a)))
    out.append(pts[-1])
    return out


def rrect(cx, cy, w, h, r, seg=3):
    """Closed rounded rectangle (CCW) centred at (cx, cy)."""
    r = min(r, w / 2 - 1e-6, h / 2 - 1e-6)
    pts = []
    corners = [(cx + w / 2 - r, cy - h / 2 + r, -90), (cx + w / 2 - r, cy + h / 2 - r, 0),
               (cx - w / 2 + r, cy + h / 2 - r, 90), (cx - w / 2 + r, cy - h / 2 + r, 180)]
    for (ox, oy, a0) in corners:
        for k in range(seg + 1):
            a = math.radians(a0 + 90 * k / seg)
            pts.append((ox + r * math.cos(a), oy + r * math.sin(a)))
    return pts


def capsule_profile(L, r0, r1, seg=6):
    """Open lathe profile (r, y) of a tapered capsule from y=-r0 .. L+r1 (sphere centres at 0 and L)."""
    pts = []
    for k in range(seg + 1):
        t = -PI / 2 + (PI / 2) * k / seg
        pts.append((r0 * math.cos(t), r0 * math.sin(t)))
    for k in range(seg + 1):
        t = (PI / 2) * k / seg
        pts.append((r1 * math.cos(t), L + r1 * math.sin(t)))
    pts[0] = (0.0, pts[0][1])
    pts[-1] = (0.0, pts[-1][1])
    return pts


# ----------------------------------------------------------------------------------------- 3D primitives (M space)
def _p(r, y, a):
    return (r * math.sin(a), y, r * math.cos(a))  # a=0 -> +Z


def lathe(profile, n=32):
    """Revolve an open (r, y) profile a full turn around +Y. r==0 ends become poles."""
    bm = bmesh.new()
    rings = []
    for (r, y) in profile:
        if r < 1e-9:
            rings.append([bm.verts.new((0.0, y, 0.0))])
        else:
            rings.append([bm.verts.new(_p(r, y, 2 * PI * i / n)) for i in range(n)])
    for k in range(len(rings) - 1):
        A, B = rings[k], rings[k + 1]
        if len(A) == 1 and len(B) == 1:
            continue
        for i in range(n):
            j = (i + 1) % n
            if len(A) == 1:
                bm.faces.new((A[0], B[j], B[i]))
            elif len(B) == 1:
                bm.faces.new((A[i], A[j], B[0]))
            else:
                bm.faces.new((A[i], A[j], B[j], B[i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-7)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def revolve(prof, n=32, a0=None, a1=None):
    """Revolve a closed (r, y) polygon around +Y. Full ring if a0 is None, else an arc a0..a1 (radians,
    a=0 is +Z, a=pi/2 is +X) with flat end caps."""
    bm = bmesh.new()
    full = a0 is None
    steps = n if full else n + 1
    grid = []
    for i in range(steps):
        a = 2 * PI * i / n if full else a0 + (a1 - a0) * i / n
        grid.append([bm.verts.new(_p(r, y, a)) for (r, y) in prof])
    m = len(prof)
    for i in range(n):
        i2 = (i + 1) % steps if full else i + 1
        for k in range(m):
            k2 = (k + 1) % m
            bm.faces.new((grid[i][k], grid[i][k2], grid[i2][k2], grid[i2][k]))
    if not full:
        bm.faces.new(grid[0])
        bm.faces.new(list(reversed(grid[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def rbox(sx, sy, sz, r=0.0, seg=3, center=(0, 0, 0)):
    """Box with bevelled edges, centred."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz))
    if r > 0:
        r = min(r, 0.499 * min(sx, sy, sz))
        bmesh.ops.bevel(bm, geom=bm.verts[:] + bm.edges[:], offset=r, offset_type='OFFSET',
                        segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if tuple(center) != (0, 0, 0):
        xf(bm, center)
    return bm


def cyl(r, h, n=32, fillet_r=0.0, seg=3, y0=None):
    """Cylinder along +Y, centred (or from y0 to y0+h), rims rounded by fillet_r."""
    b = -h / 2 if y0 is None else y0
    prof = fillet([(0, b), (r, b), (r, b + h), (0, b + h)], [0, fillet_r, fillet_r, 0], seg)
    return lathe(prof, n)


def sphere(r, n=24, rings=12):
    prof = [(r * math.cos(-PI / 2 + PI * k / rings), r * math.sin(-PI / 2 + PI * k / rings)) for k in range(rings + 1)]
    prof[0] = (0.0, -r)
    prof[-1] = (0.0, r)
    return lathe(prof, n)


def capsule(L, r0, r1, n=20, seg=5):
    return lathe(capsule_profile(L, r0, r1, seg), n)


def link(p0, p1, r0, r1, n=24, seg=5):
    """Tapered capsule between two points."""
    p0, p1 = Vector(p0), Vector(p1)
    bm = capsule((p1 - p0).length, r0, r1, n, seg)
    return xf(bm, m=Matrix.Translation(p0) @ align_y(p1 - p0))


def cyl_between(p0, p1, r, n=32, fillet_r=0.0, seg=3):
    p0, p1 = Vector(p0), Vector(p1)
    bm = cyl(r, (p1 - p0).length, n, fillet_r, seg, y0=0.0)
    return xf(bm, m=Matrix.Translation(p0) @ align_y(p1 - p0))


def boolean(bm_a, bm_b, op='DIFFERENCE'):
    """Exact boolean of two bmeshes (M space). Frees inputs, returns a new bmesh."""
    objs = []
    for i, b in enumerate((bm_a, bm_b)):
        me = bpy.data.meshes.new('_bool%d' % i)
        b.to_mesh(me)
        b.free()
        ob = bpy.data.objects.new('_bool%d' % i, me)
        bpy.context.scene.collection.objects.link(ob)
        objs.append(ob)
    mod = objs[0].modifiers.new('b', 'BOOLEAN')
    mod.object = objs[1]
    mod.operation = op
    mod.solver = 'EXACT'
    dg = bpy.context.evaluated_depsgraph_get()
    ev = objs[0].evaluated_get(dg)
    out = bmesh.new()
    out.from_mesh(ev.to_mesh())
    ev.to_mesh_clear()
    for ob in objs:
        me = ob.data
        bpy.data.objects.remove(ob)
        bpy.data.meshes.remove(me)
    bmesh.ops.recalc_face_normals(out, faces=out.faces[:])
    return out


# ----------------------------------------------------------------------------------------- objects
def place(ob, parent=None, loc=(0, 0, 0), r=None):
    if parent is not None:
        ob.parent = parent
        ob.matrix_parent_inverse = Matrix.Identity(4)
    ob.matrix_basis = C @ trs(loc, r) @ CI


class Builder:
    """Collect bmesh parts (each with a material key) and bake them into one mesh object."""

    def __init__(self):
        self.parts = []

    def add(self, bm, matkey, loc=None, r=None, m=None):
        if m is not None or loc is not None or r is not None:
            xf(bm, loc or (0, 0, 0), r, m=m)
        self.parts.append((bm, matkey))
        return self

    def build(self, name, parent=None, loc=(0, 0, 0), r=None, smooth_deg=34.0):
        keys, verts, faces, mats = [], [], [], []
        for bm, k in self.parts:
            if k not in keys:
                keys.append(k)
            mi = keys.index(k)
            bm.verts.index_update()
            off = len(verts)
            verts.extend(tuple(v.co) for v in bm.verts)
            for f in bm.faces:
                faces.append(tuple(off + v.index for v in f.verts))
                mats.append(mi)
            bm.free()
        me = bpy.data.meshes.new(name)
        me.from_pydata(verts, [], faces)
        me.polygons.foreach_set('material_index', mats)
        me.transform(C)
        for k in keys:
            me.materials.append(mat(k))
        me.validate(clean_customdata=False)
        me.update()
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        me.set_sharp_from_angle(angle=math.radians(smooth_deg))
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        place(ob, parent, loc, r)
        self.parts = []
        return ob


def empty(name, parent=None, loc=(0, 0, 0), r=None, size=0.03):
    ob = bpy.data.objects.new(name, None)
    ob.empty_display_type = 'ARROWS'
    ob.empty_display_size = size
    bpy.context.scene.collection.objects.link(ob)
    place(ob, parent, loc, r)
    return ob


def frame(x, y, z):
    """3x3 rotation whose local axes X, Y, Z map onto the given M-space directions."""
    m = Matrix((Vector(x).normalized(), Vector(y).normalized(), Vector(z).normalized())).transposed()
    return m


# ----------------------------------------------------------------------------------------- run / export
def _tri_info():
    info = {}
    total = 0
    for ob in bpy.context.scene.objects:
        if ob.type == 'MESH':
            ob.data.calc_loop_triangles()
            n = len(ob.data.loop_triangles)
            info[ob.name] = n
            total += n
    return total, info


def _preview(cols=None):
    cols = cols or int(os.environ.get('PV_COLS', '76'))
    """Workbench render -> ASCII to stdout (PNG files are DLP-encrypted and can't be viewed)."""
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.light = 'STUDIO'
    sh.color_type = 'MATERIAL'
    try:
        sh.show_cavity = True
    except Exception:
        pass
    sc.render.film_transparent = True
    lo = Vector((1e9, 1e9, 1e9))
    hi = -lo
    for ob in sc.objects:
        if ob.type != 'MESH':
            continue
        for c in ob.bound_box:
            w = ob.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
    ctr = (lo + hi) / 2
    ext = hi - lo
    cam_d = bpy.data.cameras.new('pv')
    cam_d.type = 'ORTHO'
    cam_d.sensor_fit = 'HORIZONTAL'
    cam =bpy.data.objects.new('pv', cam_d)
    sc.collection.objects.link(cam)
    sc.camera = cam
    D = max(ext) * 3 + 1
    # (label, location offset, euler, image width extent, image height extent) in Blender space
    views = [('FRONT (from +Z glTF)', Vector((0, -D, 0)), (90, 0, 0), ext.x, ext.z),
             ('SIDE (from +X)', Vector((D, 0, 0)), (90, 0, 90), ext.y, ext.z),
             ('TOP (from +Y glTF, up = -Z back)', Vector((0, 0, D)), (0, 0, 0), ext.x, ext.y)]
    tmp = os.path.join(os.path.dirname(OUT), '_pv.png')
    for label, off, eul, wx, wy in views:
        wx, wy = max(wx, 1e-3), max(wy, 1e-3)
        aspect = wy / wx
        rmax = int(os.environ.get('PV_ROWS', '34'))
        rows = max(8, min(rmax, int(cols * aspect * 0.5)))
        cw = cols if cols * aspect * 0.5 <= rmax else max(10, int(rmax / (aspect * 0.5)))
        sc.render.resolution_x = cw * 4
        sc.render.resolution_y = rows * 8
        sc.render.resolution_percentage = 100
        cam.location = ctr + off
        cam.rotation_euler = [math.radians(a) for a in eul]
        cam_d.ortho_scale = max(wx, wy / (rows * 8) * (cw * 4)) * 1.06
        cam_d.clip_end = D * 3
        sc.render.filepath = tmp
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(tmp, check_existing=False)
        W, H = img.size
        px = img.pixels[:]
        ramp = '@%#*+=-:.'
        lines = []
        for row in range(rows):
            line = []
            for col in range(cw):
                a = l = 0.0
                cnt = 0
                for yy in range(8):
                    for xx in range(4):
                        X = col * 4 + xx
                        Y = H - 1 - (row * 8 + yy)
                        i = (Y * W + X) * 4
                        a += px[i + 3]
                        l += 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]
                        cnt += 1
                a /= cnt
                if a < 0.35:
                    line.append(' ')
                else:
                    l = l / cnt / max(a, 1e-3)
                    line.append(ramp[min(len(ramp) - 1, int(l * len(ramp)))])
            lines.append(''.join(line).rstrip())
        bpy.data.images.remove(img)
        print('\n=== %s  %.3f x %.3f m' % (label, wx, wy))
        print('\n'.join(lines))
    bpy.data.objects.remove(cam)
    try:
        os.remove(tmp)
    except OSError:
        pass


OUT = None


def run(build_fn):
    global OUT
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    OUT = [a for a in argv if not a.startswith('--')][0]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    meta = build_fn() or {}
    bpy.context.view_layer.update()
    total, info = _tri_info()
    want = dict(
        filepath=OUT, export_format='GLB', export_yup=True, export_apply=True,
        export_texcoord=False, export_normals=True, export_materials='EXPORT',
        export_cameras=False, export_lights=False, export_animations=False,
        export_draco_mesh_compression_enable=False, export_meshopt_compression_enable=False,
        export_extras=False, use_selection=False)
    known = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    skipped = sorted(k for k in want if k not in known)
    if skipped:
        print('export: options not in this Blender:', skipped)
    bpy.ops.export_scene.gltf(**{k: v for k, v in want.items() if k in known})
    data = open(OUT, 'rb').read()
    print('@@INFO@@' + json.dumps({'tris': total, 'objects': info, 'meta': meta}) + '@@END@@')
    if '--preview' in argv:
        _preview()
    sys.stdout.write('@@GLB@@' + base64.b64encode(data).decode('ascii') + '@@END@@\n')
    sys.stdout.flush()
