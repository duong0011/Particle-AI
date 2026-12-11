# Particle knowledge (Phase 2)

What a model needs to know to make a good particle effect in recipe 0.2.0. A Markdown file changes nothing until a
variant puts it into the model's context. `manifest.json` lists which files may go there.

| File | Teaches |
|---|---|
| `particle-lifecycle.md` | How recipe fields behave in the engine: end time, drag, peak alive, size, streak length, blend, loop, format limits |
| `timing-and-spacing.md` | Flash first, front-loaded growth, staged bursts, staggered ends, fades, duration by use |
| `motion-and-forces.md` | Per-layer motion, variation, hang-then-rise, noise |
| `color-and-blending.md` | Temperature hierarchy, fire-body blend, smoke visibility, additive budget, keeping a coloured core from clipping to white |
| `stylized-fire-explosion.md` | Layer stack, flash size, puff overlap, spark visibility, smoke handoff, scale |
| `sustained-fire.md` | A fire that keeps burning: loop and prewarm, few large flame quads, base glow, sparks, smoke above |
| `visual-quality.md` | One dominant layer, silhouette, style consistency, small-screen readability |
| `reference-comparison.md` | Comparing a result with a reference or blueprint: frame-by-frame particle placement and layer order are chance, judge shape, timing, value, hue and density |
| `common-mistakes.md` | A 17-line checklist pointing to the entries above |
| `layer-types.md` | One entry per kind of layer (flash, energy-core, gas-puffs, smoke, sparks, embers, debris, shockwave, glints, stream) plus `layer.common*` rules: use, field recipe, hard limits, failures, verify. The playground puts only the entries of the layers a step works on into context |

## Rules

- **Entry format.** Every entry is `## <id> · <kind>`, followed by principle, why, example (recipe fields), exceptions,
  common failure, verify (inspector query or frames) and evidence (run ids, references, decisions).
- **Kinds.** Each entry has exactly one kind:
  - `engine`: how the renderer behaves, measured by the inspector;
  - `tested`: a controlled comparison (same seed, dt and camera) showed it;
  - `hypothesis`: from references or reviews, not yet tested;
  - `style`: a taste choice for this concept.

  A hypothesis becomes `tested` only after a controlled comparison, and only with the run ids written into its
  Evidence.
- **Status.** Each file has a status:
  - `draft`: may be used in experiments, which record the manifest hash;
  - `approved`: after a human review, the only status allowed in production context;
  - `retired`: kept for history.
- **Evidence comes from dev cases only.** Holdout cases (`evals/cases/index.json`) are never cited or tuned to. If one
  is used, make a new holdout.
- **Policy is kept apart from craft.** The output contract and safety limits stay in `src/harness/contract.md`, which
  every variant gets. Knowledge files hold craft only. No company secrets or personal data: references are cited by
  library id in `references/`, never by copied content.
- **Layer-type entries** (`layer-types.md`) also have **Use for** and **Hard limits**, and must stand alone: a step
  may get one of them without the others. Their ids match `LAYER_TYPES` in `src/layer-plan.ts`; `--check` fails when
  they drift apart, and when an example emitter (a ```json block with `id` and `render`) is not valid recipe 0.2.0.
- **`analysis/` is evidence, never context.** It holds `baseline-a.md` and `ratios.py`.
- **English only.** Every file, entry and example is written in English, whatever language requests arrive in.
- **Outside sources.** Industry practice is cited by URL in Evidence and summarised in
  `docs/reports/particle-vfx-standards-2026-12-11.md` (with its research notes). A rule taken from it stays a
  `hypothesis` until a controlled comparison here confirms it; a number from a single tutorial is a starting value,
  not a standard.

## Commands

```bash
npm run knowledge             # rebuild manifest.json (ids, kinds, hashes, token estimate)
npm run knowledge -- --check  # fail if manifest.json is stale or a file breaks the rules
python3 -I knowledge/analysis/ratios.py evals/baselines/<id> --split dev
```
