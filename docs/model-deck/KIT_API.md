# Model-deck kit — API reference (from the foundation agent)

Import everything from `src/deck/model/kit.ts` (code in `kit/human.ts`, `ghost.ts`, `retarget.ts`, `hands.ts`,
`prims.ts`, `live.ts` — read the source for details). Units: metres, radians.
Working sandbox showing all of it: `src/deck/model/dev.ts` at `http://localhost:5190/deck.html?v=model&dev` (beats 0–4).
**Read dev.ts first — it is the reference usage.** New props (Blender): see `public/xynova/model/ASSETS.md`.

## Human hand asset
`public/xynova/model/human/{left,right}.glb` — WebXR Input Profiles `generic-hand` (@webxr-input-profiles/assets@1.0.20),
MIT. Served locally.

## Hand frame (one convention everywhere: ghost holder, robotHandFrame, handFrame, HumanPose wrist channels)
Origin at the wrist joint; **+Y** wrist → middle knuckle (toward fingers); **+Z** out of the palm;
**+X** = Y × Z (thumb side on a right hand, little-finger side on a left hand).
Wrist channels rotate as `Ry(s·wr_rot) · Rx(wr_flex) · Rz(−s·wr_dev)`, s = +1 right, −1 left.

## Loading — IMPORTANT page rule
`preloadModelKit({hands?, twins?})` loads ghost GLBs, clips, Prima 1/Flex 2 configs and sets up retarget; idempotent —
call `void preloadModelKit()` early (e.g. at module level of a page or in p01).
`deck.go` and peek step a page before promises resolve, so build pages with **`useHands` / `useGhosts` / `useTwins` /
`whenLoaded`**, which run synchronously once assets are cached. In peek, use the first spec only to warm up
(e.g. `1:0.1`), then the real frames.

## Human pose and clips (`kit/human.ts`)
- `HAND_JOINTS` (25 WebXR names), `HandJoint`, `JOINT_PARENT`, `jointIndex(name)`.
- Channels: thumb `th_opp th_abd th_mcp th_ip`; fingers `{ix,md,rg,pk}_{abd,mcp,pip,dip}`; `arch`, `wr_flex`, `wr_dev`,
  `wr_rot`; wrist position `tx ty tz`.
- `HumanPose = Partial<Record<Channel, number>>`; `RANGE`, `clampPose(p)`, `mixPose(a,b,w,out?)`,
  `wristTransform(pose, side, pos?, quat?)`.
- `HandKinematics(bind, side)`: `frame`, `rest[]`, `palmLength` (0.0917 m), `solve(pose,out?)` → 25 Matrix4 in hand
  frame (no wrist channels), `positions(pose, withWrist)`.
- `ClipPlayer(clips)`: `pose`, `clip`, `t`, `rate`, `idle` (default `'relaxed'`; `null` = stop at end), `onEnd[]`;
  `play(name|names[], {idle?, blend?, rate?})`, `hold(name, t, blend?)`, `set(pose)`, `update(dt) → pose`,
  `duration(name)`, `has(name)`. PCHIP sampling.

Clips (`public/xynova/model/human-clips.json`, hand-authored):
| clip | length | notes |
|---|---|---|
| `relaxed` | 4.4 s loop | breathing |
| `fist_open` | 2.6 s | hold, index-first cascade |
| `twist_cap` | 3.0 s | grip at 0.6 s; rolls 0.6–1.2 and 1.6–2.25 s |
| `cylinder_wrap` | 2.5 s | squeeze at 2.05 s, held (palm arch) |
| `thumb_little_pinch` | 2.0 s | contact at 1.05 s, held |
| `pick_flip_place` | 5.0 s | reach →0.9, grasp 1.15, lift 1.6, wrist turn 1.6–2.9 (≈120°), place 3.5, release 3.85, retract →5.0. Authored **palm-down** (hand +Z down, +Y forward): orient the holder for that |
| `fingertip_reach` | 4.0 s | index extended, ty 0 → 0.06 |

## GhostHand (`kit/ghost.ts`) — 人手虚影
`GhostHand.create(side, {onTop?, color?})` (async) or `GhostHand.createNow(side, opts)` (sync; null until loaded).
Skin #F6F1EA + fresnel rim, depthWrite off; #222 skeleton lines + joint dots (renderOrder skin 6, lines 7, dots 8).
`holder` (the hand frame — place this) → `wrist` (wrist channels). Members: `kin`, `player`, `mesh`, `skinMaterial`,
`lines`, `dots`, `pose`, `joints`. Opacity: `skin` (default .55), `skeleton`, `jointDots`; setters `lineWidth` (px),
`dotSize` (m). Pose: **`setPose(pose)`** (always use it), `update(dt)` advances the player, `play(...)`.
Queries: `joint(name, target?)` world pos, `jointLocal(name)`, `samplePoints(n, out?)` world-space skin points
(area-weighted, point k stays on the same spot each call), `skinnedVertices()`. `dispose()`.

