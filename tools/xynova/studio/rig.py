"""Read local right-hand source packages. Author in URDF metres, export glTF Y-up."""
import io
import json
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import trimesh as tm
from scipy.spatial.transform import Rotation

ROOT = Path(__file__).resolve().parents[3]
ASSETS = ROOT / "public/xynova"
OUT = ASSETS / "studio"
BASIS = tm.transformations.rotation_matrix(-np.pi / 2, (1, 0, 0))
FINGERS = ("TH", "FF", "MF", "RF", "LF")


def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n")


def transform(xyz, rpy):
    matrix = np.eye(4)
    matrix[:3, :3] = Rotation.from_euler("xyz", rpy).as_matrix()
    matrix[:3, 3] = xyz
    return matrix


class Rig:
    def __init__(self, model):
        self.model = model
        folder = ASSETS / model
        self.config = json.loads((folder / f"{model}-right.json").read_text())
        self.joints = self.config["joints"]
        self.root = self.config["root"]
        self.prefix = "R_" if model == "synca" else ""
        self.palm = self.prefix + "WR2_Link" if model != "prima1" else self.root
        self.rest = {j["name"]: transform(**j["origin"]) for j in self.joints}
        self.collisions = {}
        self.visuals = {}
        xml = ET.parse(folder / self.config["urdf"])
        with ZipFile(folder / "urdf.zip") as archive:
            for link in xml.findall("link"):
                for tag, target in (("collision", self.collisions), ("visual", self.visuals)):
                    parts = []
                    for part in link.findall(tag):
                        geo = part.find("geometry")[0]
                        if geo.tag == "mesh":
                            path = geo.get("filename").removeprefix("package://")
                            mesh = tm.load(io.BytesIO(archive.read(path)), file_type="stl")
                            mesh.apply_scale(np.fromstring(geo.get("scale", "1 1 1"), sep=" "))
                        else:
                            mesh = tm.creation.box(np.fromstring(geo.get("size"), sep=" "))
                        origin = part.find("origin")
                        if origin is not None:
                            mesh.apply_transform(transform(*[np.fromstring(origin.get(k,"0 0 0"),sep=" ") for k in ("xyz","rpy")]))
                        parts.append(mesh)
                    if parts:
                        target[link.get("name")] = tm.util.concatenate(parts)

    def fk(self, pose):
        matrices = {self.root: np.eye(4)}
        pending = list(self.joints)
        while pending:
            ready = [j for j in pending if j["parent"] in matrices]
            assert ready
            for j in ready:
                m = self.rest[j["name"]]
                if "axis" in j:
                    source = j.get("mimic")
                    q = pose[source["joint"]] * source["multiplier"] + source["offset"] if source else pose[j["name"]]
                    m = m @ tm.transformations.rotation_matrix(q, j["axis"])
                matrices[j["child"]] = matrices[j["parent"]] @ m
                pending.remove(j)
        return matrices
