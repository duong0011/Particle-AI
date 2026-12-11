# Decisions

Architecture and experiment decisions, newest last. Each says what was decided, why, and what it costs. The plan they
follow: `particle_ai_implementation_plan.md` (Phase 0–8).

## D1. Model access: Codex CLI, `gpt-6.2-sol`, reasoning medium (2026-12-08)

- Decided by the project owner: generation goes through the Codex CLI (`codex exec`) with model `gpt-6.2-sol` and
  `model_reasoning_effort = "medium"`. The id is the CLI's own (`~/.codex/models_cache.json` lists `gpt-6.2-sol`,
  display name "GPT-6.2-Sol"); no API key or SDK.
- Verified with a real request: run `evals/runs/fire-001-A-20261208T075550` (codex-cli 0.170.0, exit 0, 64 s,
  19,361 input / 2,751 output tokens, valid recipe on the first try).
- Cost: access is the owner's Codex sign-in on this Mac, not a service account. Fine for Phases 0–6 run locally; a
  shared internal service (Phase 7) needs an approved service path first.

## D2. The harness isolates the model from this machine (2026-12-08)

`src/harness/generate.ts` runs `codex exec` with `--ignore-user-config` (no MCP servers, plugins or hooks from
`~/.codex/config.toml`), `--ignore-rules`, `--ephemeral`, a read-only sandbox, in an empty temporary folder, and with
the prompt on stdin. So the model sees only the prompt, and cannot read this repo's knowledge, recipes or reviews.

- The Codex agent's own system prompt stays (it is part of the runtime) and is the same for every variant.
- The harness counts tool calls in the event log (`manifest.json` → `result.toolCalls`); a run that used tools is
  suspect for a baseline. The first run used none.
- Settings are constants in the harness (`SETTINGS`) and are written to every manifest. Change them only between
  experiments, never between the variants of one experiment.

## D3. Output contract: recipe 0.1.0, strict schema, shared contract text (2026-12-08)

- `src/recipe.ts` is the authority: `checkRecipe()` decides validity, and an invalid recipe is never rendered.
- `schemas/particle-recipe.schema.json` is the structured-output form passed to `codex exec --output-schema`: every
  field required, unused optional fields `null`. The harness drops the nulls before `checkRecipe()`. The schema is
  written by hand from `recipe.ts`; when one changes, change the other.
- `src/harness/contract.md` explains units and fields to the model. It is format only, with no design advice, and is
  part of every variant (it is the contract, not knowledge). Its hash is in each manifest.

## D4. First concept: stylized fire explosion (2026-12-08)

As the plan proposes. Case `evals/cases/fire-001.md` is the plan's example prompt without the reference sentence.

## D5. References: the company's own shipped explosions, as data only (2026-12-08)

`references/fire-explosion/README.md`: four fire explosions from XP Hero, Smash Down and Pizza Ready, found in the
Playable Studio Asset Library, with provenance (repo, Unity path, branch @ commit) and their layer tables.

- Gap: no rendered picture or clip. Library thumbnails show textures, not effects. Getting frames needs Unity or a
  converter from the library reading to this preview.
- Files stay in the library; the repo keeps pointers only.

## D6. Repeatable preview: still mode (2026-12-08)

`/?recipe=…&t=…` steps the simulation at 1/60 s with `Math.random` seeded exactly as the inspector capture, draws
frame `t` and stops. Checked: live particles per emitter equal the inspector's at steps 3, 18 and 60 of v4, and two
loads give identical positions. `npm run screenshot` shoots still frames with headless Chrome. The playing preview
(no `t`) is unchanged: real frame time and real random, for looking around.

## D7. Visual review by Codex, human review still required (2026-12-08)

Image analysis is done by Codex (`gpt-6.2-sol`), per the owner's working rule. It is the same model family as the
generator, so its scores may favour its own style. Treat its scores as a first pass; Phase 4 evaluation needs at least
one human VFX reviewer, blind to the variant.

## D8. The hand-tuned recipe is a reference point, not the baseline (2026-12-08)