## Retarget (`kit/retarget.ts`)
`retarget(pose, 'prima1'|'flex2', side?, {wrist?=true, pinchSnap?=true}) → {targets, joints, thumbError, wristResidual}`
- `targets` → `actor.rig.control.setPose(targets)`.
- `joints[]`: `{joint, human, passive, desired, value, follow 0..1}` per robot joint (for mapping lines).
- `wristResidual {flex, dev, rot}`: wrist motion the hand can't take (give it to the holder/arm).
- Prima 1: MCP→XF4, abd→XF3, PIP→XF2, DIP→XF1, `arch`×0.9→LF5 (the little-finger palm joint); no wrist joints.
- Flex 2: abd→XF4, MCP→XF3, XF2 = mean(PIP,DIP), XF1 passive copy; WR1 = −wr_flex, WR2 = wr_dev.
- Thumb: damped IK on the URDF; snaps to a robot fingertip when the human thumb is within ~9–18 mm.
- Also: `RobotKinematics(config)`, `HUMAN_OF[model][joint]`, `handFrame`, `retargetReady`, `FLEX_HUMAN_SCALE`.

## Robot hands, overlay, twin (`kit/hands.ts`)
- `getHand(model, side, slot) → Promise<Actor>` / `getHandNow(...)` — pooled extra hands, same look as stage actors.
  Left = right rig under scale.x = −1 (studio clips, setPose, retarget all work).
- **Page helpers:** `useHands(c, specs, ready)` (c.add + per-frame tickHand + resetHand on exit; actors start hidden —
  call `a.place(...)` in `ready`), `useGhosts(c, [{side, onTop}], ready)` (one ghost per enter, disposed on exit;
  **you tick it**: `g.update(dt)`), `useTwins(c, specs, ready)`, `whenLoaded(c, now[], load, fn)`,
  `tickHand(a, dt)`, `resetHand(a)`, `sideOf(a)`.
- `robotHandFrame(a, out?)`, `robotJointWorld(a, joint, target?)`, `humanJointOf(model, joint)`.
- `overlayGhost(g, a, {scale?})` — call every frame; ghost holder's parent must have identity transform.
  Prima 1: wrist on wrist, scaled by palm length. Flex 2: scaled ~1.13, anchored at middle knuckle.
- `MappingLines(max, {width, color, onTop})`: `.object`, `.minFollow = .5`, `update(g, a, res, count?)` (raise
  `count` to reveal lines one by one), `dispose()`.
- Twin (线框孪生): `makeTwin(model, side, slot) → Promise<Twin>`; #8A8A88 feature edges + depth-only fill;
  `holder`, `opacity`, `xray`, `setPose(q)`, `copy(actor)` (call each frame to mirror an actor).
  **Looks faint in ASCII — strengthen it in your page if needed (opacity/colour), don't edit kit.**
- `gridFloor(size=.6, {minor=.01, major=.05, color, opacity})`.

## Small pieces (`kit/prims.ts`) and live (`kit/live.ts`)
- `gateBadge(c, n) → el` (top-right five dots 动作空间·仿真迁移·触觉·数据采集·长期稳定; earlier `.done`, current
  `.now`); `gateDone(el)` lights the current one; `gateBadgeHtml(n)`, `GATES`. Styles in `model.css`.
- `lineMaterial({width, color, opacity, onTop, dashed})`, `polyline(points, mat)`, `setLinePoints`,
  `segments(max, mat)`, `setSegments`, `glowDot(radius=.006)`, `dataBlock(size=.036)` (`userData.setOpacity(k)`),
  `INK`.
- Live webcam: `poseFromMeasurement(m)` (measurement from `src/input/camera.ts`/`landmarks.ts`),
  `poseFromLandmarks(world, image, label, aspect)`, `liveHandQuaternion(m)`; ghost side =
  `m.chirality === 1 ? 'right' : 'left'`. **Untested with a real camera** — must fall back to a clip/replay
  gracefully when there is no camera or permission is denied.

## Known limits
1. **Flex 2 retarget can't close pinches** (thumb–index ~30 mm apart). For real Flex 2 pinches/grasps use studio clips
   (`gestures`, `grasp_*`). Ghost-on-Flex-2 overlay: thumbs sit 20–27 mm apart by design.
2. Clips are hand-authored; `fist_open` / `cylinder_wrap` thumb values not re-checked after an opposition change.
3. Left hands are mirrored right assets.
4. Clip player advances only via `update(dt)` — tick it in `c.every`.
