"""workbench.glb: stepped bench for the Synca bin-sort station. Origin on the floor at the bench footprint centre.

    blender -b --factory-startup --python-exit-code 1 -P tools/xynova/industrial/asset_workbench.py -- [key=value ...]

Arguments (all optional): top=<m> tote-bottom (upper step) height above the floor (default 0.82), offset=<m> tote
bottom above the Synca base (only used when the JSON is missing, default 0.20), inset=<m> how much smaller each tote
pedestal is than the tote outline per side (default 0.004), sweep=0 to skip the swept-volume check.

Inputs: public/xynova/industrial/synca-industrial.json -> bins.pick / bins.place (position = outer bottom centre of the
tote in the Synca base frame, glTF Y-up metres; rotation = yaw quaternion xyzw), bins.tote.outerSizeMm, and all clips for
the swept-volume check. If the file is missing the poses fall back to the planner's constants and the report says so.

Layout (why it is not one big top): the Synca arm sweeps close to the surface (elbow links come down to ~35 mm above
the base plane, 0.3 m to the side), so a full-width upper top at the tote level would be cut by the arm. Instead:
  * a lower mounting deck (light grey, 40 mm) is the work surface around the Synca base; its top is
    `top - (tote bottom height above the Synca base)`, so the Synca base sits on it exactly;
  * two white pedestals rise from the deck to the tote-bottom plane, one under each tote (the tote outline inset by
    `inset` per side), their top faces are exactly the tote bottoms;
  * steel square-tube legs, rails and a lower shelf underneath. Nothing else rises above the deck.
Children: mount_synca (deck top at the Synca axis, identity rotation), tote_pick, tote_place (outer bottom centre of each
tote, rotation = the JSON yaw).
"""
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np  # noqa: E402
from mathutils import Quaternion, Vector  # noqa: E402

import asset_lib as L  # noqa: E402

KV = dict(a.split("=", 1) for a in L.args() if "=" in a)
YT = float(KV.get("top", .82))
INSET = float(KV.get("inset", .004))
DECK_T = .04
LEG = .05
MARGIN = .07
BASE_REACH = .30     # deck extends at least this far from the Synca axis in every direction


def poses():
    path = L.OUT / "synca-industrial.json"
    if path.exists():
        try:
            b = json.loads(path.read_text(encoding="utf-8"))["bins"]
            return dict(pick=b["pick"], place=b["place"], toteMm=b["tote"]["outerSizeMm"], source="synca-industrial.json")
        except Exception as exc:
            L.log("workbench", "JSON unreadable, using fallback:", repr(exc))
    off, r = float(KV.get("offset", .20)), .50
    out = {}
    for key, (by, bx) in dict(pick=(.3133, -.4385), place=(-.2723, -.4651)).items():
        a = math.atan2(by, bx)
        out[key] = dict(position=[r * math.cos(a), off, -r * math.sin(a)],
                        rotation=[0, math.sin(a / 2), 0, math.cos(a / 2)])
    return dict(**out, toteMm=[220, 90, 220], source="FALLBACK (planner constants, JSON missing)")


def quat(q):
    return Quaternion((q[3], q[0], q[1], q[2]))


