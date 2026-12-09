"""Synca XFS bin_sort: top-down pick from the left tote, place into the right tote, one clip per workpiece.

World = the synca-right.glb root ('world'), URDF Z up while computing, written out in glTF Y up.
"""
import json
from pathlib import Path
import math

import numpy as np

from fit import ORIENT, Hand, check_clip, contacts_at, floor_drop, placement, place, search, yaw
from grasps import limit_report, fk_consistency
from p0lib import BASIS, OUT, STUDIO, Hull, make_hull, quat_xyzw, rot_axis, sample, write_json

ARM = ["R_joint1", "R_joint2", "R_joint3", "R_joint4", "R_joint5", "R_WR1", "R_WR2"]
UP = np.array([0, 0, 1.])
LIFT = .13
TOTE = dict(w=.220, d=.220, wall=.003, floor=.003, maxHeight=.090)
CENTRE = np.array([.132, .014, -.035])  # reach_grasp_place prop centre in the palm (m)
TIMES = dict(abovePick=0, pick=.8, pickClosed=1.4, lift=2.0, abovePlace=3.2, place=3.8, placeOpen=4.3, leave=4.9, end=6.0)


def ik(hand, seed, c, p, iters=150):
    """Arm joints so that palm @ c lands on p (world) with the palm normal (+Z) pointing up."""
    rig = hand.rig
    lo = np.array([hand.limits[n]["lower"] for n in ARM])
    hi = np.array([hand.limits[n]["upper"] for n in ARM])
    q = np.clip(np.array([seed[n] for n in ARM]), lo, hi)
    q0 = q.copy()
    ch = np.r_[c, 1]

    def resid(x):
        P = rig.fk(seed | dict(zip(ARM, x)))[rig.palm]
        return np.r_[(P @ ch)[:3] - p, .3 * np.cross(P[:3, 2], UP), .3 * min(0., P[:3, 2] @ UP), .002 * (x - q0)]
    r = resid(q)
    lam = 1e-3
    for _ in range(iters):
        J = np.empty((len(r), len(q)))
        for i in range(len(q)):
            dx = np.zeros_like(q)
            dx[i] = 1e-6
            J[:, i] = (resid(q + dx) - r) / 1e-6
        step = np.linalg.solve(J.T @ J + lam * np.eye(len(q)), -J.T @ r)
        step *= min(1, .25 / max(1e-9, np.abs(step).max()))
        qn = np.clip(q + step, lo, hi)
        rn = resid(qn)
        if rn @ rn < r @ r:
            q, r, lam = qn, rn, max(lam / 3, 1e-7)
        else:
            lam *= 5
        if np.linalg.norm(r[:6]) < 2e-6:
            break
    P = rig.fk(seed | dict(zip(ARM, q)))[rig.palm]
    err_p = float(np.linalg.norm((P @ ch)[:3] - p))
    err_r = float(math.degrees(math.acos(min(1, P[:3, 2] @ UP))))
    return seed | dict(zip(ARM, q)), err_p, err_r


def solve(hand, seeds, c, p):
    """Best of several seeds. The palm-down branch is found by starting low (z = 0.3 m) and climbing to p."""
    best = None
    for s in seeds:
        q, ep, er = ik(hand, s, c, p)
        if ep > .0005 or er > .5:
            low = np.array([p[0], p[1], .3])
            q, ep, er = ik(hand, s, c, low)
            for z in np.arange(.3, p[2], .04)[1:].tolist() + [p[2]]:
                q, ep, er = ik(hand, q, c, np.array([p[0], p[1], z]))
        cost = ep * 1000 + er + .01 * sum(abs(q[n] - s[n]) for n in ARM)
        if best is None or cost < best[3]:
            best = (q, ep, er, cost)
    return best[:3]


