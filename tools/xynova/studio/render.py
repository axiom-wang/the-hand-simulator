"""Render the delivery pose with Cycles onto a transparent shadow catcher."""
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

project = Path(__file__).resolve().parents[3]
assets = project / 'public/xynova'
model, dest = sys.argv[sys.argv.index('--') + 1:]
folder = assets / 'studio'
info = json.loads((folder / (model + '.json')).read_text())
config = json.loads((assets / model / (model + '-right.json')).read_text())
bpy.ops.wm.open_mainfile(filepath=str(assets / model / (model + '-right.blend')))
scene = bpy.context.scene
root = bpy.data.objects[config['root']]
root.animation_data_clear()
clip_name, index = {'flex2': ('grasp_egg', 1), 'prima1': ('lift_heavy', 1), 'synca': ('reach_grasp_place', 3)}[model]
clip = info['clips'][clip_name]
for name, q in clip['keys'][index]['q'].items():
    root[name] = q
root.update_tag()
for obj in list(scene.objects):
    if obj.type == 'LIGHT':
        bpy.data.objects.remove(obj, do_unlink=True)
    elif obj.type == 'MESH':
        mat = obj.active_material.copy()
        obj.active_material = mat
        arm = model == 'synca' and ('__R_joint' in obj.name or '__R_base_Link' in obj.name)
        value = .63 if arm else .076 if model == 'prima1' else .055
        mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (value,value,value,1)
        mat.node_tree.nodes.get('Principled BSDF').inputs['Metallic'].default_value = .49 if model=='prima1' else .31

def load_glb(name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(folder / name))
    return set(bpy.data.objects) - before

if 'layers' in info:
    for obj in load_glb(info['layers']):
        if obj.type != 'MESH':
            continue
        meta = info['nodes'][obj.name]
        obj.parent = bpy.data.objects[meta['parent']]
        obj.hide_render = meta['kind'] == 'internal'
placement = clip['placement']
x,y,z = placement['translation']
for obj in load_glb(clip_name + '.glb'):
    if obj.type == 'MESH':
        obj.parent = bpy.data.objects[placement['parent']]
        obj.location = (x,-z,y)
bpy.context.view_layer.update()
pts = [obj.matrix_world @ Vector(c) for obj in scene.objects if obj.type=='MESH' and not obj.hide_render for c in obj.bound_box]
low = Vector([min(p[k] for p in pts) for k in range(3)])
high = Vector([max(p[k] for p in pts) for k in range(3)])
center=(low+high)*.5
span=max(high-low)
direction=Vector((.96,-.49,.27) if model!='synca' else (.96,-.71,.29)).normalized()
camera=scene.camera
camera.location=center+direction*span*3.5
camera.rotation_euler=(-direction).to_track_quat('-Z','Y').to_euler()
camera.data.type='ORTHO'
rotation=camera.rotation_euler.to_matrix().inverted()
uv=[rotation@(p-center) for p in pts]
camera.data.ortho_scale=1.16*max(max(p[axis] for p in uv)-min(p[axis] for p in uv) for axis in (0,1))
def light(name, offset, power, size):
    lamp=bpy.data.lights.new(name,'AREA')
    lamp.shape='DISK'
    lamp.size=size*span
    lamp.energy=power*span**2
    obj=bpy.data.objects.new(name,lamp)
    scene.collection.objects.link(obj)
    obj.location=center+Vector(offset)*span
    obj.rotation_euler=(center-obj.location).to_track_quat('-Z','Y').to_euler()
light('Key',(1.4,-1.6,1.9),160,1.8)
light('Fill',(.6,1.5,.8),100,1.3)
light('Rim',(-1.3,-.1,1.5),250,1.1)
scene.world.color=(.3,.3,.3)
bpy.ops.mesh.primitive_plane_add(size=30*span,location=(0,0,low.z))
bpy.context.object.is_shadow_catcher=True
scene.render.engine='CYCLES'
scene.cycles.samples=32
scene.cycles.use_denoising=True
scene.render.film_transparent=True
scene.render.resolution_x=scene.render.resolution_y=1100
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGBA'
scene.render.filepath=dest
bpy.ops.render.render(write_still=True)
