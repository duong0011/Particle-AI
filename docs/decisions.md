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

## Next experiment (Phase 2)

1. Commit the baseline.
2. Set a neutral preview background, record it, and re-score A's recipes with it.
3. Build the knowledge base from the dev cases only (`scores.md` lists dev problems only).
4. Run variant B against the same cases and settings, then compare case means with A.
