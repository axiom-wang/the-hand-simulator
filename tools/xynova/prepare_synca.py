"""Build the right assembly from the separately licensed simulation release."""
import hashlib
import json
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from animate_glb import add_clips

release = "https://github.com/xynova-tech/Synca-XFS/releases"
filename = "Synca_XFS_URDF_V1.0.4.zip"
sha = "38d39c39fd5493b4441037e883b5db37f21c3ea1fb7f8db41276f3a21b36ca87"
out = Path(__file__).resolve().parents[2] / "public/xynova/synca"
archive = Path(sys.argv[1])
if not archive.exists():
    subprocess.run(["curl", "-fL", "--retry", "3", release + "/download/URDF-V1.0.4/" + filename, "-o", str(archive)], check=True)
assert hashlib.sha256(archive.read_bytes()).hexdigest() == sha
with ZipFile(archive) as source, tempfile.TemporaryDirectory() as tmp:
    package = Path(tmp) / "xynova_arm_hand_urdf"
    urdf = "urdf/right_arm_hand.urdf"
    prefix, = [n[:-len(urdf)] for n in source.namelist() if n.endswith(urdf)]
    robot = ET.fromstring(source.read(prefix + urdf))
    assert b"Apache" in source.read(prefix + "LICENSE") and b"Apache" in source.read(prefix + "NOTICE")
    out.mkdir(exist_ok=True)
    paths = {e.get("filename").split("/", 3)[3] for e in robot.findall(".//mesh")}
    for name in sorted(paths | {urdf, "package.xml", "LICENSE", "NOTICE"}):
        path = package / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(source.read(prefix + name))
    for name in (urdf, "LICENSE", "NOTICE"):
        (out / Path(name).name).write_bytes((package / name).read_bytes())
    info = dict(release=release + "/tag/URDF-V1.0.4", archive=filename, sha256=sha,
                sourcePackage=package.name, sourceURDF=urdf,
                assembly="Official complete right_arm_hand.urdf including arm_hand_connect_joint, unchanged.",
                license="Simulation package LICENSE and NOTICE: Apache-2.0. package.xml lists MIT. Repository SDK license is separate.",
                changes="Right URDF and referenced meshes copied verbatim. Indexed and decimated GLB, authored PBR, controls and animation.")
    (out / "PROVENANCE.json").write_text(json.dumps(info, indent=2) + "\n")
    with ZipFile(out / "urdf.zip", "w", ZIP_DEFLATED) as dest:
        for path in sorted(package.rglob("*")):
            if path.is_file():
                dest.write(path, path.relative_to(package.parent))
    subprocess.run(["blender", "-b", "--factory-startup", "--python-exit-code", "1", "-P",
                    str(Path(__file__).with_name("build_blender.py")), "--", str(package), str(out)], check=True)
    add_clips(out / "synca-right.glb")
