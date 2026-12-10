"""workstation.glb — compact data-collection station (P9, P12), instanced x30–60, so very low poly.
Origin: floor, centre of the table footprint. +Y up, +Z = operator/front side of the table.
Table 0.90 (X) x 0.60 (Z), top surface at y=0.75. Shallow tray front-right, camera mast at the
back-left corner looking at the hand, small round puck with empty `hand_mount` on its top face."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c  # noqa: E402

TOP = 0.75
HAND = (-0.08, TOP + 0.018, 0.02)  # hand_mount (top of the puck)


def build():
    b = c.Builder()
    # table top and legs
    b.add(c.rbox(0.90, 0.030, 0.60, 0.008, 1), 'white', loc=(0, TOP - 0.015, 0))
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.add(c.rbox(0.036, TOP - 0.030, 0.036, 0.004, 1), 'grey', loc=(sx * 0.40, (TOP - 0.030) / 2, sz * 0.25))
    # low stretcher between the back legs and a thin apron line under the top
    b.add(c.rbox(0.77, 0.026, 0.018, 0.003, 1), 'grey', loc=(0, 0.16, -0.25))
    b.add(c.rbox(0.82, 0.006, 0.52, 0.0, 0), 'graphite', loc=(0, TOP - 0.033, 0))
    # shallow tray (front right): base + 4 rims
    tx, tz, tw, td = 0.21, 0.08, 0.30, 0.20
    b.add(c.rbox(tw, 0.006, td, 0.002, 1), 'light', loc=(tx, TOP + 0.003, tz))
    for sz in (-1, 1):
        b.add(c.rbox(tw, 0.020, 0.008, 0.003, 1), 'light', loc=(tx, TOP + 0.010, tz + sz * (td / 2 - 0.004)))
    for sx in (-1, 1):
        b.add(c.rbox(0.008, 0.020, td - 0.016, 0.003, 1), 'light', loc=(tx + sx * (tw / 2 - 0.004), TOP + 0.010, tz))
    # hand puck
    b.add(c.cyl(0.050, 0.018, 20, 0.003, 1, y0=TOP), 'graphite', loc=(HAND[0], 0, HAND[2]))
    # camera mast at back-left corner: clamp, pole, arm, camera tilted to the hand
    mx, mz = -0.40, -0.25
    b.add(c.rbox(0.050, 0.040, 0.050, 0.004, 1), 'graphite', loc=(mx, TOP + 0.020, mz))
    b.add(c.cyl(0.010, 0.62, 10, 0.0, 0, y0=TOP + 0.04), 'grey', loc=(mx, 0, mz))
    top_y = TOP + 0.66
    cam = (-0.27, top_y - 0.02, -0.12)
    b.add(c.cyl_between((mx, top_y, mz), (cam[0], top_y, cam[2]), 0.008, 10), 'grey')
    b.add(c.rbox(0.024, 0.028, 0.024, 0.004, 1), 'graphite', loc=(mx, top_y, mz))
    # camera body looks from cam toward the hand
    d = c.Vector(HAND) + c.Vector((0, 0.08, 0)) - c.Vector(cam)
    yaw = math.degrees(math.atan2(d.x, d.z))
    pitch = math.degrees(math.atan2(-d.y, math.hypot(d.x, d.z)))
    R = c.rot((0, yaw, 0)) @ c.rot((pitch, 0, 0))
    b.add(c.rbox(0.080, 0.028, 0.034, 0.006, 2), 'graphite', m=c.Matrix.Translation(cam) @ R)
    lens = c.cyl(0.009, 0.006, 12, 0.001, 1, y0=0.0)
    b.add(lens, 'grey', m=c.Matrix.Translation(cam) @ R @ c.rot((90, 0, 0)) @ c.Matrix.Translation((0, 0.017, 0)))
    b.build('workstation', smooth_deg=40)
    c.empty('hand_mount', None, HAND, None)
    return {'hand_mount': HAND, 'camera': cam, 'table_top_y': TOP}


c.run(build)
