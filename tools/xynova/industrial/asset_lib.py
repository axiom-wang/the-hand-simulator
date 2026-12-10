"""Shared helpers for the industrial deck set-piece scripts (asset_cabinet.py, asset_machine.py, ...).

Geometry is authored in glTF coordinates (x, y up, z; metres). Blender stores it as (x, -z, y), so a shape built here
exports with no rotation baked in. Run a script with:

    blender -b --factory-startup --python-exit-code 1 -P tools/xynova/industrial/asset_<name>.py -- [args]
"""
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[2] / "public" / "xynova" / "industrial"
COPYRIGHT = "Copyright 2026 Hangzhou Xynova Technology Co., Ltd. | industrial deck asset"

# key: (sRGB hex, metallic, roughness). No orange, no brand colours.
PALETTE = {
    "white": ("EEEDEA", 0.0, 0.55),
    "grey": ("D9D7D2", 0.0, 0.6),
    "steel": ("8E9296", 0.7, 0.4),
    "graphite": ("3A3C40", 0.0, 0.5),
    "glass": ("23282E", 0.0, 0.12),
    "plate": ("F6F5F2", 0.0, 0.7),
    "plastic": ("D9D7D2", 0.0, 0.42),
}

B = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))  # Blender -> glTF
BI = B.inverted()


def args():
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def log(tag, *a):
    print(f"[{tag}]", *a, flush=True)


