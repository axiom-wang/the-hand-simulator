"""Abstract presentation overlays that reveal no internal layout.

The product department treats the number and placement of Flex 2's forearm
actuators as confidential (2026-12-07). Everything here is deliberately
non-structural:

* Flex 2 power zone: one undivided volume in the forearm plus one light path to
  the palm. It is not split into actuators and does not follow tendon routing.
* Core parts: one generic artwork object per in-house category, shown beside
  the hand, never inside it. Shapes are catalogue-style icons, not product CAD.
* Joint markers: one point per revolute joint taken from the public URDF, so
  the published degree-of-freedom counts can be lit up without drawing motors.

All dimensions are drawing parameters in metres, not product data.
"""
import numpy as np
import trimesh as tm
from geometry import export_meshes, tint
from rig import BASIS, OUT, Rig, write

ORANGE = [255, 90, 31, 255]
SILVER = [196, 197, 196, 255]
GRAPHITE = [66, 66, 68, 255]
BOARD = [52, 58, 56, 255]


def tube(points, radius, sections=24):
    """Sweep a circle along a polyline. Rotation-minimising frames, closed ends."""
    p = np.asarray(points, float)
    t = np.gradient(p, axis=0)
    t /= np.linalg.norm(t, axis=1)[:, None]
    n = np.cross(t[0], [0, 0, 1] if abs(t[0][2]) < .9 else [1, 0, 0])
    n /= np.linalg.norm(n)
    frames = []
    for i in range(len(p)):
        if i:
            n = n - t[i] * (n @ t[i])
            n /= np.linalg.norm(n)
        frames.append((n, np.cross(t[i], n)))
    a = np.linspace(0, 2 * np.pi, sections, endpoint=False)
    rings = np.array([c + radius * (np.cos(a)[:, None] * u + np.sin(a)[:, None] * v) for c, (u, v) in zip(p, frames)])
    verts = np.vstack([rings.reshape(-1, 3), p[0], p[-1]])
    faces = []
    m = sections
    for r in range(len(p) - 1):
        for i in range(m):
            j = (i + 1) % m
            faces += [[r * m + i, r * m + j, (r + 1) * m + j], [r * m + i, (r + 1) * m + j, (r + 1) * m + i]]
    s, e = len(verts) - 2, len(verts) - 1
    last = (len(p) - 1) * m
    for i in range(m):
        j = (i + 1) % m
        faces += [[s, j, i], [e, last + i, last + j]]
    mesh = tm.Trimesh(verts, faces)
    mesh.fix_normals()
    return mesh


def prism(outline, z0, z1):
    """Extrude a star-shaped outline (around the origin) along z."""
    o = np.asarray(outline)
    k = len(o)
    verts = np.vstack([np.c_[o, np.full(k, z0)], np.c_[o, np.full(k, z1)], [[0, 0, z0], [0, 0, z1]]])
    faces = []
    for i in range(k):
        j = (i + 1) % k
        faces += [[i, j, k + j], [i, k + j, k + i], [2 * k, j, i], [2 * k + 1, k + i, k + j]]
    mesh = tm.Trimesh(verts, faces)
    mesh.fix_normals()
    return mesh


def annulus(outer, inner, z0, z1):
    """Extrude the region between two outlines with the same vertex count."""
    o, n = np.asarray(outer), np.asarray(inner)
    k = len(o)
    v = np.vstack([np.c_[o, np.full(k, z0)], np.c_[o, np.full(k, z1)], np.c_[n, np.full(k, z0)], np.c_[n, np.full(k, z1)]])
    faces = []
    for i in range(k):
        j = (i + 1) % k
        faces += [[i, j, k + j], [i, k + j, k + i],                      # outer wall
                  [2 * k + i, 3 * k + j, 2 * k + j], [2 * k + i, 3 * k + i, 3 * k + j],  # inner wall
                  [i, 2 * k + j, j], [i, 2 * k + i, 2 * k + j],          # bottom
                  [k + i, k + j, 3 * k + j], [k + i, 3 * k + j, 3 * k + i]]  # top
    mesh = tm.Trimesh(v, faces)
    mesh.fix_normals()
    return mesh


def gear(teeth, root, tip, samples=8):
    a = np.linspace(0, 2 * np.pi, teeth * samples, endpoint=False)
    phase = (a * teeth / (2 * np.pi)) % 1
    r = root + (tip - root) * np.clip(1.6 - 3.2 * np.abs(phase - .5), 0, 1)
    return np.c_[r * np.cos(a), r * np.sin(a)]


