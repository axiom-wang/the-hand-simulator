"""Flex 2 grasps of the eight workpieces, plus grasp_miss / grasp_retry with wp_cylinder."""
import json

import numpy as np

from fit import (CONTACT, ORIENT, Hand, check_clip, contacts_at, evaluate, placement, place, search, yaw)
from p0lib import BASIS, OUT, STUDIO, quat_xyzw, write_json

# Which orientations to try per workpiece (see fit.ORIENT). The search keeps the best-scoring one.
PLAN = {
    "wp_block": ["A", "C"],
    "wp_cylinder": ["A"],
    "wp_lbracket": ["A", "C"],
    "wp_rod": ["B"],
    "wp_plate": ["A", "C", "D"],
    "wp_pouch": ["C", "D"],
    "wp_box": ["A", "C"],
    "wp_ring": ["A", "C"],
}
GRIP = {  # Grasp names for the catalogue, by design doc 3D 资产需求 2.
    "wp_block": "包络握", "wp_cylinder": "包络握", "wp_lbracket": "包络握", "wp_rod": "四指钩握",
    "wp_plate": "贴掌包络", "wp_pouch": "轻包络", "wp_box": "包络握", "wp_ring": "四指包络（平放）",
}
CENTRE = np.array([.127, 0, -.03])  # where grasp_power holds its prop (URDF palm, m)


def targets(hand):
    return {
        "power": hand.curl(((.85, .85, .85, .85), .95, .95, .95, .95)),
        "oppose": hand.curl(((.95, .55, .5, .45), .95, .95, .95, .95)),
        "light": hand.curl(((.8, .8, .8, .8), .8, .8, .8, .8)),
    }


def options_for(hand, name, info, kinds=None):
    lo, hi = np.array(info["boundsMm"]) / 1000
    mid = (lo + hi) / 2
    out = []
    tg = targets(hand)
    for key in PLAN[name]:
        R = ORIENT[key]
        c0 = CENTRE - R @ mid
        for tname in (kinds or ("power", "oppose")) if name != "wp_pouch" else ("light", "oppose"):
            out.append(dict(R=R, c0=c0, target=tg[tname], label=f"{name}:{key}:{tname}"))
    return out


def build_flex(hulls, coarse, info, log):
    hand = Hand("flex2", ["flex2.json"])
    zero = hand.zero
    clips, report = {}, {}
    fitted = {}
    for name in info:
        log("flex2", name)
        best = search(hand, hulls[name], coarse[name], options_for(hand, name, info[name]), zero, log)
        assert best, name
        R, c, closed = best["R"], best["c"], best["closed"]
        clip = dict(keys=[dict(t=0, q=zero), dict(t=1.35, q=closed), dict(t=2.5, q=closed)],
                    prop=name, placement=placement(hand, R, c))
        chk = check_clip(hand, clip, hulls[name], R, c)
        con = contacts_at(hand, closed, hulls[name], R, c)
        hits = [f for f, (_, h) in best["res"].items() if h]
        log("  ->", best["label"], "c(mm)", np.round(c * 1000, 1), "hits", hits, chk, con)
        clips["grasp_" + name] = clip
        fitted[name] = (R, c, closed)
        report["grasp_" + name] = dict(choice=best["label"], grip=GRIP[name], fingersInContact=hits,
                                       clearanceAtHoldMm=con, **chk)
    miss, retry, rep = miss_and_retry(hand, hulls["wp_cylinder"], *fitted["wp_cylinder"], log)
    clips["grasp_miss"], clips["grasp_retry"] = miss, retry
    report.update(rep)
    data = dict(model="flex2", side="right", units=dict(length="m", angle="rad"), coordinateSystem="glTF Y-up",
                interpolation="smoothstep", props="workpieces.glb",
                note="Keys hold independent joints only; FF1/MF1/RF1/LF1 follow their second joint (mimic x1) in the controller. "
                     "propKeys (grasp_miss, grasp_retry) give the workpiece pose relative to placement.parent over time.",
                clips=clips)
    write_json(OUT / "flex2-industrial.json", data)
    limits = limit_report(hand, clips)
    path = OUT / "validation.json"
    v = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    v["flex2-industrial"] = dict(contact=report, limits=limits, fk=fk_consistency("flex2", hand))
    write_json(path, v)


