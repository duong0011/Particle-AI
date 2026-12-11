# Particle AI

A preview frame for viewing and reviewing particle recipes (neutral, engine-independent JSON). A recipe goes through a
**renderer adapter**. There is one adapter today: `babylon-unity` (Babylon.js + a Unity-style particle engine copied from
`babylon-PS-test`). Other ways of rendering can be added later without changing the recipe or the preview page.

## Run

```bash
npm install
```

```bash
npm run dev
```

Open `http://localhost:5173/?recipe=fire-explosion`. Drag to orbit, scroll to zoom. The effect replays on its own.

- `?recipe=<name>` → `public/recipes/<name>.json`
- `?renderer=<id>` → a renderer in `src/renderers/index.ts` (default `babylon-unity`)
- `?t=<seconds>[&camera=radius,x,y,z]` → **still mode**: 1/60 s steps, `Math.random` seeded exactly as in the inspector
  capture, draws frame `t` and stops. Same recipe, `t`, camera and size → the same image, and the image shows exactly the
  particles the inspector recorded at that step. Without `camera=` the camera fits the particles of the first 0–2 s (from
  the capture). The result is in `preview.still` (step count, camera, particle count per emitter).
- `?grid=0|1` → a floor grid on the XZ plane at y = 0 (0.25 m minor cells, 1 m major cells, X axis red, Z axis blue;
  `PREVIEW_GRID` in `src/renderers/preview-settings.ts`). On by default in the running preview, off in still mode so
  review images keep to the D11 conditions.
- Console: `preview.effect.stats()`, `preview.effect.issues`, `preview.host.camera()`, `preview.host.setGrid(false)`

For an invalid recipe the page only lists the errors and **does not render**.

## Generating recipes with a model (Phase 0)

```bash
npm run generate -- --case evals/cases/fire-001.md
```

Sends one request through the Codex CLI (`gpt-6.2-sol`, reasoning medium) and saves everything to `evals/runs/<run-id>/`:
`prompt.md` (exactly what the model received), `manifest.json` (model, CLI version, flags, hash of each context file,
timing, tokens, tool-call count, check results), `events.jsonl`, `response.txt`, `recipe.json`, `inspector.txt`. A valid
recipe is copied to `public/recipes/runs/<run-id>.json` so it can be opened in the preview. The model runs in an empty
directory, without reading user config, in a read-only sandbox: it sees only the prompt. Variant `A` (baseline) = the
output contract `src/harness/contract.md` + the request. The reason for each choice: `docs/decisions.md`.

```bash
npm run screenshot -- --recipe runs/<run-id> --out <dir> --times 0.05,0.3,1
```

Captures still frames with headless Chrome (needs `npm run dev`) and writes `render-settings.json` next to the images.

## Prompt playground

On the preview page (`npm run dev`), the **Chat** panel on the left sends requests to the current model (the same
`SETTINGS` as in `src/harness/run.ts`). There is only one way to ask: **assemble from the layer library**
(`docs/layer-library.md`). The model picks layers from favorite effects that have been cut and tagged (`src/layerlib`),
sets their scale, then a second pass checks the sizes; the model does not write the recipe itself. The assembled effect
opens in the preview on its own. Not shown in still mode (`?t=`).

"Remember history" sends the earlier requests and the effect being viewed along, so "thicker smoke" or "twice as big"
keeps editing that effect. Sessions are stored in `evals/playground/<session>/` (ignored by git): `turns/<nn>.json`
(request, options, status, result) and `turns/<nn>/` (the model calls `pick/`, `check/` and `assembled.json`). Old
sessions may still hold turns from removed modes (Whole effect, Layer plan, Layer edit): they can be viewed but not
continued.

"New session" starts with an empty context. "Remove" permanently deletes the selected session (turns, model output,
effects in `public/recipes/playground/<session>/`); "Clean up" deletes every other session; a session that is running a
turn is not deleted. Each session runs one turn at a time; the "Stop" button stops the model. To re-run a turn by hand:
`npm run playground -- turn --session <id> --turn <n>`. The **Layers in preview** panel toggles or solos each emitter
while previewing a recipe (preview only; the recipe does not change).

## Baseline (Phase 1)

```bash
npm run baseline -- --id <id> [--variant A] [--repeats 2] [--concurrency 3] [--cases fire-002,fire-003]
npm run scores -- --id <id>
```

`baseline` runs every case in `evals/cases/index.json` × the repeat count through one variant with the same settings.
Results are written to `evals/baselines/<id>/`:
- `baseline.json`: run conditions (model, context/schema/rubric hashes, git).
- `runs/<case>-r<n>/`: each run.
- `summary.md`: validity, case limits, findings.

An existing id is never overwritten.

