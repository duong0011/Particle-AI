# Particle Inspector — Implementation Specification (Particle AI)

**Version:** 2.0, rewritten for this repository (replaces the engine-generic v1.0 draft)
**Target:** Claude Code / Codex implementation agent
**Goal:** let an agent understand how a recipe actually behaves in the `babylon-unity` engine from a short text report and
a few targeted queries, instead of reviewing screenshot sequences.

### What changed from v1.0

- Capture runs **headless in Node** on the engine's simulation, with a fixed time step and a seeded `Math.random`. v1.0
  assumed a capture inside the running preview, which here is frame-rate driven and not reproducible.
- Particle identity comes from the engine's own birth counter (`born[]`); births and deaths come from comparing IDs
  between steps. No engine hooks.
- "Declared configuration" is the **recipe** (plus what `toUnityData()` made of it). Evidence points at recipe fields,
  not file line ranges. The main analyzer checks observed behaviour against the recipe.
- Every particle is recorded at every step (effects here hold ~100 particles for ~1–2 s). Sampling, ring buffers, GPU
  readback and coverage estimates are dropped.
- Six CLI commands instead of eleven tool operations; no MCP server.
- Structure graphs, moving emitters, sub-emitters, rendering and performance analysis are deferred until the recipe
  schema or a real need requires them (section 15).

---

## 1. Goal and non-goals

The inspector observes the simulation, analyzes it with deterministic local code, and prints a compact report. It
explains, per emitter: when it starts and stops, how many particles it makes, how they move, how they change over their
life, where they go, and where any of that differs from the recipe. It separates measured facts, values derived from
them, what the recipe declares, hypotheses, and unknowns.

**Success means**

- An agent can describe the whole lifecycle of a recipe without loading images.
- Before proposing a change, the agent can name an emitter, a time window, a measured symptom and the recipe field
  responsible.
- Two recipe versions can be compared under identical conditions (same seed, same `dt`, same engine build).
- Raw captures stay on disk. Only reports and requested slices reach the model.
- No extra LLM call is needed to produce a report.

**Non-goals**

- No particle generator, no automatic fix loop, no beauty score, no second AI reviewer.
- No changes to the engine copy in `src/renderers/babylon-unity/engine/` (see section 14 for the one open question).
- No claim about final appearance: texture shape, blending result, stretched-billboard length and draw order are not in
  the simulation state. Those questions go to a targeted visual check (section 11).

## 2. What the repository provides (verified 2026-12-08)

| Fact | Where |
|---|---|
| Recipes are engine-independent JSON, checked by `checkRecipe()`, v0.1.0: Y-up, metres, seconds, curves on normalized age, sRGB hex colours. | `src/recipe.ts`, `public/recipes/*.json` |
| One renderer, `babylon-unity`. `toUnityData(recipe, index)` turns one emitter into `IUnityParticleSystemData` and returns `AdapterIssue[]`. It touches no scene. (Before M0 it lived in `adapter.ts`, which imports `Engine`, `Scene`, cameras and textures.) | `src/renderers/babylon-unity/toUnityData.ts` |
| `UnityParticleSimulation` is the CPU simulation. It imports only pure Babylon math (`math.vector.pure`) and sibling engine files, and needs an `IUnitySimulationHost` with 4 members: `getEmitterNode()`, `getSubSimulations()`, `gravity`, `timeScale`. With `getEmitterNode()` returning `null` the emitter sits at the origin with identity transform. | `engine/src/unity/unityParticleSimulation.ts` |
| Particles are struct-of-arrays (`position`, `totalVelocity`, `size`, `rotation`, `color`, `elapsed`, `lifetimes`, `lifeParts`, `birthTime`, `seed`, `born`, …) with `count` live entries. Removal is swap-remove (`_release`), so slot indexes are **not** stable. | same file |
| `born[u] = ++this._bornCount` at spawn: a per-simulation monotonic counter, copied on swap. **This is the stable particle ID.** | same file, spawn path |
| In the preview, `UnityParticleSystem._tick` steps the simulation from `scene.onBeforeRenderObservable` with `dt = updateSpeed × animationRatio / 60`, capped at `maximumDeltaTime = 1/3`. Time steps depend on frame rate. | `engine/src/unity/unityParticleSystem.ts` |
| Randomness: module-wide `SeedRandom`, `StartRandom` (xorshift32) shared by every system, reseeded by `UnityParticleRandomReset(seed)`; per-system `_random` seeded from `main.randomSeed`; and **13 calls to `Math.random()`**, including burst counts, burst probability, random start delay and linked random. A recipe `seed` alone does not make runs repeat. | `unityParticleSimulation.ts`, `unityRandom.ts` |
| Because the shared generators are consumed in order, stepping emitters in a different order changes their values. The preview creates (and therefore steps) systems in recipe order. | `adapter.ts` `load()` |
| Death in recipe v0.1.0 is lifetime expiry only (`_cleanup`, float32 edge). No collisions, no sub-emitters, ring buffer off, emitter never moves. | `adapter.ts` `toUnityData` |
| When `count` reaches `maxParticles`, burst particles stay in `_accumulator` and spawn on later steps as room frees up; they are not dropped. Confirmed in M1: a burst of 50 into a cap of 20 spawns 20, 20, then 10. | `_emit` |
| Particles are removed only in `_cleanup`, at the start of an update and before emission, so every particle is alive at the end of the step it was born in and is observed at least once (confirmed in M1 with 0.005 s lifetimes at dt 1/60). | `_lunaUpdate` |
| Motion per step (verified M2, exact to the 6-digit rounding): the persistent velocity (`velocity`, recorded as `base_vel`) gains gravity × frame time; noise is added on top each step and never accumulated (`vel − base_vel`); drag shortens the total velocity by `drag × dt` along its direction and never reverses it; then `pos += vel × dt`. A particle's birth step adds gravity for the whole frame (`min(dt, t − startSec)`), while drag and movement use its own sub-step age. | `_updateParticles` |
| The `rotation` array holds **degrees** (the engine converts with `RAD2DEG`); found in M2 when conformance read it as radians and saw ±4,300°/s of spin. | `_spawn`, `_updateParticles` |
| Gradient colours stay sRGB 0–1; `color[4u+3]` is the simulation alpha (start colour × gradient alpha), not final on-screen opacity. | `adapter.ts` `gradientOf` |
| No test runner, no Node TS runner, no `CLAUDE.md` in the repo. | `package.json` |
| The current visual review workflow is outside this repo: the user's global `codex-visual-review` skill sends screenshots/video to Codex. | `~/.claude/skills/codex-visual-review` |

