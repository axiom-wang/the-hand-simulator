"""Neutral workpieces for the industrial deck, built with bmesh (Blender Z up, origin at the bottom centre).

Each workpiece also gets a collision proxy made of convex parts (one loose island per part).
Sizes are millimetres, w x h x d in the exported glTF frame (x, Y up, z).
"""
import math

import bmesh
import bpy
import numpy as np

MM = .001
COLORS = {"grey": "D9D7D2", "wood": "CDB89A", "white": "EEEDEA"}

# name: (colour, description, (w, h, d) mm)
SPECS = {
    "wp_block": ("grey", "倒角方块", (32, 40, 30)),
    "wp_cylinder": ("wood", "短圆柱，两端倒角", (30, 40, 30)),
    "wp_lbracket": ("white", "L 形折弯件，板厚 4", (34, 36, 26)),
    "wp_rod": ("grey", "细长杆，两端倒角，平放", (70, 10, 10)),
    "wp_plate": ("wood", "带两个通孔的板", (40, 6, 30)),
    "wp_pouch": ("white", "软袋，枕形略鼓", (40, 14, 32)),
    "wp_box": ("grey", "带盖小盒", (30, 24, 30)),
    "wp_ring": ("wood", "环形件，内孔 φ16", (34, 10, 34)),
}


def srgb_to_linear(hexcode):
    c = [int(hexcode[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c]


def materials():
    out = {}
    for key, hexcode in COLORS.items():
        mat = bpy.data.materials.new(f"workpiece_{key}")
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        rgb = srgb_to_linear(hexcode)
        bsdf.inputs["Base Color"].default_value = (*rgb, 1)
        bsdf.inputs["Metallic"].default_value = 0
        bsdf.inputs["Roughness"].default_value = .78
        mat.diffuse_color = (*rgb, 1)
        out[key] = mat
    return out


def bevel(bm, offset, segments=2, edges=None):
    edges = edges if edges is not None else list(bm.edges)
    bmesh.ops.bevel(bm, geom=edges, offset=offset, offset_type="OFFSET", segments=segments,
                    profile=.5, affect="EDGES", clamp_overlap=True)


def box(bm, sx, sy, sz, cz):
    res = bmesh.ops.create_cube(bm, size=1)
    for v in res["verts"]:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z = v.co.z * sz + cz
    return res["verts"]


def revolve(bm, profile, segments):
    """profile: [(r, z)] closed loop in metres; spun around Z."""
    verts = [bm.verts.new((r, 0, z)) for r, z in profile]
    edges = [bm.edges.new((verts[i], verts[(i + 1) % len(verts)])) for i in range(len(verts))]
    bmesh.ops.spin(bm, geom=verts + edges, cent=(0, 0, 0), axis=(0, 0, 1), angle=2 * math.pi,
                   steps=segments, use_merge=True)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-7)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))


def chamfered_cylinder(r, h, c, segments=32):
    return [(0, 0), (r - c, 0), (r, c), (r, h - c), (r - c, h), (0, h)]


def build_mesh(name):
    bm = bmesh.new()
    parts = []  # convex collision parts, each a list of points (Blender frame)
    if name == "wp_block":
        box(bm, 32 * MM, 30 * MM, 40 * MM, 20 * MM)
        bevel(bm, 2 * MM)
    elif name == "wp_cylinder":
        revolve(bm, [(r * MM, z * MM) for r, z in chamfered_cylinder(15, 40, 1.6)], 40)
    elif name == "wp_lbracket":
        # Base plate along x, upright plate at -x; the outer corner of the bend is rounded (radius = thickness).
        t = 4
        bend = [(-17 + t - t * math.cos(a), t - t * math.sin(a)) for a in np.linspace(0, math.pi / 2, 5)[1:-1]]
        prof = [(-17 + t, 0), (17, 0), (17, t), (-17 + t, t), (-17 + t, 36), (-17, 36), (-17, t)] + bend
        verts = [bm.verts.new((x * MM, -13 * MM, z * MM)) for x, z in prof]
        face = bm.faces.new(verts)
        ext = bmesh.ops.extrude_face_region(bm, geom=[face])
        moved = [g for g in ext["geom"] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.translate(bm, vec=(0, 26 * MM, 0), verts=moved)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        sharp = [e for e in bm.edges if e.calc_face_angle(0) > math.radians(60)]
        bevel(bm, .5 * MM, 1, sharp)
        parts = [[(x * MM, y * MM, z * MM) for x in (-17 + t, 17) for y in (-13, 13) for z in (0, t)],
                 [(x * MM, y * MM, z * MM) for x in (-17, -17 + t) for y in (-13, 13) for z in (0, 36)]]
    elif name == "wp_rod":
        revolve(bm, [(r * MM, z * MM) for r, z in chamfered_cylinder(5, 70, 1)], 24)
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=__import__("mathutils").Matrix.Rotation(math.pi / 2, 3, "Y"), verts=list(bm.verts))
        bmesh.ops.translate(bm, vec=(-35 * MM, 0, 5 * MM), verts=list(bm.verts))
    elif name == "wp_plate":
        # Plate with two through holes, built as an outer outline bridged to two hole loops.
        outer, holes = 40, [(-11, 0), (11, 0)]
        bm_plate(bm, outer, 30, 6, holes, 3.5)
    elif name == "wp_pouch":
        nu, nv = 18, 14
        us, vs = np.linspace(-1, 1, nu), np.linspace(-1, 1, nv)

        def half(u, v):
            return 7 * max(0., (1 - abs(u) ** 6)) ** .5 * max(0., (1 - abs(v) ** 6)) ** .5
        top = [[bm.verts.new((20 * u * MM, 16 * v * MM, (7 + half(u, v)) * MM)) for v in vs] for u in us]
        bot = [[top[i][j] if i in (0, nu - 1) or j in (0, nv - 1) else bm.verts.new((20 * u * MM, 16 * v * MM, (7 - half(u, v)) * MM))
                for j, v in enumerate(vs)] for i, u in enumerate(us)]
        for i in range(nu - 1):
            for j in range(nv - 1):
                bm.faces.new((top[i][j], top[i + 1][j], top[i + 1][j + 1], top[i][j + 1]))
                bm.faces.new((bot[i][j], bot[i][j + 1], bot[i + 1][j + 1], bot[i + 1][j]))
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        # Shift so the lowest point sits on the ground.
        zmin = min(v.co.z for v in bm.verts)
        bmesh.ops.translate(bm, vec=(0, 0, -zmin), verts=list(bm.verts))
    elif name == "wp_box":
        box(bm, 29 * MM, 29 * MM, 20 * MM, 10 * MM)
        lid = bmesh.new()
        box(lid, 30 * MM, 30 * MM, 5 * MM, 21.5 * MM)
        bevel(bm, 1.2 * MM)
        bevel(lid, .8 * MM)
        tmp = bpy.data.meshes.new("tmp")
        lid.to_mesh(tmp)
        lid.free()
        bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
    elif name == "wp_ring":
        revolve(bm, [(r * MM, z * MM) for r, z in [(8, 1), (9, 0), (16, 0), (17, 1), (17, 9), (16, 10), (9, 10), (8, 9)]], 40)
    else:
        raise KeyError(name)
    if not parts:
        parts = [[v.co[:] for v in bm.verts]]
    return bm, parts