After Codex scores against `evals/rubric.md` into `review/<batch>/scores.json`, `scores` merges them into `scores.md`
(dev/holdout averages, per case, errors of the dev runs). First baseline: `evals/baselines/a-20261208/report.md`.

## Knowledge (Phase 2)

`knowledge/` holds 9 draft knowledge files. Each entry has one kind: engine, tested, hypothesis or style.
`npm run knowledge` writes `knowledge/manifest.json`, the list of files allowed into the context. Add `--check` to check
that the manifest still matches the files. The analyses used as evidence are in `knowledge/analysis/`. Candidate recipes
for review are in `public/recipes/candidates/`.

The preview now has a grey `#474747` background (D11).

References: `references/fire-explosion/README.md` (4 fire explosions from the company's playables, with sources; no
rendered images yet) and `references/real-fire/` (sustained fire from ParticlePower: a layer table + `target.json` for
scoring parameters).

## Scoring parameters against a reference

```bash
npm run refscore -- --ref references/real-fire/target.json <name|path.json|turn dir> [...]
```

Compares each layer of the recipe (its role is taken from keywords in its id) with the reference's value ranges:
loop/prewarm, size, lifetime, speed, particles/second, emission height… Prints how many checks passed and which ones
failed. Reads the recipe only; does not run the engine.

## Checking a recipe without the engine (lint)

```bash
npm run lint -- fire-explosion [candidates/crate-pop ...] [--case fire-002]
```

Prints `checkRecipe` errors (Gate 1), static warnings W1–W7 and a large-quad count (for reference only). `--case` takes
the case's limits for W6/W7. Warnings do not fail the command; only an invalid recipe returns exit code 1. Rules and
thresholds: `docs/testing-and-evaluation.md`. Sample recipes with deliberate errors: `public/recipes/lint-fixtures/`.

## Flow

```text
public/recipes/*.json
   │ fetch + checkRecipe()                       src/recipe.ts
   ▼
ParticleRecipe (Y-up, metres, seconds, 0–1 curves, sRGB hex colors)
   │ renderers[id].mount(canvas).load(recipe)    src/renderers/index.ts
   ▼
babylon-unity adapter                            src/renderers/babylon-unity/adapter.ts
   │ toUnityData(): each emitter → IUnityParticleSystemData (like the Unity Inspector)   …/toUnityData.ts
   ▼
UnityParticleSystem × N  (CPU simulation, drawn with thin instances)  src/renderers/babylon-unity/engine/
   ▼
Babylon scene: camera fits the first 2 s, replays 0.4 s after the last particle dies
```

Examples of recipe lines going through the adapter:

| Recipe | Becomes |
|---|---|
| `"lifetimeSec": [0.35, 0.6]` | `main.startLifetime = { mode: 3, minScalar: 0.35, scalar: 0.6 }` |
| `"sizeCurve": [[0,0.4],[0.25,1],[1,0.6]]` | `sizeOverLifetime.x` = linear 3-key AnimationCurve |
| `"blend": "additive"` | `UnityParticleMaterial.blend = [5, 1]` (SrcAlpha One) |
| `"shape": {"type": "cone"}` | `shape.shapeType = 4`, `shape.rotation = [-90,0,0]` (Unity emits along +Z, the recipe along +Y) |

A field the adapter cannot reproduce exactly → an `AdapterIssue` (shown on the overlay + console), never silently skipped.

## Recipe v0.2.0

See the `ParticleRecipe` type in `src/recipe.ts` and the examples `public/recipes/fire-explosion.json` (0.1.0) and
`public/recipes/references/real-fire.json` (0.2.0, looping). A 0.1.0 recipe is still valid if it uses no new fields.

- `loop` (emitter): repeats the layer's `durationSec` cycle forever; bursts fire again at the start of each cycle. In an
  effect with looping layers, the recipe's `durationSec` is only the viewing time (the inspector's capture window).
- `prewarm` (emitter, only with `loop`): the layer appears already full of particles, as if it had run for one longest
  lifetime.
- `shape.offsetM` [x, y, z]: the shape's position relative to the origin (metres); does not change the emission direction.

