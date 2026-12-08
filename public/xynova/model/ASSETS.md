# Model-deck props (`public/xynova/model/props/`)

All files are plain `.glb` (glTF 2.0, no Draco/meshopt, no textures, no UVs). They use flat PBR materials
(`xy_white` #E8E7E3, `xy_light` #D9D8D4, `xy_grey` #C9C8C4, `xy_graphite` #3A3C40, `xy_mannequin` #9C9B97,
`xy_wood` #CDB89A, `xy_ceramic` #EEEDE8, all with metallic 0 and roughness 0.42–0.78).
Units are metres, +Y is up, +Z faces the viewer/front, and no node has a scale.

**Loading note:** a node that uses more than one material loads in three.js as a `Group` named after the
node, with child meshes `<name>_1`, `<name>_2`, … (one per material). Always use `getObjectByName('<node>')`
and move or clone that object. Single-material nodes load as a `Mesh`.

**Rebuild:** run `node tools/xynova/model/build.ts [names…] [--preview]` from the worktree root.
- Blender 5.3 runs headless with `tools/xynova/model/<name>.py`. Shared helpers are in `common.py`.
- Each script streams its .glb back as base64, because the DLP encrypts files Blender writes. Node then
  writes the file, which stays plain.
- The script then validates every file: GLB container, accessor/bufferView bounds, index range,
  POSITION min/max, unit normals, no unapplied scale, and a full three.js `GLTFLoader` parse with tri count.
- `--preview` prints ASCII front/side/top renders. `--check` validates the existing files without rebuilding.

| file | page | tris (budget) | size |
|---|---|---|---|
| glove.glb | P8 | 6,672 (15k) | 150 KB |
| dual_arm.glb | P11, P12 | 13,848 (30k) | 246 KB |
| gripper.glb | P11 | 2,012 (5k) | 47 KB |
| mannequin_hand.glb | P10 | 5,652 (12k) | 101 KB |
| cup.glb | P7 | 2,112 (4k) | 38 KB |
| task_props.glb | P10, P12 | 4,074 (12k) | 98 KB |
| workstation.glb | P9, P12 | 1,028 (5k) | 35 KB |

---

## glove.glb: generic exoskeleton data glove (P8) · `glove.py`

This is an open exoskeleton made of a light-grey shell with graphite accents. It is not a fabric glove.
It is built from six rigid pieces, each a top-level node.

**Piece frame (every node):**
- The origin sits at the WebXR joint the piece attaches to.
- **+Y runs along the bone toward the fingertip** and **+Z is dorsal** (back of the hand / nail side).
- X is lateral. Every piece is symmetric in X, so the same piece fits left and right hands.

**Attach:** make the piece a child of the WebXR joint with `position (0,0,0)` and
`quaternion.setFromAxisAngle(X, -Math.PI/2)`.
- WebXR joint frames point -Z along the bone and +Y dorsal. I checked this against the bones of
  `public/xynova/model/human/right.glb`.
- If a shell shows up on the palm side, the joint frame differs: rotate the piece 180° about its +Y.

**File positions:** in the file the pieces are laid out along a flat middle finger (wrist at the origin)
only so the preview reads as a glove. Reset the position when you attach.

| node | attach to joint | shape / size |
|---|---|---|
| `glove_back` | `wrist` | Arched dorsal plate over the metacarpals, y 0.020–0.084, 68 mm wide, top at z≈0.020. Graphite sensor pod (30×36×9 mm) with a small white dot at y≈0.051. Four short linkage stubs reach toward the MCPs (to y≈0.094). Two rails run back to the strap. |
| `glove_wrist` | `wrist` | Oval graphite strap, about 62×42 mm inside and 18 mm wide, centred at y=-0.006. Light-grey buckle housing on the dorsal side. |
| `glove_ring_prox` | `*-phalanx-proximal` (index…pinky) | Open C-clip, inner radius 10 mm, 8 mm wide, centred at y=0.022. Opening is 110° on the palm side (-Z). Dorsal hinge block plus a thin rod back to y=0.008. |
| `glove_ring_mid` | `*-phalanx-intermediate` | Same as the proximal clip: inner radius 9 mm, 7 mm wide, centred at y=0.013, rod to y=0.002. |
| `glove_tip` | `*-phalanx-distal` | Dorsal thimble shell, y 0.001–0.020, outer radius 9.8 mm. The palm side is cut away so the finger pad stays free. Tiny graphite round pad (Ø6.4 mm) on the nail side at y=0.009. |
| `glove_thumb_ring` | `thumb-phalanx-proximal` | Clip, inner radius 10.8 mm, 9 mm wide, centred at y=0.016. |

Clone the ring and tip pieces for each finger and scale them uniformly to the ghost hand's finger size.
The generic-hand segments are roughly: proximal 45 mm, intermediate 25 mm, distal→tip 12 mm.

## dual_arm.glb: generic dual-arm platform (P11, P12) · `dual_arm.py`

**Origin:** on the floor under the column. The robot faces +Z (toward the viewer).
- Overall size: 0.51 W × 1.28 H × 0.58 D m. Base is 0.46 × 0.38 m.
- Shoulder (J2) centres sit at x=±0.20 and y=1.10, so the shoulders are 0.40 m apart.
- Each arm has 6 axes: J1 shoulder pitch, J2 shoulder roll, J3 upper-arm twist band, J4 elbow,
  J5 forearm twist band, J6 wrist pitch.
- Upper arm and forearm are each 0.27 m. Reach from shoulder to flange is about 0.6 m.
- Pose: upper arm down, forearm forward and 12° down, wrist level.
- Look: white shells, grey joint housings and graphite accents. A small graphite visor sits on the head.
  There is no brand shape.

**Nodes:**
- `dual_arm` is the empty root. Under it are the static meshes `torso`, `arm_L` and `arm_R`.
- `_L` means the robot's left, which is **+X** (the viewer's right).
- `flange_L` is an empty at (0.208, 0.754, 0.386) on the face of the graphite Ø63 mm flange.
- `flange_R` is an empty at (-0.208, 0.754, 0.386).