Line numbers are deliberately not quoted here; the engine file is ~2,700 lines and they drift. Cite symbols.

## 3. Principles

1. **Measure first, infer second.** Observed simulation state beats recipe values; recipe values beat guesses.
2. **Declared ≠ observed.** A recipe gravity does not prove gravity acted; a burst range does not prove the count.
3. **Deterministic and local.** Same inputs → same capture → same report, byte for byte.
4. **Progressive disclosure.** Overview first; emitter, evidence and event detail only on request.
5. **Provenance.** Every number carries an evidence ID, time range, units and the recipe field it relates to.
6. **Do not fabricate.** Unsupported values are omitted with a stated limitation. Hypotheses are labelled as such.
7. **The preview is untouched.** The inspector is a separate tool; the preview's behaviour and cost do not change.

## 4. Architecture

```text
recipe JSON ──checkRecipe──▶ toUnityData (moved to its own pure module)
                                   │ IUnityParticleSystemData × N
                                   ▼
            capture core (pure TS, no fs, no DOM)
              · seeded Math.random for the duration of the capture
              · UnityParticleRandomReset(seed)
              · new UnityParticleSimulation(data, stubHost) × N, play() in recipe order
              · fixed-dt loop: update every simulation in recipe order, then snapshot all particles
                                   │ CaptureResult (in memory)
                 ┌─────────────────┴─────────────────┐
                 ▼                                   ▼
     Node CLI: writes .inspector/runs/<id>/   browser parity page (dev only): prints JSON
                 │
                 ▼
     analyzers (pure functions) ──▶ findings + evidence ──▶ report.json / report.md
                 │
                 ▼
     CLI queries: report · emitter · evidence · events · compare
```

The capture core must not import Node APIs, so the same function runs in Node and in the browser. That is how parity
with the real preview environment is checked (M0 exit gate).

### Layout

Code lives under `src/inspector/` so the existing `tsc --noEmit` covers it.

```text
src/renderers/babylon-unity/toUnityData.ts   # moved out of adapter.ts, imports engine/src/unity/* directly
src/inspector/
  capture/       # seeded random, stub host, step loop, snapshot (pure: runs in Node and the browser)
  schema.ts      # versioned types for manifest, samples, events
  analyzers/     # types.ts (evidence, findings, analysis), math.ts, context.ts (per-emitter tracks, engine model),
                 # conformance.ts (7.1), metrics.ts (7.2–7.5), analyze.ts (rules 8.1, ids 8.2)
  report/        # report.ts (report.json), render.ts (overview, report.md), queries.ts (emitter, evidence, events),
                 # format.ts (numbers, token estimate); pure, budgets enforced here
  node/          # Node only: store.ts (run ids, run files, cache), cli.ts (entry)
  parity.html + parity.ts   # dev-only browser page, not linked from the preview, not in the build
  tests/
    fixtures/    # recipe fixtures (*.json) and hand-built sample streams
    *.test.ts
.inspector/runs/<run-id>/   # gitignored
tsconfig.node.json          # typechecks src/inspector with Node types and no DOM; the root config excludes node/ and tests/
```

Dependencies: `tsx` and `@types/node` as devDependencies (TS CLI and `node:test` tests). No test framework.
Scripts: `"inspect": "tsx src/inspector/node/cli.ts"`, `"test": "tsx --test src/inspector/tests/*.test.ts"`,
`"typecheck": "tsc --noEmit && tsc --noEmit -p tsconfig.node.json"`.

## 5. Prerequisites (M0)

1. **Move `toUnityData`** (and its helpers `rangeCurve`, `linearCurve`, `curveOf`, `gradientOf`, `hexToRgb`, `seedFor`,
   `SHAPE_TYPE`) into `src/renderers/babylon-unity/toUnityData.ts`, importing `UnityParticleSystemDataDefaults`,
   `UnityConstant` and types from `engine/src/unity/unityParticleSystemData` directly, not from `engine/src/index`
   (which pulls in the effect loader). `adapter.ts` imports it from there. Pure move: no behaviour change.
2. **Seeded `Math.random`.** For the duration of one capture, replace `Math.random` with a seeded generator (e.g.
   mulberry32 seeded from `hash(seed, "math-random")`) and restore it in `finally`. Record
   `seed_control: "recipe seed + stubbed Math.random"` in the manifest. The preview keeps the real `Math.random`, so
   preview runs and captures draw different random values from the same rules; say so in every report's limitations.
3. **Step loop.** Fixed `dt` (default `1/60` s, configurable). Each step: `update(dt, step)` on every simulation in
   recipe order, then snapshot. Stop when every simulation has `isActive === false`, or at `maxSec` (default: the
   latest `startSec + (durationSec ?? recipe.durationSec) + lifetimeSec[1]` over all emitters, at least
   `recipe.durationSec`, plus 1 s; hard cap 30 s). Hitting `maxSec` sets `truncated: true`.
4. **Stub host.** `getEmitterNode: () => null`, `getSubSimulations: () => []`, `gravity` = the emitter's
   `gravityMps2` as a `Vector3`, `timeScale: 1`. This matches the preview, where emitter nodes sit at the origin under
   an identity root. If M0 finds a difference (e.g. scaling mode with a null node), use a minimal node stub with an
   identity matrix instead and note it.
5. **Node importability.** Confirm the simulation and its imports load under `tsx` without DOM globals. If something
   needs one, stub it in the capture module only and document it.

## 6. Capture contract

### 6.1 Manifest (`manifest.json`)