`public/recipes/fire-explosion.json` (v4) was tuned by hand over four review rounds before any baseline existed, which
is the reverse of the plan's order. It stays as the manual reference and a candidate approved example (Phase 2). It is
not part of any baseline, and nothing in it goes into a variant-A prompt.

## D9. Contract fix before the baseline: `lengthScale` is a multiple of size (2026-12-08)

The first model output (`evals/runs/fire-001-a-20261208t075550`) set the sparks' `render.lengthScale` to 0.12. The
adapter uses it as Unity's `lengthScale`, a multiple of particle size (0.033–0.072 m here), so the streaks were a few
millimetres long and the spark layer nearly vanished (review problem 1). The contract had said only "lengthScale sets
its length", which reads as metres. `src/harness/contract.md` and `src/recipe.ts` now say "a multiple of the
particle's size". The first run keeps the old contract (its manifest has the old hash); Phase 1 starts from the new one.

## Phase 0 status (2026-12-08)

| Plan item | State | Where |
|---|---|---|
| Model access path and model id | Done: Codex CLI, `gpt-6.2-sol` medium, real request ran | D1, `evals/runs/fire-001-a-20261208t075550/manifest.json` |
| Approved integration path | Done for local runs; shared service needs a service path | D1 |
| Concept | Stylized fire explosion | D4 |
| 3–5 references with source, style, camera, context | 4 company effects, as layer data; no rendered frames | D5, `references/fire-explosion/README.md` |
| Artifact contract | Recipe 0.1.0, schema, contract text | D3, D9 |
| Preview with fixed camera, background, settings, seed | Still mode; frames repeat byte for byte (9/9 hashes) | D6, `evals/runs/…/preview/` |
| Harness: run a request, save input/output, validate, preview | `npm run generate`, `npm run screenshot` | D2 |
| Git, README, decisions | This file, README | |
| Deliverable: hand-written recipe renders and replays | v4 | `examples/fire-explosion/` |
| Deliverable: real request through the model | Run `fire-001-a-20261208t075550`, valid first try | |
| Definition of done: reference, prompt, unmodified output, preview, documented issue | All present | `evals/runs/fire-001-a-20261208t075550/review.md` |

Known gaps carried into Phase 1: no rendered reference frames; the visual reviewer is the same model family (D7);
the inspector flags the ember layer's rate (E102: 12 births for 13.6 expected), not yet explained.

## D10. Baseline A: 24 runs, scored by Codex, with one preview limit recorded (2026-12-08)

Baseline `evals/baselines/a-20261208/` contains 12 cases × 2 repeats of variant A, run with `npm run baseline`. Its
contents:
- 8 dev cases and 4 holdout cases (`evals/cases/index.json`).
- The locked rubric v1 (`evals/rubric.md`).
- Codex visual review in 4 parallel batches, merged with `npm run scores`.

Results:
- 24/24 recipes were valid, and every case limit passed.
- The mean weighted score is 3.76: dev 3.80, holdout 3.68.
- The two repeats of a case differ by up to 0.60.

Three choices for later variants follow from this run:
- **Reading score differences.** A difference below about 0.4 on one case is noise. Compare variants on case means
  and on repeated problems, not on single runs.
- **Preview background.** The preview's black background hides dark smoke (fire-012). Change it before variant B,
  then re-shoot and re-score A's recipes with the same background so A and B are compared under one condition. The
  recipes do not need to be regenerated.
- **Flame textures.** Recipe 0.1.0 has only radial textures, so flames read as beads in every run. A skill cannot
  remove this. Adding a flame or noise texture to the format is a separate decision, and every group needs it at the
  same time.

Details: `evals/baselines/a-20261208/report.md`.

## Phase 1 status (2026-12-08)

| Plan item | State | Where |
|---|---|---|
| 10–15 prompts for one concept, varied | 12 (scale, colour, style, duration, budget) | `evals/cases/` |
| 3–5 holdout | 4: fire-003, 006, 009, 011 | `evals/cases/index.json` |
| Same model, schema, settings, adapter, camera for every group | Recorded with hashes | `baseline.json` |
| 2–3 runs per prompt, errors kept | 2 runs each; no errors occurred | `summary.md` |
| Request, response, recipe, validation, frames, latency, usage, visual notes | All saved per run | `runs/`, `review/` |
| Lock the baseline in Git, never overwrite | Harness refuses an existing id; **not committed yet** | |

