"""Grasp fitting shared by Flex 2 and Synca: per-finger closure to first contact, as in studio/contact.py.

Frames: URDF palm frame of WR2_Link (X along the fingers, Y toward the thumb, the object sits at -Z).
A workpiece pose is (R, c): URDF-palm = R @ local_glTF + c, where local_glTF has its origin at the bottom centre.
"""
import math

import numpy as np

from p0lib import BASIS, FINGERS, Rig, quat_xyzw, sample, signed_distance

CONTACT = .00038  # first-contact clearance, same as studio/contact.py

# Columns are the URDF-palm directions of the workpiece's local x, y (up), z.
ORIENT = {
    "A": np.array([[1, 0, 0], [0, 1, 0], [0, 0, 1]], float),   # x->X, y->Y (lateral), z->Z
    "B": np.array([[0, 1, 0], [1, 0, 0], [0, 0, -1]], float),  # x->Y, y->X, z->-Z
    "C": np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float),  # x->X, y->Z (up = palm normal), z->-Y
    "D": np.array([[0, 0, 1], [1, 0, 0], [0, 1, 0]], float),   # x->Y, y->Z, z->X
}


def yaw(R, a):
    """Rotate a workpiece about its own up axis (local y) by a radians."""
    c, s = math.cos(a), math.sin(a)
    return R @ np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


class Hand:
    def __init__(self, model, layers=None):
        self.rig = Rig(model)
        self.hulls = self.rig.hulls(layers)
        self.coarse = self.rig.hulls(layers, spacing=.004, angle=3)
        p = self.rig.prefix
        self.p = p
        self.fingers = {f: [l for l in self.hulls if l.startswith(p + f)] for f in FINGERS}
        arm = {"world", "R_base_Link"} | {f"R_joint{i}_Link" for i in range(1, 6)}
        self.arm = [l for l in self.hulls if l in arm]
        used = set(self.arm) | {l for v in self.fingers.values() for l in v}
        self.palm = [l for l in self.hulls if l not in used]
        self.hand = self.palm + [l for f in FINGERS for l in self.fingers[f]]
        self.limits = self.rig.limits
        self.zero = {n: 0. for n in self.rig.config["presets"]["neutral"]}

    def curl(self, curls, **extra):
        """clips.py pose(): each finger's folding joints at curl * upper limit."""
        q = dict(self.zero)
        for finger, c in zip(FINGERS, curls):
            for name in q:
                short = name.removeprefix(self.p)
                folds = "4321" if finger == "TH" else "32"
                if short.startswith(finger) and short[-1] in folds and short[:2] == finger:
                    q[name] = c * self.limits[name]["upper"] if not isinstance(c, (tuple, list)) else \
                        c["4321".index(short[-1])] * self.limits[name]["upper"]
        q.update({self.p + k: v for k, v in extra.items()})
        return q

    def rel(self, pose, links=None):
        w = self.rig.fk(pose)
        inv = np.linalg.inv(w[self.rig.palm])
        return {l: inv @ w[l] for l in (links or self.hulls)}

    def clearance(self, rel, links, objs, coarse=False):
        best, where = 1., None
        for l in links:
            src, m = (self.coarse if coarse else self.hulls)[l], rel[l]
            centre = m[:3, :3] @ src.center + m[:3, 3]
            near = [o for o in objs if np.linalg.norm(o.center - centre) - o.radius - src.radius < min(best, .01)]
            if not near:
                continue
            h = src.moved(m)
            for o in near:
                d = signed_distance(h, o)
                if d < best:
                    best, where = d, l
        return best, where


def place(objs_local, R, c):
    M = np.eye(4)
    M[:3, :3] = R
    M[:3, 3] = c
    return [h.moved(M) for h in objs_local]


def finger_names(hand, pose, f):
    return [n for n in pose if n.removeprefix(hand.p)[:2] == f]