def srgb_to_linear(hexcode):
    c = [int(hexcode[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c]


_mats = {}


def material(key, name=None):
    name = name or "xyn_" + key
    if name in _mats:
        return _mats[name]
    hexcode, metal, rough = PALETTE[key]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    rgb = srgb_to_linear(hexcode)
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Roughness"].default_value = rough
    mat.diffuse_color = (*rgb, 1)
    _mats[name] = mat
    return mat


def new_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _mats.clear()


def bco(x, y, z):
    """glTF point -> Blender vector."""
    return Vector((x, -z, y))


def finish(bm, sharp_angle=35):
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if not e.is_manifold or e.calc_face_angle(math.pi) > math.radians(sharp_angle):
            e.smooth = False


class Parts:
    """Collects closed shells (boxes, cylinders, prisms ...) into one mesh with one material slot per key."""

    def __init__(self):
        self.bm = bmesh.new()
        self.keys = []

    def slot(self, key):
        if key not in self.keys:
            self.keys.append(key)
        return self.keys.index(key)

    def _merge(self, src, key, recalc=True):
        if recalc:
            bmesh.ops.recalc_face_normals(src, faces=list(src.faces))
        idx = self.slot(key)
        m = {v: self.bm.verts.new(v.co) for v in src.verts}
        for f in src.faces:
            nf = self.bm.faces.new([m[v] for v in f.verts])
            nf.material_index = idx
        src.free()

    def box(self, key, x0, x1, y0, y1, z0, z1, bevel=0., seg=2):
        b = bmesh.new()
        res = bmesh.ops.create_cube(b, size=1)
        cx, cy, cz = (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2
        sx, sy, sz = x1 - x0, y1 - y0, z1 - z0
        for v in res["verts"]:
            a, bb, c = v.co
            v.co = (cx + a * sx, -cz + bb * sz, cy + c * sy)
        if bevel > 0:
            off = min(bevel, .45 * min(sx, sy, sz))
            bmesh.ops.bevel(b, geom=list(b.edges), offset=off, offset_type="OFFSET", segments=seg, profile=.5,
                            affect="EDGES", clamp_overlap=True)
        self._merge(b, key)

    def cyl(self, key, c, r, h, axis="y", seg=24, r2=None):
        """Cylinder or cone frustum (r at the -axis end, r2 at the +axis end), centred on c = (x, y, z), glTF axis."""
        b = bmesh.new()
        bmesh.ops.create_cone(b, cap_ends=True, cap_tris=False, segments=seg, radius1=r,
                              radius2=r if r2 is None else r2, depth=h)
        if axis == "x":
            bmesh.ops.rotate(b, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "Y"), verts=list(b.verts))
        elif axis == "z":
            bmesh.ops.rotate(b, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "X"), verts=list(b.verts))
        bmesh.ops.translate(b, vec=bco(*c), verts=list(b.verts))
        self._merge(b, key)

    def prism(self, key, pts, y0, y1):
        """Closed prism from a polygon of (x, z) glTF points, between heights y0 and y1."""
        b = bmesh.new()
        lo = [b.verts.new(bco(x, y0, z)) for x, z in pts]
        hi = [b.verts.new(bco(x, y1, z)) for x, z in pts]
        n = len(pts)
        b.faces.new(lo)
        b.faces.new(hi)
        for i in range(n):
            b.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i]))
        self._merge(b, key)

    def ring(self, key, outer, inner, y0, y1):
        """Closed ring wall: outer and inner polygons (same point count, (x, z)) between y0 and y1."""
        b = bmesh.new()
        n = len(outer)
        assert len(inner) == n
        ol = [b.verts.new(bco(x, y0, z)) for x, z in outer]
        oh = [b.verts.new(bco(x, y1, z)) for x, z in outer]
        il = [b.verts.new(bco(x, y0, z)) for x, z in inner]
        ih = [b.verts.new(bco(x, y1, z)) for x, z in inner]
        for i in range(n):
            j = (i + 1) % n
            b.faces.new((ol[i], ol[j], oh[j], oh[i]))
            b.faces.new((il[j], il[i], ih[i], ih[j]))
            b.faces.new((oh[i], oh[j], ih[j], ih[i]))
            b.faces.new((ol[j], ol[i], il[i], il[j]))
        self._merge(b, key)

    def ring_var(self, key, outer, inner, y0, heights):
        """Like ring(), but each point index i has its own top height heights[i] (same index on outer and inner)."""
        b = bmesh.new()
        n = len(outer)
        assert len(inner) == n == len(heights)
        ol = [b.verts.new(bco(x, y0, z)) for x, z in outer]
        oh = [b.verts.new(bco(x, h, z)) for (x, z), h in zip(outer, heights)]
        il = [b.verts.new(bco(x, y0, z)) for x, z in inner]
        ih = [b.verts.new(bco(x, h, z)) for (x, z), h in zip(inner, heights)]
        for i in range(n):
            j = (i + 1) % n
            b.faces.new((ol[i], ol[j], oh[j], oh[i]))
            b.faces.new((il[j], il[i], ih[i], ih[j]))
            b.faces.new((oh[i], oh[j], ih[j], ih[i]))
            b.faces.new((ol[j], ol[i], il[i], il[j]))
        self._merge(b, key)

    def make(self, name, origin=(0., 0., 0.), parent=None):
        """Turn the collected shells into an object. Vertices are shifted so the object origin sits at `origin`
        (glTF coordinates, in the parent's frame; parents must be unrotated)."""
        finish(self.bm)
        bo = bco(*origin)
        for v in self.bm.verts:
            v.co -= bo
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for k in self.keys:
            mesh.materials.append(material(k))
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        if parent is not None:
            obj.parent = parent
            obj.location = bo - parent.location
        else:
            obj.location = bo
        return obj


def empty(name, pos, parent=None, rot=None, size=.04, kind="ARROWS"):
    """Empty at glTF position `pos` (in the parent's frame), optional glTF rotation matrix/quaternion `rot`."""
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = kind
    obj.empty_display_size = size
    bpy.context.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    obj.location = bco(*pos)
    if rot is not None:
        q = rot if isinstance(rot, Quaternion) else Quaternion(rot)
        rb = BI @ q.to_matrix() @ B  # glTF rotation -> Blender rotation
        obj.rotation_mode = "QUATERNION"
        obj.rotation_quaternion = rb.to_quaternion()
    return obj


def gltf_pose(M):
    """Blender 4x4 -> (position, quaternion xyzw) in glTF axes."""
    loc, rot, _ = M.decompose()
    p = B @ loc
    q = (B @ rot.to_matrix() @ BI).to_quaternion()
    return [round(float(v), 6) for v in p], [round(float(q.x), 6), round(float(q.y), 6), round(float(q.z), 6), round(float(q.w), 6)]


