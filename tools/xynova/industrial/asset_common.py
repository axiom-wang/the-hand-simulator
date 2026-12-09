"""Shared helpers for the P2 industrial assets (factory, visitors, lab, stations). Runs inside Blender 5.x.

Authoring frame is Blender (x, y, z up). The glTF exporter turns it into Y up: glTF = (x, z, -y), so Blender -Y is the
front (glTF +Z). Parts are plain bmesh primitives, flat shaded, built to abut instead of overlap so wireframes stay clean.
"""
import json
import math
import struct
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "public/xynova/industrial"
DOCS = ROOT / "docs/xynova"
TOOLS = Path(__file__).resolve().parent
COPYRIGHT = "Copyright 2026 Hangzhou Xynova Technology Co., Ltd. | industrial deck asset"
COLORS = {"white": "EEEDEA", "grey": "D9D7D2", "wood": "CDB89A", "steel": "A4A8AB"}


def srgb_to_linear(hexcode):
    c = [int(hexcode[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c]


def reset_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.armatures, bpy.data.actions):
        for d in list(coll):
            coll.remove(d)


def make_materials():
    out = {}
    for key, hexcode in COLORS.items():
        mat = bpy.data.materials.new(f"xy_{key}")
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        rgb = srgb_to_linear(hexcode)
        bsdf.inputs["Base Color"].default_value = (*rgb, 1)
        bsdf.inputs["Metallic"].default_value = .3 if key == "steel" else 0
        bsdf.inputs["Roughness"].default_value = .55 if key == "steel" else .8
        mat.diffuse_color = (*rgb, 1)
        out[key] = mat
    return out


class MB:
    """Mesh builder: accumulates primitives into one bmesh, remembers a material key per face."""

    def __init__(self, mats):
        self.bm = bmesh.new()
        self.mats = mats  # key -> bpy material
        self.keys = []    # slot order

    def _slot(self, key):
        if key not in self.keys:
            self.keys.append(key)
        return self.keys.index(key)

    def _tag(self, n0, key):
        self.bm.faces.ensure_lookup_table()
        idx = self._slot(key)
        for f in self.bm.faces[n0:]:
            f.material_index = idx
            f.smooth = False

    vert_hook = None  # optional callable(list of new BMVert), e.g. to paint skin weights

    def _xf(self, verts, M):
        bmesh.ops.transform(self.bm, matrix=M, verts=verts)
        if self.vert_hook:
            self.vert_hook(verts)

    # -- primitives (all positions in metres, Blender frame) --
    def box(self, c, size, key, rotz=0.0, M=None):
        n0 = len(self.bm.faces)
        res = bmesh.ops.create_cube(self.bm, size=1)
        T = Matrix.Translation(c) @ Matrix.Rotation(rotz, 4, "Z") @ Matrix.Diagonal((*size, 1))
        self._xf(res["verts"], (M @ T) if M is not None else T)
        self._tag(n0, key)

    def box_between(self, lo, hi, key):
        c = [(a + b) / 2 for a, b in zip(lo, hi)]
        s = [abs(b - a) for a, b in zip(lo, hi)]
        self.box(c, s, key)

    def cyl(self, c, r, h, key, seg=16, axis="z", r2=None, aspect=(1, 1)):
        """Cylinder/frustum centred at c. aspect scales the cross-section (x, y of the local frame)."""
        n0 = len(self.bm.faces)
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r,
                                    radius2=r if r2 is None else r2, depth=h)
        R = {"z": Matrix.Identity(4), "x": Matrix.Rotation(math.pi / 2, 4, "Y"),
             "y": Matrix.Rotation(-math.pi / 2, 4, "X")}[axis]
        self._xf(res["verts"], Matrix.Translation(c) @ R @ Matrix.Diagonal((aspect[0], aspect[1], 1, 1)))
        self._tag(n0, key)

    def frustum_between(self, p0, p1, r0, r1, key, seg=8):
        p0, p1 = Vector(p0), Vector(p1)
        d = p1 - p0
        n0 = len(self.bm.faces)
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r0, radius2=r1,
                                    depth=d.length)
        R = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
        self._xf(res["verts"], Matrix.Translation((p0 + p1) / 2) @ R)
        self._tag(n0, key)

    def sphere(self, c, r, key, seg=8, rings=5, scale=(1, 1, 1)):
        n0 = len(self.bm.faces)
        res = bmesh.ops.create_uvsphere(self.bm, u_segments=seg, v_segments=rings, radius=r)
        self._xf(res["verts"], Matrix.Translation(c) @ Matrix.Diagonal((*scale, 1)))
        self._tag(n0, key)

    def prism(self, pts, depth, key, M=None):
        """Polygon (x, y) pts extruded 0..depth along +z, then transformed by M."""
        n0 = len(self.bm.faces)
        verts = [self.bm.verts.new((x, y, 0)) for x, y in pts]
        face = self.bm.faces.new(verts)
        ext = bmesh.ops.extrude_face_region(self.bm, geom=[face])
        moved = [g for g in ext["geom"] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.translate(self.bm, vec=(0, 0, depth), verts=moved)
        if M is not None:
            allv = list({v for v in verts} | set(moved))
            self._xf(allv, M)
        self._tag(n0, key)

    def revolve(self, profile, c, key, seg=16, closed=True, flip=False):
        """profile [(r, z)] spun about z at centre c. r == 0 points collapse to a pole."""
        n0 = len(self.bm.faces)
        rings = []
        for r, z in profile:
            if r < 1e-9:
                rings.append([self.bm.verts.new((c[0], c[1], c[2] + z))])
            else:
                rings.append([self.bm.verts.new((c[0] + r * math.cos(2 * math.pi * i / seg),
                                                 c[1] + r * math.sin(2 * math.pi * i / seg), c[2] + z))
                              for i in range(seg)])
        n = len(rings)
        for k in range(n if closed else n - 1):
            a, b = rings[k], rings[(k + 1) % n]
            for i in range(seg):
                j = (i + 1) % seg
                vs = [a[i], a[j], b[j], b[i]]
                uniq = []
                for v in vs:
                    if v not in uniq:
                        uniq.append(v)
                if len(uniq) >= 3:
                    self.bm.faces.new(uniq[::-1] if flip else uniq)
        self._tag(n0, key)

    def hollow_box(self, c, size, t, key, open_dir="+z"):
        """Open box from slabs: floor on the side opposite open_dir, four walls. All parts abut."""
        a = "xyz".index(open_dir[1])
        s = 1 if open_dir[0] == "+" else -1
        b, cc = [i for i in range(3) if i != a]
        lo = [c[i] - size[i] / 2 for i in range(3)]
        hi = [c[i] + size[i] / 2 for i in range(3)]
        # floor
        flo, fhi = list(lo), list(hi)
        if s > 0:
            fhi[a] = lo[a] + t
        else:
            flo[a] = hi[a] - t
        self.box_between(flo, fhi, key)
        wlo_a, whi_a = (lo[a] + t, hi[a]) if s > 0 else (lo[a], hi[a] - t)
        # walls along b: full extent in cc
        for sign in (-1, 1):
            wl, wh = [0] * 3, [0] * 3
            wl[a], wh[a] = wlo_a, whi_a
            wl[cc], wh[cc] = lo[cc], hi[cc]
            if sign < 0:
                wl[b], wh[b] = lo[b], lo[b] + t
            else:
                wl[b], wh[b] = hi[b] - t, hi[b]
            self.box_between(wl, wh, key)
        # walls along cc: between the b walls
        for sign in (-1, 1):
            wl, wh = [0] * 3, [0] * 3
            wl[a], wh[a] = wlo_a, whi_a
            wl[b], wh[b] = lo[b] + t, hi[b] - t
            if sign < 0:
                wl[cc], wh[cc] = lo[cc], lo[cc] + t
            else:
                wl[cc], wh[cc] = hi[cc] - t, hi[cc]
            self.box_between(wl, wh, key)

    def finish(self):
        bmesh.ops.recalc_face_normals(self.bm, faces=list(self.bm.faces))

    def to_object(self, name, parent=None, loc=(0, 0, 0)):
        self.finish()
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        for k in self.keys:
            me.materials.append(self.mats[k])
        obj = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(obj)
        obj.location = loc
        if parent:
            obj.parent = parent
        return obj


def empty(name, loc=(0, 0, 0), parent=None, gltf_name=None, size=.05, display="ARROWS"):
    o = bpy.data.objects.new(name, None)
    o.empty_display_type = display
    o.empty_display_size = size
    bpy.context.collection.objects.link(o)
    o.location = loc
    if parent:
        o.parent = parent
    if gltf_name:
        o["gltf_name"] = gltf_name
    return o


def tri_count(obj):
    me = obj.data
    me.calc_loop_triangles()
    return len(me.loop_triangles)


# ---------------------------------------------------------------- glTF export with node-name override
class _NameHook:
    """Lets two nodes in different parents both be called 'mount' / 'work' (Blender needs unique object names)."""

    def gather_node_hook(self, gltf2_object, blender_object, export_settings):
        n = blender_object.get("gltf_name")
        if n:
            gltf2_object.name = n


def export_glb(path, animations=False, apply_mods=True):
    mod = sys.modules.get("io_scene_gltf2")
    if mod is None:
        bpy.ops.preferences.addon_enable(module="io_scene_gltf2")
        mod = sys.modules["io_scene_gltf2"]
    mod.glTF2ExportUserExtension = _NameHook
    kw = dict(filepath=str(path), export_format="GLB", export_apply=apply_mods, export_yup=True,
              export_extras=False, export_copyright=COPYRIGHT, export_cameras=False, export_lights=False,
              export_animations=animations)
    if animations:
        kw.update(export_animation_mode="ACTIONS", export_force_sampling=True, export_anim_single_armature=False)
    bpy.ops.export_scene.gltf(**kw)


# ---------------------------------------------------------------- read the written GLB back (no Blender import)
def read_glb(path):
    data = Path(path).read_bytes()
    magic, ver, length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF":
        raise ValueError(f"not a readable GLB (header {data[:12]!r})")
    off, js, binchunk = 12, None, b""
    while off < length:
        clen, ctype = struct.unpack_from("<II", data, off)
        body = data[off + 8: off + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(body.decode("utf-8"))
        elif ctype == 0x004E4942:
            binchunk = body
        off += 8 + clen
    return js, binchunk


def _node_matrix(n):
    if "matrix" in n:
        return np.array(n["matrix"], float).reshape(4, 4).T
    t = n.get("translation", [0, 0, 0])
    q = n.get("rotation", [0, 0, 0, 1])
    s = n.get("scale", [1, 1, 1])
    x, y, z, w = q
    R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    M = np.eye(4)
    M[:3, :3] = R * np.array(s)
    M[:3, 3] = t
    return M


def glb_report(path, skip_bounds=()):
    """Per top-level node: triangles (incl. descendants), bounds in metres (rest pose), children, materials."""
    js, _ = read_glb(path)
    nodes, acc, meshes = js["nodes"], js["accessors"], js.get("meshes", [])
    roots = js["scenes"][js.get("scene", 0)]["nodes"]

    def walk(i, parent_M, acc_tris, boxes, kids, depth):
        n = nodes[i]
        M = parent_M @ _node_matrix(n)
        kids.append(dict(name=n.get("name", f"node{i}"), depth=depth, hasMesh="mesh" in n, skinned="skin" in n))
        if "mesh" in n:
            for p in meshes[n["mesh"]]["primitives"]:
                cnt = acc[p["indices"]]["count"] if "indices" in p else acc[p["attributes"]["POSITION"]]["count"]
                acc_tris[0] += cnt // 3
                a = acc[p["attributes"]["POSITION"]]
                mn, mx = a["min"], a["max"]
                for cx in (mn[0], mx[0]):
                    for cy in (mn[1], mx[1]):
                        for cz in (mn[2], mx[2]):
                            boxes.append((M @ np.array([cx, cy, cz, 1.0]))[:3])
        for c in n.get("children", []):
            walk(c, M, acc_tris, boxes, kids, depth + 1)

    out = {}
    for r in roots:
        tris, boxes, kids = [0], [], []
        walk(r, np.eye(4), tris, boxes, kids, 0)
        name = nodes[r].get("name", f"node{r}")
        entry = dict(triangles=tris[0], tree=kids)
        if boxes:
            b = np.array(boxes)
            entry["boundsMin"] = [round(float(v), 4) for v in b.min(0)]
            entry["boundsMax"] = [round(float(v), 4) for v in b.max(0)]
            entry["size"] = [round(float(v), 4) for v in (b.max(0) - b.min(0))]
        out[name] = entry
    anims = []
    for a in js.get("animations", []):
        dur = max(acc[s["input"]]["max"][0] for s in a["samplers"])
        anims.append(dict(name=a.get("name"), duration=round(float(dur), 4), channels=len(a["channels"])))
    mats = [dict(name=m["name"], baseColorLinear=[round(v, 4) for v in m["pbrMetallicRoughness"].get("baseColorFactor", [1, 1, 1, 1])],
                 metallic=m["pbrMetallicRoughness"].get("metallicFactor", 1),
                 roughness=m["pbrMetallicRoughness"].get("roughnessFactor", 1)) for m in js.get("materials", [])]
    return dict(nodes=out, animations=anims, materials=mats, textures=len(js.get("textures", [])),
                totalTriangles=sum(v["triangles"] for v in out.values()))


def write_report(name, report, extra=None):
    data = dict(asset=name, file=f"public/xynova/industrial/{name}.glb", **report)
    if extra:
        data.update(extra)
    (TOOLS / f"report_{name}.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


# ---------------------------------------------------------------- preview render (Cycles CPU on a transparent film, then
# composited over the stage gradient #DCDCDA -> #F3F2EF in numpy)
def render_preview(png_path, cam_loc, cam_target, res=(1600, 900), lens=40, samples=40, floor_size=60, sun=(55, 0, 35), floor_z=0.0,
                   sun_energy=1.5, ambient=.6):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("stage") if not scene.world else scene.world
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (.9, .9, .9, 1)
    bg.inputs["Strength"].default_value = ambient
    sunl = bpy.data.lights.new("sun", "SUN")
    sunl.energy = sun_energy
    sunl.angle = math.radians(12)
    so = bpy.data.objects.new("sun", sunl)
    so.rotation_euler = [math.radians(a) for a in sun]
    bpy.context.collection.objects.link(so)
    # shadow catcher floor
    me = bpy.data.meshes.new("catcher")
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=floor_size)
    bm.to_mesh(me)
    bm.free()
    fl = bpy.data.objects.new("catcher", me)
    bpy.context.collection.objects.link(fl)
    fl.is_shadow_catcher = True
    fl.location.z = floor_z
    cam_data = bpy.data.cameras.new("cam")
    cam_data.lens = lens
    cam = bpy.data.objects.new("cam", cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = cam_loc
    direction = Vector(cam_target) - Vector(cam_loc)
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    tmp = str(Path(png_path).with_suffix(".tmp.png"))
    scene.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(tmp)
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)  # bottom-up rows
    top, bot = np.array(srgb_to_linear("DCDCDA")), np.array(srgb_to_linear("F3F2EF"))
    # picture top = #DCDCDA, bottom = #F3F2EF; row index 0 = bottom
    tt = np.linspace(0, 1, h)[:, None]  # 0 bottom -> 1 top
    bgc = bot[None, :] * (1 - tt) + top[None, :] * tt
    bgc = np.repeat(bgc[:, None, :], w, axis=1)
    a = px[..., 3:4]
    out = np.empty_like(px)
    out[..., :3] = px[..., :3] * a + bgc * (1 - a)
    out[..., 3] = 1
    img.pixels.foreach_set(out.reshape(-1))
    img.filepath_raw = str(png_path)
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    try:
        Path(tmp).unlink()
    except OSError:
        pass


# ---------------------------------------------------------------- generic human (factory scale figure + visitors)
HUMAN_SPECS = {
    # H height, sw shoulder half width, hw hip half width, td torso half depth, bd limb thickness factor
    "a": dict(H=1.75, sw=.185, hw=.10, td=.105, bd=1.0),
    "b": dict(H=1.62, sw=.155, hw=.108, td=.092, bd=.86),
    "c": dict(H=1.84, sw=.225, hw=.118, td=.135, bd=1.3),
}
BONES = ["hips", "spine", "head", "upperarm.L", "forearm.L", "upperarm.R", "forearm.R",
         "thigh.L", "shin.L", "foot.L", "thigh.R", "shin.R", "foot.R"]


def human_joints(spec):
    H, sw, hw = spec["H"], spec["sw"], spec["hw"]
    J = {"hip_c": Vector((0, 0, .53 * H)), "waist": Vector((0, 0, .60 * H)), "neck": Vector((0, 0, .835 * H)),
         "top": Vector((0, 0, H))}
    for side, sx in (("L", 1), ("R", -1)):
        J[f"hip.{side}"] = Vector((sx * hw, 0, .515 * H))
        J[f"knee.{side}"] = Vector((sx * hw * .95, .005, .285 * H))
        J[f"ankle.{side}"] = Vector((sx * hw * .9, .0, .047 * H))
        J[f"toe.{side}"] = Vector((sx * hw * .9, -.098 * H, .035 * H))
        sh = Vector((sx * sw, 0, .815 * H))
        J[f"shoulder.{side}"] = sh
        J[f"elbow.{side}"] = sh + Vector((sx * .17, 0, -.985)).normalized() * .185 * H
        J[f"wrist.{side}"] = J[f"elbow.{side}"] + Vector((sx * .12, -.02, -.99)).normalized() * .15 * H
    return J


def build_human(mb, spec, key="white", grouped=None):
    """Add a faceless low-poly human (rest pose, A-stance) to mb. grouped(bone) is called before each bone's parts so the
    caller can note vertex ranges. Returns the joint dict."""
    H, bd = spec["H"], spec["bd"]
    J = human_joints(spec)
    g = grouped or (lambda b: None)
    # pelvis
    g("hips")
    mb.cyl((0, 0, .545 * H), 1, .095 * H, key, seg=12, r2=1, aspect=(spec["hw"] + .055, spec["td"] * 1.0))
    # chest
    g("spine")
    mb.cyl((0, 0, .70 * H), 1, .20 * H, key, seg=12, r2=1, aspect=(spec["sw"] + .015, spec["td"] * 1.05))
    mb.cyl((0, 0, .835 * H + .0), 1, .035 * H, key, seg=12, aspect=(spec["sw"] * .62, spec["td"] * .72))  # shoulder yoke
    # neck + head
    g("head")
    mb.cyl((0, 0, .865 * H), .028 * H * bd ** .5, .06 * H, key, seg=8)
    mb.sphere((0, .004 * H, .935 * H), .5, key, seg=10, rings=6, scale=(.085 * H * .95, .105 * H, .13 * H))
    for side in "LR":
        s, e, w = J[f"shoulder.{side}"], J[f"elbow.{side}"], J[f"wrist.{side}"]
        g(f"upperarm.{side}")
        mb.sphere(s, .042 * H * bd ** .6, key, seg=8, rings=5)
        mb.frustum_between(s, e, .038 * H * bd ** .6, .029 * H * bd ** .6, key, seg=8)
        g(f"forearm.{side}")
        mb.sphere(e, .029 * H * bd ** .6, key, seg=8, rings=4)
        mb.frustum_between(e, w, .029 * H * bd ** .6, .021 * H * bd ** .6, key, seg=8)
        mb.sphere(w + (w - e).normalized() * .035 * H, .027 * H * bd ** .5, key, seg=8, rings=4, scale=(.8, 1, 1.15))
        hp, k, a, t = J[f"hip.{side}"], J[f"knee.{side}"], J[f"ankle.{side}"], J[f"toe.{side}"]
        g(f"thigh.{side}")
        mb.sphere(hp, .05 * H * bd ** .6, key, seg=8, rings=5)
        mb.frustum_between(hp, k, .048 * H * bd ** .6, .036 * H * bd ** .6, key, seg=8)
        g(f"shin.{side}")
        mb.sphere(k, .04 * H * bd ** .6, key, seg=8, rings=4)
        mb.frustum_between(k, a, .04 * H * bd ** .6, .027 * H * bd ** .6, key, seg=8)
        g(f"foot.{side}")
        mb.box(((a.x + t.x) / 2, (a.y + t.y) / 2 - .01 * H, .025 * H), (.052 * H * bd ** .4, .15 * H, .05 * H), key)
    return J
