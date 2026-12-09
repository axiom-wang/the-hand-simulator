"""Shared helpers for the industrial P0 build. Runs inside Blender's bundled Python (numpy + bmesh only).

Kinematics follow tools/xynova/studio/rig.py exactly: URDF metres, Z up, joint = origin @ rot(axis, q).
glTF data is converted with BASIS (rotation -90 deg about X): glTF = BASIS @ URDF.
"""
import io
import json
import math
import struct
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
ASSETS = ROOT / "public/xynova"
STUDIO = ASSETS / "studio"
OUT = ASSETS / "industrial"
FINGERS = ("TH", "FF", "MF", "RF", "LF")
BASIS = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1]], float)
BINV = np.linalg.inv(BASIS)


def write_json(path, data):
    Path(path).write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def rot_axis(axis, q):
    a = np.asarray(axis, float)
    a = a / np.linalg.norm(a)
    x, y, z = a
    c, s, C = math.cos(q), math.sin(q), 1 - math.cos(q)
    m = np.eye(4)
    m[:3, :3] = [[c + x * x * C, x * y * C - z * s, x * z * C + y * s],
                 [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
                 [z * x * C - y * s, z * y * C + x * s, c + z * z * C]]
    return m


def rpy_matrix(rpy):
    r, p, y = rpy
    rx, ry, rz = rot_axis((1, 0, 0), r), rot_axis((0, 1, 0), p), rot_axis((0, 0, 1), y)
    return rz @ ry @ rx


def transform(xyz, rpy):
    m = rpy_matrix(rpy)
    m[:3, 3] = xyz
    return m


def quat_xyzw(R):
    """Rotation matrix -> quaternion [x, y, z, w]."""
    m = R
    t = m[0, 0] + m[1, 1] + m[2, 2]
    if t > 0:
        s = math.sqrt(t + 1) * 2
        w, x, y, z = .25 * s, (m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s
    elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
        s = math.sqrt(1 + m[0, 0] - m[1, 1] - m[2, 2]) * 2
        w, x, y, z = (m[2, 1] - m[1, 2]) / s, .25 * s, (m[0, 1] + m[1, 0]) / s, (m[0, 2] + m[2, 0]) / s
    elif m[1, 1] > m[2, 2]:
        s = math.sqrt(1 + m[1, 1] - m[0, 0] - m[2, 2]) * 2
        w, x, y, z = (m[0, 2] - m[2, 0]) / s, (m[0, 1] + m[1, 0]) / s, .25 * s, (m[1, 2] + m[2, 1]) / s
    else:
        s = math.sqrt(1 + m[2, 2] - m[0, 0] - m[1, 1]) * 2
        w, x, y, z = (m[1, 0] - m[0, 1]) / s, (m[0, 2] + m[2, 0]) / s, (m[1, 2] + m[2, 1]) / s, .25 * s
    q = np.array([x, y, z, w])
    q = q / np.linalg.norm(q)
    return q if q[3] >= 0 else -q


def quat_matrix(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


# ---------------------------------------------------------------- file readers

def read_stl(data):
    if len(data) >= 84 and 84 + 50 * struct.unpack_from("<I", data, 80)[0] == len(data):
        n = struct.unpack_from("<I", data, 80)[0]
        rec = np.frombuffer(data, dtype=np.dtype([("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")]), count=n, offset=84)
        tri = rec["v"].astype(float)
    else:
        pts = [list(map(float, line.split()[1:4])) for line in data.decode(errors="ignore").splitlines() if line.strip().startswith("vertex")]
        tri = np.array(pts, float).reshape(-1, 3, 3)
    # Drop degenerate slivers: isolated zero-area specks in some source STLs would inflate a convex hull.
    area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1) / 2
    return tri[area > 1e-10].reshape(-1, 3)


def read_glb(path):
    """Return {node name: vertices (N,3) in the node's world frame} for every mesh node."""
    b = Path(path).read_bytes()
    jlen = struct.unpack_from("<I", b, 12)[0]
    j = json.loads(b[20:20 + jlen])
    blen = struct.unpack_from("<I", b, 20 + jlen)[0]
    bin_ = b[28 + jlen:28 + jlen + blen]

    def accessor(i):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        comps = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        dt = {5126: "<f4", 5125: "<u4", 5123: "<u2", 5121: "u1"}[a["componentType"]]
        off = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(bin_, dtype=dt, count=a["count"] * comps, offset=off).reshape(a["count"], comps)

    def local(n):
        if "matrix" in n:
            return np.array(n["matrix"], float).reshape(4, 4).T
        m = np.eye(4)
        if "rotation" in n:
            m[:3, :3] = quat_matrix(n["rotation"])
        m[:3, :3] = m[:3, :3] * np.array(n.get("scale", [1, 1, 1]))
        m[:3, 3] = n.get("translation", [0, 0, 0])
        return m

    out = {}

    def walk(i, parent):
        n = j["nodes"][i]
        w = parent @ local(n)
        if "mesh" in n:
            pts = [accessor(p["attributes"]["POSITION"]).astype(float) for p in j["meshes"][n["mesh"]]["primitives"]]
            pts = np.concatenate(pts)
            out[n.get("name", str(i))] = pts @ w[:3, :3].T + w[:3, 3]
        for c in n.get("children", []):
            walk(c, w)

    for i in j["scenes"][j.get("scene", 0)]["nodes"]:
        walk(i, np.eye(4))
    return out


# ---------------------------------------------------------------- convex hulls

class Hull:
    """Convex hull in some frame: sample points (vertices + edge samples) and outward planes (n, d)."""

    def __init__(self, points, planes):
        self.points = np.asarray(points, float)
        self.planes = np.asarray(planes, float)
        self.center = self.points.mean(0)
        self.radius = float(np.linalg.norm(self.points - self.center, axis=1).max())

    def moved(self, m):
        R, t = m[:3, :3], m[:3, 3]
        n = self.planes[:, :3] @ R.T
        d = self.planes[:, 3] + n @ t
        h = Hull.__new__(Hull)
        h.points = self.points @ R.T + t
        h.planes = np.column_stack([n, d])
        h.center = R @ self.center + t
        h.radius = self.radius
        return h


def make_hull(points, spacing=.0012, angle=.5):
    import bmesh
    pts = np.unique(np.round(np.asarray(points, float), 5), axis=0)
    bm = bmesh.new()
    for p in pts:
        bm.verts.new(p)
    res = bmesh.ops.convex_hull(bm, input=list(bm.verts), use_existing_faces=False)
    junk = list({g for g in res["geom_interior"] + res["geom_unused"] if isinstance(g, bmesh.types.BMVert)})
    bmesh.ops.delete(bm, geom=junk, context="VERTS")
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(angle), verts=list(bm.verts), edges=list(bm.edges))
    bm.normal_update()
    verts = np.array([v.co[:] for v in bm.verts])
    c = verts.mean(0)
    planes = []
    for f in bm.faces:
        n = np.array(f.normal[:])
        if np.linalg.norm(n) < .5:
            continue
        if n @ c > n @ np.array(f.verts[0].co[:]):
            n = -n
        # Outward-conservative plane even when a dissolved n-gon is slightly non-planar.
        planes.append([*n, float(max(n @ np.array(v.co[:]) for v in f.verts))])
    samples = [verts]
    for e in bm.edges:
        a, b = np.array(e.verts[0].co[:]), np.array(e.verts[1].co[:])
        k = int(np.linalg.norm(b - a) / spacing)
        if k > 0:
            u = np.arange(1, k + 1)[:, None] / (k + 1)
            samples.append(a + u * (b - a))
    bm.free()
    planes = np.array(planes)
    # Planes are tight on their own vertices; make sure the outward tolerance is tiny.
    return Hull(np.concatenate(samples), planes)


def signed_distance(a, b):
    """Approximate signed distance between convex hulls: >0 clearance (lower bound), <0 penetration depth."""
    gap = np.linalg.norm(a.center - b.center) - a.radius - b.radius
    if gap > .01:
        return gap
    da = (a.points @ b.planes[:, :3].T - b.planes[:, 3]).max(1).min()
    db = (b.points @ a.planes[:, :3].T - a.planes[:, 3]).max(1).min()
    return float(min(da, db))


# ---------------------------------------------------------------- rigs

class Rig:
    def __init__(self, model):
        self.model = model
        folder = ASSETS / model
        self.config = json.loads((folder / f"{model}-right.json").read_text(encoding="utf-8"))
        self.joints = self.config["joints"]
        self.root = self.config["root"]
        self.prefix = "R_" if model == "synca" else ""
        self.palm = self.prefix + "WR2_Link"
        self.limits = {j["name"]: j["limit"] for j in self.joints if "limit" in j and j.get("type") != "fixed" and "axis" in j}
        self.mimic = {j["name"]: j["mimic"] for j in self.joints if j.get("mimic")}
        self.rest = {j["name"]: transform(**j["origin"]) for j in self.joints}
        self.meshes = {}
        xml = ET.parse(folder / self.config["urdf"])
        with ZipFile(folder / "urdf.zip") as archive:
            for link in xml.findall("link"):
                parts = []
                for tag in ("collision", "visual"):
                    for part in link.findall(tag):
                        geo = part.find("geometry")[0]
                        if geo.tag == "mesh":
                            path = geo.get("filename").removeprefix("package://")
                            pts = read_stl(archive.read(path)) * np.array([float(v) for v in geo.get("scale", "1 1 1").split()])
                        else:
                            s = np.array([float(v) for v in geo.get("size").split()]) / 2
                            pts = np.array([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]) * s
                        origin = part.find("origin")
                        if origin is not None:
                            m = transform([float(v) for v in origin.get("xyz", "0 0 0").split()],
                                          [float(v) for v in origin.get("rpy", "0 0 0").split()])
                            pts = pts @ m[:3, :3].T + m[:3, 3]
                        parts.append(pts)
                if parts:
                    self.meshes[link.get("name")] = np.concatenate(parts)

    def fk(self, pose):
        matrices = {self.root: np.eye(4)}
        pending = list(self.joints)
        while pending:
            ready = [j for j in pending if j["parent"] in matrices]
            assert ready
            for j in ready:
                m = self.rest[j["name"]]
                if "axis" in j and j.get("type") != "fixed":
                    src = j.get("mimic")
                    q = pose[src["joint"]] * src["multiplier"] + src["offset"] if src else pose.get(j["name"], 0)
                    m = m @ rot_axis(j["axis"], q)
                matrices[j["child"]] = matrices[j["parent"]] @ m
                pending.remove(j)
        return matrices

    def hulls(self, layers=None, **kw):
        parts = {l: [p] for l, p in self.meshes.items()}
        if layers:
            data = json.loads((STUDIO / layers[0]).read_text(encoding="utf-8"))
            for name, pts in read_glb(STUDIO / data["layers"]).items():
                meta = data["nodes"][name]
                if meta["kind"] in ("skin", "tactile"):
                    parts.setdefault(meta["parent"], []).append(pts @ BINV[:3, :3].T)
        return {l: make_hull(np.concatenate(p), **kw) for l, p in parts.items() if len(np.concatenate(p)) >= 4}


def sample(clip, t):
    """Same interpolation as contact.py: smoothstep between keys."""
    keys = clip["keys"]
    i = next((i for i, k in enumerate(keys[1:]) if k["t"] >= t), len(keys) - 2)
    a, b = keys[i:i + 2]
    u = min(max((t - a["t"]) / (b["t"] - a["t"]), 0), 1)
    w = u * u * (3 - 2 * u)
    return {n: (1 - w) * v + w * b["q"][n] for n, v in a["q"].items()}