def bm_plate(bm, w, d, h, holes, r, seg=20):
    """Plate w x d (x, y), thickness h (z), with round through holes of radius r at (x, y) mm. All in mm."""
    import mathutils
    m = bmesh.new()
    box(m, w * MM, d * MM, h * MM, h / 2 * MM)
    bevel(m, .8 * MM, 1, [e for e in m.edges])
    tmp = bpy.data.meshes.new("plate")
    m.to_mesh(tmp)
    m.free()
    plate = bpy.data.objects.new("plate_tmp", tmp)
    bpy.context.collection.objects.link(plate)
    for i, (x, y) in enumerate(holes):
        c = bmesh.new()
        bmesh.ops.create_cone(c, cap_ends=True, segments=seg, radius1=r * MM, radius2=r * MM, depth=h * 3 * MM)
        bmesh.ops.translate(c, vec=(x * MM, y * MM, h / 2 * MM), verts=list(c.verts))
        cm = bpy.data.meshes.new(f"cut{i}")
        c.to_mesh(cm)
        c.free()
        cut = bpy.data.objects.new(f"cut{i}", cm)
        bpy.context.collection.objects.link(cut)
        mod = plate.modifiers.new(f"hole{i}", "BOOLEAN")
        mod.operation = "DIFFERENCE"
        mod.solver = "EXACT"
        mod.object = cut
        cut.hide_render = True
    dg = bpy.context.evaluated_depsgraph_get()
    ev = plate.evaluated_get(dg)
    bm.from_mesh(ev.to_mesh())
    ev.to_mesh_clear()
    for o in [o for o in bpy.context.collection.objects if o.name.startswith(("cut", "plate_tmp"))]:
        bpy.data.objects.remove(o)


def finish(bm, sharp_angle=35):
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-7)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if not e.is_manifold or e.calc_face_angle(math.pi) > math.radians(sharp_angle):
            e.smooth = False


def hull_mesh(points, name):
    bm = bmesh.new()
    for p in points:
        bm.verts.new(p)
    res = bmesh.ops.convex_hull(bm, input=list(bm.verts), use_existing_faces=False)
    junk = list({g for g in res["geom_interior"] + res["geom_unused"] if isinstance(g, bmesh.types.BMVert)})
    bmesh.ops.delete(bm, geom=junk, context="VERTS")
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(.5), verts=list(bm.verts), edges=list(bm.edges))
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm


def to_gltf(points):
    """Blender (x, y, z) Z-up -> glTF (x, z, -y) Y-up."""
    p = np.asarray(points, float)
    return np.column_stack([p[:, 0], p[:, 2], -p[:, 1]])


def build():
    """Create wp_* objects and a 'collision' empty with wp_*_col children. Returns analysis data in glTF frames."""
    mats = materials()
    collision = bpy.data.objects.new("collision", None)
    bpy.context.collection.objects.link(collision)
    info = {}
    for name, (colour, desc, size) in SPECS.items():
        bm, parts = build_mesh(name)
        finish(bm)
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(mats[colour])
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        mesh.calc_loop_triangles()
        tris = len(mesh.loop_triangles)
        verts = np.array([v.co[:] for v in mesh.vertices])
        col = bmesh.new()
        for i, part in enumerate(parts):
            h = hull_mesh(part, name)
            tmp = bpy.data.meshes.new("tmp")
            h.to_mesh(tmp)
            h.free()
            col.from_mesh(tmp)
            bpy.data.meshes.remove(tmp)
        cmesh = bpy.data.meshes.new(name + "_col")
        col.to_mesh(cmesh)
        col.free()
        cobj = bpy.data.objects.new(name + "_col", cmesh)
        bpy.context.collection.objects.link(cobj)
        cobj.parent = collision
        g = to_gltf(verts)
        info[name] = dict(
            colour=colour, description=desc, sizeMm=size, triangles=tris,
            boundsMm=[[round(float(v) * 1000, 2) for v in g.min(0)], [round(float(v) * 1000, 2) for v in g.max(0)]],
            parts=[to_gltf(p) for p in parts],
            colour_hex="#" + COLORS[colour])
    return info
