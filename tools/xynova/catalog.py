"""Refresh the catalog after a successful build and independent validation."""
import hashlib
import json
from pathlib import Path

root = Path(__file__).resolve().parents[2] / "public/xynova"
report = json.loads((root/"validation.json").read_text())
catalog = dict(schemaVersion=1, validation="validation.json", models={})
for name in ("flex2", "prima1"):
    folder = root / name
    provenance = json.loads((folder/"PROVENANCE.json").read_text())
    model = dict(release=provenance["release"], urdfPackage=f"{name}/urdf.zip",
                 provenance=f"{name}/PROVENANCE.json", sides={}, files={})
    for side in ("left","right"):
        stem = f"{name}-{side}"
        model["sides"][side] = dict(urdf=f"{name}/xynova_{name}_{side}.urdf",
                                    glb=f"{name}/{stem}.glb", fullResolution=f"{name}/{stem}.reference.glb",
                                    blender=f"{name}/{stem}.blend", control=f"{name}/{stem}.json",
                                    triangles=report[stem]["triangles"])
    for path in sorted(folder.iterdir()):
        with path.open("rb") as f:
            model["files"][path.name]=dict(bytes=path.stat().st_size, sha256=hashlib.file_digest(f,"sha256").hexdigest())
    catalog["models"][name] = model
(root/"catalog.json").write_text(json.dumps(catalog,indent=2)+"\n")
