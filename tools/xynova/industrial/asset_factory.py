"""factory.glb: abstract white architectural-model factory hall (90 x 60 m, one storey), roof as its own node, plus a 1.75 m
scale figure. Run:

    blender -b --factory-startup --python-exit-code 1 -P tools/xynova/industrial/asset_factory.py -- [norender]

Frame (glTF, Y up): hall centred on x = z = 0, floor at y = 0, door in the +Z wall. Not modelled on any real plant.
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy  # noqa: E402

import asset_common as C  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
LX, LY, WALL_H, T = 90.0, 60.0, 9.0, .4          # hall length (x), depth (Blender y = glTF -z), wall height, wall thickness
DOOR_W, DOOR_H = 14.0, 7.0


def build():
    C.reset_scene()
    mats = C.make_materials()
    root = C.empty("factory", display="PLAIN_AXES", size=1)

    # ---- hall: plinth, floor, walls, door lintel, pilasters, window panels, entrance canopy
    h = C.MB(mats)
    x0, x1, y0, y1 = -LX / 2, LX / 2, -LY / 2, LY / 2  # y0 is the front (glTF +Z)
    h.box_between((x0 - 3, y0 - 6, -.4), (x1 + 3, y1 + 3, 0), "grey")          # site plinth, top at the floor level
    h.box_between((x0, y1 - T, 0), (x1, y1, WALL_H), "white")                  # back wall (y = +30)
    h.box_between((x0, y0, 0), (x0 + T, y1 - T, WALL_H), "white")              # left wall
    h.box_between((x1 - T, y0, 0), (x1, y1 - T, WALL_H), "white")              # right wall
    h.box_between((x0 + T, y0, 0), (-DOOR_W / 2, y0 + T, WALL_H), "white")     # front wall, left of the door
    h.box_between((DOOR_W / 2, y0, 0), (x1 - T, y0 + T, WALL_H), "white")      # front wall, right of the door
    h.box_between((-DOOR_W / 2, y0, DOOR_H), (DOOR_W / 2, y0 + T, WALL_H), "white")  # lintel
    h.box_between((-DOOR_W / 2 - 1.5, y0 - 3, DOOR_H + .3), (DOOR_W / 2 + 1.5, y0, DOOR_H + .6), "grey")  # canopy slab
    # pilasters, proud of the outer faces
    for x in (-40, -30, -20, -12, 12, 20, 30, 40):
        h.box_between((x - .3, y0 - .3, 0), (x + .3, y0, WALL_H), "white")
    for x in range(-40, 41, 10):
        h.box_between((x - .3, y1, 0), (x + .3, y1 + .3, WALL_H), "white")
    for y in (-20, -10, 0, 10, 20):
        h.box_between((x0 - .3, y - .3, 0), (x0, y + .3, WALL_H), "white")
        h.box_between((x1, y - .3, 0), (x1 + .3, y + .3, WALL_H), "white")
    # window panels (light grey, slightly proud)
    for x in (-35, -25, 25, 35):
        h.box_between((x - 3, y0 - .08, 4.2), (x + 3, y0, 6.6), "grey")
    for x in range(-35, 36, 10):
        h.box_between((x - 3, y1, 4.2), (x + 3, y1 + .08, 6.6), "grey")
    for y in (-15, -5, 5, 15):
        h.box_between((x0 - .08, y - 3, 4.2), (x0, y + 3, 6.6), "grey")
        h.box_between((x1, y - 3, 4.2), (x1 + .08, y + 3, 6.6), "grey")
    hall = h.to_object("factory_hall", parent=root)

    # ---- roof: one slab with two raised roof monitors
    r = C.MB(mats)
    r.box_between((x0 - 1, y0 - 1, WALL_H), (x1 + 1, y1 + 1, WALL_H + .6), "white")
    for y in (-10, 10):
        r.box_between((-30, y - 4, WALL_H + .6), (30, y + 4, WALL_H + 2.2), "white")
        r.box_between((-30, y - 4.08, WALL_H + 1.1), (30, y - 4, WALL_H + 1.9), "grey")  # glazing band on the monitor faces
        r.box_between((-30, y + 4, WALL_H + 1.1), (30, y + 4.08, WALL_H + 1.9), "grey")
    roof = r.to_object("factory_roof", parent=root)

    # ---- scale figure: neutral 1.75 m human in front of the door, facing the building
    f = C.MB(mats)
    C.build_human(f, C.HUMAN_SPECS["a"])
    fig = f.to_object("scale_figure", loc=(-10, y0 - 4.5, 0))
    fig.rotation_euler = (0, 0, math.pi)
    return hall, roof, fig


def main():
    hall, roof, fig = build()
    C.OUT.mkdir(parents=True, exist_ok=True)
    path = C.OUT / "factory.glb"
    C.export_glb(path)
    rep = C.glb_report(path)
    rep["triBudget"] = 20000
    C.write_report("factory", rep)
    print("[factory]", {k: v["triangles"] for k, v in rep["nodes"].items()}, rep["totalTriangles"])
    for k, v in rep["nodes"].items():
        print("[factory]", k, v.get("boundsMin"), v.get("boundsMax"))
    if "norender" not in ARGS:
        C.DOCS.mkdir(parents=True, exist_ok=True)
        C.render_preview(C.DOCS / "industrial-factory.png", (-95, -105, 55), (0, -2, 4), lens=36, floor_size=200, floor_z=-.45)


main()
