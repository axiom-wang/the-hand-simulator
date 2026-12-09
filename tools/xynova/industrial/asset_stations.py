"""stations.glb: six generic station modules st_sort, st_load, st_insert, st_press, st_assemble, st_pack. Run:

    blender -b --factory-startup --python-exit-code 1 -P tools/xynova/industrial/asset_stations.py -- [norender]

Each module: ~1.2 x 1.2 m footprint, origin at the footprint centre on the floor, <= 1.6 m tall, one flat-shaded mesh made of
abutting boxes / cylinders (clean EdgesGeometry wireframes). Empty children (glTF Y up, names are identical in every module):
  mount  where a Synca arm base or a Flex 2 stands (centre of a light-grey pad on the table, x = -0.40 m, y = 0)
  work   where the workpiece goes
Static shapes only (insert / press show no success state). Generic machinery, no electronic parts, no brands.
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import asset_common as C  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
TT = .72                       # table top surface height
MOUNT = (-.40, 0.0)            # arm mount, table coordinates (x, y); table is 1.2 x 1.2 centred on the origin
SEG = 16


def table(s):
    """Steel-legged white table 1.2 x 1.2, rails, and the light-grey mount pad."""
    s.box_between((-.6, -.6, TT - .04), (.6, .6, TT), "white")
    for sx in (-1, 1):
        for sy in (-1, 1):
            s.box_between((sx * .55 - .025, sy * .55 - .025, 0), (sx * .55 + .025, sy * .55 + .025, TT - .04), "steel")
    for sy in (-1, 1):
        s.box_between((-.525, sy * .55 - .015, .15), (.525, sy * .55 + .015, .19), "steel")
    for sx in (-1, 1):
        s.box_between((sx * .55 - .015, -.525, .15), (sx * .55 + .015, .525, .19), "steel")
    s.box_between((MOUNT[0] - .12, MOUNT[1] - .12, TT), (MOUNT[0] + .12, MOUNT[1] + .12, TT + .008), "grey")
    return (MOUNT[0], MOUNT[1], TT + .008)


def tower(s, x, y, h=.35):
    """Status light tower: steel pole + white cap."""
    s.box_between((x - .015, y - .015, TT), (x + .015, y + .015, TT + h), "steel")
    s.cyl((x, y, TT + h + .035), .03, .07, "white", seg=12)


def st_sort(s):
    for y in (-.24, .24):                                       # two open totes
        s.hollow_box((.12, y, TT + .045), (.16, .22, .09), .01, "grey", "+z")
    for sy in (-1, 1):                                          # vision gantry over the gap between the totes
        s.box_between((.10, sy * .45 - .02, TT), (.14, sy * .45 + .02, 1.42), "steel")
    s.box_between((.10, -.43, 1.38), (.14, .43, 1.42), "steel")
    s.box_between((.07, -.04, 1.26), (.17, .04, 1.38), "white")  # camera body
    s.cyl((.12, 0, 1.235), .02, .05, "steel", seg=12)            # lens
    tower(s, .50, .45)
    return (.12, -.24, TT + .012)


def st_load(s):
    s.hollow_box((.25, 0, TT + .28), (.46, .56, .56), .02, "white", "-x")   # enclosure, open towards the arm
    s.box_between((.14, -.12, TT + .02), (.36, .12, TT + .05), "steel")      # fixture base
    s.box_between((.30, -.10, TT + .05), (.34, .10, TT + .11), "steel")      # fixed jaw
    s.box_between((.16, -.10, TT + .05), (.20, .10, TT + .11), "steel")      # moving jaw
    s.hollow_box((-.02, .42, TT + .02), (.20, .16, .04), .008, "grey", "+z")  # parts tray beside the entry
    s.cyl((.25, 0, TT + .56 + .045), .03, .09, "white", seg=12)              # beacon on the roof
    return (.25, 0, TT + .05)


def st_insert(s):
    s.box_between((.03, -.17, TT), (.37, .17, TT + .04), "grey")                       # fixture plate
    s.revolve([(.035, 0), (.07, 0), (.07, .03), (.035, .03)], (.20, 0, TT + .04), "white", seg=SEG)  # socket ring
    for y in (-.12, .12):
        s.cyl((.20, y, TT + .055), .01, .03, "steel", seg=12)                          # locating posts
    s.box_between((.175, .425, TT), (.225, .475, 1.35), "steel")                       # column
    s.box_between((.17, -.03, 1.22), (.23, .475, 1.28), "white")                       # cross arm over the socket
    s.cyl((.20, 0, 1.07), .03, .30, "white", seg=SEG)                                  # guide sleeve, clear gap below
    s.cyl((.20, 0, .915), .016, .01, "steel", seg=12)                                  # sleeve tip
    return (.20, 0, TT + .07)


def st_press(s):
    s.box_between((.02, -.20, TT), (.42, .20, TT + .04), "steel")                      # base plate
    s.box_between((.15, -.07, TT + .04), (.29, .07, TT + .10), "grey")                 # die block
    for y in (-.14, .14):
        s.box_between((.20, y - .02 - .0, TT + .04), (.24, y + .02, TT + .74), "steel")  # columns
    s.box_between((.12, -.20, TT + .74), (.32, .20, TT + .82), "white")                # top beam (top at 1.54 m)
    s.cyl((.22, 0, TT + .54), .03, .40, "steel", seg=SEG)                              # ram, hanging above the die
    s.cyl((.22, 0, TT + .32), .05, .04, "grey", seg=SEG)                               # press head
    s.box_between((.38, -.40, TT), (.52, -.26, TT + .12), "white")                     # control box
    return (.22, 0, TT + .10)


def st_assemble(s):
    c = (.20, 0)
    s.cyl((c[0], c[1], TT + .05), .30, .10, "steel", seg=24)                           # base drum
    s.cyl((c[0], c[1], TT + .115), .26, .03, "white", seg=24)                          # turntable disc
    for k in range(4):
        a = math.radians(k * 90)
        x, y = c[0] - .18 * math.cos(a), c[1] + .18 * math.sin(a)
        s.box_between((x - .04, y - .04, TT + .13), (x + .04, y + .04, TT + .16), "grey")   # fixture pockets
    s.box_between((.495, -.025, TT + .10), (.545, .025, TT + .66), "steel")            # back column
    s.box_between((.20, -.025, TT + .58), (.495, .025, TT + .66), "white")             # head arm
    s.cyl((.20, 0, TT + .50), .035, .16, "white", seg=SEG)                              # assembly head
    for y in (.46, .55):
        pass
    s.hollow_box((.18, .52, TT + .02), (.20, .12, .04), .008, "grey", "+z")             # parts feeder tray
    return (c[0] - .18, 0, TT + .16)


def st_pack(s):
    cx = -.02
    for sx in (-1, 1):                                          # conveyor stub along y: rails, belt, end rollers
        s.box_between((cx + sx * .06 + (0 if sx > 0 else -.03), -.33, TT + .03),
                      (cx + sx * .06 + (.03 if sx > 0 else 0), .33, TT + .10), "steel")
    s.box_between((cx - .06, -.30, TT + .06), (cx + .06, .30, TT + .08), "grey")
    for y in (-.33, .33):
        s.cyl((cx, y, TT + .06), .03, .12, "steel", seg=12, axis="x")
    for y in (-.30, .30):
        s.box_between((cx - .09, y - .02, TT), (cx + .09, y + .02, TT + .03), "steel")
    cc = (.35, 0)                                                # open carton with two raised flaps
    s.hollow_box((cc[0], cc[1], TT + .10), (.26, .34, .20), .01, "wood", "+z")
    for sy in (-1, 1):
        hinge = Vector((cc[0], cc[1] + sy * .17, TT + .20))
        M = Matrix.Translation(hinge) @ Matrix.Rotation(sy * math.radians(55), 4, "X") @ Matrix.Translation(-hinge)
        s.box((cc[0], cc[1] + sy * (.17 + .06), TT + .20 + .005), (.26, .12, .01), "wood", M=M)
    tower(s, .50, .50, .5)
    return (cc[0], cc[1], TT + .01)


STATIONS = {"st_sort": st_sort, "st_load": st_load, "st_insert": st_insert, "st_press": st_press,
            "st_assemble": st_assemble, "st_pack": st_pack}


def build():
    C.reset_scene()
    mats = C.make_materials()
    objs = {}
    for name, fn in STATIONS.items():
        s = C.MB(mats)
        mount = table(s)
        work = fn(s)
        obj = s.to_object(name)
        C.empty(f"mount.{name}", mount, obj, gltf_name="mount")
        C.empty(f"work.{name}", work, obj, gltf_name="work")
        objs[name] = obj
    return objs


def main():
    objs = build()
    C.OUT.mkdir(parents=True, exist_ok=True)
    path = C.OUT / "stations.glb"
    C.export_glb(path)
    rep = C.glb_report(path)
    rep["triBudgetPerModule"] = 12000
    for k, v in rep["nodes"].items():
        print("[stations]", k, v["triangles"], v.get("boundsMin"), v.get("boundsMax"), v.get("size"),
              [t["name"] for t in v["tree"]])
    C.write_report("stations", rep, dict(mountXZ="(-0.40, 0) from the footprint centre, on the pad top",
                                         tableTop=TT))
    if "norender" not in ARGS:
        for i, o in enumerate(objs.values()):
            o.location = ((i % 3) * 1.6, -(i // 3) * 1.6, 0)
        bpy.context.view_layer.update()
        C.DOCS.mkdir(parents=True, exist_ok=True)
        C.render_preview(C.DOCS / "industrial-stations.png", (3.4, -6.2, 3.6), (1.6, -.8, .75), lens=42, floor_size=14,
                         sun_energy=2.0)


if __name__ == "__main__":
    main()