| Field | Meaning |
|---|---|
| `schema` | `"ps-inspector/2"` |
| `run_id` | `<recipe file stem>-<12 hex>` over recipe JSON, seed, `dt`, `maxSec`, `maxSampleBytes` and `code_hash`; equal inputs give the same id |
| `recipe` | name, path, `schemaVersion`, SHA-256 of canonical JSON |
| `engine` | `build_sha256` (`engine/BUILD.txt`), `source_sha256` (`engine/src/unity`), `babylon_core` version |
| `adapter_sha256` | SHA-256 of `toUnityData.ts` |
| `code_hash` | one hash over `toUnityData.ts`, engine `BUILD.txt`, `SOURCE.md`, `src/unity`, `src/inspector/capture`, `schema.ts` |
| `capture_version` | label of the capture code (`code_hash` is what invalidates) |
| `git` | `HEAD` and a dirty flag (informational; hashes above are what invalidate) |
| `seed`, `seed_control` | recipe seed (or override) and how randomness was controlled |
| `dt_s`, `max_s`, `steps`, `capture_window_s`, `truncated` | time model and coverage |
| `particle_stride`, `max_sample_bytes` | size limit (6.2) |
| `emitters` | per emitter: `max_particles`, `births`, `deaths`, `alive_at_end`, `unobserved`, `peak_alive`, `peak_t_s`, `first_birth_t_s`, `last_death_by_t_s`, `saturated_steps` |
| `events` | number of lines in `events.ndjson` |
| `files` | bytes of each data file |
| `time_origin` | `"play()"`: t = 0 is the effect start; emitter `startSec` is relative to it |
| `space` | `"world, metres, Y-up"`; emitter at origin, not moving |
| `colour_space` | `"sRGB 0–1 (simulation colour, not final pixels)"` |
| `adapter_issues` | the `AdapterIssue[]` from `toUnityData` |
| `limitations` | fixed list plus run-specific ones (section 6.4) |
| `capture_ms` | wall time of the capture |

Run folder: `recipe.json` (the exact input), `unity-data.json` (what `toUnityData` produced per emitter: the
"declared" side next to the recipe), `samples.ndjson`, `events.ndjson`, `manifest.json`, and `analysis.json` (section
8; written after the capture, recomputed from the other files when the analyzer version changes). The folder is written under a
temporary name and renamed into place, manifest last, so a folder with a manifest is complete. The newest 50 runs are
kept; older ones are deleted after each capture.

### 6.2 Samples (`samples.ndjson`)

One line per step: `{ "step", "t_s", "emitters": [{ "id", "alive", "active", "particles": [...] | null }] }`. Every live
particle in birth order, every step (`null`: step skipped by the size limit):

| Field | Source | Note |
|---|---|---|
| `id` | `born[u]` | Global id in reports: `<emitterId>#<born>` |
| `age_s` | `elapsed[u]` | |
| `lifetime_s` | `lifetimes[u]` | |
| `pos` | `particleWorldPosition(u)` | world space |
| `vel` | `totalVelocity[3u…]` | the velocity that moved the particle during this step: `pos_k − pos_{k−1} = vel_k·dt` (verified M0) |
| `base_vel` | `velocity[3u…]` | persistent velocity (start velocity + gravity); `vel − base_vel` is this step's noise, before drag (M2) |
| `size` | `size[3u…]` | `startSize × sizeCurve(age)`, full quad width: the quad spans ±0.5 × size (verified M0) |
| `rot_z_deg` | `rotation[3u+2]` | billboard rotation, in degrees as the engine stores it |
| `rgba` | `color[4u…]` | sRGB, simulation alpha |

Floats are rounded to 6 significant digits. Volume: `fire-explosion` is 2,141 particle samples, 475 KB (222 bytes
each). Size limit: before the capture, `k = ceil(Σ maxParticles × steps × 300 B / maxSampleBytes)` (default 50 MB,
`--max-sample-mb`); particles are recorded on steps 1, 1+k, 1+2k…, alive counts and events on every step, and a
limitation says so. The estimate is pessimistic (every emitter full at every step), so it is known up front.

### 6.3 Events (`events.ndjson`)

Derived inside the capture loop from the full particle state of consecutive steps, per emitter, so they are exact
even when the size limit skips particle samples. Ordered by step, then death, unobserved, emitter_start, birth,
saturation, emitter_end, then emitter order and id.

- **birth**: id present at step k, absent at k−1. `t_s = t_k − age_s` (burst particles carry a sub-step age, so a
  burst at `startSec` reads exactly `startSec`). Payload `first`: the particle at the end of its first step.
- **death**: id present at k−1, absent at k; it happened in `t_range_s = (t_{k−1}, t_k]`. `reason: "lifetime"` when
  `age_last + dt ≥ lifetime_s` within `1e-5 + 1e-5·lifetime`, else `"unknown"`. `t_expected_s` = birth time +
  lifetime for lifetime deaths. Payload `last`: the particle at the end of its last step.
- **emitter_start**: at the step of the first birth; `t_s` = that birth's time.
- **emitter_end**: the step in which `isActive` turned false (`t_range_s`).
- **saturation**: one event per run of steps with `alive ≥ maxParticles`: first step, `t_range_s`, number of steps.
  A cap that is merely reached also counts (the 1-particle flash at cap 1 is "saturated" for its whole life); R3
  decides whether it matters.
- **unobserved**: a gap in an emitter's birth-counter sequence: ids that existed but were never seen at a step, with
  the step range they were born in. Not expected with this engine (see section 2), but detected, not assumed.

Births − deaths up to each step equal the engine's alive count at that step (tested for every fixture).

### 6.4 Standing limitations (always reported)

- Final on-screen opacity, colour and size are not measured: texture, blend mode, stretched length and sort order act
  after the simulation.
- Random values differ from the live preview (stubbed `Math.random`); rules and distributions are the same.
- Results depend on `dt`; compare only runs with equal `dt`.
- The capture never calls `sim.sort()`; the preview does, with its camera. With `renderer.sortMode = 0` (all recipes
  today: `toUnityData` leaves the default) sorting does nothing. If a recipe ever sets a sort mode, slot order changes
  the order shared random values are drawn in: re-run the parity page before trusting captures of it.