def circle(r, k):
    a = np.linspace(0, 2 * np.pi, k, endpoint=False)
    return np.c_[r * np.cos(a), r * np.sin(a)]


def placed(mesh, x=0, y=0, z=0):
    mesh = mesh.copy()
    mesh.apply_translation([x, y, z])
    return mesh


def core_parts():
    """Five generic objects, each centred on its own origin, longest axis along z."""
    parts = {}
    # 1 Motor and drive electronics: a can with a shaft and a round driver board.
    can = tm.creation.cylinder(radius=.011, height=.026, sections=64)
    shaft = placed(tm.creation.cylinder(radius=.0018, height=.010, sections=24), z=.018)
    board = placed(tm.creation.cylinder(radius=.0125, height=.0016, sections=64), z=-.0145)
    chips = [placed(tm.creation.box([.005, .004, .0012]), x=x, y=y, z=-.0159) for x, y in ((-.004, .003), (.0045, -.002), (0, -.0065))]
    parts['motor_electronics'] = [(can, SILVER, .62, .30), (shaft, SILVER, .9, .2), (board, BOARD, .05, .6)] + [(c, ORANGE, 0, .5) for c in chips]
    # 2 Gearhead / joint module: a planetary stage, ring + sun + three planets.
    ring = annulus(circle(.0155, 72 * 8), gear(72, .0128, .0118), -.004, .004)
    sun = prism(gear(12, .0028, .0036), -.0042, .0042)
    planets = [placed(prism(gear(24, .0040, .0048), -.0040, .0040), x=.0078 * np.cos(t), y=.0078 * np.sin(t)) for t in (0, 2.094, 4.189)]
    hub = tm.creation.cylinder(radius=.0012, height=.012, sections=24)
    parts['joint_module'] = [(ring, SILVER, .65, .32), (sun, ORANGE, .3, .4), (hub, SILVER, .9, .2)] + [(p, GRAPHITE, .55, .35) for p in planets]
    # 3 Lead screw: a threaded rod with a hex nut.
    rod = tm.creation.cylinder(radius=.0021, height=.046, sections=32)
    s = np.linspace(-.022, .022, 420)
    helix = np.c_[.0024 * np.cos(s / .0016 * 2 * np.pi * .5), .0024 * np.sin(s / .0016 * 2 * np.pi * .5), s]
    thread = tube(helix, .00055, 10)
    nut = annulus(circle(.0058, 6), circle(.0027, 6), .002, .009)
    parts['lead_screw'] = [(rod, SILVER, .85, .25), (thread, SILVER, .85, .25), (nut, ORANGE, .3, .4)]
    # 4 Micro linear actuator: a slim body, a pushrod and an eye end.
    body = tm.creation.cylinder(radius=.0052, height=.032, sections=48)
    collar = placed(tm.creation.cylinder(radius=.0058, height=.004, sections=48), z=.014)
    push = placed(tm.creation.cylinder(radius=.0019, height=.014, sections=24), z=.022)
    eye = placed(annulus(circle(.0034, 48), circle(.0015, 48), -.0012, .0012), z=.0)
    eye.apply_transform(tm.transformations.rotation_matrix(np.pi / 2, [1, 0, 0]))
    eye.apply_translation([0, 0, .031])
    parts['linear_actuator'] = [(body, GRAPHITE, .55, .35), (collar, ORANGE, .3, .4), (push, SILVER, .9, .2), (eye, SILVER, .85, .25)]
    # 5 Motion-control algorithm: a controller package on a small board.
    pcb = tm.creation.box([.030, .030, .0016])
    die = placed(tm.creation.box([.014, .014, .0022]), z=.0019)
    pins = [placed(tm.creation.box([.0006, .0026, .0006]), x=x, y=y * .0084, z=.0011) for x in np.linspace(-.0058, .0058, 9) for y in (-1, 1)]
    pins += [placed(tm.creation.box([.0026, .0006, .0006]), x=x * .0084, y=y, z=.0011) for y in np.linspace(-.0058, .0058, 9) for x in (-1, 1)]
    mark = placed(tm.creation.box([.006, .006, .0003]), z=.0031)
    parts['motion_control'] = [(pcb, BOARD, .05, .6), (die, GRAPHITE, .2, .45), (mark, ORANGE, 0, .5)] + [(p, SILVER, .9, .25) for p in pins]
    return parts