def tote_parts(origin, yaw_a, height, riser=None):
    """Convex boxes of a tote whose outer bottom centre is at origin (world), plus an optional riser box."""
    w, d, t, f = TOTE["w"], TOTE["d"], TOTE["wall"], TOTE["floor"]
    H = f + height
    boxes = {"floor": ((-w / 2, w / 2), (-d / 2, d / 2), (0, f)),
             "wall_px": ((w / 2 - t, w / 2), (-d / 2, d / 2), (0, H)),
             "wall_nx": ((-w / 2, -w / 2 + t), (-d / 2, d / 2), (0, H)),
             "wall_py": ((-w / 2 + t, w / 2 - t), (d / 2 - t, d / 2), (0, H)),
             "wall_ny": ((-w / 2 + t, w / 2 - t), (-d / 2, -d / 2 + t), (0, H))}
    M = rot_axis(UP, yaw_a)
    M[:3, 3] = origin
    out = {}
    for k, (xs, ys, zs) in boxes.items():
        pts = np.array([[x, y, z, 1] for x in xs for y in ys for z in zs]) @ M.T
        out[k] = make_hull(pts[:, :3], spacing=.004)
    if riser is not None:
        out["riser"] = riser
    return out


def build_synca(hulls, coarse, info, log):
    hand = Hand("synca")
    studio = json.loads((STUDIO / "synca.json").read_text(encoding="utf-8"))
    rgp = studio["clips"]["reach_grasp_place"]
    zero = hand.zero
    # 1) hand-only fits: top-down, the workpiece upright under the palm (local up = palm +Z).
    fits = {}
    import os, pickle, tempfile
    cache = Path(tempfile.gettempdir()) / "xynova_synca_fits.pkl"
    if os.environ.get("P0_CACHE") and cache.exists():
        fits = pickle.loads(cache.read_bytes())
    for name in [n for n in info if n not in fits]:
        lo, hi = np.array(info[name]["boundsMm"]) / 1000
        mid = (lo + hi) / 2
        tg = {"power": hand.curl(((.85, .85, .85, .85), .95, .95, .95, .95)),
              "oppose": hand.curl(((.95, .55, .5, .45), .95, .95, .95, .95))}
        opts = []
        for a in (0, math.pi / 2):
            R = yaw(ORIENT["C"], a)
            for tn, t in tg.items():
                opts.append(dict(R=R, c0=CENTRE - R @ mid, target=t, label=f"{name}:C{int(math.degrees(a))}:{tn}"))
        log("synca", name)
        best = search(hand, hulls[name], coarse[name], opts, zero, log, floor=True)
        log("  ->", best["label"], "c(mm)", np.round(best["c"] * 1000, 1), "drop(mm)", round(best["drop"] * 1000, 1),
            [f for f, (_, h) in best["res"].items() if h])
        fits[name] = best
    cache.write_bytes(pickle.dumps(fits))
    # Riser height covers the whole closing sweep (cached fits may predate that rule).
    for name, best in fits.items():
        best["drop"] = floor_drop(hand, hulls[name], best["R"], best["c"], zero, best["closed"])
        log("  drop", name, round(best["drop"] * 1000, 1), "mm")
    # 2) tote positions: same bearings as reach_grasp_place, solved for the block first.
    seeds = [rgp["keys"][i]["q"] for i in (0, 1, 3, 4, 6)]
    seeds = [{**zero, **{n: s[n] for n in ARM}} for s in seeds]
    bear_pick, bear_place = math.atan2(.3133, -.4385), math.atan2(-.2723, -.4651)
    # The arm reaches the totes from below their rim if they sit too high, so every reachable
    # (radius, floor) is scored by the tote wall it allows: the swept hand + arm of a quick pick
    # (open -> closed, block and the tallest-riser part) must stay above the wall band.
    chosen, best_wall = None, -1.
    worst = max(fits, key=lambda n: fits[n]["drop"])
    for radius in (.50, .46, .54):
        for floor in (.44, .38, .32, .26, .20):
            ok, wall = True, TOTE["maxHeight"]
            for key, bearing in (("pick", bear_pick), ("place", bear_place)):
                base = np.array([radius * math.cos(bearing), radius * math.sin(bearing), floor])
                for name in ("wp_block", worst):
                    f = fits[name]
                    p = base + [0, 0, TOTE["floor"] + f["drop"] + .002]
                    q, ep, er = solve(hand, seeds, f["c"], p)
                    qa, ep2, er2 = solve(hand, [q] + seeds, f["c"], p + [0, 0, LIFT])
                    ok &= max(ep, ep2) < .0005 and max(er, er2) < .5
                    if not ok:
                        break
                    fingers = {n: v for n, v in f["closed"].items() if n not in ARM}
                    arm = lambda s: {n: s[n] for n in ARM}
                    quick = dict(keys=[dict(t=0, q={**zero, **arm(qa)}), dict(t=.6, q={**zero, **arm(q)}),
                                       dict(t=1.2, q={**zero, **arm(q), **fingers}), dict(t=1.8, q={**zero, **arm(qa), **fingers})],
                                 attachAt=.6, releaseAt=1.8)
                    pts = swept_points(hand, quick, hulls[name], f["R"], f["c"], fps=10)
                    wall = min(wall, wall_limit(pts, base, bearing))
                if not ok:
                    break
            log("  tote try r", radius, "floor", floor, "ok", ok, "wall(mm)", round(wall * 1000, 1) if ok else "-")
            if ok and wall > best_wall + .005:
                chosen, best_wall = (radius, floor), wall
    assert chosen, "no reachable tote placement"
    radius, floor = chosen
    log("  tote chosen r", radius, "floor", floor, "wall(mm)", round(best_wall * 1000, 1))
    centres = {k: np.array([radius * math.cos(b), radius * math.sin(b), floor]) for k, b in (("pick", bear_pick), ("place", bear_place))}
    yaws = {"pick": bear_pick, "place": bear_place}
    # 3) per-workpiece arm keys.
    clips, raw = {}, {}
    prev = seeds
    for name, best in fits.items():
        R, c, closed = best["R"], best["c"], best["closed"]
        riser = best["drop"] + .002 if best["drop"] > 0 else 0.
        poses = {}
        for key in ("pick", "place"):
            p = centres[key] + [0, 0, TOTE["floor"] + riser]
            q, ep, er = solve(hand, prev, c, p)
            qa, ep2, er2 = solve(hand, [q] + prev, c, p + [0, 0, LIFT])
            assert max(ep, ep2) < .001 and max(er, er2) < 1, (name, key, ep, er, ep2, er2)
            poses[key], poses["above_" + key] = q, qa
        prev = [{**zero, **poses["above_pick"]}] + seeds
        opened = {n: 0. for n in zero if n not in ARM}
        fingers_closed = {n: v for n, v in closed.items() if n not in ARM}

        def k(t, arm, grip):
            return dict(t=t, q={**zero, **{n: arm[n] for n in ARM}, **grip})
        keys = [k(TIMES["abovePick"], poses["above_pick"], opened), k(TIMES["pick"], poses["pick"], opened),
                k(TIMES["pickClosed"], poses["pick"], fingers_closed), k(TIMES["lift"], poses["above_pick"], fingers_closed),
                k(TIMES["abovePlace"], poses["above_place"], fingers_closed), k(TIMES["place"], poses["place"], fingers_closed),
                k(TIMES["placeOpen"], poses["place"], opened), k(TIMES["leave"], poses["above_place"], opened),
                k(TIMES["end"], poses["above_pick"], opened)]
        for key in keys:
            key["q"] = {n: round(float(v), 7) for n, v in key["q"].items()}
        clip = dict(keys=keys, prop=name, placement=placement(hand, R, c), attachAt=TIMES["pick"],
                    releaseAt=TIMES["place"], loop=True)
        clips["bin_sort_" + name] = clip
        raw[name] = (R, c, closed, riser)
    # 4) tote wall height: the highest wall that the swept hand, arm and carried parts never reach.
    height = TOTE["maxHeight"] - TOTE["floor"]
    for name, clip in clips.items():
        R, c, _, _ = raw[name.removeprefix("bin_sort_")]
        labels = []
        pts = swept_points(hand, clip, hulls[name.removeprefix("bin_sort_")], R, c, labels=labels)
        for key in ("pick", "place"):
            h, why = wall_limit(pts, centres[key], yaws[key], labels)
            log("   wall", name, key, round(h * 1000, 1), why)
            height = min(height, h - .0015)
    height = math.floor(height * 1000) / 1000
    log("  tote wall height above floor (mm)", height * 1000)
    if os.environ.get("P0_WALL_ONLY"):
        return
    # 5) supports (risers), validation.
    report = {}
    for name, clip in clips.items():
        wp = name.removeprefix("bin_sort_")
        R, c, closed, riser = raw[wp]
        support = None
        world_parts = {}
        for key in ("pick", "place"):
            t_at = clip["attachAt"] if key == "pick" else clip["releaseAt"]
            obj_w = hand.rig.fk(sample(clip, t_at))[hand.rig.palm] @ np.block([[R, c[:, None]], [np.zeros((1, 3)), np.ones((1, 1))]])
            riser_hull = None
            if riser > 0:
                size = riser_size(hand, clip, hulls[wp], R, c, obj_w, riser, info[wp])
                support = dict(sizeMm=[round(v * 1000, 2) for v in size],
                               note="Box under the workpiece at pick and place, centred on its origin, top flush with the "
                                    "workpiece bottom, axes = workpiece local axes. Stands on the tote floor.")
                corners = np.array([[x, y, z, 1] for x in (-size[0] / 2, size[0] / 2) for y in (-size[1], 0)
                                    for z in (-size[2] / 2, size[2] / 2)])
                riser_hull = make_hull((corners @ obj_w.T)[:, :3], spacing=.002)
            for part, h in tote_parts(centres[key], yaws[key], height, riser_hull).items():
                world_parts[f"{key}_{part}"] = h
        if support:
            clip["support"] = support
        chk = check_clip(hand, clip, hulls[wp], R, c, world_parts=world_parts)
        con = contacts_at(hand, closed, hulls[wp], R, c)
        fit = fits[wp]
        report[name] = dict(choice=fit["label"], fingersInContact=[f for f, (_, h) in fit["res"].items() if h],
                            clearanceAtHoldMm=con, supportHeightMm=round(riser * 1000, 2), **chk)
        log("  ", name, report[name])
    bins = dict(frame="synca-right.glb root node 'world', glTF Y-up, metres",
                note="position = outer bottom centre of the tote; rotation = yaw about +Y (xyzw). Same totes for every bin_sort clip.",
                tote=dict(outerSizeMm=[TOTE["w"] * 1000, round((height + TOTE["floor"]) * 1000, 1), TOTE["d"] * 1000],
                          wallMm=TOTE["wall"] * 1000, floorMm=TOTE["floor"] * 1000,
                          note="Wall height is the tallest the swept Synca never touches (design target 90 mm)."),
                pick=bin_pose(centres["pick"], yaws["pick"]), place=bin_pose(centres["place"], yaws["place"]))
    data = dict(model="synca", side="right", units=dict(length="m", angle="rad"), coordinateSystem="glTF Y-up",
                interpolation="smoothstep", props="workpieces.glb", bins=bins,
                note="Based on reach_grasp_place: same bearings, now a top-down pick from tote to tote. 6 s loop, first and "
                     "last key identical. attachAt / releaseAt as in synca.json.",
                clips=clips)
    write_json(OUT / "synca-industrial.json", data)
    path = OUT / "validation.json"
    v = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    v["synca-industrial"] = dict(contact=report, limits=limit_report(hand, clips), fk=fk_consistency("synca", hand),
                                 loopSeamless=all(c["keys"][0]["q"] == c["keys"][-1]["q"] for c in clips.values()))
    write_json(path, v)


