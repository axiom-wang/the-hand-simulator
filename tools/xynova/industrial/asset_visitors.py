"""visitors.glb: three faceless low-poly white human silhouettes (visitor_a / _b / _c), skinned to a 13-bone armature, each
with an in-place 1 s walk loop (glTF animations walk_a / walk_b / walk_c). The file's rest pose is a standing A-stance, so
they also work standing still. Run:

    blender -b --factory-startup --python-exit-code 1 -P tools/xynova/industrial/asset_visitors.py -- [norender]

Frame (glTF, Y up): origin at the feet, facing +Z. Rigid skinning: every body part follows exactly one bone.
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import asset_common as C  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
FPS, FRAMES = 24, 24                       # 25 keys, frame 24 == frame 0, duration 1.0 s
PARENT = {"hips": None, "spine": "hips", "head": "spine", "thigh.L": "hips", "shin.L": "thigh.L", "foot.L": "shin.L",
          "thigh.R": "hips", "shin.R": "thigh.R", "foot.R": "shin.R", "upperarm.L": "spine", "forearm.L": "upperarm.L",
          "upperarm.R": "spine", "forearm.R": "upperarm.R"}
STRIDE = {"a": 28, "b": 31, "c": 26}       # thigh swing amplitude in degrees


def bone_ends(J, spec):
    H = spec["H"]
    e = {"hips": (J["hip_c"], J["waist"]), "spine": (J["waist"], J["neck"]), "head": (J["neck"], J["top"])}
    for s in "LR":
        e[f"upperarm.{s}"] = (J[f"shoulder.{s}"], J[f"elbow.{s}"])
        e[f"forearm.{s}"] = (J[f"elbow.{s}"], J[f"wrist.{s}"])
        e[f"thigh.{s}"] = (J[f"hip.{s}"], J[f"knee.{s}"])
        e[f"shin.{s}"] = (J[f"knee.{s}"], J[f"ankle.{s}"])
        e[f"foot.{s}"] = (J[f"ankle.{s}"], J[f"toe.{s}"])
    return e


def make_visitor(key, mats):
    spec = C.HUMAN_SPECS[key]
    mb = C.MB(mats)
    dl = mb.bm.verts.layers.deform.verify()
    cur = [0]

    def paint(verts):                      # rigid weights: every primitive follows exactly one bone
        for v in verts:
            v[dl][cur[0]] = 1.0

    mb.vert_hook = paint
    J = C.build_human(mb, spec, "white", grouped=lambda b: cur.__setitem__(0, C.BONES.index(b)))
    body = mb.to_object(f"visitor_{key}")        # skinned mesh = root node visitor_x (glTF: skinned meshes must be roots)
    for b in C.BONES:
        body.vertex_groups.new(name=b)
    # armature
    arm_data = bpy.data.armatures.new(f"visitor_{key}_rig")
    arm = bpy.data.objects.new(f"visitor_{key}_rig", arm_data)       # sibling root node holding the bones
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    ends = bone_ends(J, spec)
    for name in C.BONES:
        eb = arm_data.edit_bones.new(name)
        eb.head, eb.tail = ends[name]
    for name in C.BONES:
        if PARENT[name]:
            arm_data.edit_bones[name].parent = arm_data.edit_bones[PARENT[name]]
    bpy.ops.object.mode_set(mode="OBJECT")
    mod = body.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    return arm, body, J, spec


def rx(a):
    return Matrix.Rotation(a, 3, "X")


def rz(a):
    return Matrix.Rotation(a, 3, "Z")


def animate_walk(arm, J, spec, key):
    pose = arm.pose
    rb = {b.name: b.matrix_local.to_3x3() for b in arm.data.bones}
    for pb in pose.bones:
        pb.rotation_mode = "QUATERNION"
    L1 = J["hip.L"].z - J["knee.L"].z
    L2 = J["knee.L"].z - J["ankle.L"].z
    ank_rest = J["ankle.L"].z
    A = math.radians(STRIDE[key])
    ARM = math.radians(23)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.frame_start, scene.frame_end = 0, FRAMES
    min_ankle = 9.0
    for fr in range(FRAMES + 1):
        phi = 2 * math.pi * fr / FRAMES
        D = {b: Matrix.Identity(3) for b in C.BONES}
        ext = []
        for s, ph in (("L", phi), ("R", phi + math.pi)):
            f = A * math.sin(ph)
            k = math.radians(6) + math.radians(40) * max(0.0, math.cos(ph)) ** 1.5
            D[f"thigh.{s}"] = rx(-f)
            D[f"shin.{s}"] = rx(k)
            D[f"foot.{s}"] = rx(f - k)
            ext.append(L1 * math.cos(f) + L2 * math.cos(k - f))
            sa = -ARM * math.sin(ph)                       # arm swings against the same-side leg
            e = math.radians(14) + math.radians(10) * (1 + sa / ARM)
            D[f"upperarm.{s}"] = rx(-sa)
            D[f"forearm.{s}"] = rx(-e)
        D["spine"] = rz(math.radians(5) * math.sin(phi))
        D["head"] = rz(-math.radians(3) * math.sin(phi))
        dz = max(ext) - (L1 + L2)                         # keep the lower foot on the floor
        min_ankle = min(min_ankle, ank_rest + dz + (L1 + L2) - max(ext) - 0)  # == ank_rest by construction
        for name in C.BONES:
            pb = pose.bones[name]
            R = rb[name]
            pb.rotation_quaternion = (R.inverted() @ D[name] @ R).to_quaternion()
            pb.keyframe_insert("rotation_quaternion", frame=fr)
        hl = rb["hips"].inverted() @ Vector((0, 0, dz))
        pose.bones["hips"].location = hl
        pose.bones["hips"].keyframe_insert("location", frame=fr)
    act = arm.animation_data.action
    act.name = f"walk_{key}"
    for pb in pose.bones:            # leave the pose at rest after keying
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
    return act


def main():
    C.reset_scene()
    mats = C.make_materials()
    arms = {}
    for key in "abc":
        arm, body, J, spec = make_visitor(key, mats)
        animate_walk(arm, J, spec, key)
        arms[key] = (arm, body, spec)
    for k, (arm, body, spec) in arms.items():
        print("[visitors]", arm.name, "tris", C.tri_count(body), "H", spec["H"])
    C.OUT.mkdir(parents=True, exist_ok=True)
    path = C.OUT / "visitors.glb"
    C.export_glb(path, animations=True, apply_mods=False)
    rep = C.glb_report(path)
    rep["triBudgetPerVisitor"] = 3000
    rep["notes"] = ("per visitor two root nodes: visitor_x = skinned mesh (root, as glTF requires), visitor_x_rig = armature with "
                    "13 bones (rigid weights); animations walk_x target the rig bones; rest pose = standing A-stance; "
                    "walk loops 1.0 s, in place")
    C.write_report("visitors", rep)
    print("[visitors]", {k: v["triangles"] for k, v in rep["nodes"].items()}, rep["animations"])
    for k, v in rep["nodes"].items():
        print("[visitors]", k, v.get("boundsMin"), v.get("boundsMax"), [t["name"] for t in v["tree"]][:20])
    if "norender" not in ARGS:
        bpy.context.scene.frame_set(5)
        for i, k in enumerate("abc"):
            arms[k][0].location.x = arms[k][1].location.x = (i - 1) * 1.0
        bpy.context.view_layer.update()
        C.DOCS.mkdir(parents=True, exist_ok=True)
        C.render_preview(C.DOCS / "industrial-visitors.png", (2.2, -5.2, 1.45), (0, 0, .9), res=(1600, 900), lens=45,
                         floor_size=12, sun_energy=2.0)


if __name__ == "__main__":
    main()
