---
id: quality.particle-testing-principles
version: 1.1.0
status: draft
scope: global
tags: [vfx, particle, testing, validation, evaluation, qa, rubric, performance]
---

# Particle VFX testing and evaluation principles (v1.1)

How a particle recipe (format 0.1.0, `schemas/particle-recipe.schema.json`, `src/recipe.ts`) is checked before it is
accepted, and how a change to a skill or knowledge file is shown to help. Every rule names the recipe field it reads
(JSON pointer) and says whether it is **implemented** (code exists and runs) or **proposed** (written down, no code
yet). A proposed rule is not a gate until it is implemented and calibrated.

What changed from v1.0:
- Field names follow schema 0.1.0 (section 8 has the mapping). v1.0 used names that do not exist in the format.
- The id rule is the one in `checkRecipe` (`a-z`, `0-9`, `_`, `-`). v1.0's `snake_case` would reject `fire-core`
  in the approved reference recipe.
- Warning formulas were rewritten (section 3.2). Changes: the end-of-life rule uses the inspector's R2 proxy; dark
  additive uses the brightest linear channel × opacity instead of luminance; clone ring and synchronized death are
  separate rules; "clipped tail" was dropped because this engine never cuts particles at `durationSec`.
- Peak live particles and saturation are measured by the inspector (Gate 2b). They are no longer static checks.
- Gate 3 uses the conditions already locked in D6, D11 and rubric v1. Dual backgrounds, gameplay camera and the
  70/20/10 hierarchy are moved to a rubric v2 proposal (section 7).
- Release gate: mean scores (as `npm run scores` computes them), a stated noise level and a defined regression.
- Edit isolation: the JSON diff is the test. A shared random stream shifts other layers (section 6.4).

---

## 1. Gates

| Gate | What | Tool | Blocks? |
|---|---|---|---|
| 1 | Format and value checks | `checkRecipe` (`src/recipe.ts`) | Yes: an invalid recipe is not rendered and scores nothing |
| 2a | Static warnings from recipe fields | `recipeWarnings` (`src/recipe-warnings.ts`), `npm run lint` | No: reasons to look |
| 2b | Measured simulation checks | inspector capture, findings R1–R7, case `checks` | Case `checks` block; findings do not |
| 3 | Fixed-condition frames | `npm run screenshot` (still mode) | No: input to Gate 4 |
| 4 | Rubric scores and controlled comparison | rubric v1, `npm run scores`, `inspect compare` | Release gate (section 6.5) |

Gates run in order. A recipe that fails Gate 1 stops there.

```bash
npm run lint -- <name|path.json> [...] [--case fire-002]   # Gate 1 + W1–W7 + large-quad count, no engine
npm run inspect -- capture --recipe <name>                 # Gate 2b
```

`npm run lint` exits with 1 only for an invalid recipe. Warnings never fail it. `npm run baseline` adds a
`warnings` column to `summary.md`.

---

## 2. Gate 1: format and value checks

### 2.1 Implemented in `checkRecipe`

- `schemaVersion == "0.1.0"`, `name` is a non-empty string, `seed` is in `[0, 2^31−1]`, and `durationSec` is in
  `[0.01, 60]`.
- Every number is finite. Values are inside the per-field bounds in `src/recipe.ts`.
- `emitters` is non-empty.
- `/emitters/i/id` matches `^[a-z0-9][a-z0-9_-]*$` and is unique within the recipe.
- Each emitter has `burst` or `ratePerSec` (it may have both).
- Every range (`burst.count`, `lifetimeSec`, `speedMps`, `startSize`, `startRotationDeg`, `angularVelocityDeg`) is
  `[min, max]` with `min <= max`.
- Curve times (`sizeCurve`, `opacityCurve`, `colorGradient`) are in `[0, 1]` and strictly increasing.
  `colorGradient` and `opacityCurve` have at most 8 keys (a Unity limit). Colours are `#RRGGBB`. Opacity values are
  in `[0, 1]`.
- `shape.type` ∈ {point, sphere, hemisphere, cone}, `render.mode` ∈ {billboard, stretched}, `render.blend` ∈
  {additive, alpha}, and `render.texture` ∈ {soft, default}.
- `maxParticles` is in `[1, 20000]`.

### 2.2 Additions in v1.1 (implemented in `checkRecipe`)

The output contract (`src/harness/contract.md`) states G2, G4 and G5. The response schema already covers G1, and the
contract's "else null" already covers G3. Groups compared must use the same contract hash (D15).

