"""task_props.glb — four neutral task props (P10, P12). Each top node has its origin at its bottom centre.
In the file they stand in a row along X (x = -0.30, -0.10, +0.10, +0.30); the page repositions them.

  prop_grasp      ~65 mm wooden ball (child prop_grasp_ball, origin at ball centre) on a small ring stand
  prop_precision  60 x 60 x 30 mm block with a Ø13.5 mm hole + child prop_precision_peg (Ø12 x 45 mm)
  prop_bimanual   120 x 90 x 60 mm box (open top) + child prop_bimanual_lid (origin at lid bottom centre)
  prop_tool       ~180 mm spatula lying flat along X
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c  # noqa: E402


def grasp(x):
    R_RING, r_tube, R_BALL = 0.018, 0.0042, 0.0325
    b = c.Builder()
    b.add(c.revolve([(R_RING + r_tube * c.math.cos(t * c.PI / 6), r_tube + r_tube * c.math.sin(t * c.PI / 6)) for t in range(12)], 32),
          'graphite')
    b.add(c.cyl(0.024, 0.0025, 32, 0.001, 1, y0=0.0), 'graphite')
    stand = b.build('prop_grasp', None, (x, 0, 0))
    # ball rests on the ring (tangent to the tube): centre height from the tube geometry
    yc = r_tube + ((R_BALL + r_tube) ** 2 - R_RING ** 2) ** 0.5
    c.Builder().add(c.sphere(R_BALL, 32, 16), 'wood').build('prop_grasp_ball', stand, (0, yc, 0))
    return yc


def precision(x):
    block = c.rbox(0.060, 0.030, 0.060, 0.004, 2, center=(0, 0.015, 0))
    hole = c.cyl(0.00675, 0.040, 32, 0.0, 0, y0=0.006)
    block = c.boolean(block, hole)
    b = c.Builder().add(block, 'white')
    b.add(c.revolve(c.rrect(0.0078, 0.0298, 0.0022, 0.0008, 0.0004, 1), 32), 'graphite')  # hole rim ring
    root = b.build('prop_precision', None, (x, 0, 0), smooth_deg=40)
    peg = c.lathe(c.fillet([(0, 0), (0.006, 0), (0.006, 0.045), (0, 0.045)], [0, 0.0008, 0.0015, 0], 3), 24)
    c.Builder().add(peg, 'wood').build('prop_precision_peg', root, (0.048, 0, 0.010))


def bimanual(x):
    W, D, H, WALL = 0.120, 0.090, 0.050, 0.004
    outer = c.rbox(W, H, D, 0.006, 3, center=(0, H / 2, 0))
    inner = c.rbox(W - 2 * WALL, H, D - 2 * WALL, 0.003, 2, center=(0, H / 2 + WALL, 0))
    body = c.boolean(outer, inner)
    root = c.Builder().add(body, 'white').build('prop_bimanual', None, (x, 0, 0), smooth_deg=40)
    lid = c.Builder()
    lid.add(c.rbox(W + 0.002, 0.008, D + 0.002, 0.003, 2, center=(0, 0.004, 0)), 'wood')
    lid.add(c.rbox(W - 2 * WALL - 0.001, 0.004, D - 2 * WALL - 0.001, 0.001, 1, center=(0, -0.002, 0)), 'wood')  # locating lip
    lid.add(c.rbox(0.036, 0.006, 0.012, 0.003, 2, center=(0, 0.011, 0)), 'graphite')  # grip bar
    lid.build('prop_bimanual_lid', root, (0, H, 0))
    return H


def tool(x):
    b = c.Builder()
    # handle: flattened capsule along X, resting on y=0
    h = c.capsule(0.096, 0.0085, 0.0075, 16, 4)
    c.xf(h, scale=(0.62, 1.0, 1.0))                 # flatten X, which becomes the height after the turn
    c.xf(h, r=(0, 0, -90))                          # capsule axis +Y -> +X
    c.xf(h, loc=(-0.088, 0.0085 * 0.62, 0))        # rest on the table
    b.add(h, 'wood')
    neck = c.cyl_between((0.010, 0.0047, 0), (0.028, 0.0034, 0), 0.0030, 12)
    b.add(neck, 'grey')
    blade = c.rbox(0.068, 0.0026, 0.040, 0.0012, 2, center=(0.060, 0.0013, 0))
    b.add(blade, 'grey')
    return b.build('prop_tool', None, (x, 0, 0), smooth_deg=40)


def build():
    yc = grasp(-0.30)
    precision(-0.10)
    H = bimanual(0.10)
    tool(0.30)
    return {'ball_centre_y': yc, 'box_body_h': H}


c.run(build)