def power_zone():
    """Flex 2: one forearm volume and one light path, attached to three links."""
    rig = Rig('flex2')
    w = rig.fk(rig.config['presets']['neutral'])
    pivot = w['WR1_Link'][:3, 3]
    # Volume: an undivided rounded capsule centred in the forearm casing.
    zone = tm.creation.capsule(height=.070, radius=1., count=[48, 48])
    zone.apply_scale([.020, .023, 1.])
    v = zone.vertices
    v[:, 2] = np.where(np.abs(v[:, 2]) > .035, np.sign(v[:, 2]) * (.035 + (np.abs(v[:, 2]) - .035) * .020), v[:, 2])
    zone = tm.Trimesh(v, zone.faces)
    zone.apply_translation([0, 0, .094])
    # Path: forearm segment to the wrist pivot, then one segment over the palm.
    up = np.linspace(.140, pivot[2], 24)
    forearm = np.c_[np.zeros_like(up), np.zeros_like(up), up]
    palm_world = np.array([[0, 0, 0], [.030, .002, .003], [.060, .004, .005], [.090, .006, .006]])
    t = np.linspace(0, 1, 30)
    palm = np.array([np.interp(t, np.linspace(0, 1, 4), palm_world[:, k]) for k in range(3)]).T
    pieces = {
        'abstract_power_zone': ('base_link', zone),
        'abstract_drive_path_forearm': ('base_link', tube(forearm, .0026)),
        'abstract_drive_path_wrist': ('base_link', placed(tm.creation.icosphere(subdivisions=3, radius=.0040), *pivot)),
        'abstract_drive_path_palm': ('WR2_Link', tube(palm, .0026)),
    }
    # The stage animates a pulse along this polyline: parent link, link-local glTF points.
    to_gltf = lambda p: (BASIS[:3, :3] @ np.asarray(p).T).T.round(6).tolist()
    path = [dict(parent='base_link', points=to_gltf(forearm[::3])), dict(parent='WR2_Link', points=to_gltf(palm[::3]))]
    return pieces, path


def joint_markers(model):
    rig = Rig(model)
    out = []
    for j in rig.joints:
        if 'axis' not in j:
            continue
        name = j['name'].removeprefix(rig.prefix)
        out.append(dict(joint=j['name'], parent=j['child'], passive='mimic' in j,
                        axis=(BASIS[:3, :3] @ np.array(j['axis'])).round(6).tolist(),
                        group='wrist' if name.startswith('WR') else name[:2]))
    return out


if __name__ == '__main__':
    meshes, meta = {}, {}
    pieces, path = power_zone()
    for name, (parent, mesh) in pieces.items():
        meshes[name] = tint(mesh, ORANGE, 0, .55)
        meta[name] = dict(parent=parent, kind='powerZone')
    parts = core_parts()
    layout = {}
    for order, (group, items) in enumerate(parts.items(), 1):
        merged = {}
        for mesh, color, metal, rough in items:
            merged.setdefault((tuple(color), metal, rough), []).append(mesh)
        for i, ((color, metal, rough), group_meshes) in enumerate(merged.items()):
            name = f'abstract_core_{group}_{i}'
            meshes[name] = tint(tm.util.concatenate(group_meshes), list(color), metal, rough)
            meta[name] = dict(group=group, kind='corePart')
        layout[group] = dict(order=order)
    export_meshes(OUT / 'abstract.glb', meshes)
    write(OUT / 'abstract.json', dict(
        note='Abstract presentation overlays. Not a representation of internal count, position or routing. Dimensions are drawing parameters.',
        units='metres', coordinateSystem='glTF Y-up; powerZone meshes are link-local, corePart meshes are object-local',
        glb='abstract.glb', nodes=meta,
        flex2=dict(drivePath=path),
        coreParts=dict(labels=dict(motor_electronics='电机与电控', joint_module='减速器 / 关节模组', lead_screw='丝杠',
                                   linear_actuator='微型电缸', motion_control='运动控制算法'), groups=layout),
        jointMarkers={m: joint_markers(m) for m in ('flex2', 'prima1')},
    ))
    print(len(meshes), 'meshes;', {m: len(joint_markers(m)) for m in ('flex2', 'prima1')})