Acceptance: a baseline can be replayed from its saved recipes. The reviewer names specific problems with frame
regions and recipe pointers (`scores.md`), not "good/bad". A human review of the scores is still missing (D7).

## D11. Neutral preview background (2026-12-08)

The preview now clears to mid grey `#474747` instead of black. The value lives in `src/renderers/preview-settings.ts`,
and `npm run screenshot` writes it to `render-settings.json` as `background`.

Why: on black, dark smoke had no contrast (fire-012, D10). Additive fire still reads clearly brighter than mid grey.

From now on every review group uses this background. The scores of baseline A were taken on black, so before
variant B is compared with A, A's saved recipes are shot again and re-scored on grey. The recipes are not
regenerated. Frames in `examples/fire-explosion/preview/` and in the Phase 0 review are on black, and are labelled
that way.

## D12. Knowledge base v0.1.0: drafts, sorted by kind, from dev evidence only (2026-12-08)

`knowledge/` has 7 files, 31 entries and about 9.8k tokens (estimate). `npm run knowledge` writes
`knowledge/manifest.json` (ids, kinds, hashes) and `--check` keeps it honest.

Every entry has one kind:

| Kind | Entries | Meaning |
|---|---:|---|
| engine | 7 | engine behaviour, measured |
| tested | 1 | flash-first: v3 → v4, one recipe |
| hypothesis | 18 | from references or reviews |
| style | 5 | taste |

All files are `draft`. Production context may use `approved` files only. Experiments may use drafts and record the
manifest hash.

The main hypotheses come from the dev-run ratios in `knowledge/analysis/baseline-a.md`. Higher-scoring dev runs have:
- larger puffs relative to the fire's spread;
- a larger first-frame flash;
- longer sparks.

Case scale is a confounder, so two of these hypotheses are being tested directly. Each test changes one property of
v4 and is compared blind:
- T1: alpha instead of additive fire body;
- T2: twice the puffs at half the size.

The results go into the entries' Evidence.

Holdout note: the knowledge author (Claude) saw aggregate holdout lines while baseline A was reviewed: batch
summaries and the holdout score means. No holdout recipe, frame or problem is cited in `knowledge/`. One example that
echoed a holdout case was rewritten. If a later review finds knowledge tuned to the holdout, a new holdout set is
made, as the plan requires.

Policy is kept apart from craft. The output contract (`src/harness/contract.md`) stays the same for every variant.
Knowledge holds craft only, with references cited by library id and no copied content.

## D13. Prompt playground: plan the layers, then edit one layer at a time (2026-12-09)

The preview has a prompt panel for trying the current model by hand (README, "Prompt playground"). Besides one prompt → one
recipe, it has two steps:
- **Layer plan**: the model answers with a plan (`schemas/layer-plan.schema.json`: per layer id, role
  primary/secondary/tertiary, purpose, startSec, lifetimeSec, blend, emission, motion, look). The user edits it, and a
  build turn writes the recipe from the edited plan. Emitter ids that differ from the plan are noted, not rejected.
- **Layer edit**: the model answers with one emitter (schema generated from the recipe schema). The runner copies every
  other emitter from the base recipe, so they cannot change.

Why: deciding the layers first is how the fundamentals doc and the knowledge base describe designing an effect, and a
wrong layer count is cheaper to fix in a plan than in a recipe. Editing one layer with the others locked by code keeps
an iteration from silently changing parts the user already liked.

This is a tool for exploring, not an experiment variant: the baseline cases still go one prompt → one recipe, and the
playground's steps add their own instructions (`src/harness/plan-contract.md`, `layer-contract.md`) after the
unchanged output contract. Every turn keeps its exact prompt and hashes. A "plan, then recipe" variant could later be
run against A on the cases.

