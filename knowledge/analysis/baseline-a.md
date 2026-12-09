# Analysis: baseline A dev runs against references and v4

Evidence for the knowledge files. This file is **not** model context. It uses dev runs only (holdout: fire-003, 006,
009, 011 are not listed). Inputs:
- `evals/baselines/a-20261208` (recipes, inspector reports, Codex scores);
- `references/fire-explosion/README.md`;
- the hand-tuned v4 (`public/recipes/fire-explosion.json`).

## Size ratios

Command: `python3 -I knowledge/analysis/ratios.py evals/baselines/a-20261208 --split dev`. The ratios are defined at
the top of `ratios.py`. They are simulation sizes over the inspector's radial p95, not on-screen measurements.

| run | weighted | hierarchy | ratios |
|---|---:|---:|---|
| fire-001-r1 | 3.50 | 3 | puff/p95 rolling_fire (alpha) 0.31; puff/p95 hot_core (additive) 0.75; flash/fire impact_flash 0.11; spark/p95 spark_streaks 0.04 |
| fire-001-r2 | 3.55 | 4 | puff/p95 fire_lobes (alpha) 0.34; puff/p95 hot_core (additive) 0.52; flash/fire impact_flash 0.12; spark/p95 radial_sparks 0.06 |
| fire-002-r1 | 4.20 | 4 | puff/p95 fire_puff (alpha) 0.75; flash/fire flash 0.36; spark/p95 sparks 0.18 |
| fire-002-r2 | 3.80 | 4 | puff/p95 fire_puff (alpha) 1.39; flash/fire flash 0.4; spark/p95 sparks 0.14 |
| fire-004-r1 | 3.55 | 3 | puff/p95 radial_fireball (alpha) 0.45; flash/fire ignition_flash 0.14; spark/p95 green_sparks 0.05 |
| fire-004-r2 | 3.75 | 3 | puff/p95 radial_fire (alpha) 0.53; puff/p95 rising_fire (additive) 0.45; flash/fire ignition_flash 0.1; spark/p95 green_sparks 0.08 |
| fire-005-r1 | 4.10 | 4 | puff/p95 fire_lobes (alpha) 0.62; flash/fire impact_flash 0.49; spark/p95 spark_streaks 0.18 |
| fire-005-r2 | 4.20 | 4 | puff/p95 fire_lobes (alpha) 0.71; flash/fire impact_flash 0.27; spark/p95 radial_sparks 0.15 |
| fire-007-r1 | 4.30 | 4 | spark/p95 needle_sparks 0.1 |
| fire-007-r2 | 3.90 | 4 | spark/p95 radial_sparks 0.09 |
| fire-008-r1 | 3.50 | 3 | puff/p95 fireball (alpha) 0.53; flash/fire flash 0.42; spark/p95 sparks 0.05 |
| fire-008-r2 | 3.85 | 3 | puff/p95 fireball (alpha) 0.69; flash/fire flash 0.29; spark/p95 sparks 0.07 |
| fire-010-r1 | 4.10 | 4 | puff/p95 orange_puffs (alpha) 0.59; flash/fire soft_halo 0.43 |
| fire-010-r2 | 3.75 | 3 | puff/p95 flame_puffs (alpha) 0.64; flash/fire warm_glow 0.26 |
| fire-012-r1 | 3.05 | 2 | puff/p95 fire_flash (additive) 1.87; puff/p95 orange_fireballs (alpha) 0.66; flash/fire fire_flash 0.14; spark/p95 ember_streaks 0.06 |
| fire-012-r2 | 3.65 | 3 | puff/p95 orange_fireball (alpha) 0.63; flash/fire ignition_flash 0.2 |
| v4 (hand-tuned) | 3.90* | – | puff/p95 fire-core (additive) 1.01; flash/fire flash 0.95; spark/p95 sparks 0.13 |

\* v4 scored 3.90 weighted in the Phase 0 review, on a black background and with its own prompt. It is not
comparable with the baseline scores; it is listed for its ratios only.

How to read this:
- Higher-scoring dev runs have larger puffs relative to the fire's spread (≥ 0.6), larger first-frame flashes
  (≥ 0.27) and longer sparks (≥ 0.14).
- fire-001 and fire-004 sit at 0.31–0.53, 0.10–0.14 and 0.04–0.08, and drew the "beads" and "hard to see sparks"
  problems.
- Case scale is a confounder. fire-002 and fire-005 are small or short effects, where compact spreads come naturally.
- With 16 runs and one reviewer, these are hypotheses (`knowledge/*.md` marks them so). A controlled test changes one
  ratio on one recipe, with the same seed, dt and camera.

## Layer structure: references vs model output

| Aspect | References R1–R4 | Baseline A (dev) | v4 |
|---|---|---|---|
| Layer starts | 0–0.1 s; differ by life and speed | 0–0.3 s staggered, smoke later | 0, 0.05–0.12 |
| Flash | 1 big additive glow, 0.05–0.45 s, size 2.8–7 around puffs of 0.6–4 | 1–3 particles, 0.3–1.55 m, `sizeCurve` often starting at 0.3–0.6 | 2.55 m, starting at 0.65 |
| Fire puffs | 2–19 per layer, 1–3 staged bursts, fast with short life (0.1–0.4 s), mostly additive | 10–42 per layer, one burst, mostly alpha, 0.2–0.8 m | 15–19, additive, 0.65–1.1 m |
| Sparks | 15–35, fast (3–35), often stretched, life 0.2–1 s | 6–36, 2–23 m/s, widths 0.02–0.08 m, `lengthScale` 2.8–8.4 | 24–32, 0.05–0.085 m, `lengthScale` 5 |
| Smoke | alpha, cartoon smoke texture, 0.5–2 s, fire colour to dark grey | alpha, `soft` texture, peak opacity 0.17–0.97 | alpha, peak 0.65 |
| Not expressible in 0.1.0 | rings, decals, mesh flashes, flipbooks, light rays | – | – |

## Repeated reviewer problems in dev runs (scores.md)

| Problem | Runs | Likely field | Knowledge entry |
|---|---|---|---|
| Fire reads as round beads | fire-001, 002, 004, 007, 008, 012 | `/emitters/n/render/texture`, puff size and count | fire.puff-overlap, color.fire-body-blend |
| Sparks hard to see | fire-001-r1, 008 | spark `startSize`, `lengthScale` | fire.spark-visibility |
| Sparks fly away from the blast | fire-002-r2, 004-r1 | spark `drag`, `speedMps` | fire.spark-visibility |
| Weak or merged opening flash | fire-001-r2, 002-r2 | flash `sizeCurve`, fire `startSec` | fire.flash-size, timing.flash-first |
| Smoke faint or unreadable | fire-004, 012 | smoke `opacityCurve`, colour, background (fixed in D11) | color.smoke-visibility |

The knowledge author also saw holdout summary lines while the baseline was being reviewed (D12). No holdout recipe,
frame or problem is cited here or in the knowledge files.