## 7. Analyzers

Each analyzer is a pure function `(capture, recipe, unityData[]) → { metrics, evidence[], findings[] }`. All must
handle: zero births, one particle, truncated captures, a single step, and missing fields, without NaN or division by
zero. Use robust statistics (median, p5/p95, min/max, n).

### 7.1 Recipe conformance (primary)

Checks each declared value against observation. Every check yields an evidence item with `declared`, `observed`,
`tolerance` and a verdict `match | mismatch | not_testable`.

| Recipe field | Observation | Default tolerance |
|---|---|---|
| `startSec` | first birth time | ± 1e-5 s (burst); rate only: within `[startSec, startSec + 1/rate + dt]` |
| `burst.count` | births at `startSec`, plus burst particles deferred by `maxParticles` | inside `[min, max]` |
| `ratePerSec`, `durationSec` | births per second over the emission window | ±10% or ±1 particle; `not_testable` while saturated |
| `lifetimeSec` | `lifetime_s` at birth; death reason | inside range; every death by lifetime |
| `speedMps` | start speed: first sample with drag, birth-frame gravity and noise undone exactly | inside range |
| `shape` | birth positions (radius) and start directions (`hemisphere`: upward half-space; `cone`: angle from +Y ≤ `angleDeg`; `sphere`: outward) | radius ≤ declared + ε; cone + 0.5°; sphere ≤ 1°; ≥ 99% of particles |
| `gravityMps2` | per step pair: (velocity before drag − noise − previous `base_vel`) / dt | p95 of the deviation ≤ 0.01 + 0.001·|g| m/s² |
| `drag` | per step pair: speed lost between (previous `base_vel` + g·dt + noise) and the recorded `vel`, / dt; pairs stopped by drag skipped | p95 ≤ 0.01 + 0.001·drag m/s² |
| `noise` | `|vel − base_vel|` | presence only (any vs none), magnitude reported |
| `startSize` + `sizeCurve` | `size / startSize` at normalized age | max deviation ≤ 0.02 |
| `opacityCurve` | `rgba.a` at normalized age | ≤ 0.02 |
| `colorGradient` | `rgba.rgb` at normalized age | ≤ 0.02 per channel |
| `startRotationDeg`, `angularVelocityDeg` | initial `rot_z_deg`, `d rot_z_deg / dt` | inside range |
| `maxParticles` | peak alive | ≤ declared; equal → saturation finding |

The curves should match almost exactly because the adapter uses linear keys; a mismatch points at the adapter or the
engine, which is exactly what this analyzer is for. Fields the adapter reported in `adapter_issues` are
`not_testable` with that issue attached. Checks that need two consecutive samples of a particle (gravity, drag, angular
velocity) are `not_testable` when the size limit skipped steps or every pair was stopped by drag; a `not_testable`
always carries the reason in `limitations`.

### 7.2 Emission and timing

Per emitter and for the whole effect: first birth, last birth, last death, births, deaths, peak alive and its time,
alive-count envelope compressed to change points (rise start, peak, plateau start/end, last death), births per 50 ms
bin around bursts. Effect timeline: ordered emitter starts and peaks with the delays between them. Keep short bursts
(a 1-particle, 0.09 s flash must appear).

### 7.3 Motion