Chats (added the same day): a session has one effect chat (recipe, plan and build turns) and one chat per layer (the
layer edits of that emitter id), each in its own tab. With history on, a layer edit is sent the effect chat and its own
layer's edits, never other layers' edits; an effect turn is sent the effect chat only (the base recipe already carries
the layer edits, and the prompt says so). Why: a layer's thread stays about that layer, and an edit of one layer cannot
be steered by requests that were meant for another. Rule: `src/playground-chat.ts`.

## D14. Per-layer knowledge, picked into context by layer type (2026-12-09)

`knowledge/layer-types.md` has one entry per kind of layer (flash, energy-core, gas-puffs, smoke, sparks, embers,
debris, shockwave, glints, stream) and `layer.common*` rules for every layer. Each type entry says what the layer is
for, the field recipe, the hard limits of the format and engine, common failures, how to verify with the inspector,
and an example emitter. A layer plan now gives each layer a `type`, and the playground puts only the entries a step
needs into its context: common + type list (plan), common + the plan's types (build), common + the layer's type
(layer edit). About 1.2–2k tokens per step instead of the 17k of the whole knowledge.

`npm run knowledge -- --check` now also fails when an example emitter in a knowledge file is not valid recipe 0.1.0,
or when the entries and `LAYER_TYPES` (`src/layer-plan.ts`) drift apart.

Engine finding while checking the examples (entry `layer.common.drag-gravity`, kind engine): the engine adds gravity,
then removes `drag` × dt from the speed and clamps at 0. A particle that has stopped therefore **stays put when
|gravity| ≤ drag**; it drifts only when gravity exceeds drag. Controlled runs (speed 3, drag 4, 2 s, same seed and
dt): gravity +1.8 froze at 0 m/s with a median rise of 0.15 m; +4.1 and +6 kept rising (2.3 m and 5.7 m). This
contradicts the Exceptions of `lifecycle.drag-stop` ("rising fire keeps drifting up") and the example of
`motion.hang-then-rise` (drag 6, gravity +1.8, "then drift upward"). Both are now corrected (files 0.1.1), and so is
the gravity column of `motion.per-layer-profile`: fire pops and holds with gravity below drag and the smoke carries the
rise, or the fire rises with gravity above drag (drag 3, gravity +4: median rise 1.3 m, against 0.07 m for drag 6,
gravity +1.8), from controlled captures with one emitter, seed 3, dt 1/60 s. `quality.silhouette` (0.1.1) now says the upward lean
comes from gravity bending the paths during the burst: with drag 4, gravity +1.5 / +2.5 / +5 lift the fire's centroid
at 0.2–0.3 s by 0.04 / 0.07 / 0.15 m (seeds 1–3), so its example uses gravity +4 to +5.

All layer entries but the engine one are hypotheses. Their numbers come from the fire entries (dev reviews, v4,
references R1–R4) or from general practice; the non-fire types (gas-puffs, debris, shockwave, glints, stream) have no
reviewed run yet. Every example emitter was captured with the inspector without findings.

## D15. Stricter Gate 1 and static warnings; the output contract states the new rules (2026-12-09)

`docs/testing-and-evaluation.md` (v1.1) replaces the draft testing principles. That draft used field names that do
not exist in recipe 0.1.0, and its "clipped tail" rule does not apply here, because the engine never cuts particles
at `durationSec`.

Changes to the code:
- **Gate 1:** `checkRecipe` now rejects five more cases:
  - G1: unknown fields at any level.
  - G2: a cone without `angleDeg` (the adapter silently used 25°).
  - G3: `angleDeg` on a shape that is not a cone.
  - G4: `stretched` without `lengthScale > 0`.
  - G5: a curve of two or more keys that does not run from t = 0 to t = 1.
- **Gate 2a:** static warnings W1–W7 in `src/recipe-warnings.ts`, run with `npm run lint`. The `npm run baseline`
  summary gets a `warnings` column. Warnings never reject a recipe.