def close_finger(hand, start, target, f, objs, steps=24, coarse=False):
    names = finger_names(hand, target, f)

    def clr(fr):
        pose = start | {n: start[n] + fr * (target[n] - start[n]) for n in names}
        return hand.clearance(hand.rel(pose), hand.fingers[f], objs, coarse)[0]
    for k in range(1, steps + 1):
        if clr(k / steps) < CONTACT:
            lo, hi = (k - 1) / steps, k / steps
            for _ in range(10):
                mid = (lo + hi) / 2
                if clr(mid) < CONTACT:
                    hi = mid
                else:
                    lo = mid
            return lo, True
    return 1., False


def touch_z(hand, objs_local, R, x, y, start, lo=-.12, hi=.02, coarse=False):
    """Largest Z (closest to the palm) where the object clears the open hand by CONTACT."""
    rel = hand.rel(start)

    def clr(z):
        return hand.clearance(rel, hand.hand, place(objs_local, R, [x, y, z]), coarse)[0]
    if clr(lo) < CONTACT:
        return None
    for _ in range(18):
        mid = (lo + hi) / 2
        if clr(mid) < CONTACT:
            hi = mid
        else:
            lo = mid
    return lo


def evaluate(hand, objs_local, R, c, start, target, rest=.8, coarse=False):
    objs = place(objs_local, R, c)
    res = {f: close_finger(hand, start, target, f, objs, coarse=coarse) for f in FINGERS}
    closed = dict(start)
    for f, (fr, hit) in res.items():
        fr = fr if hit else min(fr, rest)
        for n in finger_names(hand, target, f):
            closed[n] = round(start[n] + fr * (target[n] - start[n]), 7)
    return res, closed


def score(res, c, c0, extra=0.):
    hits = [f for f, (_, h) in res.items() if h]
    s = (3 if "TH" in hits else -10) + len(hits) + .5 * np.mean([res[f][0] for f in hits] or [0])
    if len(hits) < 3:
        s -= 10
    return s - 2 * np.linalg.norm(np.asarray(c) - c0) - extra


def search(hand, objs_fine, objs_local, options, start, log, floor=False):
    """options: list of dict(R=..., c0=..., target=pose, label=...). Returns the best candidate."""
    best = None
    for opt in options:
        R, c0 = opt["R"], np.asarray(opt["c0"], float)
        for dx in opt.get("dx", (-.012, -.004, .004, .012)):
            for dy in opt.get("dy", (-.008, 0, .008)):
                x, y = c0[0] + dx, c0[1] + dy
                zt = touch_z(hand, objs_local, R, x, y, start, coarse=True)
                if zt is None:
                    continue
                for gap in opt.get("gaps", (0, .005)):
                    c = np.array([x, y, zt - gap])
                    res, closed = evaluate(hand, objs_local, R, c, start, opt["target"], coarse=True)
                    drop = floor_drop(hand, objs_local, R, c, start, closed, True) if floor else 0.
                    s = score(res, c, c0, 30 * drop)
                    if best is None or s > best["score"]:
                        best = dict(score=s, R=R, c=c, closed=closed, res=res, label=opt["label"], drop=drop, target=opt["target"])
        log("   ", opt["label"], "best so far", round(best["score"], 3) if best else None,
            {f: (round(r[0], 2), r[1]) for f, r in best["res"].items()} if best else "")
    if best:
        # Refit the winner on the fine hulls: back off from the palm until clear, then close each finger again.
        R, c = best["R"], best["c"].copy()
        rel = hand.rel(start)
        while hand.clearance(rel, hand.hand, place(objs_fine, R, c))[0] < CONTACT:
            c[2] -= .0002
        res, closed = evaluate(hand, objs_fine, R, c, start, best["target"])
        drop = floor_drop(hand, objs_fine, R, c, start, closed) if floor else 0.
        best.update(c=c, res=res, closed=closed, drop=drop)
    return best


def floor_drop(hand, objs_local, R, c, start, closed, coarse=False):
    """How far (m) the hand reaches below the object's bottom (world up = palm +Z for top-down grasps)."""
    objs = place(objs_local, R, c)
    bottom = min(o.points[:, 2].min() for o in objs)
    low = 1.
    hulls = hand.coarse if coarse else hand.hulls
    # The whole closing sweep, not only its ends: a thumb arcs lower on the way in.
    for w in np.linspace(0, 1, 13):
        pose = {n: start[n] + (closed.get(n, start[n]) - start[n]) * w for n in start}
        rel = hand.rel(pose)
        for l in hand.hand:
            low = min(low, hulls[l].moved(rel[l]).points[:, 2].min())
    return max(0., bottom - low)


