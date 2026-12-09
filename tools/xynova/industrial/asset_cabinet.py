"""cabinet.glb: generic white electrical cabinet, 500 x 900 x 350 mm (W x H x D), origin at floor centre, front = +Z.

    blender -b --factory-startup --python-exit-code 1 -P tools/xynova/industrial/asset_cabinet.py

Nodes: cabinet (body, plinth, door, handle, hinges, vents, cable-gland plate), child cabinet_plate (blank nameplate,
frame + face quad with 0..1 UVs, front faces +Z), empties port_ethercat / port_canfd on the +X side (local +X points
out of the cabinet, i.e. the cable leaves along +X). No brand marks, no orange.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bmesh  # noqa: E402
import bpy  # noqa: E402

import asset_lib as L  # noqa: E402

W, H, D = .50, .90, .35
PLINTH = .05
BODY_FRONT = .165          # body front face; door adds 10 mm -> overall depth 350 mm
DOOR_FRONT = .175


def build():
    L.new_scene()
    p = L.Parts()
    # plinth + body
    p.box("graphite", -.23, .23, 0, PLINTH, -.155, .145, bevel=.003)
    p.box("white", -W / 2, W / 2, PLINTH, H, -D / 2, BODY_FRONT, bevel=.005)
    # door panel, hinges on the left, handle on the right, louvres low on the door
    p.box("white", -.238, .238, .07, .88, BODY_FRONT, DOOR_FRONT, bevel=.003)
    for y in (.2, .45, .70):
        p.cyl("steel", (-.243, y, DOOR_FRONT - .004), .007, .05, "y", 16)
    p.box("steel", .175, .195, .36, .52, DOOR_FRONT, DOOR_FRONT + .014, bevel=.003)
    for i in range(5):
        y = .095 + i * .018
        p.box("graphite", -.12, .12, y, y + .006, DOOR_FRONT, DOOR_FRONT + .002)
    # cable-gland plate on the +X side, two glands; the empties sit on the gland tips
    p.box("steel", H * 0 + W / 2, W / 2 + .004, .08, .24, -.07, .07, bevel=.001)
    gland_y = {"port_ethercat": .185, "port_canfd": .125}
    for y in gland_y.values():
        p.cyl("steel", (W / 2 + .0075, y, 0), .021, .007, "x", 20)
        p.cyl("graphite", (W / 2 + .019, y, 0), .015, .030, "x", 20)
    body = p.make("cabinet")

    # nameplate: separate mesh, own origin at its centre on the door front
    pw, ph, py = .22, .06, .74
    fw, fh, ft = .236, .076, .004
    plate = bmesh.new()
    uv = plate.loops.layers.uv.new("UVMap")
    frame = L.Parts()
    frame.box("graphite", -fw / 2, fw / 2, py - fh / 2, py + fh / 2, DOOR_FRONT, DOOR_FRONT + ft, bevel=.001, seg=1)
    # face quad, slightly proud of the frame, counter-clockwise seen from +Z
    zf = DOOR_FRONT + ft + .0005
    vs = [plate.verts.new(L.bco(x, y, zf)) for x, y in ((-pw / 2, py - ph / 2), (pw / 2, py - ph / 2),
                                                        (pw / 2, py + ph / 2), (-pw / 2, py + ph / 2))]
    face = plate.faces.new(vs)
    for loop, st in zip(face.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uv].uv = st
    plate_mesh_bm = plate
    # merge frame (UV 0,0) and face into one mesh with two materials: frame graphite, face = cabinet_plate material
    fb = frame.bm
    uvf = fb.loops.layers.uv.new("UVMap")
    for f in fb.faces:
        f.material_index = 0
        f.smooth = True
        for loop in f.loops:
            loop[uvf].uv = (0, 0)
    for e in fb.edges:
        if not e.is_manifold or e.calc_face_angle(3.14159) > .61:
            e.smooth = False
    fm = {v: fb.verts.new(v.co) for v in plate_mesh_bm.verts}
    nf = fb.faces.new([fm[v] for v in face.verts])
    nf.material_index = 1
    for loop, st in zip(nf.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uvf].uv = st
    origin = L.bco(0, py, DOOR_FRONT)
    for v in fb.verts:
        v.co -= origin
    mesh = bpy.data.meshes.new("cabinet_plate")
    fb.to_mesh(mesh)
    fb.free()
    plate_mesh_bm.free()
    mesh.materials.append(L.material("graphite"))
    mesh.materials.append(L.material("plate", "cabinet_plate"))
    plate_obj = bpy.data.objects.new("cabinet_plate", mesh)
    bpy.context.collection.objects.link(plate_obj)
    plate_obj.parent = body
    plate_obj.location = origin

    for name, y in gland_y.items():
        L.empty(name, (W / 2 + .034, y, 0), parent=body, size=.03)
    return body


def main():
    build()
    L.finish_asset("cabinet", "cabinet.glb", extra=dict(
        notes=dict(
            origin="floor, centre of the footprint; front (door, nameplate) faces +Z; overall 0.500 x 0.900 x 0.350 m",
            cabinet_plate="child mesh, origin at the plate centre on the door front (y 0.74); primitive 'cabinet_plate' "
                          "material is the blank face quad with UVs 0..1 (bottom-left 0,0), frame primitive is graphite "
                          "with UV 0,0; put the customer-name texture on material 'cabinet_plate'",
            ports="empties on the +X side at the gland tips; local +X = outward cable direction")))


main()
