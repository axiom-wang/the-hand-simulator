# Model-company deck — brief for every agent

You are building part of the **model-company customer deck** (模型公司客户介绍 PPT): a 3D web
presentation for CEOs of embodied-AI model companies. A sales rep clicks through it on a laptop, ~15 min.

- **Design (read it first, in full):** `c:\Users\xynova\Desktop\曦诺未来\01_产品\模型公司客户介绍PPT_3D设计方案.md`
  (Chinese). Section 四 = visual elements, 五 = per-page design, 七 = tech notes, 八 = assets, 十 = red lines.
- **Mother deck it extends:** `c:\Users\xynova\Desktop\曦诺未来\01_产品\客户介绍PPT_3D设计方案.md` (general deck, already built).
- **Spec numbers:** only from `c:\Users\xynova\Desktop\曦诺未来\01_产品\参数口径表_待确认清单.md` part 一. A number that is not there never appears on screen.

## Where the code is

- Work ONLY in the worktree **`E:\the-hand-simulator-model`** (branch `xynova/model-deck`).
  **Never touch `E:\the-hand-simulator`** — another session is building a different deck there right now.
- Dev server is already running: **`http://localhost:5190/deck.html?v=model`** (vite, hot reload). Don't start another one.
  The general deck is `http://localhost:5190/deck.html` (must keep working).
- Deck engine: `src/deck/engine.ts` (Stage, Actor, camera `look`, `cast`), `src/deck/main.ts` (page runner, text timing
  `data-at` / `data-beat` / `data-beat-hide`, beats, `window.deck.go(i, t, beats)`), `src/deck/pages.ts` (Ctx/Page types and
  the 14 general pages — read 2–3 of them as the reference for style and quality), `src/deck/deck.css`.
- Rig/asset code: `src/xynova/studio-rig.ts`, `src/xynova/controller.ts`. Assets: `public/xynova/**`.
  Left and right hands both exist: `public/xynova/{prima1,flex2}/{model}-{left,right}.glb|.json`.
- Webcam teleop already exists in the showcase: `src/input/camera.ts` (MediaPipe), `src/input/landmarks.ts`,
  `src/showcase/sources/motion.ts`, `src/showcase/chapters/c4-teleop.ts`, `src/showcase/recordings/teleop-demo.json`.
- Model deck code lives in **`src/deck/model/`**: `pages.ts` (page list, already wired), `p01.ts` … `p13.ts`
  (one file per page, currently stubs), `kit.ts` (shared helpers, owned by the foundation agent), `model.css`.
  `src/deck/deck-set.ts` switches `?v=model`.
- New 3D assets go in **`public/xynova/model/`**.

## File ownership (parallel agents — do not edit files you don't own)

- Your prompt says which files you own. Edit only those. If you need a change in a file you don't own
  (kit.ts, engine.ts, main.ts, studio-rig.ts, deck.css, pages.ts…), **don't make it** — work around it in your own file,
  or list the exact change you need in your final report.
- Page-specific CSS: put it in your own page file as a string injected once, or in a CSS file named after your page
  (`src/deck/model/p05.css`, imported from your page file). Don't edit `deck.css`.

## Company DLP — must follow

This laptop runs a DLP that **encrypts newly created files** (content starts with `%TSD-Header`) depending on which
process writes them and the extension. Encrypted source files can't be read by the Read/Edit tools.

- **Create and edit source files only with the Write / Edit tools.** Never create source files with shell redirection,
  heredocs, `sed -i`, `cp`, or `git checkout`.
- Node scripts may write `.ts`, `.json`, `.glb`, `.bin` (they stay plain). Blender output: check it.
- After creating any file by a non-Write route, check it: `head -c 12 <file>` must not print `%TSD-Header`.
- One-off node scripts: write them with the Write tool as **`.ts`** (node 24 runs .ts directly) in your scratch folder.
- Screenshots (.png) get encrypted and can't be viewed. **Check visuals with the text renderer instead:**
  `node E:/the-hand-simulator/tools/deck/peek.mjs "http://localhost:5190/deck.html?v=model" <page>:<seconds>[:<beats>] … --cols=150`
  (prints an ASCII picture; `o` = signal orange). Add `--eval="<js expr>"` or `--eval-file=<file>` to print numbers
  (e.g. projected bounds of an object via `window.deck`), `--no-art` to skip the picture. Pages are 1-based.
  It launches headless Chrome; keep runs short and don't run many in parallel.
- Typecheck: `node node_modules/typescript/bin/tsc --noEmit -p .` from the worktree root.
- Don't commit. The planner commits.

## Visual and content rules (from the design doc — non-negotiable)

- Brand: 曦诺 VI 规范手册 V2.0 (tokens in `src/brand/tokens.ts` + `src/brand/brand.css`, logo in `src/brand/logo.ts`).
  Stage is 微白 #FAFAFA → 浅银 #E8E8E8 (shared with the general deck). UI accents (kicker bar, big number, selected
  states) are **脉冲蓝 #1C75F7** (`--accent`). **Brand orange #FE5000 (`ORANGE` / `--force`) = force / touch / contact
  only**, never decoration, never orange small text. Mapping lines, trajectories: near-black thin lines (#161616).
- Type: Noto Sans SC (Chinese) + Altone Variable (Latin, numbers, labels; `--en` / `FONT_EN`). No monospace except code.
  No wide letter-spacing (≤ .06em). Fonts are subset by `tools/deck/build-fonts.ts`: re-run it after adding copy.
- Cover and closing pages set `theme: 'brand'` (智核蓝 → 脉冲蓝 → 微白 gradient, white type and logo).
- Four visual elements: **人手虚影** (translucent warm-white human hand + skeleton lines), **线框孪生** (grey wireframe hand
  on a grid floor = simulation), **信号橙** (force / tactile), **数据带** (per-frame translucent slices along a time axis,
  foldable into a data block).
- Every page's message is carried by **3D motion**, not by text/tables. Text per page: one title line, ≤1 big number,
  ≤2 lines of description, small source/“示意” line at the bottom. Text sits in the left third; the subject sits
  right of centre (see camera `shift`).
- Honesty: anything illustrative gets "示意" on the page. No model success rates. Never say sim and real are identical,
  that Flex 2 has force control, 24-hour operation, or "one-click export". No competitor names or shapes in the main pages.
  No brand look-alikes (arms, gloves, competitor hands). Internal structure: never use `illustrative_*` meshes or the
  `tendon_drive` clip; never show actuator count/layout.
- Performance: must hold ~60 fps on an ordinary laptop. Use instancing for many objects, cap particle counts, dispose
  what you create (objects added via `c.add` are removed on page exit; geometries/materials you create per enter
  should be cached module-level or disposed in `c.exit`).
- Pages must survive: entering from either direction, `R` replay, jumping by number key, and the user dragging the
  camera. Anything you change on shared actors (`c.a.prima1` etc.) must be undone in `c.exit`.
- Speaker notes (`notes`): Chinese, plain words for a sales rep talking to a CEO, from the design doc's 讲稿 items.

## Report back

Final message: what you built (files), how each page looks over time (describe beats/timings), what you verified
and how (peek frames, typecheck), anything not done, and any change you need in a file you don't own.