def placement(hand, R, c):
    return dict(parent=hand.rig.palm, translation=[round(float(v), 7) for v in BASIS[:3, :3] @ c],
                rotation=[round(float(v), 7) for v in quat_xyzw(BASIS[:3, :3] @ R)])


def check_clip(hand, clip, objs_local, R, c, links=None, fps=60, world_parts=None):
    """Max penetration (mm) of hand links vs the workpiece over the clip, honouring attachAt/releaseAt.
    Returns dict with maxPenetrationMm and the worst link/time. world_parts: extra static hulls in the rig root frame."""
    links = links or hand.hand
    T = clip["keys"][-1]["t"]
    ts = np.unique(np.r_[np.linspace(0, T, int(math.ceil(T * fps)) + 1), [k["t"] for k in clip["keys"]]])
    pick, drop = clip.get("attachAt", 0), clip.get("releaseAt", T)
    M = np.eye(4)
    M[:3, :3], M[:3, 3] = R, c
    anchor_pick = hand.rig.fk(sample(clip, pick))[hand.rig.palm] @ M
    anchor_drop = hand.rig.fk(sample(clip, drop))[hand.rig.palm] @ M
    worst = dict(maxPenetrationMm=0., at=None, link=None)
    hold = []
    prop_keys = clip.get("propKeys")
    for t in ts:
        w = hand.rig.fk(sample(clip, t))
        palm = w[hand.rig.palm]
        if prop_keys:
            obj_w = palm @ prop_matrix(prop_keys, t)
        elif t < pick:
            obj_w = anchor_pick
        elif t > drop:
            obj_w = anchor_drop
        else:
            obj_w = palm @ M
        objs = [h.moved(obj_w) for h in objs_local]
        d_min, where = hand.clearance(w, links, objs)
        if world_parts:
            for name, part in world_parts.items():
                for o in objs:
                    d = signed_distance(part, o)
                    if d < d_min:
                        d_min, where = d, "workpiece~" + name
                d, l = hand.clearance(w, links + hand.arm, [part])
                if d < d_min:
                    d_min, where = d, f"{l}~{name}"
        if -d_min * 1000 > worst["maxPenetrationMm"]:
            worst = dict(maxPenetrationMm=round(-d_min * 1000, 4), at=round(float(t), 3), link=where)
        hold.append((t, d_min, where))
    worst["frames"] = len(ts)
    return worst


def contacts_at(hand, pose, objs_local, R, c, tol=.001):
    rel = hand.rel(pose)
    objs = place(objs_local, R, c)
    out = {}
    for f in FINGERS + ("PALM",):
        links = hand.palm if f == "PALM" else hand.fingers[f]
        out[f] = round(hand.clearance(rel, links, objs)[0] * 1000, 3)
    return out


def prop_matrix(keys, t):
    """propKeys: [{t, translation (glTF, palm parent), rotation xyzw}] -> URDF-palm 4x4 of the workpiece."""
    from p0lib import BINV, quat_matrix
    i = next((i for i, k in enumerate(keys[1:]) if k["t"] >= t), len(keys) - 2)
    a, b = keys[i:i + 2]
    u = min(max((t - a["t"]) / (b["t"] - a["t"]), 0), 1)
    w = u * u * (3 - 2 * u)
    tr = (1 - w) * np.array(a["translation"]) + w * np.array(b["translation"])
    qa, qb = np.array(a["rotation"]), np.array(b["rotation"])
    if qa @ qb < 0:
        qb = -qb
    q = (1 - w) * qa + w * qb
    q /= np.linalg.norm(q)
    M = np.eye(4)
    M[:3, :3] = BINV[:3, :3] @ quat_matrix(q)
    M[:3, 3] = BINV[:3, :3] @ tr
    return M