def build():
    P = poses()
    offs = [P[k]["position"][1] for k in ("pick", "place")]
    off = offs[0]
    assert abs(offs[0] - offs[1]) < .001, offs
    ym = YT - off
    tw, th, td = (v / 1000 for v in P["toteMm"])
    peds = {}
    for k in ("pick", "place"):
        R = quat(P[k]["rotation"]).to_matrix()
        c = np.array([P[k]["position"][0], P[k]["position"][2]])
        loc = [(sx * (tw / 2 - INSET), sz * (td / 2 - INSET)) for sx, sz in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
        full = [(sx * tw / 2, sz * td / 2) for sx, sz in ((1, 1), (-1, 1), (-1, -1), (1, -1))]

        def world(pts):
            out = []
            for lx, lz in pts:
                v = R @ Vector((lx, 0, lz))
                out.append((c[0] + v[0], c[1] + v[2]))
            return out
        peds[k] = dict(c=c, R=np.array(R), corners=world(loc), outline=world(full), hx=tw / 2 - INSET, hz=td / 2 - INSET)
    pts = [p_ for v in peds.values() for p_ in v["outline"]]
    x0, x1 = min(min(p_[0] for p_ in pts) - MARGIN, -BASE_REACH), max(max(p_[0] for p_ in pts) + MARGIN, BASE_REACH)
    z0, z1 = min(min(p_[1] for p_ in pts) - MARGIN, -BASE_REACH), max(max(p_[1] for p_ in pts) + MARGIN, BASE_REACH)
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2

    L.new_scene()
    p = L.Parts()
    # deck
    p.box("grey", x0 - cx, x1 - cx, ym - DECK_T, ym, z0 - cz, z1 - cz, bevel=.004)
    # pedestals under the totes
    for v in peds.values():
        p.prism("white", [(x - cx, z - cz) for x, z in v["corners"]], ym, YT)
    # legs, feet, rails, shelf
    legs = [(x0 + .035, z0 + .035), (x0 + .035, z1 - .035), (x1 - .035, z0 + .035), (x1 - .035, z1 - .035)]
    for lx, lz in legs:
        p.box("steel", lx - cx - LEG / 2, lx - cx + LEG / 2, .012, ym - DECK_T, lz - cz - LEG / 2, lz - cz + LEG / 2, bevel=.002)
        p.box("graphite", lx - cx - .035, lx - cx + .035, 0, .012, lz - cz - .035, lz - cz + .035, bevel=.003)
    ry0, ry1 = ym - DECK_T - .06, ym - DECK_T
    p.box("steel", x0 + .01 - cx, x0 + .04 - cx, ry0, ry1, z0 + .01 - cz, z1 - .01 - cz)
    p.box("steel", x1 - .04 - cx, x1 - .01 - cx, ry0, ry1, z0 + .01 - cz, z1 - .01 - cz)
    p.box("steel", x0 + .01 - cx, x1 - .01 - cx, ry0, ry1, z0 + .01 - cz, z0 + .04 - cz)
    p.box("steel", x0 + .01 - cx, x1 - .01 - cx, ry0, ry1, z1 - .04 - cz, z1 - .01 - cz)
    p.box("grey", x0 + .01 - cx, x1 - .01 - cx, .12, .15, z0 + .01 - cz, z1 - .01 - cz, bevel=.003)
    bench = p.make("workbench")
    mount = L.empty("mount_synca", (-cx, ym, -cz), parent=bench, size=.08)
    mount["note"] = "Synca base pose: deck top at the Synca axis, identity rotation (Synca root 'world' frame)"
    tote_pos = {}
    for k in ("pick", "place"):
        x, z = P[k]["position"][0] - cx, P[k]["position"][2] - cz
        tote_pos[k] = (x, YT, z)
        e = L.empty("tote_" + k, (x, YT, z), parent=bench, rot=quat(P[k]["rotation"]), size=.06)
        e["note"] = "outer bottom centre of the tote, rotation = yaw from synca-industrial.json bins." + k

    info = dict(
        toteBottomHeightM=YT, deckTopHeightM=round(ym, 4), toteOffsetAboveSyncaBaseM=round(off, 6),
        poseSource=P["source"], toteOuterMm=P["toteMm"], deckThicknessM=DECK_T, pedestalInsetM=INSET,
        footprintSizeM=[round(x1 - x0, 3), round(z1 - z0, 3)],
        mountSyncaInBenchM=[round(-cx, 4), round(ym, 4), round(-cz, 4)],
        toteInBenchM={k: [round(v, 4) for v in tote_pos[k]] for k in tote_pos},
        highestBenchSurfaceM=YT,
        geometry=dict(ym=ym, yt=YT, deckT=DECK_T, cx=cx, cz=cz, deckRectAxisRelative=[[x0, z0], [x1, z1]]))
    return info, P, peds


def sweep_check(info, P, peds):
    """Swept Synca volume (arm links + hand over every clip, axis-relative frame) against the bench solids."""
    try:
        import binsort
        import fit
        from p0lib import BASIS
        data = json.loads((L.OUT / "synca-industrial.json").read_text(encoding="utf-8"))
        hand = fit.Hand("synca")
        g = info["geometry"]
        ym, yt = g["ym"], g["yt"]
        (x0, z0), (x1, z1) = g["deckRectAxisRelative"]
        res = dict(clips=0, points=0, pedestalHits=0, deckHits=0, minPlanClearanceToPedestalMm=None,
                   minHeightAboveDeckMm=None)
        min_plan, min_h = 1e9, 1e9
        for name, clip in data["clips"].items():
            pts = binsort.swept_points(hand, clip, [], np.eye(3), np.zeros(3), fps=15)
            gl = pts @ BASIS[:3, :3].T            # glTF axes, Synca axis at the origin, y above the Synca base
            res["clips"] += 1
            res["points"] += len(gl)
            yw = gl[:, 1] + ym
            res["deckHits"] += int(((yw < ym) & (yw > ym - g["deckT"]) & (gl[:, 0] > x0) & (gl[:, 0] < x1)
                                    & (gl[:, 2] > z0) & (gl[:, 2] < z1)).sum())
            min_h = min(min_h, float(yw.min() - ym))
            band = (yw >= ym) & (yw <= yt)
            for v in peds.values():
                d = gl[:, [0, 2]] - v["c"]
                loc = d @ v["R"][[0, 2]][:, [0, 2]]       # rotate into tote axes (inverse of the yaw)
                dx, dz = np.abs(loc[:, 0]) - v["hx"], np.abs(loc[:, 1]) - v["hz"]
                sd = np.where((dx > 0) | (dz > 0), np.hypot(np.maximum(dx, 0), np.maximum(dz, 0)), np.maximum(dx, dz))
                res["pedestalHits"] += int((band & (sd < 0)).sum())
                if band.any():
                    min_plan = min(min_plan, float(sd[band].min()))
        res["minPlanClearanceToPedestalMm"] = round(min_plan * 1000, 1)
        res["minHeightAboveDeckMm"] = round(min_h * 1000, 1)
        return res
    except Exception as exc:
        import traceback
        return dict(skipped=repr(exc), trace=traceback.format_exc()[-600:])


def main():
    info, P, peds = build()
    if KV.get("sweep", "1") != "0" and P["source"].startswith("synca"):
        info["sweptVolumeCheck"] = sweep_check(info, P, peds)
        L.log("workbench", "sweep", info["sweptVolumeCheck"])
    else:
        info["sweptVolumeCheck"] = "not run (JSON missing or sweep=0)"
    L.finish_asset("workbench", "workbench.glb", extra=info)


main()
