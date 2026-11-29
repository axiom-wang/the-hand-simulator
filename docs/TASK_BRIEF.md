# Task implementation brief (for contributors)

Project: 《给你一只机械手》The Hand Simulator — a browser game. The player controls a robot hand
(webcam hand tracking via MediaPipe, or mouse fallback) and attempts everyday dexterous tasks.
Four hands with *real* capability differences:

| id | code | form | DoF | notes |
|----|------|------|-----|-------|
| `pincer` | PX-1 | claw (approach +Z) | 1 | parallel jaws (2 prismatic joints, chains `jaw-a`/`jaw-b`), 120 N, no force sensor, μ 0.35, stiff → crushes things |
| `soft` | SF-3 | claw (approach +Z) | 1 | 3 pneumatic silicone fingers (chains `finger0..2`, 6 segments each, adaptive wrap), 1.2 N/finger, slow (τ≈0.2 s), μ 1.1 |
| `bionic` | BX-6 | anthro | 6 | 5 fingers, each finger's 3 joints coupled to 1 motor; thumb rotation + bend; 10 N/finger; μ 0.72; noisy current-based force estimate |
| `tendon` | TX-20 | anthro | 20 | every joint independent (abduction + 3 flex per finger, thumb opp + 3 flex), springy tendon dynamics, 6 N/finger, fast, tactile fingertips, μ 0.85 |

The core message: *every fingertip action humans take for granted is still an engineering problem for robots.*
It must come through gameplay (and one short, accurate line of copy), never lectures.

## Conventions
- SI units (metres, kg, N). Y up. The camera looks at the table from the front (+Z is toward the viewer).
  The table is the infinite floor at y = 0.
- Anthro hand authoring frame: wrist at origin, fingers +Y, palm normal +Z, thumb +X (right hand;
  mirrored for left hands via `hand.mirror.scale.x`). Claws: approach axis +Z, jaws along X.
- Physics: Rapier (`RAP` exported from `src/physics/world.ts`), fixed step `pw.h = 1/120`.

## Key APIs (read these files fully before coding)
- `src/tasks/Task.ts` — `Task` base class, `TaskEnv`, `HudModel`, `TaskResult`, `GaugeModel`.
- `src/tasks/egg.ts` — **reference implementation**. Copy its structure, quality bar and tone.
- `src/tasks/kit.ts` — shared materials/props helpers (`mats`, `latheGeometry`, `fixedMeshProp`, `samplesFromGeometry`, `blobGeometry`, `targetMarker`).
- `src/physics/world.ts` — `Prop` (dynamic/fixed bodies with an SDF `shape` the hand can touch), callbacks `onImpact`, `onForce`, `onGrasp`; `prop.held`, `prop.squeeze`, `prop.contactCount`.
- `src/physics/handPhysics.ts` — `HandPhysics`: compliant finger chains stop at SDF surfaces; unresolved closure becomes force (`chain.force`, `chain.deficit`, `chain.sensed`); opposing contacts with enough friction **attach** the prop (kinematic, follows the hand); slip & release are automatic. `hp.contacts` (per-step list), `hp.grasps`, `hp.statics` (SdfBody[] the hand cannot penetrate), `hp.release(prop)`, `hp.rootPos/rootQuat/rootVel`, `hp.graspPoint()`, `hp.pressForce`.
- `src/core/sdf.ts` — shapes: sphere, egg, ellipsoid, capsule `{a,b,r}`, box `{hx,hy,hz,round}`, cylinder `{h(half),r}`, bowl, torus, halfspace, union (`unionPart`).
- `src/hands/RobotHand.ts`, `src/hands/specs.ts`, `src/hands/types.ts` — `hand.spec` (id, code, form, sensing, friction, gripN…), `hand.links` (node, spheres, tip, palm, chain), `hand.chains`, `hand.actuators`, `hand.anchors` (`grasp`, `cable`; anthro also `tip0..tip4`), `hand.chirality`.
- `src/input/controller.ts` — `Workspace` (bounds for the steered grasp point, `depth`, `neutral` orientation quaternion applied when the player's palm faces the camera, `rotGain`, `maxTilt`). `env.input.pose` is the `HumanPose` (curl[5], flex[15], abd[5], thumbOpp, pinchDist, grip). Mouse: `input.mouse.grip`, `input.mouse.fingers[0..4]` (keys 1–5).
- `src/audio/audio.ts` — `audio.contact/impact/crack/splat/squirt/peel/rip/juice/pluck/stringSnap/metronome/ui/success/fail`.

Per-step order (Game.updateTask): `hand.stepActuators` → `hp.step` → `task.fixedUpdate(h)` → `pw.step()` → `task.postStep(h)`; then per frame `task.update(dt)` (call `super.update(dt)` so `elapsed` accumulates) and `task.hud()`.

## Quality bar
- Minimal, refined industrial aesthetic (Braun / Teenage Engineering). Warm off-white, graphite, natural
  materials; the single accent `#FF4F1A` used sparingly. Props are procedurally modelled with care:
  correct real-world proportions, bevels, physically based materials, contact shadows (castShadow/receiveShadow).
- Comedy comes from physics (squirting peanuts, flying pens, juice), never from cartoon effects or emoji.
- Copy is Chinese, concise, dry. Insight lines must be factually safe — no invented statistics.
- `TaskResult`: grade (zh + en), headline + label, 2–4 stats, insight, first-person `shareLine`, numeric `score`, short `record`.
- HUD: `objective` changes with the phase; `hint` for contextual nudges (hand-specific when useful); `progress` for counts; a `gauge` when force matters.
- Robust: no exceptions, no NaNs, objects that leave the table get respawned, `reset()` fully restores the task.

## Testing
The dev server normally runs at http://127.0.0.1:5173 (check with `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:5173/`; if not running, start `npx vite --port 5173 --host 127.0.0.1` in the background). Use headless Chrome via `playwright-core` (`channel: 'chrome'`), see `tools/play.mjs` and `tools/probe.mjs`:
```js
await page.evaluate(([task, hand]) => {
  const app = window.__app; app.startMouse(); app.taskId = task; app.handId = hand; app.startTask();
  const g = app.game;            // g.input.override = new THREE.Vector3 target for the grasp point
  g.input.override = g.hp.rootPos.clone().set(x, y, z);
  g.input.mouse.grip = 0.6;      // closure 0..1; g.input.mouse.fingers[2] = 1 curls the middle finger
}, ['egg', 'bionic']);
```
Take screenshots and look at them. Verify: the task is completable with the hands that should succeed; the intended failure modes happen with the others; nothing is occluded or out of frame; the hand can reach everything.

## Rules
- Only edit your own task file(s) (`src/tasks/<task>.ts`, optional `src/tasks/<task>/*`) and your own scripts in `tools/`.
- Do not edit core files (physics, hands, input, app, ui, render, egg.ts, registry.ts, Task.ts, kit.ts). If a core change would help, work around it locally and describe the proposed change in your final report.
- `npx tsc --noEmit` must report zero errors in your files. No git commands. No new npm packages.