def miss_and_retry(hand, objs, R, c, closed, log):
    zero = hand.zero
    half = {n: zero[n] + .62 * (targets(hand)["power"][n] - zero[n]) for n in zero}
    # Start with the cylinder shifted toward the fingertips and slightly off the palm: the closing fingers
    # catch its near side and push it out of the hand.
    push = np.array([.6, 0, -1.])
    push /= np.linalg.norm(push)
    c0 = c + np.array([.030, 0, -.012])
    rel = hand.rel(zero)
    while hand.clearance(rel, hand.hand, place(objs, R, c0))[0] < CONTACT + .0005:
        c0 = c0 + .0005 * push
    times = np.round(np.linspace(0, 1.2, 49), 4)
    s, keys = 0., []
    for t in times:
        u = t / 1.2
        w = u * u * (3 - 2 * u)
        pose = {n: zero[n] + w * (half[n] - zero[n]) for n in zero}
        # Look slightly ahead so the smoothstep between prop keys never lags behind the fingers.
        u2 = min(1, (t + .03) / 1.2)
        w2 = u2 * u2 * (3 - 2 * u2)
        ahead = {n: zero[n] + w2 * (half[n] - zero[n]) for n in zero}
        for p in (pose, ahead):
            rel = hand.rel(p)
            while hand.clearance(rel, hand.hand, place(objs, R, c0 + s * push))[0] < CONTACT + .0008:
                s += .0004
        keys.append(dict(t=float(t), translation=[round(float(v), 7) for v in BASIS[:3, :3] @ (c0 + s * push)],
                         rotation=[round(float(v), 7) for v in quat_xyzw(BASIS[:3, :3] @ R)]))
    log("  miss: pushed", round(s * 1000, 1), "mm")
    end = keys[-1]
    miss = dict(keys=[dict(t=0, q=zero), dict(t=1.2, q=half), dict(t=2.0, q=half), dict(t=2.8, q=zero)],
                prop="wp_cylinder", placement=placement(hand, R, c0),
                propKeys=keys + [dict(t=2.8, translation=end["translation"], rotation=end["rotation"])])
    final = placement(hand, R, c)
    retry = dict(keys=[dict(t=0, q=zero), dict(t=.7, q=zero), dict(t=2.05, q=closed), dict(t=3.0, q=closed)],
                 prop="wp_cylinder", placement=final,
                 propKeys=[dict(t=0, translation=end["translation"], rotation=end["rotation"]),
                           dict(t=.7, translation=final["translation"], rotation=final["rotation"]),
                           dict(t=3.0, translation=final["translation"], rotation=final["rotation"])])
    rep = {}
    for n, clip in (("grasp_miss", miss), ("grasp_retry", retry)):
        chk = check_clip(hand, clip, objs, R, c)
        rep[n] = dict(pushedMm=round(s * 1000, 2) if n == "grasp_miss" else None, **chk)
        log("  ", n, chk)
    rep["grasp_retry"]["clearanceAtHoldMm"] = contacts_at(hand, closed, objs, R, c)
    return miss, retry, rep


def limit_report(hand, clips):
    worst = 0.
    for clip in clips.values():
        for k in clip["keys"]:
            for n, v in k["q"].items():
                lim = hand.limits[n]
                worst = max(worst, lim["lower"] - v, v - lim["upper"])
    mimic = sorted(hand.rig.mimic)
    stored = {n for clip in clips.values() for k in clip["keys"] for n in k["q"]}
    return dict(maxLimitExcessRad=round(worst, 9), withinLimits=worst <= 1e-9,
                mimicJoints=mimic, mimicStoredInKeys=sorted(stored & set(mimic)),
                note="Keys interpolate between in-limit keys with smoothstep, so every frame stays in limits; mimic joints are derived.")


def fk_consistency(model, hand, n=40, seed=7):
    """Compare URDF FK (BASIS-conjugated) with the shipped GLB node chain driven like controller.ts."""
    from p0lib import ASSETS, quat_matrix, rot_axis
    import struct
    b = (ASSETS / model / f"{model}-right.glb").read_bytes()
    jlen = struct.unpack_from("<I", b, 12)[0]
    j = json.loads(b[20:20 + jlen])
    nodes = j["nodes"]
    parent = {c: i for i, nd in enumerate(nodes) for c in nd.get("children", [])}
    index = {nd.get("name"): i for i, nd in enumerate(nodes)}
    joint_of = {jt["child"]: jt for jt in hand.rig.joints if "axis" in jt and jt.get("type") != "fixed"}
    rng = np.random.default_rng(seed)
    err = 0.
    for _ in range(n):
        pose = {name: rng.uniform(l["lower"], l["upper"]) for name, l in hand.limits.items() if name not in hand.rig.mimic}
        urdf = hand.rig.fk(pose)

        def world(i):
            nd = nodes[i]
            m = np.eye(4)
            q = nd.get("rotation", [0, 0, 0, 1])
            m[:3, :3] = quat_matrix(q)
            m[:3, 3] = nd.get("translation", [0, 0, 0])
            jt = joint_of.get(nd.get("name"))
            if jt:
                src = jt.get("mimic")
                v = pose[src["joint"]] * src["multiplier"] + src["offset"] if src else pose[jt["name"]]
                m = m @ rot_axis(jt["gltfAxis"], v)
            return (world(parent[i]) @ m) if i in parent else m
        root = world(index[hand.rig.root])
        for link in joint_of:
            if link not in index:
                continue
            g = np.linalg.inv(root) @ world(index[link])
            u = BASIS @ urdf[link] @ np.linalg.inv(BASIS)
            err = max(err, float(np.abs(g[:3, 3] - u[:3, 3]).max()))
    return dict(poses=n, maxLinkPositionErrorM=err)
