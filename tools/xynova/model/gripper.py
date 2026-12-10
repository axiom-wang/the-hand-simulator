"""gripper.glb — neutral parallel gripper (P11). Origin at the mounting face centre, +Y out of the face.
Fingers `finger_a` (+X) and `finger_b` (-X) are separate child nodes that slide along X."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c  # noqa: E402

RAIL_TOP = 0.064
OPEN_X = 0.026  # finger node |x| in the file (34 mm between pads)


def finger(name, s, parent):
    b = c.Builder()
    b.add(c.rbox(0.016, 0.008, 0.030, 0.002, 2), 'grey', loc=(0, 0.004, 0))           # carriage
    b.add(c.rbox(0.010, 0.050, 0.020, 0.0032, 3), 'white', loc=(-s * 0.002, 0.033, 0))  # blade
    b.add(c.rbox(0.002, 0.030, 0.015, 0.0008, 2), 'graphite', loc=(-s * 0.008, 0.041, 0))  # inner pad
    return b.build(name, parent, loc=(s * OPEN_X, RAIL_TOP, 0))


def build():
    b = c.Builder()
    b.add(c.cyl(0.0315, 0.008, 40, 0.0015, 2, y0=0.0), 'grey')                     # mount disc Ø63
    b.add(c.cyl(0.026, 0.004, 32, 0.001, 2, y0=0.007), 'graphite')                 # neck
    b.add(c.rbox(0.088, 0.050, 0.046, 0.008, 3), 'white', loc=(0, 0.035, 0))        # body
    b.add(c.rbox(0.0892, 0.0025, 0.0472, 0.0012, 1), 'graphite', loc=(0, 0.024, 0))  # seam line
    b.add(c.rbox(0.080, 0.006, 0.028, 0.002, 2), 'graphite', loc=(0, 0.061, 0))     # rail
    root = b.build('gripper')
    finger('finger_a', +1, root)
    finger('finger_b', -1, root)
    return {'finger_x_range': [0.010, 0.032], 'pad_gap': '2*(|x|-0.009)'}


c.run(build)