- `drag`: speed lost per second (m/s²), like Unity's drag when not multiplied by size/velocity.
- `shape.type`: `point` (emits in all directions from one point), `sphere`, `hemisphere` and `cone`, opening upward (+Y).
- `render.texture`: only `soft` or `default` (allowlist, files in `engine/assets/`).
- Color gradients and `opacityCurve` have at most 8 keys (Unity's limit).

## Adding a renderer

1. Create `src/renderers/<id>/adapter.ts` exporting a `RendererAdapter` (`src/renderers/types.ts`).
2. Add it to `renderers` in `src/renderers/index.ts`.
3. Open `?renderer=<id>`.

## Copied engine

`src/renderers/babylon-unity/engine/` is a copy of the `babylon-unity-particles` package (see `SOURCE.md` inside it). It
needs `@babylonjs/core` 9.38.0 and `optimizeDeps.exclude: ["@babylonjs/core"]` in `vite.config.ts` (without it there
are two copies of Babylon, shaders are not found, and the console reports `Offending line … <!DOCTYPE html>`).

## Particle inspector (M0–M4 done)

Runs a recipe without a browser, at a fixed time step with a seeded `Math.random`, recording every particle at every
step. Specification:
`docs/particle-inspector-spec.md`.

```bash
npm run inspect -- capture --recipe fire-explosion
```

- Options: `--seed n`, `--dt 1/60`, `--max-sec s`, `--max-sample-mb n`, `--force` (capture again even if a run with the
  same conditions exists).
- Output in `.inspector/runs/<run-id>/`, not committed: `manifest.json` (run conditions, particles born/died per emitter,
  limitations), `recipe.json`, `unity-data.json`, `samples.ndjson` (every particle at every step), `events.ndjson`
  (birth, death, emitter start/end, hitting maxParticles), `analysis.json` (analysis results). The 50 newest runs are kept.
- After capturing, the command prints an overview (≤ 1,500 estimated tokens): run conditions, limitations, timeline, one
  block per emitter (particle counts, motion, lifecycle, spatial, recipe conformance checks) and findings R1–R7, e.g.
  particles cut off abruptly (R2) or hitting `maxParticles` (R3). Each finding points to `E..` evidence and a follow-up
  command. Full report: `report.md` / `report.json` in the run directory. When the analysis code changes, old runs are
  re-analysed from the saved files, without capturing again.
- Follow-up queries, using the run id from the overview:

  ```bash
  npm run inspect -- report --run <run-id> [--format md|json] [--budget-tokens n]
  npm run inspect -- emitter --run <run-id> --id sparks --sections lifecycle,conformance [--from 0.3 --to 0.5]
  npm run inspect -- evidence --run <run-id> --id E53,E54
  npm run inspect -- events --run <run-id> --emitter sparks --type death --limit 10 [--cursor 10]
  ```

- Exit codes: 0 ok, 1 invalid recipe, 2 invalid arguments, 3 no such run / emitter / evidence.
- Multiple seeds: `capture --recipe fire-explosion --seeds 1,2,3` (2–32 seeds) captures one run per seed and groups them
  as `<recipe>-seeds-<hash>`. The group overview gives min/median/max across seeds, and how many seeds each finding
  occurs in. `report --run <group>` prints that overview again; `emitter`, `evidence` and `events` need a member run.
- Comparing two runs or two groups (before and after a recipe edit):

  ```bash
  npm run inspect -- compare --baseline <id> --candidate <id> [--tolerance-file f.json] [--budget-tokens n] [--all]
  ```

  Prints the recipe differences (JSON pointers), measurements that changed beyond tolerance, conformance checks whose
  result changed, and findings added/removed. If `dt`, seed, engine, adapter, capture code, sampling step or the
  `--max-sec` window differ, the first line is `UNCONTROLLED: …` and no change is attributed to the recipe edit. Default
  tolerances: any change in a count counts; times > 1 step; continuous values > 5 % and above a floor. The tolerance file
  is JSON with the keys `time_steps`, `relative`,
  `speed_mps`, `distance_m`, `accel_mps2`, `curve`, `fraction`.
- The agent (Claude Code) follows the procedure in `CLAUDE.md`: capture first, read the overview, query only what is
  needed, tie each claim to one piece of evidence and one recipe field; before claiming an edit is better, `compare`
  with the same seed and `dt`.
- M4 benchmark (inspector vs. viewing preview images through Codex): `docs/benchmark-m4.md`.
- Bursts above `maxParticles` are not dropped: the excess is spawned gradually as room frees up (an engine trait).
- `npm test`: tests capture and analysis. `npm run typecheck`: checks both browser and Node code.
- Against the real preview: `npm run dev`, open `/src/inspector/parity.html?recipe=fire-explosion`; it must print
  `PARITY: identical`.
- The capture's random draws differ from the running preview's (the preview uses the real `Math.random`); the simulation
  rules are the same.

Limitations and deferred work:
- Measurements are simulation state (position, velocity, color, alpha), not pixels: texture, blending, streak length and
  draw order must be checked with images (the codex-visual-review workflow).
- The preview cannot yet stop at exactly time `t` with the capture's random draws (deferred, spec section 15).
- Not yet available: performance measurement, moving/rotating emitters, looping effects, sub-emitters, a second
  renderer, an MCP server.
- The thresholds of rules R1–R7 are still constants in code (not yet configurable through a file).
- The copied engine is not modified: capture replaces `Math.random` with a seeded version only while capturing.

