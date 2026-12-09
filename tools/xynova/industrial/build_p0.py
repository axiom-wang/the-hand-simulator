"""Industrial deck P0 assets. Run with Blender 5.x in the background:

    blender -b --factory-startup --python-exit-code 1 -P tools/xynova/industrial/build_p0.py -- [wp] [flex] [synca]

wp    -> public/xynova/industrial/workpieces.glb
flex  -> public/xynova/industrial/flex2-industrial.json   (grasp_wp_*, grasp_miss, grasp_retry)
synca -> public/xynova/industrial/synca-industrial.json   (bin_sort_wp_*, bins)
Each stage also merges its results into public/xynova/industrial/validation.json.
"""
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy  # noqa: E402

import workpieces as W  # noqa: E402
from p0lib import OUT, make_hull, write_json  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
STAGES = set(args) or {"wp", "flex", "synca"}
COPYRIGHT = "Copyright 2026 Hangzhou Xynova Technology Co., Ltd. | industrial deck asset"


def log(*a):
    print("[p0]", *a, flush=True)


def validation():
    path = OUT / "validation.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def main():
    t0 = time.time()
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    OUT.mkdir(parents=True, exist_ok=True)
    info = W.build()
    for n, i in info.items():
        log(n, "tris", i["triangles"], "bounds", i["boundsMm"])
    if "wp" in STAGES:
        bpy.ops.export_scene.gltf(filepath=str(OUT / "workpieces.glb"), export_format="GLB", export_apply=True,
                                  export_yup=True, export_animations=False, export_extras=False,
                                  export_copyright=COPYRIGHT)
        v = validation()
        v["workpieces"] = {n: dict(triangles=i["triangles"], boundsMm=i["boundsMm"], sizeMm=i["sizeMm"],
                                   collisionParts=len(i["parts"])) for n, i in info.items()}
        write_json(OUT / "validation.json", v)
    hulls = {n: [make_hull(p, spacing=.001) for p in i["parts"]] for n, i in info.items()}
    coarse = {n: [make_hull(p, spacing=.003) for p in i["parts"]] for n, i in info.items()}
    if "flex" in STAGES:
        import grasps
        grasps.build_flex(hulls, coarse, info, log)
    if "synca" in STAGES:
        import binsort
        binsort.build_synca(hulls, coarse, info, log)
    log("done in", round(time.time() - t0, 1), "s")


main()
