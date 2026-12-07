"""Blender Cycles: delivered appearance on the PPT stage lighting (transparent film).

Usage: blender -b --factory-startup -P stage_render.py -- SHOT STILL.glb OUT.png
SHOT is a key of stage_shots.json. For Synca the arm comes from the delivered
.blend (posed through its joint drivers) and the official hand meshes are hidden,
as on the live stage, so only the knit garment from STILL.glb is visible.
Camera, lights and framing are artwork, not product data.
"""
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

here = Path(__file__).resolve().parent
project = here.parents[2]
assets = project / 'public/xynova'
args = sys.argv[sys.argv.index('--') + 1:]
shot_name, still, out = args[:3]
shots_file = Path(args[3]) if len(args) > 3 else here / 'stage_shots.json'
shot = json.loads(shots_file.read_text())[shot_name]
model = shot['model']

if model == 'synca':
    config = json.loads((assets / 'synca/synca-right.json').read_text())
    bpy.ops.wm.open_mainfile(filepath=str(assets / 'synca/synca-right.blend'))
    scene = bpy.context.scene
    root = bpy.data.objects[config['root']]
    root.animation_data_clear()
    for name, q in shot['pose'].items():
        root[name] = q
    root.update_tag()
    for obj in list(scene.objects):
        if obj.type == 'LIGHT':
            bpy.data.objects.remove(obj, do_unlink=True)
        elif obj.type == 'MESH':
            arm = '__R_joint' in obj.name or '__R_base_Link' in obj.name
            if not arm:
                obj.hide_render = True
                continue
            mat = obj.active_material.copy()
            obj.active_material = mat
            bsdf = mat.node_tree.nodes.get('Principled BSDF')
            bsdf.inputs['Base Color'].default_value = (.80, .80, .79, 1)   # white lacquer
            bsdf.inputs['Metallic'].default_value = .0
            bsdf.inputs['Roughness'].default_value = .32
            bsdf.inputs['Coat Weight'].default_value = .35
    if shot.get('prop'):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(assets / 'studio' / (shot['prop']['file'])))
        x, y, z = shot['prop']['translation']
        for obj in set(bpy.data.objects) - before:
            if obj.type == 'MESH':
                obj.parent = bpy.data.objects[shot['prop']['parent']]
                obj.location = (x, -z, y)
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

bpy.ops.import_scene.gltf(filepath=still)
bpy.context.view_layer.update()
scene.world = bpy.data.worlds.new('Neutral bounce')
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes.get('Background')
bg.inputs[0].default_value = (.62, .62, .61, 1)
bg.inputs[1].default_value = .12

visible = [o for o in scene.objects if o.type == 'MESH' and not o.hide_render]
pts = [o.matrix_world @ Vector(c) for o in visible for c in o.bound_box]
low = Vector([min(p[k] for p in pts) for k in range(3)])
high = Vector([max(p[k] for p in pts) for k in range(3)])
center = Vector(shot['target']) if 'target' in shot else (low + high) * .5
direction = Vector(shot['eye']).normalized()
cam_data = bpy.data.cameras.new('Stage camera')
cam = bpy.data.objects.new('Stage camera', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.lens = shot.get('lens', 85)
cam.location = center + direction * shot['distance']
cam.rotation_euler = (-direction).to_track_quat('-Z', 'Y').to_euler()
span = shot['distance'] * .5


def light(name, offset, power, size):
    lamp = bpy.data.lights.new(name, 'AREA')
    lamp.shape = 'DISK'
    lamp.size = size * span
    lamp.energy = power * span ** 2
    obj = bpy.data.objects.new(name, lamp)
    scene.collection.objects.link(obj)
    # Offsets are in camera space: x right, y up, z towards the camera.
    obj.location = center + cam.rotation_euler.to_matrix() @ (Vector(offset) * span)
    obj.rotation_euler = (center - obj.location).to_track_quat('-Z', 'Y').to_euler()


k = shot.get('exposure', 1.0)
light('Large soft key', (-1.1, 1.3, 1.2), 70 * k, 1.9)
light('Fill', (1.4, .2, 1.0), 7 * k, 1.6)
light('Rim', (.9, .8, -1.5), 160 * k, .9)        # edge light that separates white knit from the grey floor
light('Rim left', (-1.2, .3, -1.3), 100 * k, .8)
bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, low.z if shot.get('floor', True) else low.z - 5))
bpy.context.object.is_shadow_catcher = True
scene.render.engine = 'CYCLES'
scene.cycles.samples = shot.get('samples', 96)
scene.cycles.use_denoising = True
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = shot['size']
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