Per emitter, tracked by `id`: displacement, path length, speed at birth/peak/death, median speed vs normalized age
(10 bins), direction at birth (mean direction, angular spread), ascent/descent (max height reached relative to birth,
time of apex), lateral spread. Acceleration from consecutive `vel` samples of the same id: `a = (v₂ − v₁)/dt`.
Discontinuities (R4): every step pair is predicted with the engine model (section 2: previous `base_vel` + g·dt + this
step's noise, then drag); a velocity change the model leaves unexplained by > 0.5 m/s², or a position change off
`vel × dt` by > 1e-3 m, is a candidate. Never compute "acceleration" from population means.

### 7.4 Lifecycle

Normalized-age curves (`age / lifetime`, 10 bins) for size ratio, alpha, colour and a **visible-intensity proxy**:

- additive emitters: `luminance(rgb) × a` (Rec. 709 luma on sRGB values, labelled approximate)
- alpha-blended emitters: `a`

Observed lifespan distribution vs declared range; deaths per 50 ms bin; the narrowest window holding 80% of deaths
(concentrated expiry). End state at death: median and p95 of the proxy, relative to that emitter's peak proxy.

### 7.5 Spatial

Per emitter and for the effect, over time (at change points from 7.2, not every step): axis-aligned bounds (absolute
and p5/p95), centroid, per-axis spread, radial distance from origin (median, p95), maximum extent and when it occurs.
No camera projection in V1.

## 8. Findings and evidence

### 8.1 Rules (V1)

Thresholds are named constants in `src/inspector/analyzers/` (M2); overriding them per recipe via a CLI flag or
`inspector.config.json` comes with the M3 CLI.

| Rule | Fires when | Severity | Exception to state |
|---|---|---|---|
| R1 conformance mismatch | any 7.1 check is `mismatch` | high | none; points at adapter/engine or a wrong expectation |
| R2 abrupt end | ≥ 25% of an emitter's deaths have visible proxy ≥ 0.25 × its peak | medium | intended pops/flashes |
| R3 saturation | a saturation event during which emission was due (rate active, or a burst still in the accumulator: births at a later step than the burst) | medium | intentional cap; say the excess was deferred, not dropped |
| R4 motion discontinuity | a same-id step the engine model does not explain (7.3), not at birth | medium | noise at high strength |
| R5 unobserved particles | coverage `unobserved > 0` | info | none expected with this engine; would mean a change in it |
| R6 silent emitter | zero births | high | burst count range includes 0 |
| R7 truncated capture | `maxSec` reached before the effect ended | info | looping recipes (not in v0.1.0) |

Layer timing is covered by R1 on `startSec`. A finding is a reason to look, not a defect verdict.

### 8.2 Evidence model

Classifications: `observed` (recorded state), `derived` (computed from observations; method stated), `declared`
(recipe or Unity data), `hypothesis` (needs more evidence), `verified_cause` (a controlled re-run changing only the
suspected field removed the symptom; state the run ids), `unknown`.

Evidence item:

```json
{
  "id": "E07",
  "key": "sparks:death_visible_proxy",
  "emitter_id": "sparks",
  "metric": "death_visible_proxy",
  "classification": "derived",
  "time_range_s": [0, 0],
  "method": "luminance(rgb) × a at last sample before each death, additive emitter",
  "value": { "median": 0, "p95": 0, "n": 0 },
  "declared": { "field": "/emitters/2/opacityCurve", "unity": "colorOverLifetime.color" },
  "locator": "events.ndjson?emitter=sparks&type=death",
  "limitations": ["final pixel opacity not measured"]
}
```

(Values shown as 0 are placeholders, not measurements.) Recipe references are JSON pointers into the recipe file,
followed by the emitter id for readability. Evidence lives in the run's `analysis.json`, so it carries no run id; `key`
(`<emitter or effect>:<metric>`) is unique. Evidence IDs are assigned in a fixed order (effect evidence first, then
emitters in recipe order, then metric name) so the same capture always yields the same IDs. Finding IDs (`A01`…)
follow severity, emitter order, rule and measurement.

Each finding: `id`, `rule`, `emitter_ids`, `time_range_s`, `severity`, `measurement`, `threshold`, `classification`,
`evidence_ids`, `recipe_refs`, `cause_hypothesis` (optional, labelled), `next_query`, `limitations`. No numeric
confidence scores.

## 9. Report

`report.json` is canonical; `report.md` is rendered from it. The overview printed by `capture` and `report` is a
compact YAML-like text block.

Budgets (estimated as `characters / 4`, labelled "est." in output; real token counts are measured only in the
benchmark):

| Tier | Content | Budget |
|---|---|---|
| Overview | run conditions, limitations, effect timeline, one block per emitter, top findings | ≤ 1,500 est. tokens |
| Emitter detail | requested sections of one emitter | ≤ 800 |
| Evidence detail | requested evidence items | ≤ 600 |
| Events page | filtered events | ≤ 600, cursor for more |
| Comparison | changed metrics only, conditions, new/removed findings | ≤ 1,500 |

When a budget would be exceeded, drop lowest-severity findings and least important metrics first, and print
`omitted: <n> (see: <command>)`. Never drop a high-severity finding or a limitation.

As built (M3), the overview degrades in this order until it fits: info findings; each emitter's `space` line; medium
findings; emitter blocks become one line each and a long timeline (> 6 emitters) becomes its span; then whole emitters
are omitted, emitters with a high finding kept first. Each step prints its `omitted:` line with a command. If the high
findings and limitations alone exceed the budget, the output says so instead of dropping them. Every output ends with
`est. tokens: <n> of <budget>`. The emitter, evidence and events queries add lines while they fit and name what they
cut (`truncated:`, `omitted:`, `next: … --cursor n`). Numbers in the overview and emitter query have 3 significant
digits; the evidence query prints exact values. With drag, the overview shows the net acceleration next to the ids
of the per-step gravity and drag checks, so a net vector is not read as a gravity mismatch.

Overview shape (placeholders, not data):

```yaml
schema: ps-inspector/2
run: fire-explosion-<hash>   seed: 42 (Math.random stubbed)   dt: 1/60 s   window: 0.00–<t> s
space: world m, Y-up, emitter fixed at origin
limits: final pixels not measured; random draws differ from live preview
effect: births <n>, peak alive <n> @ <t> s, last death <t> s
timeline: flash <t> → fire-core <t> → sparks <t> → smoke <t>; peak <t> s
emitters:
  - sparks: additive, stretched | births <n> (recipe [24,32]) | active <t>–<t> s
    motion: <speed at birth> m/s, apex <h> m @ <t> s, then falls; accel <vec> vs declared <vec>
    life: <lifespan range> s; deaths 80% within <t>–<t> s; end proxy <x> of peak
    conformance: <k>/<m> match  [E03–E11]
findings:
  - A01 R2 abrupt end · sparks · <t>–<t> s · <measurement> · next: emitter sparks --sections lifecycle
```

## 10. CLI

Run with `npm run inspect -- <command>`. Recipe arguments accept a name (`public/recipes/<name>.json`) or a path.

| Command | Purpose |
|---|---|
| `capture --recipe <name\|path> [--seed n] [--seeds a,b,c] [--dt 1/60] [--max-sec s]` | capture (or reuse cached run) and print the overview |
| `report --run <id> [--format text\|md\|json] [--budget-tokens n]` | print the overview again (text), or report.md / report.json in full |
| `emitter --run <id> --id <emitter> [--sections timing,motion,lifecycle,spatial,conformance,config] [--from s --to s]` | one emitter, chosen sections |
| `evidence --run <id> --id E07[,E08]` | evidence items with method and locator |
| `events --run <id> [--emitter id] [--type birth\|death\|saturation] [--from s --to s] [--limit n] [--cursor c]` | event page |
| `compare --baseline <id\|group> --candidate <id\|group> [--tolerance-file f] [--budget-tokens n] [--all]` | controlled comparison |

As built (M3, M4): all six commands. `capture`
also takes `--max-sample-mb`, `--force` and `--budget-tokens`; `events` also takes `--limit` (default 20) and
`--cursor`. With `--from/--to`, `emitter` adds a `window` block measured from the samples of that window; its other
sections stay whole-run. Unknown flags are errors (exit 2).

`--seeds` makes a run group; reports then show min / median / max across seeds for counts and timings, and a finding
lists how many seeds it fired on. As built in M4: `--seeds` takes 2–32 distinct seeds and cannot be combined with
`--seed`; each seed is an ordinary run, and the group is a folder `<recipe>-seeds-<hash>` holding only `group.json`
(its members by seed). `report --run <group>` prints the group overview; `emitter`, `evidence` and `events` need one
member run and name the members when given a group (exit 2). Exit codes: 0 ok, 1 invalid recipe (print `checkRecipe` errors, capture nothing),
2 bad arguments, 3 unknown run, emitter or evidence id. Reads and writes stay inside the project and `.inspector/`.

## 11. Visual escalation (outside V1 core)

Telemetry cannot answer appearance questions: how the soft texture reads, whether stretched sparks look like streaks,
additive saturation of the flash, smoke draw order against additive layers. When a question needs that:

1. Use the report to pick the moment (`t`) and emitter.
2. Request a visual check through the user's `codex-visual-review` workflow, naming the recipe, time and what to look at.
3. Note that the live preview cannot yet pause at an exact `t` with the capture's random draws. A deterministic
   preview mode (`?t=<s>&seed-stub=1`, fixed-`dt` stepping, render loop paused) is deferred work (section 15).

The agent states why telemetry was insufficient before asking for images. Default images per review: 0.

## 12. Comparison and caching

**Comparable** only when `dt`, seed set, engine hash and inspector version match. Otherwise `compare` still prints
deltas but heads the output `UNCONTROLLED: <which conditions differ>` and labels no change as caused by the recipe
edit.

Output: per emitter matched by `id` (unmatched listed separately), metrics whose change exceeds tolerance (counts:
any change; times: > 1 step; continuous values: > 5% or the 7.1 tolerance), findings added/removed, conformance
verdicts that flipped. Recipe field diff between the two runs is shown first, so changes can be tied to edits.

As built in M4:
- A side is a run or a seed group. Runs are paired by seed, or by position when the seed sets differ (then
  `UNCONTROLLED`).
- Conditions compared: `dt`, seed set, engine (build + source hash), adapter hash, capture code hash (named only when
  engine and adapter match), particle recording stride (`--max-sample-mb`), and the `--max-sec` window when either
  run was cut short by it. Inspector version is the capture code hash; analyses are recomputed for the current
  analyzer code before comparing.
- Tolerances: counts any change; times > 1 step; continuous values > 5 % and above a floor (speed 0.01 m/s,
  distance 0.01 m, acceleration 0.05 m/s², curve value 0.02, fraction 0.05). `--tolerance-file` is a JSON object
  with any of `time_steps`, `relative`, `speed_mps`, `distance_m`, `accel_mps2`, `curve`, `fraction`; it must be
  inside the project.
- Over a group, a metric change and an added/removed finding say on how many seed pairs they occur.
- Budget 1,500 est. tokens. The header and recipe diff are never cut; metric lines are cut from the end with
  `omitted: n lines (see: … --all)`; `--all` prints everything with no budget.

**Cache.** `run_id` hashes recipe JSON, seed(s), `dt`, `maxSec`, engine hash, adapter hash and capture version. An
existing run with the same id is reused. Analysis results carry the analyzer version and are recomputed from stored
samples when it changes, without recapturing. Keep the newest 50 runs; delete older ones on capture.

## 13. Tests

### 13.1 Recipe fixtures (through the real adapter + engine)

| Fixture | Expected |
|---|---|
| burst `[100,100]`, `maxParticles 100` | exactly 100 births at `startSec` (± 1 step), 0 conformance mismatches |
| burst `[50,50]`, `maxParticles 20` | births 20, 20, 10 (deferred, not dropped); one saturation event; R3 in M2 |
| `ratePerSec 30`, 1 s | 30 ± 1 births, even spacing |
| rate 60, lifetime 0.5 (steady state) | births and deaths both counted exactly while alive stays flat |
| speed `[2,2]`, gravity 0, drag 0, `point` | speed 2, acceleration ≈ 0 |
| gravity `[0,-9.81,0]` | fitted acceleration within tolerance; apex time ≈ v₀/g |
| drag 2, gravity 0 | speed falls 2 m/s per s and stops at 0 |
| staggered lifetimes `[0.1, 1.0]`, many particles | every id's trajectory continuous (no jumps from swap-remove) |
| opacity `[[0,1],[1,1]]` vs `[[0,1],[1,0]]` | R2 on the first only |
| lifetime `[0.005, 0.005]`, rate 120, dt 1/60 | all 60 particles seen exactly once, 0 unobserved |
| burst `[0,0]` | R6, no NaN, report still renders |
| `hemisphere` / `cone 20°` | initial directions in upper half-space / within 20° |
| same recipe + seed twice | identical `samples.ndjson` bytes |
| different seed / dt / recipe byte | different `run_id` |

### 13.2 Analyzer fixtures (hand-built sample streams, no engine)

Constant velocity with irregular timestamps; analytic gravity; a stream truncated mid-effect; a single step; an
emitter with one particle; a stream whose alpha deviates from the declared curve (R1 must fire); a large synthetic
run (20 emitters × 2,000 particles) with a 500-token budget (omitted count and handles present, high findings kept);
`compare` of runs with different `dt` (UNCONTROLLED).

### 13.3 Integration

- `fire-explosion`: report renders; every conformance check is `match` or explained; the flash's single particle and
  0.09 s life appear in the timeline.
- Parity: the browser parity page and the Node CLI produce identical captures for `fire-explosion` (same seed, same
  `dt`; positions within 1e-6).
- The preview still typechecks and renders after the `toUnityData` move (load `?recipe=fire-explosion`, no console
  errors, same `AdapterIssue` list).

## 14. Milestones

**M0 — prerequisites.** Section 5, plus `tsx`, scripts, `.inspector/` in `.gitignore`.
Exit: `npm run inspect -- capture --recipe fire-explosion` writes samples twice with identical bytes; parity page
matches; preview unchanged.

*M0 done 2026-12-08.* Results:
- `toUnityData` lives in `src/renderers/babylon-unity/toUnityData.ts` (pure move); `adapter.ts` imports it.
- `capture --recipe fire-explosion`: 80 steps at 1/60 s, ~12 ms, ~475 KB `samples.ndjson`; `--force` recapture is
  byte-identical; seed 7 differs.
- Parity page: the browser's headless capture has the same SHA-256 as the Node file, and the preview's own stack
  (`babylonUnityAdapter` + `scene.render()` with the render loop stopped and animation ratio 1) matches every field at
  every step (max difference 0). Negative control (preview stack given seed + 1) reports a mismatch at step 2.
- `npm test`: 8 checks (determinism, seed sensitivity, `Math.random` restored on success and error, natural end vs
  truncation, burst counts within ranges over 5 seeds, `vel` meaning, burst sub-step age = `startSec`).
- Preview loads `fire-explosion` with no console errors and no adapter issues; `vite build` does not include the
  parity page.
- Run ids are `<recipe file stem>-<12 hex>`, hashing recipe, seed, `dt`, `maxSec` and the code inputs
  (`toUnityData.ts`, engine `BUILD.txt`/`SOURCE.md`/`src/unity`, `src/inspector/capture`, `schema.ts`). A cached run is
  reused unless `--force`.

**M1 — capture store.** Manifest, samples, events, run ids, cache reuse, limits.
Exit: 13.1 count/identity fixtures pass.

*M1 done 2026-12-08.* Results:
- Events (6.3) are derived inside the capture loop (`src/inspector/capture/events.ts`); per-emitter coverage is in the
  manifest. `fire-explosion`: 131 events, births = deaths per emitter (1 / 18 / 31 / 11), 0 unobserved.
- Run folder adds `recipe.json`, `unity-data.json`, `events.ndjson`; atomic write, cache reuse only for complete
  folders, retention of 50 runs (stale `.tmp-` folders removed after 10 minutes).
- Size limit with `--max-sample-mb`; events and alive counts are identical with and without it (tested).
- Fixtures in `src/inspector/tests/fixtures/`: `burst-100`, `capacity`, `rate-30`, `steady`, `staggered`,
  `short-life`, `empty`. `npm test`: 24 checks, including births − deaths = alive at every step for every fixture,
  exact burst count and timing, deferred capacity spawns, rate spacing, swap-remove continuity, sub-step lifetimes,
  truncation, size limit, unobserved-id detection, unknown-reason deaths, run-id sensitivity, retention, and the CLI
  end to end (files, cache, byte-identical `--force`, exit codes 1 and 2).
- Parity page still identical; `samples.ndjson` for `fire-explosion` is byte-identical to M0's.
- Not done here (by plan): motion/lifecycle fixtures of 13.1 (constant velocity, gravity, drag, shapes, opacity) belong
  to the M2 analyzers they test.

**M2 — analyzers and findings.** Section 7–8, evidence index.
Exit: 13.1 and 13.2 pass; `fire-explosion` conformance clean or each mismatch explained in the report.

*M2 done 2026-12-08.* Results:
- Analyzers in `src/inspector/analyzers/` (pure; ~20 ms for `fire-explosion`). `capture` now also writes
  `analysis.json` (schema `ps-inspector-analysis/1`, `analyzer_version` = hash of the analyzer code) and prints
  conformance counts per emitter and one line per finding. A cached run whose analysis is from other analyzer code is
  re-analyzed from its stored files, without recapturing; the stored files give the same analysis as the in-memory
  capture (tested).
- Samples gained `base_vel`; the rotation field was renamed `rot_z_deg` (it was mislabelled radians). With
  `base_vel`, gravity and drag are checked per step exactly instead of by fitted medians. `samples.ndjson` therefore
  differs from M1; the parity page is still identical (browser and Node SHA-256 equal, every field max difference 0).
- `fire-explosion`: 74 evidence items, 0 mismatches, 0 findings. `flash` 13 match + 1 `not_testable` (drag: its single
  particle does not move, so no drag acts); `fire-core`, `sparks`, `smoke` 14/14 match.
- Fixtures: R2 on every fixture with constant opacity (intended: they do not fade); `capacity` R2 + R3 (30 burst
  particles deferred); `empty` R6 at info (burst `[0,0]` allows it); a 0.2 s capture of `fire-explosion` R7. No R1 or
  R4 on any fixture.
- `npm test`: 40 checks. New: constant velocity, gravity (acceleration and apex ≈ v₀/g), drag (speed = max(3 − 2·age,
  0) at every sample), hemisphere and cone 20°, R2 constant vs fading opacity, all M1 fixtures free of mismatches and
  NaN, R7, `not_testable` (not mismatch) when the size limit skips steps, stable evidence ids; hand-built streams with
  irregular timestamps, analytic gravity, a single step, one particle, truncation, and alpha off its curve (R1); the
  stored analysis and its invalidation.
- Not done here (by plan): the 13.2 large synthetic run with a token budget belongs to the M3 report, and `compare`
  with different `dt` to M4. Threshold overrides come with the M3 CLI (8.1).

**M3 — report, CLI, agent protocol.** Section 9–10; add the protocol below to a new repo `CLAUDE.md` (and
`AGENTS.md` for Codex if used).
Exit: an agent explains `fire-explosion` per emitter from text alone, overview within budget; it can fetch one
emitter's lifecycle and one evidence item.

*M3 done 2026-12-08.* Results:
- `src/inspector/report/`: `report.json` (schema `ps-inspector-report/1`) is built from manifest + analysis + recipe;
  `report.md` and the overview are rendered from it; both files are rewritten in the run folder by `capture` and
  `report`. Queries `emitter`, `evidence`, `events` with the budgets of section 9; exit code 3 for an unknown run,
  emitter or evidence id; unknown flags and bad run ids (anything but letters, digits, `-`, `_`) exit 2.
- `fire-explosion` overview: ~1,000 of 1,500 est. tokens, every emitter in full, no `omitted:` line. Default emitter
  query ~730 of 800; one evidence item ~480 of 600.
- Large run (13.2): 20 emitters × 2,000 particles (40,000 births), capture + analysis ~2.4 s; at a 500-token budget
  the overview keeps both high findings (R1, alpha halved on two emitters) and every limitation, and prints omitted
  counts with commands for the 20 medium findings and the emitters (484 est. tokens). Its default size limit would
  record only every 24th step (the estimate assumes every emitter full at every step), so the test raises it.
- Repo `CLAUDE.md` holds the protocol of section 17 (adapted: real commands; `compare` pending M4). No `AGENTS.md`: Codex
  is used for visual review only.
- Exit gate: a fresh agent (no prior context, told to use only CLI output) explained all four emitters from the first
  overview alone, then fetched `sparks` lifecycle and evidence E06 and E43. Its confusion points were fixed: "rise"
  renamed "highest point above spawn"; with drag the net acceleration vector (a median over mixed speeds that read
  like a gravity mismatch) is replaced by "gravity + drag, both applied as declared (per-step checks E.., E..)";
  "visible" defined inline; `--run` moved to the front of the queries line.
- `npm test`: 47 checks (new: overview content and budget, report determinism, markdown completeness, emitter /
  evidence / events budgets and paging, `--from/--to` window, the large run, CLI queries and exit codes).
- Not done here (by plan): `compare`, `--seeds` and the comparison budget (M4); threshold overrides (8.1) are still
  constants.

**M4 — comparison and benchmark.** `compare`, `--seeds`, section 16 benchmark.
Exit: comparison fixtures pass; benchmark results recorded with their caveats, whatever they show.

*M4 done 2026-12-08.* Results:
- `src/inspector/report/compare.ts`, `group.ts`; `compare` and `capture --seeds` in the CLI (section 10 and 12
  "as built"). Groups live in `.inspector/runs/<recipe>-seeds-<hash>/group.json`; retention protects a group's members
  and removes groups that lost one.
- `npm test`: 60 checks. New ones cover:
  - a run against itself;
  - an opacity edit (recipe diff, R2 added, end alpha);
  - `dt` and seed differences, plus engine, adapter, capture code, size limit and truncated window (all
    `UNCONTROLLED`);
  - the one-step time tolerance;
  - conformance flips;
  - emitters matched by id;
  - seed-group pairing;
  - the group overview;
  - the comparison budget and `--all`;
  - the default tolerances;
  - the CLI with a tolerance file.
- `fire-explosion`:
  - Against itself: controlled, no changes.
  - At `dt` 1/120: `UNCONTROLLED`.
  - The `--seeds 1,2,3` group overview: ~740 of 1,500 est. tokens.
- Benchmark (section 16): `docs/benchmark-m4.md`, raw prompts and answers in `docs/benchmark-m4/`.
  - Both conditions found 5 of 5 defects with the right field and made no false defect claim.
  - The models differ, and A could read the recipe JSON while B could not. All four defects are readable from the
    recipe, so the set does not separate reading the recipe from observing behaviour.
  - Gaps it found:
    - no rule for a late, detached emitter (v5 was judged from the timeline);
    - the R3 line does not say that the excess burst is deferred.
- `metrics.ts`: the highest point above spawn is clamped at 0 (the spawn point is on the path; it printed −2e-9).

**Open decision (ask the user, do not decide alone):** patching the engine copy to draw from a seeded generator
instead of `Math.random` would make the live preview reproducible too, but it changes the "unmodified copy" and may
diverge from Luna's behaviour. Default: no patch; stub in the capture only.

## 15. Deferred (and when to bring back)

| Item | Bring back when |
|---|---|
| Deterministic preview mode + frame capture at `t` | the first time visual escalation is needed twice for one review |
| Rendering metrics (pixel coverage, flicker) | visual questions recur and frame capture exists |
| Performance analysis | recipes approach thousands of particles or frame drops are reported |
| Emitter graph, sub-emitter causality | recipe schema adds sub-emitters |
| Moving/rotating emitter frames | recipe schema adds emitter motion |
| Looping effects (warm-up, cycles) | recipe schema adds `loop` |
| Second renderer adapters | a second renderer exists in `src/renderers/` |
| MCP server | the CLI proves too slow or awkward for the agent |

## 16. Benchmark (M4)

Small and honest:

- **Set:** `fire-explosion` plus 4 variants, each with one known defect — opacity ending at 0.9 on `sparks`, `smoke`
  `startSec` moved to 0.6, `sparks` gravity sign flipped, `fire-core` `maxParticles` below its burst — plus the clean
  original as control. Ground truth is the diff from the original.
- **Condition A:** today's workflow — `codex-visual-review` reviewing the preview (Codex model). Record its real frame
  count and resolution, and its token usage if Codex logs it.
- **Condition B:** Claude with the inspector CLI, images only via section 11.
- **Optional A′:** Claude given A's frames, for a same-model comparison.
- **Same task prompt** for every condition: describe each emitter, find what is wrong, name the recipe field.
- **Record:** input/output tokens per condition (from usage records; mark estimates), images sent, tool calls,
  latency, capture/analysis time, defects found, correct field named, false findings, unsupported claims.
- A and B use different models, so a token or accuracy difference between them is not a controlled result; report it
  with that caveat. Do not claim savings that were not measured.

## 17. Agent protocol (goes into the repo `CLAUDE.md` in M3)

```markdown
# Inspecting particle recipes

When asked to explain, diagnose or change a recipe's behaviour:

1. Run `npm run inspect -- capture --recipe <name>` first. Do not start from screenshots.
2. Read the conditions, limitations, timeline, per-emitter blocks and findings.
3. Query only what the question needs: `emitter`, `evidence`, `events`.
4. Tie each claim to an evidence id and a recipe field. Say "hypothesis" unless a controlled re-run confirmed it.
5. Appearance questions (texture, blending, streak look, draw order) need a visual check: pick the time from the
   report and use the codex-visual-review workflow; say why telemetry was not enough.
6. Change a recipe only when asked. Before claiming an improvement, capture baseline and candidate with the same seed
   and dt and run `compare`.
7. If a capability is missing, say so. Never present an estimate or a guess as a measurement.
```

## 18. Definition of done

- [x] `toUnityData` moved; preview unchanged and typechecks.
- [x] Headless capture is reproducible (identical bytes) and matches the browser parity page.
- [x] `fire-explosion` produces a report within budget, with evidence ids and recipe references.
- [x] Fixtures in 13.1 and 13.2 pass via `npm test`.
- [x] Six CLI commands work with the stated bounds, exit codes and cache behaviour.
- [x] Repo `CLAUDE.md` contains the protocol.
- [x] Comparison flags uncontrolled runs.
- [x] Benchmark run and reported with caveats, or the blocker documented.
- [x] Limitations and deferred items written in the README section for the inspector.