def _bounds(obj):
    if obj.type != "MESH":
        return None
    pts = np.array([(obj.matrix_world @ v.co)[:] for v in obj.data.vertices])
    g = np.column_stack([pts[:, 0], pts[:, 2], -pts[:, 1]])
    return g.min(0), g.max(0)


def _tris(obj):
    if obj.type != "MESH":
        return 0
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def snapshot():
    """Per-object facts in glTF axes, from the current scene."""
    bpy.context.view_layer.update()
    nodes = {}
    all_lo, all_hi = None, None
    for o in bpy.data.objects:
        lp, lq = gltf_pose(o.matrix_local if o.parent else o.matrix_world)
        wp, wq = gltf_pose(o.matrix_world)
        bb = _bounds(o)
        d = dict(type="mesh" if o.type == "MESH" else "empty", parent=o.parent.name if o.parent else None,
                 triangles=_tris(o), localPosition=lp, localRotationXyzw=lq, worldPosition=wp, worldRotationXyzw=wq)
        props = {k: o[k] for k in o.keys() if not k.startswith("_")}
        if props:
            d["customProperties"] = props
        if o.type == "MESH":
            lo, hi = bb
            d["boundsM"] = [[round(float(v), 4) for v in lo], [round(float(v), 4) for v in hi]]
            d["sizeM"] = [round(float(v), 4) for v in hi - lo]
            d["materials"] = [m.name for m in o.data.materials]
            all_lo = lo if all_lo is None else np.minimum(all_lo, lo)
            all_hi = hi if all_hi is None else np.maximum(all_hi, hi)
        nodes[o.name] = d
    total = sum(n["triangles"] for n in nodes.values())
    return nodes, total, ([round(float(v), 4) for v in all_lo], [round(float(v), 4) for v in all_hi])


def finish_asset(name, glb, extra=None):
    """Export the whole scene to OUT/<glb>, re-import it to verify, write tools/xynova/industrial/report_<name>.json."""
    nodes, total, bounds = snapshot()
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / glb
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", export_apply=True, export_yup=True,
                              export_animations=False, export_extras=True, export_copyright=COPYRIGHT)
    with open(path, "rb") as fh:
        head = fh.read(12)
    check = dict(fileBytes=path.stat().st_size, headerAsSeenByBlender=head[:4].decode("latin-1"))
    try:
        new_scene()
        bpy.ops.import_scene.gltf(filepath=str(path))
        got = {o.name: o for o in bpy.data.objects}
        tris = sum(_tris(o) for o in got.values())
        check.update(reimportOk=True, reimportNodes=sorted(got), nodesMatch=sorted(got) == sorted(nodes),
                     reimportTriangles=tris, trianglesMatch=tris == total)
        extras = {k: {p: got[k][p] for p in got[k].keys() if not p.startswith("_")} for k in got if got[k].keys()}
        check["reimportCustomProperties"] = {k: v for k, v in extras.items() if v}
        _, _, rb = snapshot()
        check["reimportBoundsM"] = rb
    except Exception as exc:  # the file may be DLP-encrypted on disk
        check.update(reimportOk=False, error=repr(exc))
    report = dict(asset=glb, units="m", axes="glTF Y-up; +Z is the front of the object", triangles=total,
                  boundsM=bounds, nodes=nodes, verification=check, **(extra or {}))
    (HERE / f"report_{name}.json").write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
                                              encoding="utf-8")
    log(name, "triangles", total, "bounds", bounds)
    log(name, "verification", check)
    return report


def rrect(cx, cz, w, d, r, seg=6):
    """Rounded rectangle as (x, z) points, counter-clockwise; same point count for any size with equal seg."""
    pts = []
    for (sx, sz, a0) in ((1, 1, 0.), (-1, 1, 90.), (-1, -1, 180.), (1, -1, 270.)):
        ccx, ccz = cx + sx * (w / 2 - r), cz + sz * (d / 2 - r)
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            pts.append((ccx + r * math.cos(a), ccz + r * math.sin(a)))
    return pts