| Id | Rule | Why |
|---|---|---|
| G1 | Reject unknown fields at every level | The JSON schema has `additionalProperties: false`, so model output is covered, but `checkRecipe` ignores unknown keys in hand-written recipes. A misspelt optional field (`lenghtScale`) is silently dropped. |
| G2 | `shape.type == "cone"` requires `shape.angleDeg` | Without it the adapter uses 25° (`toUnityData.ts:83`), a default the recipe does not show. |
| G3 | `shape.angleDeg` only with `cone` | The adapter already reports it as `unsupported` on other shapes. Make it an error. |
| G4 | `render.mode == "stretched"` requires `render.lengthScale > 0` | `lengthScale` is a multiple of particle size (D9). Missing or 0 gives no streak. |
| G5 | A curve with 2 or more keys starts at `t = 0` and ends at `t = 1` | Makes the values at birth and at death explicit. A one-key curve stays allowed (a constant). |

---

## 3. Gate 2: semantic checks

### 3.1 Definitions

- `curve(c, t)`: linear interpolation between keys, holding the first and last values outside them.
- `lin(x)`: an sRGB channel (0–1) converted to linear light.
- `luma(hex) = 0.2126 r + 0.7152 g + 0.0722 b` on sRGB 0–1 values. This is the inspector's proxy
  (`src/inspector/analyzers/math.ts`), an approximate brightness, not relative luminance.
- `peakLin(hex) = max(lin(r), lin(g), lin(b))`.
- `relSpread([a, b]) = (b − a) / max(|a|, |b|)`, and 0 when both are 0.
- `emitEnd(e)`: `startSec + (durationSec ?? recipe.durationSec)` when `ratePerSec > 0`, otherwise `startSec`.
- `keysT(e)`: the union of key times of `sizeCurve`, `opacityCurve` and `colorGradient`.
- `B(e, t) = luma(colorGradient(t)) · opacityCurve(t)` for additive, and `opacityCurve(t)` for alpha. This is the
  same visible proxy as inspector R2.
- `Nmax(e)`: `burst.count[1]` (0 without a burst) `+ ceil(ratePerSec · min(emitDuration, lifetimeSec[1]))`, capped
  at `maxParticles`.

### 3.2 Static warnings (implemented: `src/recipe-warnings.ts`)

The thresholds marked *hypothesis* come from no measurement in this project. They are starting values to calibrate
against reviewed runs.

Thresholds are exported constants in `src/recipe-warnings.ts`.

**Fixtures.** `public/recipes/lint-fixtures/` holds one recipe per seeded defect (`w1-end-pop` … `w5-flat-layers`)
and a `clean` one. `src/tests/recipe-rules.test.ts` checks that each fixture raises its own rule and nothing else.
The fixtures can be previewed and captured like any recipe.

**Checked so far (2026-12-09):**
- **W1 against R2 on 48 model recipes** (baselines `a-20261208` and `a2-20261209`): they agree on every recipe.
  There is 1 hit on both (`a2-20261209/fire-007-r2`, `gold_flame_tongues`, W1 estimate 38% against 39% measured), 0
  W1 without R2 and 0 R2 without W1.
  - The first version of W1 read the curves at t = 1 and missed that hit. That emitter fades from 0.67 to 0 over the
    last 10% of a 0.21–0.38 s life, which is one or two frames, so its last drawn frame is still at about half
    opacity.
  - Reading at the last drawn frame instead also stops two flashes from being flagged. Their last frame is fixed by
    their burst time, and the inspector measured 0.208 and 0.231, just under the ratio.
- **W1 on the fixtures:** `w1-end-pop` gets W1 and R2 (22 of 22 deaths, run `w1-end-pop-10b62e11eed0`). `clean`
  gets neither (run `clean-13b10355b900`).
