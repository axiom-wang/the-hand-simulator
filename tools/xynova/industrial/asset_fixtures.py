"""fixtures.glb: test_rig (stand that clamps a Flex 2 forearm, hand straight up) and crate (white shipping crate, hinged lid).

    blender -b --factory-startup --python-exit-code 1 -P tools/xynova/industrial/asset_fixtures.py

Both top-level nodes sit at the file origin (overlapping, like workpieces.glb); use asset(file, name) to pick one.

test_rig   origin at the foot of the stand on the floor. Child empty `mount_flex2` = pose of the Flex 2 rig origin
           (the rear end of the forearm, forearm and hand pointing +Y), identity rotation. The forearm (base_link
           is ~0.09 x 0.08 m, ~0.2 m long, centred at x = +0.004) goes through the collar, so the hand clears it.
           Extra child `test_lamp`: small lens on the column the planner can recolour (material `test_lamp`).
crate      origin at the bottom centre on the floor, front = +Z. Inside 0.25 (x) x 0.25 (y) x 0.60 (z) m: the Flex 2
           lies along z. Child `crate_lid` has its origin on the back hinge edge (0, 0.30, -0.325); the lid extends
           toward +Z from it. Rotating `crate_lid` about its local X by a NEGATIVE angle opens it (-110 deg is fully open).
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import asset_lib as L  # noqa: E402

MOUNT_Y = .45
OX = .004                      # forearm centre in x
HX, HZ, CW = .065, .06, .03    # collar opening half sizes, collar wall
LID_ORIGIN = (0., .30, -.325)


def test_rig():
    p = L.Parts()
    p.box("grey", -.18, .18, 0, .03, -.15, .15, bevel=.004)                      # foot plate
    p.box("graphite", -.17, -.13, 0, .004, -.14, -.10)                          # rubber feet are just pads
    p.box("graphite", .13, .17, 0, .004, .10, .14)
    p.box("steel", OX - .03, OX + .03, .03, MOUNT_Y - .03, -.03, .03, bevel=.003)  # column
    p.box("steel", OX - .05, OX + .05, .03, .05, -.05, .05, bevel=.003)          # column foot flange
    p.box("white", OX - HX - CW, OX + HX + CW, MOUNT_Y - .03, MOUNT_Y, -HZ - CW, HZ + CW, bevel=.003)  # seat plate
    y0, y1 = MOUNT_Y, MOUNT_Y + .08
    p.box("grey", OX - HX - CW, OX - HX, y0, y1, -HZ - CW, HZ + CW, bevel=.003)   # collar, four sides
    p.box("grey", OX + HX, OX + HX + CW, y0, y1, -HZ - CW, HZ + CW, bevel=.003)
    p.box("grey", OX - HX, OX + HX, y0, y1, -HZ - CW, -HZ, bevel=.003)
    p.box("grey", OX - HX, OX + HX, y0, y1, HZ, HZ + CW, bevel=.003)
    ym = (y0 + y1) / 2
    # thumbscrews: rod through the collar wall (stops short of the forearm), knob outside
    p.cyl("steel", (OX + HX + CW / 2, ym, 0), .006, .04, "x", 12)
    p.cyl("graphite", (OX + HX + CW + .008, ym, 0), .017, .016, "x", 20)
    p.cyl("steel", (OX - HX - CW / 2, ym, 0), .006, .04, "x", 12)
    p.cyl("graphite", (OX - HX - CW - .008, ym, 0), .017, .016, "x", 20)
    p.cyl("steel", (OX, ym, HZ + CW / 2), .006, .04, "z", 12)
    p.cyl("graphite", (OX, ym, HZ + CW + .008), .017, .016, "z", 20)
    p.box("graphite", OX - .03, OX + .03, .26, .34, .03, .042, bevel=.003)         # lamp plate on the column front
    rig = p.make("test_rig")
    L.empty("mount_flex2", (0, MOUNT_Y, 0), parent=rig, size=.06)
    lens = L.Parts()
    lens.cyl("plate", (OX, .30, .0435), .022, .003, "z", 24)
    lamp = lens.make("test_lamp", (OX, .30, .0435), rig)
    lamp.data.materials[0] = L.material("plate", "test_lamp")  # own material so the deck can recolour the lens
    return rig


def crate():
    p = L.Parts()
    # skids, floor, walls (inside 0.25 x 0.25 x 0.60, floor top at y = 0.05)
    for x in (-.10, .10):
        p.box("grey", x - .02, x + .02, 0, .03, -.32, .32, bevel=.003)
    p.box("white", -.145, .145, .03, .05, -.32, .32, bevel=.003)
    p.box("white", -.145, -.125, .05, .30, -.32, .32, bevel=.003)
    p.box("white", .125, .145, .05, .30, -.32, .32, bevel=.003)
    p.box("white", -.125, .125, .05, .30, .30, .32, bevel=.003)
    p.box("white", -.125, .125, .05, .30, -.32, -.30, bevel=.003)
    # battens on the sides and ends (light grey)
    for z in (-.22, 0., .22):
        p.box("grey", .145, .15, .05, .30, z - .02, z + .02)
        p.box("grey", -.15, -.145, .05, .30, z - .02, z + .02)
    for y in (.11, .24):
        p.box("grey", -.125, .125, y - .02, y + .02, .32, .325)
        p.box("grey", -.125, .125, y - .02, y + .02, -.325, -.32)
    # front latch half on the body
    p.box("steel", -.02, .02, .22, .29, .32, .33, bevel=.002)
    crate_obj = p.make("crate")

    lid = L.Parts()
    lid.box("white", -.15, .15, .30, .32, -.325, .325, bevel=.003)
    for x in (-.085, .085):
        lid.box("grey", x - .015, x + .015, .32, .326, -.30, .30)
    for x in (-.11, .11):
        lid.cyl("steel", (x, .30, -.325), .009, .06, "x", 16)               # hinge barrels on the pivot line
    lid.box("steel", -.02, .02, .27, .325, .325, .335, bevel=.002)          # latch half on the lid
    lid_obj = lid.make("crate_lid", LID_ORIGIN, crate_obj)
    return crate_obj, lid_obj


def main():
    L.new_scene()
    test_rig()
    crate()
    L.finish_asset("fixtures", "fixtures.glb", extra=dict(
        notes=dict(
            test_rig=f"origin on the floor at the stand foot; mount_flex2 at (0, {MOUNT_Y}, 0), identity rotation "
                     "(Flex 2 rig origin = rear end of the forearm, hand toward +Y). Collar opening "
                     f"{2 * HX:.3f} x {2 * HZ:.3f} m centred at x = {OX} around the ~0.09 x 0.08 m forearm. Hand top at "
                     f"about y = {MOUNT_Y + .40:.2f} m.",
            crate="outer 0.30 x 0.32 x 0.65 m, inside 0.25 x 0.25 x 0.60 m (x, y, z), floor top at y = 0.05; the hand "
                  "lies along z. crate_lid origin at (0, 0.30, -0.325); open by rotation about local X = -110 deg "
                  "(radians -1.92); lid extends toward +Z from the hinge; closed = identity.")))


main()
