"""dual_arm.glb — generic, unbranded dual-arm platform (P11, P12).
Origin on the floor under the column, +Y up, robot faces +Z (toward the viewer).
Two 6-axis arms in a calm ready pose (upper arm down, elbow bent, forearm forward and slightly
down, wrist level). Each arm ends in a Ø63 mm tool flange facing forward (+Z).

Nodes: dual_arm (root) > torso, arm_L, arm_R (static meshes), flange_L, flange_R (empties).
`_L` = robot's left = +X (viewer's right). Flange empties: local +Y out of the flange face
(= world +Z, forward), local +Z = world +Y (up), local +X = world -X.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c  # noqa: E402
from mathutils import Vector  # noqa: E402

SX = 0.20          # shoulder (J2) centre |x|  -> 0.40 m shoulder spacing
SY = 1.10          # shoulder height
UPPER = 0.27
FORE = 0.27
DROP = 12.0        # forearm slope (deg below horizontal)


def torso(parent):
    b = c.Builder()
    b.add(c.rbox(0.46, 0.07, 0.38, 0.024, 3, center=(0, 0.035, 0)), 'grey')            # base
    b.add(c.rbox(0.44, 0.010, 0.36, 0.004, 1, center=(0, 0.005, 0)), 'graphite')        # shadow gap
    col = c.rbox(0.15, 0.84, 0.12, 0.034, 4, center=(0, 0.07 + 0.42, 0))
    for v in col.verts:  # slight taper toward the top
        t = (v.co.y - 0.07) / 0.84
        v.co.x *= 1.0 - 0.10 * t
    b.add(col, 'white')
    waist = c.cyl(0.075, 0.036, 40, 0.008, 2, y0=0.895)
    c.xf(waist, scale=(1.0, 1.0, 0.82))
    b.add(waist, 'grey')
    tor = c.rbox(0.25, 0.23, 0.16, 0.055, 4, center=(0, 1.045, 0))
    for v in tor.verts:  # narrower at the waist
        t = (v.co.y - 0.93) / 0.23
        v.co.x *= 0.78 + 0.22 * min(1.0, t * 1.6)
    b.add(tor, 'white')
    b.add(c.cyl(0.032, 0.05, 28, 0.004, 2, y0=1.150), 'grey')                           # neck
    b.add(c.rbox(0.13, 0.085, 0.10, 0.032, 4, center=(0, 1.235, 0)), 'white')           # head
    b.add(c.rbox(0.098, 0.028, 0.012, 0.010, 3, center=(0, 1.24, 0.047)), 'graphite')   # sensor visor
    return b.build('torso', parent)


def arm(s, parent):
    name = 'arm_L' if s > 0 else 'arm_R'
    b = c.Builder()
    X = lambda x: s * x  # noqa: E731
    # J1 shoulder pitch (axis X) out of the torso, shell, J2 shoulder roll (axis Z)
    b.add(c.cyl_between((X(0.095), SY, 0), (X(0.160), SY, 0), 0.054, 40, 0.012, 3), 'grey')
    b.add(c.link((X(0.150), SY, 0), (X(0.182), SY, 0), 0.050, 0.047, 32, 5), 'white')
    b.add(c.cyl_between((X(SX), SY, -0.052), (X(SX), SY, 0.052), 0.046, 40, 0.011, 3), 'grey')
    # upper arm (J3 twist band) to the elbow
    S = Vector((X(SX), SY - 0.02, 0.0))
    E = Vector((X(SX + 0.008), SY - 0.02 - UPPER, 0.05))
    b.add(c.link(S, E, 0.041, 0.037, 32, 5), 'white')
    m3 = S.lerp(E, 0.42)
    d = (E - S).normalized()
    b.add(c.cyl_between(m3 - d * 0.007, m3 + d * 0.007, 0.0425, 32, 0.002, 1), 'graphite')
    # J4 elbow (axis X)
    b.add(c.cyl_between(E - Vector((0.048, 0, 0)), E + Vector((0.048, 0, 0)), 0.044, 40, 0.011, 3), 'grey')
    # forearm (J5 twist band) to the wrist
    a = c.math.radians(DROP)
    W = E + Vector((0, -c.math.sin(a), c.math.cos(a))) * FORE
    b.add(c.link(E, W, 0.035, 0.030, 32, 5), 'white')
    m5 = E.lerp(W, 0.5)
    d = (W - E).normalized()
    b.add(c.cyl_between(m5 - d * 0.006, m5 + d * 0.006, 0.0365, 32, 0.002, 1), 'graphite')
    # J6 wrist pitch (axis X), wrist link, flange
    b.add(c.cyl_between(W - Vector((0.036, 0, 0)), W + Vector((0.036, 0, 0)), 0.034, 40, 0.009, 3), 'grey')
    F0 = W + Vector((0, 0, 0.060))
    F = W + Vector((0, 0, 0.072))
    b.add(c.cyl_between(W, F0 + Vector((0, 0, 0.001)), 0.029, 32, 0.004, 2), 'white')
    b.add(c.cyl_between(F0, F, 0.0315, 40, 0.0015, 2), 'graphite')
    b.build(name, parent)
    fl = c.empty('flange_' + ('L' if s > 0 else 'R'), parent, tuple(F), c.frame((-1, 0, 0), (0, 0, 1), (0, 1, 0)), 0.05)
    return tuple(round(v, 4) for v in F)


def build():
    root = c.empty('dual_arm', None, (0, 0, 0), None, 0.2)
    torso(root)
    fL = arm(+1, root)
    fR = arm(-1, root)
    return {'flange_L': fL, 'flange_R': fR}


c.run(build)
