# 给你一只机械手 · The Hand Simulator

> 人类习以为常的每一次指尖动作，都是机器人仍在攻克的工程难题。
> Every fingertip action we take for granted is still an engineering problem for robots.

A browser game about dexterity. Six modes: **00 镜子 Mirror** (gesture challenges — can the robot copy
your hand sign?), **01 鸡蛋 Egg**, **02 筷子 Chopsticks**, **03 转笔 Pen spin**, **04 橘子 Orange**, **05 吉他 Guitar**.

 Your webcam tracks your real hand; a robot hand copies it. Then you try
to do the small things a three-year-old can do — pick up an egg, use chopsticks, spin a pen, peel an
orange, strum a guitar — with four very different robot hands.

## 曦诺灵巧手资产库

从首页进入「灵巧手资产库」，或打开开发服务器的 `/xynova.html`。可检查 Flex 2、Prima 1 的左右手网格、关节限位与联动，并下载 GLB、Blender 工程、URDF 包及控制配置。[资产清单、使用方法与验证结果](docs/xynova/README.md)

## Run it

```bash
npm install
npm run dev        # http://localhost:5173  (camera needs localhost or https)
npm run build      # static site in dist/
npm run preview    # serve dist/ on http://localhost:4173
npm test           # retargeting unit tests
```

`dist/` is a fully static site (no server code): host it on any static host with HTTPS.
The MediaPipe runtime and hand model are bundled locally in `public/` — nothing is fetched from
third-party CDNs and **camera frames never leave the browser**.

## Play

- **Camera** (recommended): raise one hand, palm toward the screen. Move it to move the robot; move toward /
  away from the screen for depth; close your fingers to grasp. `C` re-centres depth.
- **Mouse / touch**: pointer moves the hand, wheel (Shift = fine) or hold left button to close, right
  button to open, `X` thumb–index pinch, `1–5` curl single fingers, `W/S` depth, `Q/E` wrist roll.
  On touch screens a grip slider appears.
- `F1–F4` hot-swap hands mid-task · `R` record a clip · `P` poster · `Esc` pause.

## The four hands

| | | DoF | what it teaches |
|---|---|---|---|
| **PX-1** 钳 | parallel gripper | 1 | strong, precise, blind: no force sensing, so the egg is a gamble |
| **SF-3** 软 | pneumatic soft gripper | 1 | gentle by construction, but slow and weak; no fingernails, no thumb |
| **[Prima 1](docs/xynova/README.md)** | Xynova anthropomorphic hand | 22 | independent finger flexion and sideways motion |
| **[Flex 2](docs/xynova/README.md)** | Xynova anthropomorphic hand | 19 | 17 active hand joints, four coupled distal joints and two wrists held at zero |

The differences are mechanical, not cosmetic: joint coupling, actuator dynamics (rate / pneumatic lag), force limits, stiffness, friction and the sensing available to the HUD all differ.

## How it works

- **Tracking** — MediaPipe Hand Landmarker (WASM + GPU) → per-joint flexion/abduction, thumb opposition,
  pinch distance and palm frame in a mirrored ("selfie") space, smoothed with One-Euro filters
  (`src/input`). Retargeting maps that pose to each hand's actuators, with a pinch assist so robot
  fingertips meet when yours do (`src/hands/specs.ts`).
- **Physics** — Rapier for rigid bodies. Fingers are *compliant chains*: joint targets are resolved
  against analytic signed-distance fields so links stop at surfaces; the unresolved travel becomes contact
  force (a series-elastic model). Opposing contacts whose friction can carry the load attach the object;
  insufficient grip slips and drops it; too much force cracks it (`src/physics/handPhysics.ts`).
- **Rendering** — three.js, studio lighting, GTAO, procedural models and textures; no external art assets.
- **Sound** — fully synthesized Web Audio: per-hand servo character, contact sounds, egg crack,
  Karplus–Strong guitar (`src/audio/audio.ts`).

## Facts used in the copy

- Moravec's paradox (Hans Moravec, 1988).
- The human hand: 27 bones; commonly modelled with ~27 degrees of freedom; ~17,000 mechanoreceptive units
  in the glabrous skin of the hand (Johansson & Vallbo, 1979).
- Pen spinning was learned in simulation by a Shadow-hand model in NVIDIA's *Eureka* project (2023),
  where an LLM wrote the reward functions.
- Lifting an egg needs on the order of 1 N of grip; quasi-static shell failure is typically tens of newtons.

## Project layout

```
src/
  app/Game.ts          simulation runtime (stage, physics, hand, task loop)
  hands/               robot hand kinematics, geometry and per-hand specs
  physics/             Rapier world wrapper and the compliant grasp solver
  input/               camera tracking, landmark→pose, mouse/touch, controller
  tasks/               00 mirror · 01 egg · 02 chopsticks · 03 pen · 04 orange · 05 guitar
  ui/                  DOM UI, callouts, poster, clip recorder
  audio/               synthesized sound engine
tools/                 headless play-test scripts (playwright-core + system Chrome)
tests/                 vitest unit tests
```
