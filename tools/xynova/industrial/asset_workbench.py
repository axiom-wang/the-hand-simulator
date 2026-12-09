"""workbench.glb: stepped bench for the Synca bin-sort station. Origin on the floor at the bench footprint centre.

    blender -b --factory-startup --python-exit-code 1 -P tools/xynova/industrial/asset_workbench.py -- [key=value ...]

Arguments (all optional): top=<m> upper top height (default 0.82), rc=<m> keep-out radius round the Synca axis
(default 0.24 = 0.16 column + 80 mm), offset=<m> tote-bottom height above the Synca base (used only when the JSON is
missing, default 0.44), sweep=0 to skip the swept-volume check.

Inputs: public/xynova/industrial/synca-industrial.json -> bins.pick / bins.place (position = outer bottom centre of the
tote in Synca base frame, glTF Y-up metres; rotation = yaw quaternion xyzw) and bins.tote.outerSizeMm. If the file is
missing, poses fall back to the planner's design constants (radius 0.50, bearings of reach_grasp_place, offset 0.44) and
the report says so.

Layout. The upper top (white, 40 mm) carries the totes; its top face is exactly the tote-bottom plane, nothing of the
bench rises above it. A U-shaped slot is cut out of it, open on the side away from the totes: semicircle of radius `rc`
round the Synca axis plus two straight edges, so the top edge is never closer than rc - 0.16 m to a 0.16 m column.
Inside the slot a lower mounting deck (light grey) sits so that deck top = upper top - tote offset; the trench walls
(white) rise from the deck to the underside of the top, at radius rc. Steel square-tube legs and rails, a lower shelf.
Children: mount_synca (deck top at the Synca axis, identity rotation), tote_pick, tote_place (outer bottom centre
of each tote, rotation = the JSON yaw).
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
RC = float(KV.get("rc", .24))
COLUMN_R = .16
TOP_T, DECK_T, WALL_T = .04, .04, .02
LEG = .05
MARGIN = .07


def poses():
    path = L.OUT / "synca-industrial.json"
    if path.exists():
        try:
            b = json.loads(path.read_text(encoding="utf-8"))["bins"]
            return dict(pick=b["pick"], place=b["place"], toteMm=b["tote"]["outerSizeMm"], source="synca-industrial.json")
        except Exception as exc:
            L.log("workbench", "JSON unreadable, using fallback:", repr(exc))
    off, r = float(KV.get("offset", .44)), .50
    out = {}
    for key, (by, bx) in dict(pick=(.3133, -.4385), place=(-.2723, -.4651)).items():
        a = math.atan2(by, bx)  # Blender-frame bearing; glTF = (x, y, -y_blender)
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
    centres = {k: np.array([P[k]["position"][0], P[k]["position"][2]]) for k in ("pick", "place")}
    # open the slot away from the totes
    cen = sum(centres.values()) / 2
    d = np.array([-np.sign(cen[0]), 0.]) if abs(cen[0]) >= abs(cen[1]) else np.array([0., -np.sign(cen[1])])
    n = np.array([-d[1], d[0]])

    def uv_of(x, z):
        return float(x * d[0] + z * d[1]), float(x * n[0] + z * n[1])

    corners = {}
    for k in ("pick", "place"):
        R = quat(P[k]["rotation"]).to_matrix()
        pts = []
        for sx in (-1, 1):
            for sz in (-1, 1):
                v = R @ Vector((sx * tw / 2, 0, sz * td / 2))
                pts.append(uv_of(centres[k][0] + v[0], centres[k][1] + v[2]))
        corners[k] = pts
    allc = [c for v in corners.values() for c in v]
    u_min = min(min(c[0] for c in allc) - MARGIN, -RC - .08)
    u_max = RC + .14
    v_half = max(max(abs(c[1]) for c in allc) + MARGIN, RC + .10)
    v_min, v_max = -v_half, v_half

    def W(u, v):
        return (u * d[0] + v * n[0], u * d[1] + v * n[1])
    xs = [W(u, v) for u in (u_min, u_max) for v in (v_min, v_max)]
    cx, cz = (min(p[0] for p in xs) + max(p[0] for p in xs)) / 2, (min(p[1] for p in xs) + max(p[1] for p in xs)) / 2

    def S(u, v):
        x, z = W(u, v)
        return x - cx, z - cz

    L.new_scene()
    p = L.Parts()

    def ubox(key, u0, u1, v0, v1, y0, y1, bevel=0.):
        a, b = S(u0, v0), S(u1, v1)
        p.box(key, min(a[0], b[0]), max(a[0], b[0]), y0, y1, min(a[1], b[1]), max(a[1], b[1]), bevel=bevel)

    def uprism(key, poly, y0, y1):
        p.prism(key, [S(u, v) for u, v in poly], y0, y1)

    def arc(r, a0, a1, n_):
        return [(r * math.cos(math.radians(a)), r * math.sin(math.radians(a))) for a in np.linspace(a0, a1, n_)]

    # upper top with the U slot
    slot = arc(RC, -90, -270, 13)
    top_poly = [(u_min, v_min), (u_max, v_min), (u_max, -RC)] + slot + [(u_max, RC), (u_max, v_max), (u_min, v_max)]
    uprism("white", top_poly, YT - TOP_T, YT)
    # lower mounting deck and trench walls
    rc2 = RC + WALL_T
    deck_poly = [(u_max, -rc2)] + arc(rc2, -90, -270, 13) + [(u_max, rc2)]
    uprism("grey", deck_poly, ym - DECK_T, ym)
    ubox("white", 0, u_max, -rc2, -RC, ym, YT - TOP_T)
    ubox("white", 0, u_max, RC, rc2, ym, YT - TOP_T)
    ring = arc(1, 90, 270, 13)
    for i in range(12):
        (c0, s0), (c1, s1) = ring[i], ring[i + 1]
        uprism("white", [(RC * c0, RC * s0), (rc2 * c0, rc2 * s0), (rc2 * c1, rc2 * s1), (RC * c1, RC * s1)],
               ym, YT - TOP_T)
    # legs, feet
    legs = [(u_min + .035, v_min + .035), (u_min + .035, v_max - .035), (u_max - .035, v_min + .035),
            (u_max - .035, v_max - .035),                       # upper top
            (u_max - .035, -(RC - .02)), (u_max - .035, RC - .02), (-.12, -.18), (-.12, .18)]  # deck
    for i, (u, v) in enumerate(legs):
        top = YT - TOP_T if i < 4 else ym - DECK_T
        ubox("steel", u - LEG / 2, u + LEG / 2, v - LEG / 2, v + LEG / 2, .012, top, bevel=.002)
        ubox("graphite", u - .035, u + .035, v - .035, v + .035, 0, .012, bevel=.003)
    # rails under the top, lower shelf
    ry0, ry1 = YT - TOP_T - .06, YT - TOP_T
    ubox("steel", u_min + .01, u_min + .04, v_min + .01, v_max - .01, ry0, ry1)
    ubox("steel", u_min + .01, u_max - .01, v_min + .01, v_min + .04, ry0, ry1)
    ubox("steel", u_min + .01, u_max - .01, v_max - .04, v_max - .01, ry0, ry1)
    ubox("steel", u_max - .04, u_max - .01, v_min + .01, -rc2, ry0, ry1)
    ubox("steel", u_max - .04, u_max - .01, rc2, v_max - .01, ry0, ry1)
    ubox("grey", u_min + .01, u_max - .01, v_min + .01, v_max - .01, .12, .15, bevel=.003)
    bench = p.make("workbench")
    mount = L.empty("mount_synca", (*S(0, 0)[:1], ym, S(0, 0)[1]), parent=bench, size=.08)
    mount["note"] = "Synca base pose: deck top at the Synca axis, identity rotation (Synca root 'world' frame)"
    tote_pos = {}
    for k in ("pick", "place"):
        x, z = centres[k][0] - cx, centres[k][1] - cz
        tote_pos[k] = (x, YT, z)
        e = L.empty("tote_" + k, (x, YT, z), parent=bench, rot=quat(P[k]["rotation"]), size=.06)
        e["note"] = "outer bottom centre of the tote, rotation = yaw from synca-industrial.json bins." + k

    # numbers for the report
    def slot_sdf(u, v):  # > 0 outside the slot
        return abs(v) - RC if u >= 0 else math.hypot(u, v) - RC
    tote_clear = min(min(slot_sdf(*c) for c in v) for v in corners.values())
    edge_clear = min(min(u_max - c[0], c[0] - u_min, v_max - abs(c[1])) for v in corners.values() for c in v)
    info = dict(
        toteBottomHeightM=YT, synca_mount_height_M=round(ym, 4), toteOffsetAboveSyncaBaseM=round(off, 6),
        poseSource=P["source"], toteOuterMm=P["toteMm"], upperTopThicknessM=TOP_T, deckThicknessM=DECK_T,
        keepOutRadiusM=RC, columnRadiusM=COLUMN_R, minGapTopEdgeToColumnM=round(RC - COLUMN_R, 4),
        slotOpensToward_xz=[float(d[0]), float(d[1])], footprintUV=[[u_min, v_min], [u_max, v_max]],
        footprintSizeM=[round(max(x[0] for x in xs) - min(x[0] for x in xs), 3), round(max(x[1] for x in xs) - min(x[1] for x in xs), 3)],
        toteCornerMinClearanceToSlotM=round(tote_clear, 4), toteCornerMinClearanceToTopEdgeM=round(edge_clear, 4),
        mountSyncaInBenchM=[round(S(0, 0)[0], 4), round(ym, 4), round(S(0, 0)[1], 4)],
        toteInBenchM={k: [round(v, 4) for v in tote_pos[k]] for k in tote_pos},
        highestBenchSurfaceM=YT,
        geometry=dict(d=d.tolist(), n=n.tolist(), u_min=u_min, u_max=u_max, v_half=v_half, rc=RC, wall=WALL_T,
                      topT=TOP_T, deckT=DECK_T, ym=ym, yt=YT, cx=cx, cz=cz, legs=legs, leg=LEG))
    return info, P


def sweep_check(info, P):
    """Test the Synca swept volume (arm links + hand over every clip) against the bench solids. Axis-relative frame."""
    try:
        import fit  # noqa: F401  (planner helpers; they live next to this script)
        import binsort
        from p0lib import BASIS, STUDIO  # noqa: F401
        data = json.loads((L.OUT / "synca-industrial.json").read_text(encoding="utf-8"))
        hand = fit.Hand("synca")
        g = info["geometry"]
        d, n = np.array(g["d"]), np.array(g["n"])
        ym, yt = g["ym"], g["yt"]
        rc, wall = g["rc"], g["wall"]
        res = dict(clips=0, points=0, topSlabHits=0, deckHits=0, trenchWallHits=0, legHits=0, minClearanceToTrenchWallMm=None,
                   minArmRadiusAboveDeckMm=None)
        legs = g["legs"]
        minc, minr = 1e9, 1e9
        for name, clip in data["clips"].items():
            pts = binsort.swept_points(hand, clip, [], np.eye(3), np.zeros(3))
            gl = pts @ BASIS[:3, :3].T            # glTF axes, Synca axis at the origin, y above the Synca base
            res["clips"] += 1
            res["points"] += len(gl)
            yw = gl[:, 1] + ym
            u, v = gl[:, 0] * d[0] + gl[:, 2] * d[1], gl[:, 0] * n[0] + gl[:, 2] * n[1]
            s = np.where(u >= 0, np.abs(v) - rc, np.hypot(u, v) - rc)   # > 0 outside the slot
            in_rect = (u >= g["u_min"]) & (u <= g["u_max"]) & (np.abs(v) <= g["v_half"])
            res["topSlabHits"] += int(((yw >= yt - g["topT"]) & (yw <= yt) & in_rect & (s > 0)).sum())
            res["deckHits"] += int(((yw >= ym - g["deckT"]) & (yw <= ym) & (s <= wall) & (u <= g["u_max"])).sum())
            band = (yw >= ym) & (yw <= yt - g["topT"]) & (u <= g["u_max"])
            res["trenchWallHits"] += int((band & (s > 0) & (s <= wall)).sum())
            if band.any():
                minc = min(minc, float(s[band].min()))
            hi = yw > ym
            if hi.any():
                minr = min(minr, float(np.hypot(u[hi], v[hi]).min()))
            for i, (lu, lv) in enumerate(legs):
                top = yt - g["topT"] if i < 4 else ym - g["deckT"]
                res["legHits"] += int(((np.abs(u - lu) < g["leg"] / 2) & (np.abs(v - lv) < g["leg"] / 2) & (yw < top)).sum())
        res["minClearanceToTrenchWallMm"] = round(minc * 1000, 1)
        res["minArmRadiusAboveDeckMm"] = round(minr * 1000, 1)
        return res
    except Exception as exc:
        return dict(skipped=repr(exc))


def main():
    info, P = build()
    geom = info.pop("geometry")
    info["geometry"] = geom
    if KV.get("sweep", "1") != "0" and P["source"].startswith("synca"):
        info["sweptVolumeCheck"] = sweep_check(info, P)
        L.log("workbench", "sweep", info["sweptVolumeCheck"])
    else:
        info["sweptVolumeCheck"] = "not run (JSON missing or sweep=0)"
    L.finish_asset("workbench", "workbench.glb", extra=info)


main()
