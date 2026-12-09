"""machine.glb: neutral machining-centre-like enclosure, 1.40 W x 1.75 H x 1.50 D m, origin at floor centre, front = +Z.

    blender -b --factory-startup --python-exit-code 1 -P tools/xynova/industrial/asset_machine.py

Nodes: machine (enclosure, interior, table, overhead spindle head, operator panel) with children
  machine_door     vertical sliding door; origin = bottom centre of the door in its CLOSED position (in machine
                   coordinates (-0.05, 0.48, 0.73)). Open it by adding `travel` (custom property, metres) to its local Y.
                   It slides up into the solid upper fascia, so the open door is hidden.
  machine_fixture  small vise-like clamp on the work table; origin = seat centre (the point where a workpiece's
                   bottom centre goes), local +Y up.
Generic shapes, no brand marks, no orange.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import asset_lib as L  # noqa: E402

TRAVEL = .62
DOOR_ORIGIN = (-.05, .48, .73)
FIXTURE_ORIGIN = (-.05, .532, .30)


def build():
    L.new_scene()
    p = L.Parts()
    # base and shell
    p.box("graphite", -.66, .66, 0, .10, -.71, .71, bevel=.004)
    p.box("white", -.70, .70, .10, .16, -.75, .75, bevel=.003)
    p.box("white", -.70, -.66, .16, 1.75, -.75, .69, bevel=.003)        # left wall
    p.box("white", .66, .70, .16, 1.75, -.75, .69, bevel=.003)          # right wall
    p.box("white", -.66, .66, .16, 1.75, -.75, -.71, bevel=.003)        # back wall
    p.box("white", -.66, .66, 1.69, 1.75, -.71, .69, bevel=.003)        # roof
    # front: pillars, sill, upper fascia (the door parks inside the fascia)
    p.box("white", -.70, -.45, .10, 1.75, .69, .75, bevel=.004)
    p.box("white", .35, .70, .10, 1.75, .69, .75, bevel=.004)
    p.box("white", -.45, .35, .10, .50, .69, .75, bevel=.003)
    p.box("white", -.45, .35, 1.10, 1.75, .63, .75, bevel=.004)
    # interior liners
    p.box("steel", -.66, .66, .16, .175, -.71, .69)
    p.box("grey", -.66, .66, .175, 1.69, -.71, -.705)
    p.box("grey", -.66, -.655, .175, 1.69, -.705, .69)
    p.box("grey", .655, .66, .175, 1.69, -.705, .69)
    p.box("grey", -.655, .655, 1.685, 1.69, -.705, .69)
    # work table
    p.box("steel", -.30, .20, .175, .48, 0.0, .60, bevel=.004)
    p.box("graphite", -.32, .22, .48, .50, -.02, .62, bevel=.004)
    # overhead arm and spindle head over the fixture
    p.box("grey", -.20, .10, 1.50, 1.66, -.70, .40, bevel=.006)
    p.cyl("grey", (-.05, 1.375, .30), .075, .25, "y", 28)
    p.cyl("steel", (-.05, 1.165, .30), .04, .17, "y", 24, r2=.02)
    # operator panel on the right pillar
    p.box("graphite", .40, .65, .95, 1.40, .75, .80, bevel=.006)
    p.box("glass", .42, .63, 1.12, 1.37, .80, .802)
    for i in range(5):
        p.cyl("steel", (.44 + i * .04, 1.03, .804), .012, .008, "z", 16)
    machine = p.make("machine")

    # door
    d = L.Parts()
    d.box("grey", -.445, .345, .48, 1.12, .715, .745, bevel=.003)
    d.box("glass", -.34, .24, .62, 1.00, .745, .7465)
    d.box("steel", -.15, .05, .50, .53, .745, .775, bevel=.003)
    for x in (-.14, .04):
        d.box("steel", x - .008, x + .008, .505, .525, .745, .775)
    door = d.make("machine_door", DOOR_ORIGIN, machine)
    door["travel"] = TRAVEL
    door["travelAxis"] = "local +Y (metres, closed -> open)"

    # fixture
    f = L.Parts()
    f.box("graphite", -.17, .07, .50, .53, .18, .42, bevel=.003)
    f.box("grey", -.085, -.015, .53, .532, .265, .335)
    f.box("steel", -.12, -.085, .53, .60, .22, .38, bevel=.002)
    f.box("steel", -.015, .02, .53, .60, .22, .38, bevel=.002)
    f.cyl("steel", (.045, .565, .30), .008, .05, "x", 16)
    f.cyl("graphite", (.078, .565, .30), .016, .016, "x", 20)
    f.make("machine_fixture", FIXTURE_ORIGIN, machine)


def main():
    build()
    L.finish_asset("machine", "machine.glb", extra=dict(
        doorTravelM=TRAVEL,
        notes=dict(
            origin="floor, centre of the footprint; front faces +Z; enclosure 1.40 x 1.75 x 1.50 m",
            machine_door=f"slides along local +Y by `travel` = {TRAVEL} m (custom property, glTF extra). Closed origin "
                         f"(machine frame) {list(DOOR_ORIGIN)}; open origin y = {DOOR_ORIGIN[1] + TRAVEL:.2f}. Opening is "
                         "x -0.45..0.35, y 0.50..1.10 (0.80 x 0.60 m).",
            machine_fixture=f"origin = seat centre at {list(FIXTURE_ORIGIN)} in machine frame; jaws are 70 mm apart "
                            "(along x), seat 70 mm wide along z; place a workpiece with its bottom centre at the origin.")))


main()
