"""cup.glb — plain matte off-white ceramic tumbler (P7). Origin at bottom centre, +Y up.
70 mm top Ø, 60 mm bottom Ø, 95 mm tall, 3.5 mm wall, 7 mm base."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c  # noqa: E402


def build():
    pts = [(0.0, 0.0), (0.0300, 0.0), (0.0350, 0.095), (0.0318, 0.095), (0.0272, 0.007), (0.0, 0.007)]
    prof = c.fillet(pts, [0, 0.0035, 0.0016, 0.0016, 0.005, 0], seg=4)
    # small recessed foot ring: lift the very centre of the underside by 1 mm
    prof = [(0.0, 0.001), (0.024, 0.001), (0.026, 0.0)] + [p for p in prof[1:] if not (p[1] == 0.0 and p[0] < 0.026)]
    c.Builder().add(c.lathe(prof, n=48), 'ceramic').build('cup', smooth_deg=40)
    return {'height': 0.095, 'top_d': 0.070, 'bottom_d': 0.060}


c.run(build)
