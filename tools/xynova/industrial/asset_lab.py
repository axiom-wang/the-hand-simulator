"""lab.glb: a generic lab bench for Prima 1 (node lab_bench) with three brand-free instruments as children. Run:

    blender -b --factory-startup --python-exit-code 1 -P tools/xynova/industrial/asset_lab.py -- [norender]

Frame (glTF, Y up): origin at the floor under the bench centre, bench 1.8 (x) x 0.75 (z), worktop surface at y = 0.90,
front (user side) towards +Z. Empty child mount_prima marks where the Prima 1 stands (worktop level, Y up).
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy  # noqa: E402

import asset_common as C  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
TOP = .90          # worktop surface height
LX, LY = 1.8, .75


def build():
    C.reset_scene()
    mats = C.make_materials()
    b = C.MB(mats)
    hx, hy = LX / 2, LY / 2
    # worktop (wood) and frame (steel)
    b.box_between((-hx, -hy, TOP - .04), (hx, hy, TOP), "wood")
    lx, ly = hx - .06, hy - .06
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.box_between((sx * lx - .025, sy * ly - .025, 0), (sx * lx + .025, sy * ly + .025, TOP - .04), "steel")
    ix, iy = lx - .025, ly - .025          # inner edges of the legs
    for sy in (-1, 1):                     # top rails along x
        b.box_between((-ix, sy * ly - .015, TOP - .09), (ix, sy * ly + .015, TOP - .04), "steel")
    for sx in (-1, 1):                     # top rails along y
        b.box_between((sx * lx - .015, -iy, TOP - .09), (sx * lx + .015, iy, TOP - .04), "steel")
    b.box_between((-ix, -iy, .18), (ix, iy, .21), "grey")                    # lower shelf
    # drawer cabinet under the right end
    cx0 = .25
    b.box_between((cx0, -iy, .21), (ix, iy, TOP - .09), "white")
    for i, z in enumerate((.21, .37, .53)):
        b.box_between((cx0 + .02, -iy - .012, z + .012), (ix - .02, -iy, z + .148), "grey")      # drawer front
        mx = (cx0 + ix) / 2
        b.box_between((mx - .07, -iy - .03, z + .07), (mx + .07, -iy - .012, z + .085), "steel")  # handle
    # back riser: two steel uprights and one wooden shelf
    for sx in (-1, 1):
        b.box_between((sx * lx - .025, hy - .08, TOP), (sx * lx + .025, hy - .03, 1.5), "steel")
    b.box_between((-hx + .06, hy - .30, 1.30), (hx - .06, hy - .03, 1.325), "wood")
    # Prima 1 pad on the worktop
    b.box_between((-.50, -.24, TOP), (.0, .14, TOP + .006), "grey")
    bench = b.to_object("lab_bench")
    C.empty("mount_prima", (-.25, -.05, TOP + .006), bench)

    # instrument 1: benchtop unit with a front panel and three knobs
    u = C.MB(mats)
    u.box_between((-.17, -.13, 0), (.17, .13, .13), "white")
    u.box_between((-.15, -.14, .02), (.15, -.13, .11), "grey")
    for x in (-.09, 0, .09):
        u.cyl((x, -.15, .065), .016, .02, "steel", seg=12, axis="y")
    C_unit = u.to_object("instr_bench_unit", bench, (.52, .17, TOP))

    # instrument 2: universal test stand (base plate, column, cross arm)
    t = C.MB(mats)
    t.box_between((-.10, -.125, 0), (.10, .125, .015), "steel")
    t.box_between((-.10, -.015, .015), (-.04, .015, .34), "steel")
    t.box_between((-.04, -.03, .28), (.14, .03, .32), "steel")
    t.box_between((.10, -.04, .20), (.14, .04, .28), "grey")               # clamp block below the arm
    C_stand = t.to_object("instr_test_stand", bench, (-.70, .15, TOP))

    # instrument 3: calibration weight set on a wooden tray
    w = C.MB(mats)
    w.box_between((-.11, -.07, 0), (.11, .07, .015), "wood")
    for i, (x, r, h) in enumerate(((-.07, .03, .05), (-.01, .025, .04), (.04, .02, .03), (.085, .014, .02))):
        w.cyl((x, 0, .015 + h / 2), r, h, "steel", seg=16)
    C_weights = w.to_object("instr_weight_set", bench, (.12, .22, TOP))
    return bench, (C_unit, C_stand, C_weights)


def main():
    bench, inst = build()
    C.OUT.mkdir(parents=True, exist_ok=True)
    path = C.OUT / "lab.glb"
    C.export_glb(path)
    rep = C.glb_report(path)
    rep["triBudget"] = 15000
    rep["perMesh"] = {o.name: C.tri_count(o) for o in (bench, *inst)}
    C.write_report("lab", rep)
    print("[lab]", rep["perMesh"], rep["totalTriangles"])
    for k, v in rep["nodes"].items():
        print("[lab]", k, v.get("boundsMin"), v.get("boundsMax"), [t["name"] for t in v["tree"]])
    if "norender" not in ARGS:
        C.DOCS.mkdir(parents=True, exist_ok=True)
        C.render_preview(C.DOCS / "industrial-lab.png", (1.9, -2.5, 1.7), (0, 0, .8), lens=40, floor_size=10, sun_energy=2.0)


if __name__ == "__main__":
    main()