- **W2–W7 on the 48 model recipes** (W6 and W7 with each run's case limits), and **W1–W5 on** `fire-explosion`,
  `candidates/*` and `knowledge-tests/*`: nothing fires. So there are no false alarms there, but these recipes do not
  show whether the rules catch real defects, because none of them has one.
- W2–W5 thresholds are uncalibrated: no reviewed run has scored their defects yet. Review the fixtures' frames
  before trusting them.

| Id | Name | Fires when | Fields | Basis |
|---|---|---|---|---|
| W1 | End pop | at least 25 % of particles have `sizeCurve(a) > 0` and `B(e,a) ≥ 0.25 · max_{t∈keysT} B(e,t)` at their **last drawn age** `a` (below) | `/emitters/i/opacityCurve`, `colorGradient`, `sizeCurve`, `lifetimeSec` | Static twin of R2 (same proxy, same two ratios). R2 measured is authoritative. |
| W2 | Dark additive | `blend == additive` and `max_{t∈keysT} peakLin(colorGradient(t)) · opacityCurve(t) < 0.10` | `colorGradient`, `opacityCurve`, `render/blend` | *Hypothesis.* The brightest channel is used, not luminance: saturated red, blue and violet add visible light but have low luminance (`#0000FF` ≈ 0.07). |
| W3 | Clone ring | `burst.count[1] ≥ 8` and `relSpread(speedMps) < 0.05` and `speedMps[1] > 0` and `shape.radius < 0.05` and no `noise` (or `strength == 0`) | `burst/count`, `speedMps`, `shape/radius`, `noise` | *Hypothesis.* Equal speeds from one point give a ring. Gravity and drag act on all particles alike, so they do not break it. Spawn radius and noise do. |
| W4 | Synchronized death | `burst.count[1] ≥ 8` and `relSpread(lifetimeSec) < 0.05` and no rate emission | `lifetimeSec` | *Hypothesis.* All particles end on the same step. This is a different defect from W3. |
| W5 | Flat layering | 3 or more emitters, `max(startSec) − min(startSec) < 0.034` (2 steps at 1/60 s), and `relSpread` of the emitters' `lifetimeSec[1]` values `< 0.20` | `startSec`, `lifetimeSec` | *Hypothesis.* Replaces v1.0's exact-equality rule, which almost never fires. |
| W6 | End time vs. case | `max_e(emitEnd(e) + lifetimeSec[1])` is outside the case's `checks.endSec` | `startSec`, `durationSec`, `lifetimeSec` | Early warning. The gate is the measured last death (3.3). |
| W7 | Budget headroom | `Σ maxParticles > checks.maxAlive` | `maxParticles` | Info only: the caps allow more than the case's limit. The gate is the measured peak (3.3). |

**W1's last drawn age.** The engine steps at 1/60 s and ages a particle from its exact birth time, even between
steps. A particle born at `b` with lifetime `L` is therefore last drawn at `a = (k·dt − b) / L`, where `k·dt` is the
last step before `b + L`. Measured: a burst at 0.009 s with L = 0.09 s is last drawn at a = 0.826, and at 0 s at
0.926.
- A fade that fits inside one or two steps is never seen, so reading the curves at t = 1 misses it.
- W1 takes L as uniform over `lifetimeSec`. Burst particles are all born at `startSec`. Rate particles are born at
  any phase of a step.
- Like R2, W1 ignores size, apart from a size of exactly 0.

**Dropped: "clipped tail".** The preview restarts only when every particle has died (`adapter.ts`, `_afterRender`),
and the inspector records each particle to its death. Measured: `fire-explosion` has `durationSec` 1.2 and its last
death is at 1.267 s, with no finding (run `fire-explosion-86a7e6412bd0`). `durationSec` is the default emission
time of rate emitters, not a cut. If a future export target does cut at `durationSec`, test the opacity at the cut:
for each particle, `opacityCurve((D − birth) / lifetime)`.

### 3.3 Measured checks (implemented)

Run `npm run inspect -- capture --recipe <name>` (dt 1/60 s, seeded `Math.random`). For behaviour that depends on
random draws (burst counts, spread), add `--seeds 1,2,3`.

- **Case limits (block):** `checks.maxAlive` against the measured peak live particles over all layers, and
  `checks.endSec` against the measured last death (`evals/cases/index.json`, rubric v1 hard gates).
- **Findings R1–R7 (do not block):** conformance mismatch, abrupt end, saturation (deferred, not dropped), motion
  discontinuity, unobserved particles, silent emitter, truncated capture. Each one is a reason to look and names
  its evidence ids and a `next:` query (`docs/particle-inspector-spec.md` §8.1).
- What the numbers are: simulation state, not pixels. Texture, blending, streak length and draw order act after the
  simulation and need Gate 3.

---

## 4. Gate 3: fixed-condition frames

### 4.1 Preview conditions (locked)

- **Still mode** (D6): `/?recipe=…&t=…` steps at 1/60 s with the same seeded `Math.random` as the inspector. Two
  loads give identical frames. The playing preview (real frame time, real random) is for looking around only, never
  for scoring.
- **Background** (D11): `#474747`, from `src/renderers/preview-settings.ts`.
- **Camera:** without `--camera`, one fit per recipe (captured over 0–2 s) is used for every shot. When a fixed camera
  is needed, pass `--camera r,x,y,z` and keep the same value for every group compared.
- **Frames for scoring** (rubric v1): 800 × 600 at 0.017, 0.05, 0.1, 0.2, 0.3, 0.5, 0.8, 1.2 s, plus 1.8 and 2.5 s
  for longer effects.
- Every frame of a recipe uses one fixed seed. Changing a condition (background, camera, size, times) makes a new
  review condition. Groups compared must share it.

### 4.2 Diagnostic milestones

These frames are for diagnosis, not scoring. Take their times from the inspector timeline, not from fixed seconds,
so they fit effects of any length:

| Milestone | Time | What should be true |
|---|---|---|
| T1 Attack | first birth + 0.03–0.05 s | The flash or impact dominates. Opaque smoke has not yet covered the origin. |
| T2 Climax | the inspector's "effect peak" | The main layer is at full silhouette. Fast accents pass its outline. No flat white blob at the origin. |
| T3 Handoff | halfway between the peak and the last death | The main layer recedes and cools. Secondary layers take over. |
| T4 Tail | 0.9 × the last death | Remaining particles fade or shrink to nothing. No particle vanishes at full strength (compare with R2). |

Image review goes through the codex-visual-review workflow. Say which telemetry it could not answer.

### 4.3 Readability checks

- **Grayscale:** the focal area keeps the strongest value contrast against the layer behind it.
- **Small screen:** at 25 % size (200 × 150), the outline and the area of effect are still recognisable.

---

## 5. Performance

- **Peak live particles (implemented):** the inspector's measured peak against `checks.maxAlive`. Saturation is R3.
  A static upper bound is `Σ maxParticles` (W7).
- **Large-quad overlap (implemented as info, `largeQuads`; printed by `npm run lint`):** `LQ = Σ Nmax(e)` over emitters whose largest diameter
  `startSize[1] · max(sizeCurve)` is greater than 0.8 m and whose alive windows overlap. Report it; do not gate on
  it.
  - `LQ` is an upper bound: it adds layers whose windows overlap only in part. The reference recipe reaches 34
    (fire-core 19, smoke 14, flash 1), already above v1.0's "12–18". The 24 baseline A recipes range from 0 to 146.
  - The project has no GPU frame-time measurement, so no threshold can be tied to a cost. **Missing capability:** a
    GPU timing run is needed before any overdraw limit exists.
- **Draw order:** `render.sortOrder` sets the order between layers. Additive layers add the same light in any order.
  What matters is the alpha layers relative to the additive ones. Check it in the playing preview while orbiting the
  camera. It is visual, so Gate 3 rules apply.

---

## 6. Gate 4: rubric and controlled comparison

### 6.1 Rubric v1 (locked 2026-12-08, `evals/rubric.md`)

| Dimension | Weight |
|---|---:|
| Intent & style match | 25 % |
| Timing & impact | 20 % |
| Motion & dynamics | 20 % |
| Visual hierarchy | 15 % |
| Color & composition | 10 % |
| Polish | 10 % |

```
visual_score = Σ score_i × weight_i      (weights sum to 1, so 1.0–5.0)
unweighted   = Σ score_i                 (6–30, also reported)
```

- Each score names a frame file and a pixel region.
- `npm run scores` recomputes the weighted score from the weights. A reviewer's own figure that disagrees is noted,
  not used.
- Dev and holdout cases are reported apart.
- The rubric text is not edited. Any change is a new version (section 7), and scores from different versions are
  not compared.

### 6.2 Controlled comparison

- **One variable:** model id, settings, output contract (hash), knowledge manifest (hash), cases, seed, dt, camera,
  background and renderer are identical across groups. Only the thing under test differs (baseline vs. variant).
- **Repeats:** at least 2 runs per case. Compare case means, not single runs.
- **Noise:** in baseline A, the two repeats of one case differed by up to 0.60. A per-case difference below about
  0.4 is treated as noise (D10). Recompute the noise level from each new baseline's `spread` column.
- **Simulation comparisons:** `npm run inspect -- compare --baseline <id> --candidate <id>` with the same seed or
  seed group and the same dt. If it prints `UNCONTROLLED`, no change is attributed to the edit.

### 6.3 Blind review

- Shuffle frame sets and strip group labels before scoring.
- The Codex reviewer belongs to the generator's model family (D7). Its scores are a first pass. Approval needs at
  least one human VFX reviewer who is blind to the variant.

### 6.4 Edit isolation (revision requests)

For a request such as "make the sparks last longer":

1. **JSON diff (the test).** Every changed pointer must be in the allowed set: `/emitters/<target>/…` plus any
   pointer the request names or the change declares (for example `/durationSec`). Everything else is byte-equal.
2. **Behaviour.** The recipe draws from **one shared random stream**, so a change in how many draws one layer makes
   moves the draws of every other layer.
   - Measured under a controlled comparison (seed 42, dt 1/60 s): changing only `/emitters/2/burst/count` (sparks)
     from [24, 32] to [40, 48] changed the metrics of fire-core and smoke too. Examples: smoke's last death moved from
     1.267 s to 1.317 s, and fire-core's max extent from 1 m to 1.47 m. Runs: `fire-explosion-86a7e6412bd0` →
     `iso-sparks-count-fe87e41b8a12`.
   - Changing only `lifetimeSec` (same number of draws) changed sparks alone.
   - So same-seed metric changes on untouched layers do **not** show that the edit leaked. Check the untouched layers
     over a seed group (`--seeds 1,2,3`) and compare distributions. Their recipe fields are already proven unchanged
     by step 1.

### 6.5 Release gate (skill or knowledge update vs. baseline)

A variant is approved only when all of these hold:

1. Every generated recipe passes Gate 1, counting all runs, not only accepted ones. The validity rate is not below
   the baseline's.
2. Every case limit (`checks`) passes.
3. **No regression:** no case mean (dev or holdout) drops by more than the noise level (0.4 until recalculated).
4. The holdout mean weighted score is not below the baseline's. Claim an improvement only when the holdout change
   exceeds the noise level and repeated problems in `scores.md` are fewer.
5. Holdout cases were never read while the change was written. If one was, make a new holdout.
6. A human review was done (6.3). Knowledge files go from `draft` to `approved` only after it.

---

## 7. Rubric v2 proposal (not in force)

These come from v1.0 and need a new rubric version and a decision record before use. Every group must then be shot
and scored again under the new conditions.

- **Dual background:** score on `#1E1E24` (dark) and `#8A8F99` (mid-light) in addition to `#474747`, or instead of
  it. This is a new condition (as in D11). Frames per run double.
- **Gameplay camera:** a fixed three-quarter view at gameplay distance (`--camera` values written into the rubric),
  plus a side view with a 1 m grid. The preview has no grid yet.
- **Hierarchy measure:** v1.0's "70/20/10" does not say what is divided (screen area, brightness or particle count).
  To be scorable, define it, for example as each layer's share of `Σ B × area` at T2 from the inspector samples.
  Until then, hierarchy stays a reviewer judgement.

---

## 8. Field mapping from v1.0

| v1.0 name | Schema 0.1.0 |
|---|---|
| `emission.mode`, `burstCount` | `burst: { count: [min, max] }` (no mode; burst and/or rate) |
| `rateOverTimePps`, `activeDurationSec` | `ratePerSec`, `durationSec` (emitter; defaults to the recipe's) |
| `alignment: "velocity_stretched"`, `stretchFactor` | `render.mode: "stretched"`, `render.lengthScale` (× size) |
| `textureId`, `blendMode`, `renderOrder` | `render.texture`, `render.blend`, `render.sortOrder` |
| `sizeJitter`, `initialDeg`, `angularVelocityDegps` | `startSize`, `startRotationDeg`, `angularVelocityDeg` |
| `coneAngleDeg`; `box`, `boxExtentsM` | `shape.angleDeg`; no box shape |
| `constraints.maxTotalParticles / maxPeakLiveParticles` | none; per-emitter `maxParticles`, case `checks.maxAlive` |
| `nominalRadiusM`, `lastSpawnSec`, enabled flag | none |

---

## 9. Sign-off checklist

- [ ] Gate 1: `checkRecipe` returns no errors.
- [ ] Gate 2: inspector capture done. Case `checks` pass. Each R finding and each W warning is explained or fixed.
- [ ] Repeatable: frames come from still mode with the recipe's seed. Comparisons use the same seed or seed group
      and dt, and are not `UNCONTROLLED`.
- [ ] Gate 3: rubric v1 frames on `#474747`, plus T1–T4 diagnostic frames where needed.
- [ ] No pop and no blowout: R2 is clean or its exception is stated. No white blob at T1/T2 (visual).
- [ ] Budget: measured peak ≤ `maxAlive`. The large-quad count is reported.
- [ ] Revision: the JSON diff touches only allowed pointers.