Changes to the output contract: `src/harness/contract.md` now states G2, G4 and G5. Its hash moved from `420e319f…`
(baseline A) to `9ac547c6…`. G1 and G3 needed no new text, because the response schema already allows no extra
fields and the contract already said "else null" for `angleDeg`.

Why the contract changed: a rule the model is not told about makes a recipe fail for reasons outside the request.

Checked:
- All 82 recipes in the repo pass the new Gate 1. This includes the 24 of baseline A, so A's "24/24 valid" stands.
- W1–W7 raise nothing on baseline A (with each case's limits).
- On a seeded fixture, W1 gives the same result as inspector R2: static end ratio 0.631, measured median 0.639 (run
  `w1-end-pop-10b62e11eed0`).
- The W2–W5 thresholds are hypotheses. No reviewed run has scored their defects yet.

What follows:
- **Comparing with A.** Baseline A ran on the old contract, so a later variant on the new one differs from A in two
  things. The contract text must stay identical across compared groups (testing doc §6.2). Before B is compared,
  run A again on this contract (a new baseline id), and compare B with that run, not with `a-20261208`. As in D9, A
  keeps its old hash in its manifests.
- **Playground.** The layer-edit and plan steps append to this contract (D13), so they get the new rules too.

## D16. Baseline A2: variant A again on the D15 contract; W1 now reads the last drawn frame (2026-12-09)

`evals/baselines/a2-20261209/` reruns baseline A with only the contract changed. The contract hash is `9ac547c6…`.
Model, settings, codex-cli 0.170.0, schema, rubric, cases, 2 repeats and concurrency 3 are as in A. Run with
`npm run baseline -- --id a2-20261209`.

| | A (`a-20261208`) | A2 (`a2-20261209`) |
|---|---:|---:|
| Valid | 24/24 | 24/24 |
| Case limits passed | 12/12 | 12/12 |
| Runs with inspector findings | 6 (all R1) | 7 (6 R1, 1 R2) |
| Layers per recipe, mean | 5.00 | 4.83 |
| Peak alive, median | 83.5 | 78.5 |
| Latency, median | 45.9 s | 44.4 s |

The new contract rules rejected nothing. A was already valid under them, so the rules did not change validity.
The visual scores of A2 are not taken yet. When they are, they are shot on `#474747` (D11).

**W1 corrected.** The one R2 in A2 (`fire-007-r2`, `gold_flame_tongues`) was not flagged by W1 as first written.
- That emitter's opacity goes from 0.67 at t = 0.9 to 0 at t = 1. With a 0.21–0.38 s life, that is one or two
  frames, so a particle is last drawn at about half opacity. Reading the curve at t = 1 gives 0 and hides this.
- W1 now evaluates each particle at its last drawn age (`lastDrawnAge`, testing doc §3.2). The engine ages a
  particle from its exact birth time, also between steps. Measured: a burst at 0.009 s with lifetime 0.09 s ends at
  an R2 ratio of 0.544, and the same burst at 0 s ends at 0.231. Both match the formula.
- Across the 48 recipes of A and A2, W1 and R2 now agree on every recipe: 1 hit on both
  (estimate 38 %, measured 39 %), 0 W1 alone, 0 R2 alone.
- A first variant that also skipped shrunken particles missed this hit, so W1 ignores size like R2 does.

A2's `summary.md` `warnings` column was written by the first W1 and shows no warning. The baseline is not rewritten.
`npm run lint -- evals/baselines/a2-20261209/runs/fire-007-r2/recipe.json` gives the current result.

From now on, B is compared with A2, not with A (D15).

## Phase 2 status (2026-12-08)

| Plan item | State | Where |
|---|---|---|
| Analyse references and baseline problems by layer, curve, timing, space, colour, silhouette | Done for dev runs | `knowledge/analysis/` |
| Principle, reason, example, exception and verification for every entry | Done (common-mistakes is a checklist pointing to entries) | `knowledge/*.md` |
| Mark hypothesis, tested rule and style | Every entry has a kind | D12 |
| Metadata `id`, `version`, `tags`, `status`, evidence; policy apart | Front matter, Evidence sections, contract apart | `knowledge/README.md` |
| 1–3 approved recipes after hand-tuning and preview review | 2 candidates (v4, crate pop) with Codex review pending; **approval needs a human** | `public/recipes/candidates/` |
| Knowledge manifest of the files allowed in context | `knowledge/manifest.json`, checked | `npm run knowledge -- --check` |

## Next experiment (Phase 3)

1. Commit Phase 2 once the candidate and pair reviews are in.
2. Write the skill and the context assembly (which entries for which request, and in what order).
3. Re-score A on grey.
4. Run variant B (contract + skill + knowledge) on the same cases and settings, and compare case means with A.

## D17. Recipe 0.2.0 (loop, prewarm, offset), sustained-fire knowledge, parameter score against a reference (2026-12-09)

Why: a "burning fire" request produced a one-shot effect of small, fast particles. Compared with the Real Fire
reference (`references/real-fire/`, ParticlePower `e07dd69edaa0`), the gap came from the format (no loop, no emission
offset) and from knowledge written for explosions (`docs/reports/real-fire-gap-2026-12-09.html`).

Changes:
- **Recipe 0.2.0.** Emitter `loop` and `prewarm`, `shape.offsetM`. `checkRecipe` still accepts 0.1.0, where the new
  fields are unknown fields. G6: `prewarm` needs `loop`. The adapter maps them to `main.loop`, `main.prewarm`,
  `shape.position` (not turned by the shape rotation). The engine already had all three.
- **Contract and schema.** `contract.md` drops "plays once" and explains the fields; schema enum `0.2.0`. Contract
  hash `9ac547c6…` → `9792409d…`, so later runs are not comparable with A2 without a rerun (D15).
- **Inspector.** A looping recipe is captured over its `durationSec`; conformance handles prewarm (births before
  `startSec`), looping bursts (every cycle, shifted by the prewarm time), rate with looping bursts and the offset.
  W1 and R2 skip a looping burst whose lifetime covers its cycle (`loopHandoff`: a steady glow).
- **Knowledge.** `sustained-fire.md` (6 entries, from the one reference), `lifecycle.loop`, stale "no loop flag" lines
  fixed, mistake 15. Knowledge manifest rebuilt.
- **Reference score.** `npm run refscore -- --ref references/real-fire/target.json <recipe>`: 40 parameter checks by
  role (ids matched by keyword). The hand translation `public/recipes/references/real-fire.json` passes 40/40, and
  captures with no conformance mismatch.
- **Material trial.** `?skin=<name>` draws each role with the library's own material in the preview only; every swap
  shows as an adapter issue. `npm run skin -- real-fire` reads the materials from the ParticlePower pack, translates
  their AllIn1Vfx shader variants to GLSL with the Particles Library app's toolchain (`unity-shader-glsl.ts`, a port of
  the library's `server/src/shader-glsl`: DXC → SPIR-V → SPIRV-Cross), copies the textures they sample and bakes
  gradient ramps, into `public/skins/` (not in git: third-party files). Textures load as Unity imported them (Sparks4
  and Glow take alpha from grey; the first trial used the PNG alpha and drew squares). The recipe still drives motion,
  vertex colour and alpha (AllIn1Vfx reads vertex alpha as its dissolve amount). Not drawn: the heat-haze GrabPass
  layer. Codex review of `references/real-fire` with the skin against the library preview: 7/10 (flame, glow, sparks
  8/10; smoke 4/10, much fainter; backgrounds differ: grey here, black there), no quad edges, atlas or blow-out.

Measured (refscore, playground runs, knowledge + layer guide on, one run each unless noted):

| Prompt | Before (contract 0.1.0, old knowledge) | After |
|---|---:|---:|
| Library description only (A) | 11/40 | 30, 35, 31 /40 (3 runs) |
| Description + layer table (B) | 26/40 | not rerun |
| "create a burning fire effect" | 11/40 | 40/40 |

Limits of this result:
- Not controlled in the testing-doc sense: one "before" run per prompt, and contract, schema and knowledge changed
  together. The gain is attributed to the whole change, not to one part.
- The knowledge and the target come from the same reference, and the after-runs are scored against it: a fit to one
  dev reference. A second sustained fire (torch, candle, brazier) is needed as a holdout before calling it general.
- In A the remaining misses are mostly absolute size: "A **small** orange flame" makes the model scale every layer down
  (flame ≈ 0.5 m instead of 1.2 m) while keeping the ratios (smoke ≈ 2.6 × flame; reference 3 ×). The target checks
  absolute sizes.
- No visual review yet: the look with the trial textures has not been judged.

## D18. Layer edit: one layer of an assembled effect changed by an agent, the others locked by code (2026-12-10)

Why: the Vibe pipeline builds an effect from library layers the team likes, but the only way to change one was the
effect-level chat and seven tune multipliers; a layer's look (texture, material, shader) could not change at all. The
user wants to open one layer, ask for anything (motion, a new texture, a new shader) and see that layer alone and the
whole effect at once.

Changes:
- **Who may write what.** An agent (Codex, `workspace-write` in a folder of its own, the harness model `gpt-6.2-sol`
  medium) may change every part of **one** layer: any ParticleSystem field, its materials, GLSL shaders, and textures it
  makes with Codex's own image tool. This revises D17's rule that textures come only from the library: that rule still
  holds for assembling; an edited layer may carry generated textures and written shaders. Every other layer is copied
  from the base effect by code, which checks them for equality before it writes (`edit-turn.ts`).
- **No knowledge base for an edit.** The agent reads `context.md`, written by code: the requests, the blueprint, this
  layer's role, job, placement and measured numbers, and every other layer's numbers as drawn; plus two pictures (the
  effect, the layer alone) and the file rules (`edit-contract.md`).
- **Readable layer.** `layer-doc.ts` turns the pp-luna DTO into named JSON and back (MinMaxCurves, gradients, bursts
  opened up), written over the original DTO so unnamed slots stay. All 60 favourite layers go through a workspace and
  back unchanged (test).
- **Pack.** The edited layer is saved as a pack beside the turn (`public/recipes/playground/<s>/edits/<layer>/t<nn>/`:
  `layer-pack.json` and its textures); `composeLayers` takes it in place of the library layer, its assets under keys of
  their own so a layer sharing a library material keeps the original. A follow-up at effect level keeps the edit: compare may not drop an edited layer (code puts it back);
only the user's request, through pick, can.
- **Checks.** Code refuses unknown fields, wrong types, added modules, a new texture that is not a PNG with sides a
  power of two up to 1024, and GLSL outside the engine's conventions; the pictures compile the shaders in Chrome and a
  compile error goes back to the agent (at most two fix rounds).

D13's per-layer chat (the model writing one emitter of a recipe) was removed with the recipe modes; this is its
successor for assembled effects. It is not an experiment: nothing here is measured against a baseline yet, and the
agent's own report of what it changed is checked only by the file checks and the before/after numbers.

First end-to-end run (session `s-20261210-030152-e7f8`, cartoon fire): a smoke edit (light purple, slower, new swirl
texture: measured speed 1.65 → 1.16 m/s as drawn) and a flame shader edit (yellow-white rim, red-orange core, time
flicker and UV warp) both passed the file checks and compiled; every other layer was unchanged (deep-equal). Codex
review of the stills: 8/10 each; it could not judge the flicker or the slower rise from stills. The first "twice
as big" follow-up lost the edited smoke to compare, which led to the code guard above. The same run showed an older
fault: compare dropped every layer of a role the reference lacks (glow, smoke) even when the blueprint asks for it,
because code flagged those roles as "extra" and the prompt said to look like the reference. Now a blueprint role is
not flagged, the prompt says it is asked for, and code keeps a slot compare would empty (`keepThroughCompare`).
The next run showed compare swapping the edited smoke for a grey library smoke (so two smoke layers once the edit was
put back): the prompt now names the edited layers as asked for, and code undoes a swap (the stand-in goes). Rerun on
the same base (turn 8): five layers, both edits kept, glow swapped from cyan to a warm one, no guard needed.
