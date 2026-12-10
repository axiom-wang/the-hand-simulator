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
    walls = None
    path = L.OUT / "synca-industrial.json"
    if path.exists():
        try:
            tote = json.loads(path.read_text(encoding="utf-8"))["bins"]["tote"]
            ow, oh, od = tote["outerSizeMm"]
            w, h, d, src = ow / 1000, oh / 1000, od / 1000, "synca-industrial.json bins.tote.outerSizeMm"
            if "wallHeightMm" in tote:
                walls = {k: v / 1000 for k, v in tote["wallHeightMm"].items()}
                src += " + wallHeightMm"
        except Exception as exc:  # unreadable (e.g. encrypted) or not written yet
            src = f"fallback (JSON unreadable: {exc!r})"
    a = L.args()
    if a:
        h, src = float(a[0]) / 1000, src + f"; H overridden by argument {a[0]} mm"
    walls = {k: min(v, h) for k, v in (walls or dict(px=h, nx=h, py=h, ny=h)).items()}
    return w, h, d, walls, src


def top_heights(outer, w, d, walls):
    """Top height per outline point. End walls (px = +x, nx = -x) are flat; the side walls (py = -z, ny = +z) slope
    linearly from the px height at +x to the nx height at -x, never above the wall's own height."""
    out = []
    for x, z in outer:
        if abs(x) >= w / 2 - 1e-6 and abs(z) <= d / 2 - R + 1e-6:
            out.append(walls["px"] if x > 0 else walls["nx"])
        else:
            t = (x + w / 2) / w
            slope = walls["nx"] + (walls["px"] - walls["nx"]) * t
            out.append(min(walls["py"] if z < 0 else walls["ny"], slope))
    return out


def build(w, h, d, walls):
    L.new_scene()
    p = L.Parts()
    outer = L.rrect(0, 0, w, d, R)
    inner = L.rrect(0, 0, w - 2 * WALL, d - 2 * WALL, R - WALL)
    p.ring_var("plastic", outer, inner, 0, top_heights(outer, w, d, walls))
    # floor panel: inner outline plus 1.5 mm into the wall, 2..3 mm high -> flat inside floor at y = 3 mm
    p.prism("plastic", L.rrect(0, 0, w - 2 * WALL + .003, d - 2 * WALL + .003, R - WALL + .0015), .002, FLOOR)
    # underside ribs (y 0 .. 2.5 mm), 6 mm wide
    for z in (-.06, 0., .06):
        p.box("plastic", -w / 2 + .0015, w / 2 - .0015, 0, .0025, z - .003, z + .003)
    for x in (-.075, 0., .075):
        p.box("plastic", x - .003, x + .003, 0, .0025, -d / 2 + .0015, d / 2 - .0015)
    p.make("bin_tote")


def main():
    w, h, d, walls, src = tote_size()
    L.log("bins", "outer W x H x D (mm)", w * 1000, h * 1000, d * 1000, walls, "from", src)
    build(w, h, d, walls)
    L.finish_asset("bins", "bins.glb", extra=dict(
        toteOuterMm=[round(w * 1000, 1), round(h * 1000, 1), round(d * 1000, 1)], sizeSource=src, wallMm=3, floorMm=3,
        wallHeightMm={k: round(v * 1000, 1) for k, v in walls.items()},
        wallTopRule="px/nx flat; side walls (py at -z, ny at +z) slope from the px height at +x to the nx height at -x, "
                    "capped at the wall's own height",
        notes=dict(origin="outer bottom centre; W along x, D along z; open top",
                   underside="rib grid on y = 0 (2.5 mm tall), panel between ribs recessed 2 mm; inside floor flat at y = 3 mm")))


main()
