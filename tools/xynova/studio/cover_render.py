"""Blender Cycles lighting for the two cover comparisons (input is a posed appearance GLB)."""
import bpy
import sys
import math
import json
from pathlib import Path
from mathutils import Vector,Quaternion
model,source,out=sys.argv[sys.argv.index('--')+1:]
flex=model=='flex2'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.world=bpy.data.worlds.new('Large neutral bounce')
scene.world.use_nodes=True
bg=scene.world.node_tree.nodes.get('Background')
bg.inputs[0].default_value=(.48,.48,.48,1)
bg.inputs[1].default_value=.23
bpy.ops.import_scene.gltf(filepath=source)
mesh=[o for o in scene.objects if o.type=='MESH']
camera=bpy.data.cameras.new('Catalogue camera')
cam=bpy.data.objects.new('Catalogue camera',camera)
scene.collection.objects.link(cam);scene.camera=cam
# Frame the visible hand and a small length of cuff to match the portion of the cover in the left panel.
shot=json.loads(Path(__file__).with_name('cover_shots.json').read_text())[model]
direction=Vector(shot['eye']).normalized()
# Only the finished comparison photograph is reflected, to line up the opposite projections.
rotation=(-direction).to_track_quat('-Z','Y')@Quaternion((0,0,1),-math.radians(shot['roll']))
x0,y0,x1,y1=shot['crop']
width=shot['layoutWidth'];height=width*(y1-y0)/(x1-x0)
ax,ay=shot['rootPx'];scale=shot['pixelsPerMetre']
pivot=Vector((0,0,.1875 if flex else 0))
center=pivot+rotation@Vector(((ax-width/2)/scale,(ay-height/2)/scale,0))
cam.location=center+direction*.9
cam.rotation_euler=rotation.to_euler()
camera.type='ORTHO';camera.ortho_scale=width/scale
def softbox(name,screen,power,w,h):
    l=bpy.data.lights.new(name,'AREA')
    l.shape='RECTANGLE';l.size=w;l.size_y=h;l.energy=power
    o=bpy.data.objects.new(name,l);scene.collection.objects.link(o)
    o.location=center+rotation@Vector(screen)
    o.rotation_euler=(center-o.location).to_track_quat('-Z','Y').to_euler()
softbox('Long key',(.23,.24,.05) if flex else (-.19,.27,.27),3.0,.14,.36)
softbox('Edge ribbon',(.18,.17,-.10),3.2,.045,.36)
softbox('Front fill',(.28,-.10,.24),.19 if flex else .40,.24,.34)
softbox('Low reflection',(-.13,-.23,.06),.12 if flex else .38,.22,.09)
scene.render.engine='CYCLES';scene.cycles.samples=96;scene.cycles.use_denoising=False
scene.render.film_transparent=True;scene.view_settings.view_transform='AgX'
scene.render.resolution_x=1300;scene.render.resolution_y=round(1300*height/width);scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG';scene.render.image_settings.color_mode='RGBA'
scene.render.filepath=out
bpy.ops.render.render(write_still=True)
