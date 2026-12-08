"""mannequin_hand.glb — neutral "your current hand" placeholder (P10). Smooth segmented mannequin
right hand in a relaxed half-open pose, matte mid grey, about Prima 1 size.
Origin at the centre of the round wrist base, fingers along +Y, palm facing +Z, thumb on +X.
No screws, pads, sensors, logo plates or knuckle housings — capsules and a rounded palm only."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

N = 16
FLAT = 0.88  # finger cross-section: Z (palm normal) squashed a little


def chain(b, base, lengths, radii, flex, joints):
    """base: 4x4 at the first joint (M space). Each segment is a tapered capsule along local +Y."""
    m = base
    for i, L in enumerate(lengths):
        m = m @ c.rot((flex[i], 0, 0))
        seg = c.capsule(L, radii[i], radii[i + 1] * 0.93, N, 4)
        c.xf(seg, scale=(1.0, 1.0, FLAT))
        b.add(seg, 'mannequin', m=m)
        joints.append(tuple(round(v, 4) for v in (m @ Vector((0, 0, 0)))))
        m = m @ Matrix.Translation((0, L, 0))
    tip = m @ Vector((0, radii[-1], 0))
    joints.append(tuple(round(v, 4) for v in tip))
    return tip


def build():
    b = c.Builder()
    # wrist base and short wrist
    b.add(c.cyl(0.027, 0.016, 40, 0.004, 3, y0=0.0), 'mannequin')
    wr = c.lathe(c.fillet([(0, 0.010), (0.0215, 0.010), (0.024, 0.040), (0, 0.040)], [0, 0.002, 0.006, 0], 3), 32)
    c.xf(wr, scale=(1.0, 1.0, 0.74))
    b.add(wr, 'mannequin')
    # palm: rounded block, tapered toward the wrist, slightly thinner at the finger edge
    y0, y1 = 0.030, 0.120
    palm = c.rbox(0.080, y1 - y0, 0.030, 0.012, 4, center=(0.002, (y0 + y1) / 2, 0))
    for v in palm.verts:
        t = (v.co.y - y0) / (y1 - y0)
        v.co.x = 0.002 + (v.co.x - 0.002) * (0.78 + 0.22 * min(1.0, t * 1.4))
        v.co.z *= 0.92 + 0.08 * (1 - t)
    b.add(palm, 'mannequin')
    # thenar pad: soft ellipsoid under the thumb on the palm side
    th = c.sphere(0.020, 20, 10)
    c.xf(th, scale=(0.9, 1.4, 0.55))
    b.add(th, 'mannequin', m=Matrix.Translation((0.016, 0.060, 0.006)) @ c.rot((0, 0, -20)))

    joints = {}
    fingers = {
        #          x       y      splay  lengths                   radii                               flex (MCP, PIP, DIP)
        'index': (0.026, 0.106, -5, (0.040, 0.025, 0.020), (0.0088, 0.0080, 0.0072, 0.0066), (18, 28, 16)),
        'middle': (0.008, 0.108, -1, (0.044, 0.028, 0.021), (0.0092, 0.0083, 0.0075, 0.0068), (22, 32, 18)),
        'ring': (-0.010, 0.105, 3, (0.041, 0.026, 0.020), (0.0087, 0.0079, 0.0071, 0.0065), (26, 36, 20)),
        'little': (-0.027, 0.099, 8, (0.032, 0.020, 0.018), (0.0078, 0.0070, 0.0064, 0.0058), (30, 40, 22)),
    }
    for name, (x, y, splay, L, R, F) in fingers.items():
        j = []
        base = Matrix.Translation((x, y + 0.008, 0.001)) @ c.rot((0, 0, splay))
        chain(b, base, [l * 1.06 for l in L], R, F, j)
        joints[name] = j
    # thumb: CMC inside the palm, metacarpal out toward +X and the palm side, then two phalanges
    j = []
    base = Matrix.Translation((0.024, 0.048, 0.004)) @ c.rot((0, 0, -42)) @ c.rot((0, -30, 0)) @ c.rot((26, 0, 0))
    m = base
    segs = [(0.040, 0.0125, 0.0108, (0, 0, 0)), (0.031, 0.0102, 0.0094, (12, 0, 14)), (0.025, 0.0090, 0.0080, (14, 0, 10))]
    for (L, r0, r1, f) in segs:
        m = m @ c.rot(f)
        s = c.capsule(L, r0, r1 * 0.93, N, 4)
        c.xf(s, scale=(1.0, 1.0, FLAT))
        b.add(s, 'mannequin', m=m)
        j.append(tuple(round(v, 4) for v in (m @ Vector((0, 0, 0)))))
        m = m @ Matrix.Translation((0, L, 0))
    j.append(tuple(round(v, 4) for v in (m @ Vector((0, segs[-1][2], 0)))))
    joints['thumb'] = j
    b.build('mannequin_hand', smooth_deg=50)
    return {'joints': joints}


c.run(build)
