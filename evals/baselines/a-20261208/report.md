# Baseline a-20261208: variant A report

Variant A is the model with only the output contract (`src/harness/contract.md`), with no skill, knowledge or
examples. It ran on `gpt-6.2-sol` (medium) through codex-cli 0.170.0: 12 cases × 2 repeats, 2026-12-08. The full run
conditions are in `baseline.json`.

Supporting files:
- Run facts and hard limits: `summary.md`.
- Visual scores: `scores.md` (made with `npm run scores -- --id a-20261208`).
- Frames and reviewer reports: `review/b1`–`review/b4`.

## Results

| | Value |
|---|---|
| Valid recipes | 24/24, first try |
| Harness errors | 0 |
| Runs with tool calls | 0 |
| Case limits (particle budget, end time) | 12/12 passed |
| Median latency | 45.9 s |
| Median output tokens | 1,931 (input about 19.4k) |
| Weighted visual score, mean (1–5) | 3.76 overall: dev 3.80, holdout 3.68 |
| Lowest run | 3.05 (`fire-012-r1`) |
| Highest run | 4.30 (`fire-007-r1`) |

Weakest dimensions overall:
- hierarchy: 3.42
- polish: 3.50

Strongest dimension:
- timing: 4.08

The two repeats of the same case differ by 0.05–0.60 in weighted score (median 0.28). Treat a gap below about
0.4 between variants on a single case as noise.

## Problems the reviewer found more than once

Each problem below names the recipe fields involved and says whether it is a model choice or a limit of the format
or preview. Every reviewer claim is labelled "hypothesis" unless frames and inspector numbers both support it. The
figures in this section are taken directly from the recipes.

1. **The fire breaks up into round "beads" (all four batches; fire-001, 002, 004, 007, 009, 010, 012).**
   - Every recipe uses only `render.texture` `soft` or `default`: 111 of 120 emitters use `soft`, 9 use `default`.
   - Both textures are radial blobs. Recipe 0.1.0 has no flame, noise or flipbook texture, so many overlapping soft
     discs are the only way it can build a flame shape.
   - This is a format limit, not something a prompt can fix. A skill can soften it (fewer, larger lobes with more
     overlap) but cannot remove it.
2. **The sparks are hard to see (b1, b3; fire-001, 003, 008).**
   - Spark `startSize` is 0.015–0.13 m and `lengthScale` 2.8–8.4. A streak is therefore at most about 1 m long and
     often 0.1–0.3 m, in an effect that spreads 3–6 m.
   - This is a model choice. Knowledge and examples can fix it (minimum on-screen spark size relative to the effect's
     extent).
3. **The opening flash is weak or arrives together with the fire (fire-001-r2, 002-r2, 003; "huge flash"
   under-delivered).**
   - The flash starts small (`sizeCurve`), and in some runs the fire layer's `startSec` overlaps the flash.
   - This is the same timing problem fixed by hand in v4 of `examples/fire-explosion` (staggered layers). It is a
     model choice that a skill can teach.
4. **Dark smoke cannot be read (fire-012; light brown smoke in fire-011 looks subdued).**
   - The preview clears to black (`src/renderers/babylon-unity/adapter.ts`, `clearColor` 0,0,0).
   - `#161517` / `#2D2423` smoke at alpha 0.76–0.97 therefore has almost no contrast. That makes this a limit of the
     preview, so these smoke and colour scores understate the recipes.
   - Fix the background before the next variant, and record it in the conditions.

## What variant A does well

- Layer timing: timing scores 4.08 on average.
- Palette requests: the toxic green, red and gold, and golden puzzle palettes were followed.
- Hard numeric limits: the particle budget and duration limits were all met.
- Requested layers: every requested layer is present, and in a sensible draw order.

## Limits of this baseline

- **Reviewer.** Codex `gpt-6.2-sol` is the same model family as the generator (D7), and no human has scored these
  runs. Treat the scores as one reviewer's reading.
- **Harness state.** `baseline.json` records `dirty: true`. The harness files (`baseline.ts`, the renamed `run.ts`,
  `screenshot.ts`) were uncommitted at run time. Their content is what the next commit locks.
- **Preview replay.** Previews live under `public/recipes/runs/` (ignored by git). To replay a run, copy its
  `runs/<case>-r<n>/recipe.json` there, or read the frozen frames in `review/<batch>/<run>/`.
- **References.** No reference images were sent. The model saw only the text request (plan Phase 1: same reference
  input for every group).
- **Holdout.** The holdout runs (fire-003, 006, 009, 011) appear in `review/` reports b1–b4. When writing skills or
  knowledge, read `scores.md` (dev problems only), not the batch reports.
