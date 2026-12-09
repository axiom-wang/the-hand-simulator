"""bins.glb: node `bin_tote`, light-grey plastic tote, open top, W x H x D outer (W 220 mm along x, D along z), wall 3 mm,
floor 3 mm, origin at the outer bottom centre.

    blender -b --factory-startup --python-exit-code 1 -P tools/xynova/industrial/asset_bins.py -- [H_mm]

Size source: `bins.tote.outerSizeMm` ([w, H, d]) in public/xynova/industrial/synca-industrial.json when that file exists
(the Synca planner writes it); an explicit H_mm argument overrides H only; if neither exists H = 90 mm and D = 220 mm.

The inside floor is a flat plane at y = 3 mm. The floor ribs are on the underside only: a rib grid stands on y = 0 and
the panel between the ribs is recessed 2 mm, so nothing goes below the origin plane and the planner's 3 mm floor box
still matches the inside floor exactly. Straight walls with 10 mm rounded vertical corners (no draft, no rim lip), so the
tote never exceeds its outer box.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import asset_lib as L  # noqa: E402

WALL, FLOOR, R = .003, .003, .010


def tote_size():
    w, h, d, src = .220, .090, .220, "fallback (JSON missing)"
    path = L.OUT / "synca-industrial.json"
    if path.exists():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            ow, oh, od = data["bins"]["tote"]["outerSizeMm"]
            w, h, d, src = ow / 1000, oh / 1000, od / 1000, "synca-industrial.json bins.tote.outerSizeMm"
        except Exception as exc:  # unreadable (e.g. encrypted) or not written yet
            src = f"fallback (JSON unreadable: {exc!r})"
    a = L.args()
    if a:
        h, src = float(a[0]) / 1000, src + f"; H overridden by argument {a[0]} mm"
    return w, h, d, src


def build(w, h, d):
    L.new_scene()
    p = L.Parts()
    outer = L.rrect(0, 0, w, d, R)
    inner = L.rrect(0, 0, w - 2 * WALL, d - 2 * WALL, R - WALL)
    p.ring("plastic", outer, inner, 0, h)
    # floor panel: inner outline plus 1.5 mm into the wall, 2..3 mm high -> flat inside floor at y = 3 mm
    p.prism("plastic", L.rrect(0, 0, w - 2 * WALL + .003, d - 2 * WALL + .003, R - WALL + .0015), .002, FLOOR)
    # underside ribs (y 0 .. 2.5 mm), 6 mm wide
    for z in (-.06, 0., .06):
        p.box("plastic", -w / 2 + .0015, w / 2 - .0015, 0, .0025, z - .003, z + .003)
    for x in (-.075, 0., .075):
        p.box("plastic", x - .003, x + .003, 0, .0025, -d / 2 + .0015, d / 2 - .0015)
    p.make("bin_tote")


def main():
    w, h, d, src = tote_size()
    L.log("bins", "outer W x H x D (mm)", w * 1000, h * 1000, d * 1000, "from", src)
    build(w, h, d)
    L.finish_asset("bins", "bins.glb", extra=dict(
        toteOuterMm=[round(w * 1000, 1), round(h * 1000, 1), round(d * 1000, 1)], sizeSource=src, wallMm=3, floorMm=3,
        notes=dict(origin="outer bottom centre; W along x, D along z; open top",
                   underside="rib grid on y = 0 (2.5 mm tall), panel between ribs recessed 2 mm; inside floor flat at y = 3 mm")))


main()
