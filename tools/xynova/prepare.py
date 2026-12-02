"""Rebuild portable ROS packages from checksum-pinned official GitHub releases."""
import hashlib
import json
import math
import shutil
import struct
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from pxr import Gf, Usd, UsdGeom
from animate_glb import add_clips

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "xynova"
SOURCES = {
    "Flex2": ("Urdf-V1.1.0", "Xynova_Hand_Flex2_Urdf-V1.1.0.zip", "ae9c7f8a48d0df083197ec94c2d9de71326d6214287bca1ada3c9aab47a242d3"),
    "Prima1": ("URDF-V1.0.2", "Prima1_Urdf-V1.0.2.zip", "b631906a27713a71cfd1e9bbaf40b663f7c198c602aca2775e7e2d66333f55ed"),
}
# Source meshes whose STL records contain a damaged contiguous block. The
# same release supplies the matching, uncorrupted faces in its USD payload.
REPAIRS = {
    "Flex2": [("left", "base_Link", "base_Link")],
    "Prima1": [("right", "RF3_Link", "RF3_Link"), ("left", "LF1_Link_collision", "LF1_Link")],
}


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def repair(src, package, side, filename, prim):
    rel = Path("meshes", side, filename + ".STL")
    path = package / rel
    original_hash = digest(path)
    usd = src / "usd" / (package.name + "_" + side) / "payloads/geometries.usd"
    stage = Usd.Stage.Open(str(usd))
    mesh = UsdGeom.Mesh.Get(stage, f"/Geometries/{prim}/{prim}")
    points = mesh.GetPointsAttr().Get()
    indices = mesh.GetFaceVertexIndicesAttr().Get()
    data = bytearray(path.read_bytes())
    count = struct.unpack_from("<I", data, 80)[0]
    assert len(indices) == 3 * count and set(mesh.GetFaceVertexCountsAttr().Get()) == {3}
    changed = []
    for i in range(count):
        offset = 84 + i * 50
        a, b, c = [points[indices[i * 3 + k]] for k in range(3)]
        vertices = struct.pack("<9f", *a, *b, *c)
        if data[offset + 12:offset + 48] == vertices:
            continue
        ab, ac = b - a, c - a
        normal = Gf.Cross(ab, ac).GetNormalized()
        data[offset:offset + 50] = struct.pack("<12fH", *normal, *a, *b, *c, 0)
        changed.append(i)
    assert 0 < len(changed) < 100 and changed[-1] - changed[0] < 100
    path.write_bytes(data)
    return dict(file=str(rel), source=str(usd.relative_to(src)), prim=f"/Geometries/{prim}/{prim}",
                totalFaces=count, replacedFaces=len(changed), firstFace=changed[0], lastFace=changed[-1],
                originalSHA256=original_hash, repairedSHA256=digest(path))


def main(cache):
    cache.mkdir(parents=True, exist_ok=True)
    for model, (tag, filename, sha) in SOURCES.items():
        release = f"https://github.com/xynova-tech/{model}/releases"
        archive = cache / (model + ".zip")
        if not archive.exists():
            partial = archive.with_suffix(".part")
            subprocess.run(["curl", "-fL", "--retry", "3", release + "/download/" + tag + "/" + filename, "-o", str(partial)], check=True)
            partial.replace(archive)
        if digest(archive) != sha:
            raise ValueError(f"Source checksum mismatch: {archive}")
        out = OUT / model.lower()
        out.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory() as tmp:
            with ZipFile(archive) as z:
                z.extractall(tmp)
            src = next(Path(tmp).glob("*/package.xml")).parent
            package = Path(tmp) / ("xynova_" + model.lower())
            package.mkdir()
            for name in ("LICENSE", "NOTICE", "CMakeLists.txt", "package.xml", "launch", "config", "meshes", "urdf"):
                source = src / name
                if source.is_dir():
                    shutil.copytree(source, package / name)
                else:
                    shutil.copyfile(source, package / name)
            repairs = [repair(src, package, *item) for item in REPAIRS[model]]
            info = dict(model=model, tag=tag, release=release + "/tag/" + tag, archive=filename,
                        sha256=sha, repairs=repairs, changes="URDF unchanged. Three damaged STL blocks across the two packages restored from the matching release USD. Blender/GLB use indexed meshes, authored studio finishes and joint controllers.")
            (package / "PROVENANCE.json").write_text(json.dumps(info, indent=2) + "\n")
            for name in ("PROVENANCE.json", "LICENSE", "NOTICE"):
                shutil.copyfile(package / name, out / name)
            for urdf in (package / "urdf").glob("*.urdf"):
                shutil.copyfile(urdf, out / urdf.name)
                for mesh in ET.parse(urdf).findall(".//mesh"):
                    assert (package / mesh.get("filename").split("/", 3)[-1]).is_file()
            for stl in (package / "meshes").rglob("*.STL"):
                for face in struct.iter_unpack("<12fH", stl.read_bytes()[84:]):
                    assert all(math.isfinite(x) and abs(x) < 1 for x in face[3:12]), stl
            with ZipFile(out / "urdf.zip", "w", ZIP_DEFLATED) as z:
                for path in sorted(package.rglob("*")):
                    if path.is_file():
                        z.write(path, path.relative_to(package.parent))
            subprocess.run(["blender", "-b", "--factory-startup", "--python-exit-code", "1", "-P",
                            str(Path(__file__).with_name("build_blender.py")), "--", str(package), str(out)], check=True)
            for path in (out / f"{model.lower()}-{side}.glb" for side in ("left", "right")):
                add_clips(path)


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve())