def bin_pose(p, a):
    Rz = rot_axis(UP, a)[:3, :3]
    return dict(position=[round(float(v), 6) for v in BASIS[:3, :3] @ p],
                rotation=[round(float(v), 7) for v in quat_xyzw(BASIS[:3, :3] @ Rz @ BASIS[:3, :3].T)])


def swept_points(hand, clip, objs_local, R, c, fps=30, labels=None):
    """World points swept by hand, arm and (while carried) the workpiece. `labels` (a list) gets 'link@t' per point."""
    T = clip["keys"][-1]["t"]
    M = np.eye(4)
    M[:3, :3], M[:3, 3] = R, c
    pick, drop = clip["attachAt"], clip["releaseAt"]
    out = []
    for t in np.linspace(0, T, int(T * fps) + 1):
        w = hand.rig.fk(sample(clip, t))
        for l in hand.hand + [a for a in hand.arm if a not in ("world", "R_base_Link")]:
            h = hand.hulls[l]
            out.append(h.points[::3] @ w[l][:3, :3].T + w[l][:3, 3])
            if labels is not None:
                labels += [f"{l}@{t:.2f}"] * len(out[-1])
        if pick <= t <= drop:
            obj_w = w[hand.rig.palm] @ M
            for h in objs_local:
                out.append(h.points @ obj_w[:3, :3].T + obj_w[:3, 3])
                if labels is not None:
                    labels += [f"part@{t:.2f}"] * len(out[-1])
    return np.concatenate(out)