**Flange empty frame:**
- **local +Y points out of the flange face** (world +Z, forward). This is the direction a tool sticks out.
- **local +Z = world up (+Y)**.
- local +X = world -X.
- The quaternion is (0, -0.7071, -0.7071, 0).

**Mount:** attach a tool as a child of the flange empty at position 0.
- The gripper needs identity rotation, because its +Y already points out of the face.
- Prima 1's wrist base points down its -Y and its fingers point along +Y, so a hand also mounts with
  identity rotation. Then rotate about local Y to set the palm direction.

## gripper.glb: neutral parallel gripper (P11) · `gripper.py`

**Origin:** at the centre of the mounting face, with **+Y out of the face**.
- Ø63 mm grey mount disc, a white 88×50×46 mm body with a graphite seam line, and a graphite rail.
- Total length is 122 mm.
- `gripper` is the root.
- The children `finger_a` (+X) and `finger_b` (-X) have their origins on top of the rail (y=0.064)
  and slide along **X**.
- In the file they sit at x=±0.026, open with a 34 mm gap between the pads.
- Usable range is |x| 0.010–0.032. The gap between the pads is 2·(|x| − 0.009).

## mannequin_hand.glb: neutral "your current hand" (P10) · `mannequin_hand.py`

**Origin:** at the centre of the round wrist base (Ø54 mm, 16 mm high). Fingers point along **+Y** and the
**palm faces +Z**. It is a right hand, with the thumb on +X.
- Size is about 189 (Y) × 92 (X) × 98 (Z) mm in a relaxed half-open pose, close to Prima 1's size.
- One single-material mesh `mannequin_hand`, matte #9C9B97.
- It is made only of smooth tapered capsules and a rounded palm. There are no screws, pads, sensors,
  logo plates or knuckle housings.

**Placing it next to Prima 1:** `prima1-right.glb` has fingers on +Y and its finger row along Z, with the
thumb toward -Z. Its palm normal is along ±X. To match, rotate the mannequin ±90° about Y and pick the
sign by eye.

## cup.glb: ceramic tumbler (P7) · `cup.py`

- One mesh `cup`, matte off-white with no handle.
- Ø70 mm at the top and Ø60 mm at the bottom, 95 mm tall, 3.5 mm wall, 7 mm base, recessed foot.
- **Origin is at the bottom centre** and +Y is up.
- Clone it for the identical pair.

## task_props.glb: four task props (P10, P12) · `task_props.py`

Each top node has its **origin at its bottom centre**. In the file they stand in a row at
x = -0.30 / -0.10 / +0.10 / +0.30. Set the position you want.

| node | content |
|---|---|
| `prop_grasp` | Graphite ring stand (Ø48 mm). Child `prop_grasp_ball`: Ø65 mm wood ball, **origin at its centre**, y=0.0362. Lift the ball by itself to grasp it. |
| `prop_precision` | White 60×60×30 mm block with a Ø13.5 mm hole (25 mm deep) and a graphite rim. Child `prop_precision_peg`: Ø12 × 45 mm wood peg at local (0.048, 0, 0.010), origin at its bottom centre. |
| `prop_bimanual` | White open-top box, 120 (X) × 50 (Y) × 90 (Z) mm. Child `prop_bimanual_lid`: wood lid with a graphite grip bar, origin at the lid's bottom centre, sitting at local y=0.050. Move it on Y to open the box. Closed height is 64 mm. |
| `prop_tool` | Spatula 190 mm long lying flat along X: wood handle (-X end) and a grey blade (+X end). It is 11 mm high. |

## workstation.glb: data-collection station (P9, P12) · `workstation.py`

**Origin:** on the floor at the centre of the table footprint. +Z is the operator/front side.
- Table is 0.90 (X) × 0.60 (Z) with the top surface at **y=0.75**.
- Grey legs and stretcher.
- Shallow light-grey tray at the front right: 300×200 mm, centred at (0.21, 0.75, 0.08).
- Graphite hand puck: Ø100 × 18 mm.
- Thin camera mast at the back-left corner (-0.40, -0.25), up to y≈1.42. Its small graphite box camera
  is aimed at the hand.
- **`hand_mount`** is an empty at **(-0.08, 0.768, 0.02)** on top of the puck. Its axes are the world axes.
  Stand a hand there with its wrist base at the empty and fingers along +Y.

**Instancing:** the mesh `workstation` has 4 materials, so it loads as a Group with 4 child meshes. For 30–60
copies, build one `InstancedMesh` per child mesh, which gives 4 draw calls in total.
