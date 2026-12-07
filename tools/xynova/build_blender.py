"""Blender 5.2 background build. All kinematic transforms are local URDF data."""
import json
import math
import sys
from pathlib import Path
import xml.etree.ElementTree as ET

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

package, out = map(Path, sys.argv[sys.argv.index("--") + 1:])
model = out.name


def vector(element, attribute, default="0 0 0"):
    return [float(v) for v in (element.get(attribute, default) if element is not None else default).split()]


def empty(name):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.empty_display_size = 0.002
    return obj


def material(name, color, metallic, roughness):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    return mat


def mesh_surface(mesh):
    mesh.calc_loop_triangles()
    points = [v.co.copy() for v in mesh.vertices]
    surface = BVHTree.FromPolygons(points, [t.vertices[:] for t in mesh.loop_triangles], all_triangles=True)
    return points, surface


def tune_mesh(obj, modifier):
    # Preserve small mechanical details that a single global collapse ratio may erase.
    source_points, source = mesh_surface(obj.data)
    for ratio in (modifier.ratio, 0.72, 0.90, 1.0):
        modifier.ratio = ratio
        if ratio == 1.0:
            return
        evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
        points, surface = mesh_surface(evaluated.data)
        if all(tree.find_nearest(p)[3] * max(obj.scale) <= 0.0001 for samples, tree in
               [(source_points, surface), (points, source)] for p in samples):
            return


