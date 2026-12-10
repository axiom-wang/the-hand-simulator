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
LIFT = .20  # transit height: lower and the forearm sweeps over the tote fronts between picks
TOTE = dict(w=.220, d=.220, wall=.003, floor=.003, maxHeight=.090, lift=.045)  # lift: every part stands on a nest this much above its riser need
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


def tote_parts(origin, yaw_a, heights, riser=None):
    """Convex boxes of a tote whose outer bottom centre is at origin (world), plus an optional riser box.
    `heights` = wall height above the floor top per side (SIDES)."""
    w, d, t, f = TOTE["w"], TOTE["d"], TOTE["wall"], TOTE["floor"]
    H = {s: f + h for s, h in heights.items()}
    boxes = {"floor": ((-w / 2, w / 2), (-d / 2, d / 2), (0, f)),
             "wall_px": ((w / 2 - t, w / 2), (-d / 2, d / 2), (0, H["px"])),
             "wall_nx": ((-w / 2, -w / 2 + t), (-d / 2, d / 2), (0, H["nx"])),
             "wall_py": ((-w / 2 + t, w / 2 - t), (d / 2 - t, d / 2), (0, H["py"])),
             "wall_ny": ((-w / 2 + t, w / 2 - t), (-d / 2, -d / 2 + t), (0, H["ny"]))}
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
    for radius in (.50,):
        for floor in (.20,):  # searched 2026-12-09 over r .46-.54, floor .20-.44: lowest totes clear the arm best
            ok, wall = True, TOTE["maxHeight"]
            for key, bearing in (("pick", bear_pick), ("place", bear_place)):
                base = np.array([radius * math.cos(bearing), radius * math.sin(bearing), floor])
                for name in ("wp_block", worst):
                    f = fits[name]
                    p = base + [0, 0, TOTE["floor"] + f["drop"] + .002 + TOTE["lift"]]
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
        riser = best["drop"] + .002 + TOTE["lift"]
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
    # 4) tote wall heights, wall by wall: the tallest each wall can be without the swept hand, arm and
    # carried parts touching it (a hopper-front bin: the wall facing Synca comes out lowest).
    heights = {s: TOTE["maxHeight"] - TOTE["floor"] for s in SIDES}
    for name, clip in clips.items():
        R, c, _, _ = raw[name.removeprefix("bin_sort_")]
        labels = []
        pts = swept_points(hand, clip, hulls[name.removeprefix("bin_sort_")], R, c, labels=labels)
        for key in ("pick", "place"):
            for s in SIDES:
                h, why = wall_limit(pts, centres[key], yaws[key], labels, side=s)
                if h - .0015 < heights[s]:
                    log("   wall", s, name, key, round(h * 1000, 1), why)
                heights[s] = min(heights[s], h - .0015)
    heights = {s: math.floor(h * 1000) / 1000 for s, h in heights.items()}
    log("  tote wall heights above floor (mm)", {s: h * 1000 for s, h in heights.items()})
    assert min(heights.values()) >= .012, "a tote wall would be lower than 12 mm"
    if os.environ.get("P0_WALL_ONLY"):
        return
    # 5) supports (risers), validation.
    report = {}
    for name, clip in clips.items():
        wp = name.removeprefix("bin_sort_")
        R, c, closed, riser = raw[wp]
        world_parts = {}
        M = np.block([[R, c[:, None]], [np.zeros((1, 3)), np.ones((1, 1))]])
        obj_ws = {key: hand.rig.fk(sample(clip, clip["attachAt"] if key == "pick" else clip["releaseAt"]))[hand.rig.palm] @ M
                  for key in ("pick", "place")}
        posts = support_posts(hand, clip, R, c, list(obj_ws.values()), riser, info[wp])
        assert posts, f"no room for a support under {wp}"
        clip["support"] = dict(
            posts=[dict(centerMm=[round((a + b) / 2 * 1000, 2), round((s + k) / 2 * 1000, 2)],
                        sizeMm=[round((b - a) * 1000, 2), round(riser * 1000, 2), round((k - s) * 1000, 2)]) for a, b, s, k in posts],
            note="Posts under the workpiece at pick and place, top flush with the workpiece bottom, standing on the tote floor. "
                 "centerMm = (x, z) in workpiece-local axes (origin = bottom centre); sizeMm = (x, height, z). "
                 "The fingers wrap under some parts, so posts can be off-centre.")
        for key in ("pick", "place"):
            for i, (a, b, s, k) in enumerate(posts):
                corners = np.array([[x, y, z, 1] for x in (a, b) for y in (-riser, 0) for z in (s, k)])
                world_parts[f"{key}_post{i}"] = make_hull((corners @ obj_ws[key].T)[:, :3], spacing=.002)
            for part, h in tote_parts(centres[key], yaws[key], heights).items():
                world_parts[f"{key}_{part}"] = h
        log("   posts", wp, clip["support"]["posts"])
        chk = check_clip(hand, clip, hulls[wp], R, c, world_parts=world_parts)
        con = contacts_at(hand, closed, hulls[wp], R, c)
        fit = fits[wp]
        report[name] = dict(choice=fit["label"], fingersInContact=[f for f, (_, h) in fit["res"].items() if h],
                            clearanceAtHoldMm=con, supportHeightMm=round(riser * 1000, 2), **chk)
        log("  ", name, report[name])
    bins = dict(frame="synca-right.glb root node 'world', glTF Y-up, metres",
                note="position = outer bottom centre of the tote; rotation = yaw about +Y (xyzw). Same totes for every bin_sort clip.",
                tote=dict(outerSizeMm=[TOTE["w"] * 1000, round((max(heights.values()) + TOTE["floor"]) * 1000, 1), TOTE["d"] * 1000],
                          wallMm=TOTE["wall"] * 1000, floorMm=TOTE["floor"] * 1000,
                          wallHeightMm={s: round((h + TOTE["floor"]) * 1000, 1) for s, h in heights.items()},
                          note="Hopper-front bin. wallHeightMm = outer height of each wall from the tote bottom, the "
                               "tallest the swept Synca never touches (cap 90 mm). Tote-local axes before the yaw: "
                               "px = +X wall (glTF +X, away from Synca), nx = -X wall (faces Synca), "
                               "py / ny = the side walls at glTF -Z / +Z (URDF +Y / -Y)."),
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


SIDES = ("px", "nx", "py", "ny")  # tote-local: +x points away from Synca (radially), -x faces it


def wall_limit(pts, centre, a, labels=None, side=None):
    """Lowest height above the tote floor top that any swept point reaches inside a wall's footprint
    (one wall when `side` is given). With `labels` (from swept_points), also returns what reaches
    lowest and where (tote-local mm)."""
    Rz = rot_axis(UP, -a)[:3, :3]
    local = (pts - centre) @ Rz.T
    w, d, t = TOTE["w"] / 2, TOTE["d"] / 2, TOTE["wall"] + .0015
    x, y, z = local[:, 0], local[:, 1], local[:, 2] - TOTE["floor"]
    inside = (abs(x) <= w + .0015) & (abs(y) <= d + .0015)
    band = {"px": x >= w - t, "nx": x <= -w + t, "py": y >= d - t, "ny": y <= -d + t}
    in_wall = inside & (band[side] if side else (band["px"] | band["nx"] | band["py"] | band["ny"]))
    if not in_wall.any():
        return (TOTE["maxHeight"], "") if labels is not None else TOTE["maxHeight"]
    idx = np.flatnonzero(in_wall)
    i = idx[np.argmin(z[idx])]
    if labels is not None:
        return float(z[i]), f"{labels[i]} local(mm)={np.round(local[i] * 1000, 1)}"
    return float(z[i])


def support_posts(hand, clip, R, c, obj_ws, height, wpinfo, cell=.001, margin=.003, keep=2):
    """Posts under the workpiece that the swept hand never enters, at pick and at place.

    The fingers (often the thumb) wrap under some parts, so one centred box does not always fit.
    The workpiece footprint is gridded; a cell is blocked when a swept hand point comes within
    `margin` of it anywhere in the support's height band. The largest free rectangles (up to
    `keep`, each >= 4 mm a side) become posts. Returns [(x0, x1, z0, z1)] in workpiece-local metres.
    """
    lo, hi = np.array(wpinfo["boundsMm"]) / 1000
    x0, x1, z0, z1 = lo[0] + .001, hi[0] - .001, lo[2] + .001, hi[2] - .001
    nx, nz = int((x1 - x0) / cell), int((z1 - z0) / cell)
    blocked = np.zeros((nx, nz), bool)
    pts = swept_points(hand, clip, [], R, c)
    d = int(math.ceil(margin / cell))
    for obj_w in obj_ws:
        inv = np.linalg.inv(obj_w)
        local = pts @ inv[:3, :3].T + inv[:3, 3]
        band = local[(local[:, 1] < .0005) & (local[:, 1] > -height - .001)]
        ix = np.floor((band[:, 0] - x0) / cell).astype(int)
        iz = np.floor((band[:, 2] - z0) / cell).astype(int)
        ok = (ix >= -d) & (ix < nx + d) & (iz >= -d) & (iz < nz + d)
        for i, k in zip(ix[ok], iz[ok]):
            blocked[max(0, i - d):max(0, i + d + 1), max(0, k - d):max(0, k + d + 1)] = True
    posts = []
    free = ~blocked
    for _ in range(keep):
        best = None
        # Largest all-free rectangle (histogram method).
        h = np.zeros(nz, int)
        for i in range(nx):
            h = np.where(free[i], h + 1, 0)
            stack = []
            for k in range(nz + 1):
                cur = h[k] if k < nz else 0
                start = k
                while stack and stack[-1][1] >= cur:
                    s, hh = stack.pop()
                    area = hh * (k - s)
                    if hh * cell >= .004 and (k - s) * cell >= .004 and (best is None or area > best[0]):
                        best = (area, i - hh + 1, i + 1, s, k)
                    start = s
                stack.append((start, cur))
        if best is None or (posts and best[0] * cell * cell < .3 * (posts[0][1] - posts[0][0]) * (posts[0][3] - posts[0][2])):
            break
        _, a, b, s, k = best
        posts.append((x0 + a * cell, x0 + b * cell, z0 + s * cell, z0 + k * cell))
        free[max(0, a - d):b + d, max(0, s - d):k + d] = False  # keep posts apart
    return posts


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
        hit = (abs(local[:, 0]) < hx + .003) & (abs(local[:, 2]) < hz + .003) & (local[:, 1] < .0005) & (local[:, 1] > -height - .001)
        if not hit.any():
            return [2 * hx, height, 2 * hz]
    return [.004, height, .004]
