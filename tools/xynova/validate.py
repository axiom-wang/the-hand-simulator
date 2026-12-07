"""Run with blender -b -P tools/xynova/validate.py. Reads saved deliverables."""
import json
import math
import random
import struct
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

import bpy
from mathutils import Vector, Euler, Matrix, Quaternion
from mathutils.bvhtree import BVHTree

base = Path(__file__).resolve().parents[2] / "public/xynova"
basis = Matrix.Rotation(-math.pi/2, 4, "X")
inv_basis = basis.inverted()
identity = Matrix.Identity(4)


def triple(e, key):
    return [float(v) for v in (e.get(key, "0 0 0") if e is not None else "0 0 0").split()]


def validate(path):
    raw = path.read_bytes()
    size = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20:20+size])
    data = raw[28+size:]
    config = json.loads(path.with_suffix(".json").read_text())
    urdf_path = path.parent / config["urdf"]
    robot = ET.parse(urdf_path)
    nodes = {n["name"]:n for n in doc["nodes"]}
    ids = {n["name"]:i for i,n in enumerate(doc["nodes"])}
    local, rest = {}, {}
    kin = {j["name"]:j for j in config["joints"]}
    assert set(kin) == {e.get("name") for e in robot.findall("joint")}

    def matrix(node):
        rot = node.get("rotation", [0,0,0,1])
        return Matrix.LocRotScale(Vector(node.get("translation",[0,0,0])), Quaternion([rot[3],*rot[:3]]),
                                  Vector(node.get("scale",[1,1,1])))

    def accessor(index):
        a = doc["accessors"][index]
        view = doc["bufferViews"][a["bufferView"]]
        fmt = "<" + {5123:"H",5125:"I",5126:"f"}[a["componentType"]] * {"SCALAR":1,"VEC3":3,"VEC4":4}[a["type"]]
        start = view.get("byteOffset",0) + a.get("byteOffset",0)
        step = view.get("byteStride",struct.calcsize(fmt))
        return [struct.unpack_from(fmt,data,start+i*step) for i in range(a["count"])]

    e_joints = robot.findall("joint")
    roots = set(e.get("name") for e in robot.findall("link"))
    for e in e_joints:
        name = e.get("name")
        j = kin[name]
        parent, child = e.find("parent").get("link"), e.find("child").get("link")
        assert (parent,child,e.get("type")) == (j["parent"],j["child"],j["type"])
        roots.remove(child)
        frame_name = "origin__" + name
        assert ids[frame_name] in nodes[parent]["children"] and ids[child] in nodes[frame_name]["children"]
        xyz, rpy = [triple(e.find("origin"),attr) for attr in ("xyz","rpy")]
        assert j["origin"] == dict(xyz=xyz,rpy=rpy)
        local[name] = Matrix.Translation(Vector(xyz)) @ Euler(rpy, "XYZ").to_matrix().to_4x4()
        rest[name] = matrix(nodes[frame_name]) @ matrix(nodes[child])
        if e.get("type") != "fixed":
            assert j["axis"] == triple(e.find("axis"),"xyz")
            assert j["limit"] == {k:float(v) for k,v in e.find("limit").attrib.items()}
        mimic=e.find("mimic")
        if mimic is not None:
            assert j["mimic"] == dict(joint=mimic.get("joint"),multiplier=float(mimic.get("multiplier")),offset=float(mimic.get("offset")))
        else:
            assert "mimic" not in j
    root_name, = roots
    # The official integrated description places the fixed flange after the hand.
    ordered = []
    seen = {root_name}
    while len(ordered) < len(e_joints):
        ready = [e for e in e_joints if e.find("parent").get("link") in seen and e not in ordered]
        assert ready, "URDF is not a connected tree"
        ordered.extend(ready)
        seen.update(e.find("child").get("link") for e in ready)
    e_joints = ordered
    bpy.ops.wm.open_mainfile(filepath=str(path.with_suffix(".blend")))
    root = bpy.data.objects[root_name]
    assert root.animation_data.action and bpy.context.scene.camera
    root.animation_data.action = None
    active = [j for j in kin.values() if j.get("limit") and "mimic" not in j]
    zero = {j["name"]:0 for j in active}
    rng=random.Random(152)
    poses = list(config["presets"].values())
    for j in active:
        poses.extend([zero | {j["name"]:j["limit"][k]} for k in ("lower","upper")])
    for _ in range(8):
        poses.append({j["name"]:rng.uniform(j["limit"]["lower"],j["limit"]["upper"]) for j in active})
    max_pos, max_rotation = 0, 0
    for pose in poses:
        for name,q in pose.items():
            root[name] = q
        root.update_tag()
        bpy.context.view_layer.update()
        urdf_world, gltf_world = {root_name:identity}, {root_name:matrix(nodes[root_name])}
        for e in e_joints:
            name = e.get("name")
            j = kin[name]
            q = pose.get(name,0)
            if "mimic" in j:
                m = j["mimic"]
                q = pose[m["joint"]]*m["multiplier"]+m["offset"]
            transform = local[name]
            gltf_transform = rest[name]
            if e.get("type") != "fixed":
                transform = transform @ Matrix.Rotation(q,4,Vector(triple(e.find("axis"),"xyz")))
                gltf_transform = gltf_transform @ Matrix.Rotation(q,4,Vector(j["gltfAxis"]))
            p,c = j["parent"],j["child"]
            expected = urdf_world[c] = urdf_world[p] @ transform
            gltf_world[c] = gltf_world[p] @ gltf_transform
            for actual in (inv_basis @ gltf_world[c] @ basis, bpy.data.objects[c].matrix_world):
                max_pos = max(max_pos,(actual.translation-expected.translation).length)
                max_rotation = max(max_rotation,max(abs(actual[a][b]-expected[a][b]) for a in range(3) for b in range(3)))
    assert max_pos < 1e-5 and max_rotation < 2e-5, (path,max_pos,max_rotation)
    # Compare every source vertex against the exported surface and vice versa in link-local meters.
    worst = 0
    total_triangles = 0
    with ZipFile(path.parent/"urdf.zip") as z:
        package = z.namelist()[0].split("/")[0] + "/"
        assert z.read(package+"urdf/"+urdf_path.name) == urdf_path.read_bytes()
        for e in robot.findall(".//mesh"):
            assert package+e.get("filename").split("/",3)[-1] in z.namelist()
        for link in robot.findall("link"):
            for i,v in enumerate(link.findall("visual")):
                node = nodes[f'visual__{link.get("name")}__{i}']
                assert ids[node["name"]] in nodes[link.get("name")].get("children",[])
                prim, = doc["meshes"][node["mesh"]]["primitives"]
                indices = [x[0] for x in accessor(prim["indices"])]
                faces = list(zip(indices[::3],indices[1::3],indices[2::3]))
                total_triangles += len(faces)
                if v.find("geometry/mesh") is None:
                    continue
                source = z.read(package+v.find("geometry/mesh").get("filename").split("/",3)[-1])
                verts=[]; tris=[]
                for rec in struct.iter_unpack("<12fH",source[84:]):
                    offset=len(verts)
                    verts.extend([rec[3:6],rec[6:9],rec[9:12]])
                    tris.append((offset,offset+1,offset+2))
                pts=[inv_basis @ (matrix(node) @ Vector(p)) for p in accessor(prim["attributes"]["POSITION"])]
                origin = v.find("origin")
                rotation = Euler(triple(origin, "rpy"), "XYZ").to_matrix()
                offset = Vector(triple(origin, "xyz"))
                scale = Vector([float(x) for x in v.find("geometry/mesh").get("scale","1 1 1").split()])
                if scale != Vector((1,1,1)) or offset.length or any(triple(origin, "rpy")):
                    verts = [tuple(offset + rotation @ (Vector(p) * scale)) for p in verts]
                src_bvh=BVHTree.FromPolygons(verts,tris,all_triangles=True)
                out_bvh=BVHTree.FromPolygons(pts,faces,all_triangles=True)
                for samples,tree in [(set(verts),out_bvh),(pts,src_bvh)]:
                    distance=max(tree.find_nearest(p)[3] for p in samples)
                    if distance > 0.0001: print(path.stem, link.get("name"), round(distance*1000,4), flush=True)
                    worst=max(worst,distance)
    assert worst < 0.000102, (path,"surface error",worst)
    assert {clip["name"] for clip in doc["animations"]} == {"curl","point"}
    for clip in doc["animations"]:
        for channel in clip["channels"]:
            joint=next(j for j in kin.values() if ids[j["child"]] == channel["target"]["node"])
            pose=config["presets"][clip["name"]]
            m=joint.get("mimic")
            q=pose[m["joint"]]*m["multiplier"]+m["offset"] if m else pose[joint["name"]]
            rot=accessor(clip["samplers"][channel["sampler"]]["output"])[1]
            assert abs(2*math.atan2(rot[1],rot[3])-q)<1e-6
    return dict(poses=len(poses),links=len(roots)+len(kin),sourceTriangles=config["sourceTriangles"],
                triangles=total_triangles,bytes=len(raw),maxLinkPositionErrorM=max_pos,
                maxRotationMatrixElementError=max_rotation,maxVertexToSurfaceDistanceM=worst)


if __name__ == "__main__":
    report_path = base / "validation.json"
    report = json.loads(report_path.read_text())
    for name in ("flex2-right", "flex2-left", "prima1-right", "prima1-left", "synca-right"):
        path = base / name.split("-")[0] / (name + ".glb")
        result = validate(path)
        if name in report and name != "synca-right":
            assert result == report[name], (name, result, report[name])
        else:
            report[name] = result
    report_path.write_text(json.dumps(report,indent=2)+"\n")
    print("FK and geometry passed")