def build(urdf):
    side = "right" if model == "synca" else urdf.stem.split("_")[-1]
    prefix = "R_" if model == "synca" else ""
    stem = out / (model + "-" + side)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    tree = ET.parse(urdf)
    links = {e.get("name"): empty(e.get("name")) for e in tree.findall("link")}
    root = links["world" if model == "synca" else "base_link"]
    info = json.loads((out / "PROVENANCE.json").read_text())
    root["source"] = info["release"]
    root["attribution"] = (out / "NOTICE").read_text()
    root["finish"] = "Authored studio PBR; original material colors in control JSON"
    joints = []
    for e in tree.findall("joint"):
        name, kind = e.get("name"), e.get("type")
        parent, child = [e.find(k).get("link") for k in ("parent", "child")]
        frame = empty("origin__" + name)
        frame.parent = links[parent]
        frame.location = xyz = vector(e.find("origin"), "xyz")
        frame.rotation_euler = rpy = vector(e.find("origin"), "rpy")
        link = links[child]
        link.parent = frame
        j = dict(name=name, type=kind, parent=parent, child=child, origin=dict(xyz=xyz, rpy=rpy))
        joints.append(j)
        if kind == "fixed":
            continue
        assert kind == "revolute"
        j["axis"] = vector(e.find("axis"), "xyz")
        # This build targets the four pinned descriptions, each with local +Z hinges.
        assert j["axis"] == [0, 0, 1]
        j["gltfAxis"] = [0, 1, 0]
        limits = j["limit"] = {k: float(v) for k, v in e.find("limit").attrib.items()}
        key, multiplier, offset = name, 1, 0
        if e.find("mimic") is not None:
            m = e.find("mimic")
            key, multiplier, offset = m.get("joint"), float(m.get("multiplier", 1)), float(m.get("offset", 0))
            j["mimic"] = dict(joint=key, multiplier=multiplier, offset=offset)
        else:
            root[name] = 0.0
            root.id_properties_ui(name).update(min=limits["lower"], max=limits["upper"], description=name + " (rad)")
        driver = link.driver_add("rotation_euler", 2).driver
        variable = driver.variables.new()
        variable.name = "q"
        variable.targets[0].id = root
        variable.targets[0].data_path = f'["{key}"]'
        driver.expression = f'min(max(q*{multiplier}+{offset},{limits["lower"]}),{limits["upper"]})'

    dark = (model == "flex2" and side == "right") or (model == "prima1" and side == "left")
    shell = material("Studio | Graphite" if dark else "Studio | Satin silver",
                     (0.075, 0.081, 0.088) if dark else (0.47, 0.50, 0.53), 0.60, 0.34)
    graphite = material("Studio | Graphite inserts", (0.035, 0.044, 0.05), 0.44, 0.38)
    skin = material("Studio | Satin polymer", (0.032, 0.035, 0.039) if dark else (0.51, 0.53, 0.54), 0.06, 0.47)
    sensor = material("Studio | Sensor marker", (0.033, 0.033, 0.033), 0.12, 0.42)
    source_faces = 0
    full_bounds = []
    for e in tree.findall("link"):
        parent = links[e.get("name")]
        for index, visual in enumerate(e.findall("visual")):
            geom = visual.find("geometry")[0]
            if geom.tag == "mesh":
                path = package / geom.get("filename").split("/", 3)[-1]
                bpy.ops.wm.stl_import(filepath=str(path), forward_axis="Y", up_axis="Z")
                obj = bpy.context.object
                obj.scale = vector(geom, "scale", "1 1 1")
                obj.data.set_sharp_from_angle(angle=math.radians(38))
                obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
                mod = obj.modifiers.new("Realtime mesh", "DECIMATE")
                mod.ratio = 0.38 if model == "flex2" else 0.70
                mod.use_collapse_triangulate = True
                tune_mesh(obj, mod)
                joint_code = parent.name.split("_")[0]
                insert = (model == "prima1" and joint_code in {"TH5", "TH3", "FF4", "MF4", "RF4", "LF4"}) or (model == "flex2" and joint_code in {"WR1","FF4","MF4","RF4","LF4"})
                mat = graphite if insert else shell
                if model == "flex2" and joint_code[:2] in ("TH", "FF", "MF", "RF", "LF") and not insert:
                    mat = skin
            elif geom.tag == "box":
                bpy.ops.mesh.primitive_cube_add(size=1)
                obj = bpy.context.object
                obj.scale = vector(geom, "size")
                mat = sensor
            else:
                raise ValueError(geom.tag)
            obj.parent = parent
            obj.name = f"visual__{parent.name}__{index}"
            obj.location = vector(visual.find("origin"), "xyz")
            obj.rotation_euler = vector(visual.find("origin"), "rpy")
            obj.data.materials.clear()
            obj.data.materials.append(mat)
            obj["urdfRGBA"] = vector(visual.find("material/color"), "rgba", "1 1 1 1")
            obj.data.calc_loop_triangles()
            source_faces += len(obj.data.loop_triangles)
    bpy.context.view_layer.update()
    for obj in scene.objects:
        if obj.type == "MESH":
            full_bounds.extend(obj.matrix_world @ Vector(corner) for corner in obj.bound_box)
    center = Vector([(max(p[k] for p in full_bounds) + min(p[k] for p in full_bounds)) / 2 for k in range(3)])
    height = max(p.z for p in full_bounds) - min(p.z for p in full_bounds)
    span = links[prefix + "FF1_tip"].matrix_world.translation - links[prefix + "LF1_tip"].matrix_world.translation
    normal = Vector((0, 0, 1)).cross(span).normalized()
    if side == "left":
        normal.negate()
    direction = (normal + span.normalized() * 0.34 + Vector((0, 0, 0.16))).normalized()
    def y_up(v):
        return [v.x, v.z, -v.y]
    active = [j for j in joints if j["type"] == "revolute" and "mimic" not in j]
    presets = {"neutral": {}, "curl": {}, "point": {}}
    for j in active:
        n = j["name"].removeprefix(prefix)
        fold = (n[:2] not in ("TH", "WR") and n[-1] in ("321" if model in ("flex2", "synca") else "421"))
        thumb = n in (("TH4","TH2","TH1") if model in ("flex2", "synca") else ("TH5","TH3","TH1"))
        q = round(j["limit"]["upper"] * (0.54 if fold else 0.28 if thumb else 0), 6)
        presets["neutral"][prefix + n] = 0
        presets["curl"][prefix + n] = q
        presets["point"][prefix + n] = 0 if n.startswith("FF") else q
    config = dict(schemaVersion=1, model=model, side=side, release=info["release"], urdf=urdf.name,
                  units=dict(length="m", angle="rad"), root=root.name, joints=joints,
                  tips={k:prefix + k + "1_tip" for k in ("TH","FF","MF","RF","LF")}, presets=presets,
                  presetOrigin="authored for visualization", sourceTriangles=source_faces,
                  view=dict(center=y_up(center), direction=y_up(direction), height=height))
    print("VIEW", side, center, direction, height, flush=True)
    stem.with_suffix(".json").write_text(json.dumps(config, indent=2) + "\n")
    bpy.ops.export_scene.gltf(filepath=str(stem.with_suffix(".glb")), export_format="GLB", export_apply=True,
                              export_extras=True, export_animations=False, export_yup=True,
                              export_copyright="Copyright 2026 Hangzhou Xynova Technology Co., Ltd. | Apache-2.0 | Studio derivative")
    # A lossless-in-shape reference lets the inspector switch geometries at the same pose and camera.
    bpy.ops.export_scene.gltf(filepath=str(stem) + ".reference.glb", export_format="GLB",
                              export_apply=False, export_extras=True, export_animations=False, export_yup=True,
                              export_copyright="Copyright 2026 Hangzhou Xynova Technology Co., Ltd. | Apache-2.0")
    # Keyframe the root properties so the same drivers govern both animation and manual edits.
    # The neutral frame is the default. The action can be muted or unlinked for rig editing.
    for frame_number, preset in [(1, "neutral"), (41, "curl"), (81, "point"), (121, "neutral")]:
        scene.timeline_markers.new(preset, frame=frame_number)
        for name, value in presets[preset].items():
            root[name] = float(value)
            root.keyframe_insert(data_path=f'["{name}"]', frame=frame_number, group=name[:2])
    root.animation_data.action.name = "Studio poses"
    scene.frame_end = 121
    scene.frame_set(1)
    # Render setup lives only in the editable project.
    camera_data = bpy.data.cameras.new("Portrait")
    camera = bpy.data.objects.new("Portrait", camera_data)
    scene.collection.objects.link(camera)
    camera.location = center + direction * height * 2.3
    camera.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = height * 1.27
    camera_data.clip_start = 0.001
    scene.camera = camera
    lateral = span.normalized()
    for name, position, energy, size in [
        ("Key softbox", direction + lateral + Vector((0, 0, 1)), 40, 0.55),
        ("Fill strip", direction - lateral, 20, 0.32), ("Rim", -direction + Vector((0, 0, 0.7)), 56, 0.4)]:
        light = bpy.data.lights.new(name, "AREA")
        light.energy, light.shape, light.size = energy, "DISK", size
        lamp = bpy.data.objects.new(name, light)
        scene.collection.objects.link(lamp)
        lamp.location = center + position * 0.56
        lamp.rotation_euler = (center-lamp.location).to_track_quat("-Z","Y").to_euler()
    scene.world = bpy.data.worlds.new("Slate studio")
    scene.world.color = (0.15, 0.17, 0.20)
    scene.render.resolution_x, scene.render.resolution_y = 1200, 1440
    scene.render.resolution_percentage = 100
    for name in ("LICENSE", "NOTICE", "PROVENANCE.json"):
        bpy.data.texts.new(name).write((out / name).read_text())
    bpy.data.texts.new("Control.json").write(stem.with_suffix(".json").read_text())
    bpy.ops.object.select_all(action="DESELECT")
    root.select_set(True)
    bpy.context.view_layer.objects.active = root
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.region_3d.view_perspective = "CAMERA"
                space.clip_start = 0.001
                space.overlay.show_overlays = False
                space.shading.color_type = "MATERIAL"
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(stem.with_suffix(".blend")), compress=True)


for urdf in sorted((package / "urdf").glob("*.urdf")):
    build(urdf)
