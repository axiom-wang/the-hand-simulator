"""Refresh the portable catalog after FK, contact, and studio validation."""
import hashlib
import json
from pathlib import Path

root = Path(__file__).resolve().parents[2] / "public/xynova"
report = json.loads((root / "validation.json").read_text())


def manifest(folder):
    files = {}
    for path in sorted(folder.iterdir()):
        if path.is_file():
            with path.open("rb") as f:
                files[path.name] = dict(bytes=path.stat().st_size, sha256=hashlib.file_digest(f, "sha256").hexdigest())
    return files


catalog = dict(schemaVersion=1, validation="validation.json", models={})
for name in ("flex2", "prima1", "synca"):
    folder = root / name
    provenance = json.loads((folder / "PROVENANCE.json").read_text())
    model = dict(release=provenance["release"], urdfPackage=f"{name}/urdf.zip",
                 provenance=f"{name}/PROVENANCE.json", sides={}, files={})
    for side in (("right",) if name == "synca" else ("left", "right")):
        stem = f"{name}-{side}"
        config = json.loads((folder / (stem + ".json")).read_text())
        model["sides"][side] = dict(urdf=name + "/" + config["urdf"], glb=f"{name}/{stem}.glb",
                                    fullResolution=f"{name}/{stem}.reference.glb", blender=f"{name}/{stem}.blend",
                                    control=f"{name}/{stem}.json", triangles=report[stem]["triangles"])
    model["sides"]["right"]["studio"] = f"studio/{name}.json"
    model["files"] = manifest(folder)
    catalog["models"][name] = model
studio = root / "studio"
catalog["studio"] = dict(
    preview="../xynova.html?studio", units=dict(length="m", angle="rad"), background=dict(floor="#DCDCDA",behindModel="#DCDCDA",top="#F3F2EF"), accent="#FF5A1F",
    internals=dict(classification="illustrative", nodePrefix="illustrative_", source="principle diagrams, no production CAD"),
    sensorGuides="illustrative, configurable", timing="visual choreography",
    clips={m: list(json.loads((studio / (m + ".json")).read_text())["clips"]) for m in catalog["models"]},
    appearance=dict(flex2="studio/flex2-cover.glb",synca="studio/flex2-cover.glb",prima1="studio/prima1-cover.glb",
                    flex2Finish="white knit",prima1Finish="satin graphite",basis="product manual covers, visual interpretation"),
    props=sorted({c["prop"]+".glb" for m in catalog["models"] for c in json.loads((studio/(m+".json")).read_text())["clips"].values() if "prop" in c}),
    files=manifest(studio),
)
(root / "catalog.json").write_text(json.dumps(catalog, indent=2) + "\n")
