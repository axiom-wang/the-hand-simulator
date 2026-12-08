"""glove.glb — generic open-exoskeleton data glove (P8). Rigid pieces, one node each.

Piece frame (every node): origin at the WebXR joint it attaches to, +Y along the bone toward the
fingertip, +Z = dorsal (back of the hand / nail side), X lateral. Pieces are symmetric in X, so the
same piece fits left and right hands. To attach to a WebXR joint (whose -Z runs along the bone and
+Y is dorsal): add as child of the joint with position (0,0,0) and quaternion = rotation of -90 deg
about X.

Node positions in the file are only a preview layout along a flat middle finger (wrist at origin).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c  # noqa: E402

GAP = c.math.radians(110)  # open side of the clips (palm side, -Z)
T_SHELL = 0.0024


def clip(name, r_in, width, yc, rod_to, pos):
    b = c.Builder()
    a = c.PI - GAP / 2
    prof = c.rrect(r_in + T_SHELL / 2, yc, T_SHELL, width, 0.0011, 2)
    b.add(c.revolve(prof, 28, -a, a), 'light')
    zt = r_in + T_SHELL
    b.add(c.rbox(0.0075, width + 0.002, 0.0040, 0.0013, 2, center=(0, yc, zt + 0.0016)), 'graphite')
    b.add(c.cyl_between((0, yc, zt + 0.0026), (0, rod_to, zt + 0.0026), 0.0011, 10), 'graphite')
    b.add(c.sphere(0.0017, 12, 6), 'graphite', loc=(0, rod_to, zt + 0.0026))
    return b.build(name, None, pos)


def back(pos):
    b = c.Builder()
    Ri, half = 0.060, c.math.radians(32)
    zc = 0.016 - Ri
    y0, y1 = 0.020, 0.084
    plate = c.revolve(c.rrect(Ri + 0.002, (y0 + y1) / 2, 0.004, y1 - y0, 0.0018, 2), 20, -half, half)
    for v in plate.verts:  # taper toward the wrist
        t = (v.co.y - y0) / (y1 - y0)
        v.co.x *= 0.84 + 0.16 * t
    c.xf(plate, loc=(0, 0, zc))
    b.add(plate, 'light')
    ztop = 0.016 + 0.004
    # sensor pod + small lens dot
    b.add(c.rbox(0.030, 0.036, 0.009, 0.0035, 3, center=(0, 0.051, ztop + 0.0035)), 'graphite')
    dot = c.cyl(0.0042, 0.0016, 20, 0.0006, 1, y0=0.0)
    b.add(dot, 'white', m=c.Matrix.Translation((0, 0.058, ztop + 0.0079)) @ c.rot((90, 0, 0)))
    # linkage stubs toward the four MCP joints
    for x in (-0.024, -0.008, 0.008, 0.024):
        z = zc + Ri * c.math.cos(x / Ri) + 0.0042
        b.add(c.cyl_between((x, y1 - 0.004, z), (x, y1 + 0.010, z), 0.0013, 10), 'graphite')
        b.add(c.sphere(0.0019, 12, 6), 'graphite', loc=(x, y1 + 0.010, z))
    # two rails back toward the wrist strap
    for x in (-0.012, 0.012):
        b.add(c.cyl_between((x, 0.004, 0.0215), (x, y0 + 0.006, 0.0195), 0.0016, 10), 'graphite')
    return b.build('glove_back', None, pos)


def wrist(pos):
    b = c.Builder()
    band = c.revolve(c.rrect(0.031, -0.006, 0.005, 0.018, 0.002, 2), 40)
    c.xf(band, scale=(1.0, 1.0, 0.66))
    b.add(band, 'graphite')
    b.add(c.rbox(0.028, 0.022, 0.008, 0.003, 3, center=(0, -0.006, 0.0225)), 'light')
    b.add(c.rbox(0.016, 0.0016, 0.0016, 0.0006, 1, center=(0, -0.006, 0.0268)), 'graphite')
    return b.build('glove_wrist', None, pos)


def tip(pos):
    ro, ri, y0, ys = 0.0098, 0.0080, 0.001, 0.010
    pts = []
    for k in range(9):  # outer dome from pole down to the equator
        t = c.PI / 2 - (c.PI / 2) * k / 8
        pts.append((ro * c.math.cos(t), ys + ro * c.math.sin(t)))
    pts += [(ro, y0 + 0.0008), (ro - 0.0004, y0), (ri + 0.0004, y0), (ri, y0 + 0.0008)]
    for k in range(9):
        t = (c.PI / 2) * k / 8
        pts.append((ri * c.math.cos(t), ys + ri * c.math.sin(t)))
    pts[0] = (0.0, pts[0][1])
    pts[-1] = (0.0, pts[-1][1])
    shell = c.lathe(pts, 28)
    shell = c.boolean(shell, c.rbox(0.05, 0.05, 0.05, 0.0, 0, center=(0, 0.005, -0.0025 - 0.025)))
    b = c.Builder().add(shell, 'light')
    pad = c.cyl(0.0032, 0.0014, 20, 0.0005, 1, y0=0.0)
    b.add(pad, 'graphite', m=c.Matrix.Translation((0, 0.009, ro - 0.0002)) @ c.rot((90, 0, 0)))
    return b.build('glove_tip', None, pos)


def build():
    back((0, 0, 0))
    wrist((0, 0, 0))
    clip('glove_ring_prox', 0.0100, 0.0080, 0.022, 0.008, (0, 0.090, 0))
    clip('glove_ring_mid', 0.0090, 0.0070, 0.013, 0.002, (0, 0.135, 0))
    tip((0, 0.162, 0))
    clip('glove_thumb_ring', 0.0108, 0.0090, 0.016, 0.004, (0.050, 0.035, 0))
    return {'attach': 'child of WebXR joint, position 0, quaternion Rx(-90deg)'}


c.run(build)