def wall_limit(pts, centre, a, labels=None):
    """Lowest height above the tote floor top that any swept point reaches inside a wall's footprint.
    With `labels` (from swept_points), also returns what reaches lowest and where (tote-local mm)."""
    Rz = rot_axis(UP, -a)[:3, :3]
    local = (pts - centre) @ Rz.T
    w, d, t = TOTE["w"] / 2, TOTE["d"] / 2, TOTE["wall"] + .0015
    x, y, z = local[:, 0], local[:, 1], local[:, 2] - TOTE["floor"]
    inside = (abs(x) <= w + .0015) & (abs(y) <= d + .0015)
    in_wall = inside & ((abs(x) >= w - t) | (abs(y) >= d - t))
    if not in_wall.any():
        return (TOTE["maxHeight"], "") if labels is not None else TOTE["maxHeight"]
    idx = np.flatnonzero(in_wall)
    i = idx[np.argmin(z[idx])]
    if labels is not None:
        return float(z[i]), f"{labels[i]} local(mm)={np.round(local[i] * 1000, 1)}"
    return float(z[i])


def riser_size(hand, clip, objs_local, R, c, obj_w, height, wpinfo):
    """Largest centred box under the workpiece (local x/z footprint, shrunk) that the swept hand never enters."""
    lo, hi = np.array(wpinfo["boundsMm"]) / 1000
    pts = swept_points(hand, clip, [], R, c)
    inv = np.linalg.inv(obj_w)
    from p0lib import BINV
    # obj_w maps workpiece-local (glTF axes) to world, because R already includes the glTF->palm mapping.
    local = pts @ inv[:3, :3].T + inv[:3, 3]
    for s in np.linspace(1, .1, 19):
        hx, hz = max(abs(lo[0]), hi[0]) * s, max(abs(lo[2]), hi[2]) * s
        hit = (abs(local[:, 0]) < hx + .001) & (abs(local[:, 2]) < hz + .001) & (local[:, 1] < .0005) & (local[:, 1] > -height - .001)
        if not hit.any():
            return [2 * hx, height, 2 * hz]
    return [.004, height, .004]
