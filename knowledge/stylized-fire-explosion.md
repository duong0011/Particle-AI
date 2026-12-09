---
id: fire.explosion
version: 0.1.0
status: draft
tags: [fire, explosion, stylized, layers, sparks, smoke, recipe-0.1.0]
---

# Stylized fire explosion: layer design

Kinds:
- **engine**: how the renderer behaves.
- **tested**: shown by a controlled comparison.
- **hypothesis**: not yet tested.
- **style**: a taste choice.

Sizes below are relative to **R**: the fire body's radial p95. That is how far from the origin 95 % of fire samples
are, shown as "radial … p95" in `inspect emitter --sections spatial`. A standard explosion has R ≈ 0.8–1.2 m.

## fire.layer-stack · style

**Principle.** A standard stylized fire explosion has 4–6 layers, in this order:

| Order | Layer | Role |
|---|---|---|
| 1 | Flash | one big additive glow, first frames only |
| 2 | Fire body | the main mass |
| 3 | Hot core (optional) | brighter, smaller, shorter-lived, inside the body |
| 4 | Sparks | fast, thin, stretched, outward |
| 5 | Embers (optional) | slow, small, late |
| 6 | Smoke | alpha, slow, rising, last to leave |

Small or budget effects keep flash, fire and sparks.

**Why.** Each layer has one job. The read is flash → mass → secondary detail → tail.

**Example.** v4 (`examples/fire-explosion`): flash, fire-core, sparks, smoke: 61 births, peak 60 alive, ends 1.27 s.

**Exceptions.**
- "Almost no smoke": drop smoke, or keep 2–3 faint wisps.
- Smoky requests: two smoke layers, a rolling base and a rising column.

**Common failure.** 7–8 layers whose roles overlap (two fire layers and a core, all alike). Nothing dominates.

**Verify.** `inspect capture` shows the timeline order and the per-layer roles. Every layer's id should name its
role.

**Evidence.** References R1–R4 (4–8 core layers each); dev runs with the lowest hierarchy scores had 6–7 overlapping
layers (fire-001-r1, fire-012-r1).

## fire.flash-size · hypothesis

**Principle.** The flash is about as wide as the whole fire body on its **first** frame. Its diameter is roughly
0.8–1.2 × 2R:
- `sizeCurve` starts at ≥ 0.6;
- it reaches 1 by 30 % of its life.

**Why.** The impact must cover the area the fire is about to fill. A small flash that grows reads as a spark, not a
blast.

**Example.** If R = 0.87 m, use `startSize` [2.55, 2.55] and `sizeCurve` [[0,0.65],[0.3,1],[1,1.05]], so the flash is
about 1.7 m on frame 1 and 2.7 m at its largest.

**Exceptions.**
- Soft puzzle bursts use a warm, low-opacity glow (opacity 0.25–0.5) of a similar size instead.
- A tiny prop pop may use 0.4–0.6 × 2R.

**Common failure.** In dev runs, the flash on frame 1 was 0.10–0.14 × 2R in fire-001 and fire-004 (hierarchy 3–4,
weighted 3.50–3.75), against 0.27–0.49 in fire-002 and fire-005 (weighted 3.80–4.20).

**Verify.** `python3 -I knowledge/analysis/ratios.py --recipe <recipe> --report <inspector report>` prints
"flash/fire". Aim for ≥ 0.6.

**Evidence.** v4 has flash/fire 0.95. References: R2 flash 2.8 m and lamp 7 m around 0.6–1.4 m puffs, R4 glow 6 around
2–2.5 m fire. Ratios table: `knowledge/analysis/baseline-a.md`.

## fire.puff-overlap · hypothesis

**Principle.** Build the fire body from **fewer, larger** puffs that overlap:
- 10–20 puffs per burst;
- each puff's largest diameter (startSize × peak of sizeCurve) ≥ 0.7 × R.

**Why.** With only round soft textures, a flame shape exists only where puffs overlap. Many small puffs read as
separate beads.

**Example.** If R ≈ 0.9 m, use 15–19 puffs with `startSize` [0.65, 1.1] and `sizeCurve` peak 1 (diameter 0.65–1.1 m).
Speed [1.45, 2.6] with drag 3 keeps R near 0.9.

**Exceptions.**
- Graphic or anime styles may use stretched "petals" or "tongues" (`stretched`, `lengthScale` 1.5–3) for sharper
  shapes.
- Very large explosions still keep the puff/R ratio and simply scale everything up.

**Common failure.** 25–42 puffs of 0.3–0.8 m spread to R = 2.8 m gives puff/R ≈ 0.3. The reviewer reported "separate
glowing beads" and a "broken ring".

**Verify.** `ratios.py` prints "puff/p95" (aim for ≥ 0.7). Frames at 0.2–0.3 s should show one continuous silhouette.

**Evidence.**
- Dev runs: puff/p95 0.31–0.53 in fire-001 and fire-004 (beads reported), 0.62–1.39 in fire-002 and fire-005
  (scored 3.8–4.2).
- v4 measures 1.01.
- Confounded by case scale, so this is not yet a controlled test.

## fire.spark-visibility · hypothesis

**Principle.**
- Each spark streak is long enough to read against the area the sparks cover: length (startSize × lengthScale)
  ≥ 0.12 × the spark layer's radial p95.
- Width is ≥ 0.05 m in a standard explosion.
- Use 15–35 sparks, additive, near-white to yellow-orange.

**Why.** Sparks are the secondary detail that sells force. If they are thinner and shorter than a few pixels, they
vanish behind the fire.

**Example.** Sparks spreading to a p95 of 2.6 m: `startSize` [0.05, 0.085] with `lengthScale` 5 gives 0.25–0.43 m
(ratio 0.13). For wider spreads, raise `lengthScale` to 7–10 rather than the width.

**Exceptions.** For tiny mobile effects, keep the ratio, not the absolute width. Anime "needle" sparks can be thinner
if `lengthScale` is 8–12.

**Common failure.**
- Spark streaks of 0.1–0.25 m across a 5–6 m spread (ratio 0.04–0.07). The reviewer said the sparks were "hard to
  pick out".
- The opposite: fast sparks with weak drag travel so far that they separate from the blast. Most sparks should die
  within about 3 R; raise the drag (2–4) or lower the speed.

**Verify.** `ratios.py` prints "spark/p95" (aim for ≥ 0.12). Frames at 0.1–0.5 s should show distinct streaks
outside the fire.

**Evidence.**
- Dev runs where sparks were reported hard to see have spark/p95 0.04–0.07 (fire-001-r1, fire-008).
- fire-002 and fire-005 have 0.14–0.18; v4 has 0.13.
- Sparks pulling away from the blast: fire-002-r2 (`/emitters/2/drag`) and fire-004-r1 (`/emitters/3/speedMps`).

## fire.smoke-handoff · hypothesis

**Principle.**
- Smoke starts 0.08–0.25 s after the flash, at or inside the fire body.
- It peaks in opacity while the fire fades, then outlives the fire by 0.5–1.5 s.
- 8–15 puffs, larger than the fire puffs: diameter 1–1.5 × the puff size, growing to 1.5–2.5×.

**Why.** The fire should not simply switch off: smoke takes over the same space, so the eye follows one continuous
event.

**Example.** v4 smoke: `startSec` 0.12, `lifetimeSec` [0.8, 1.2], `startSize` [0.7, 1.15], `sizeCurve` 0.5 → 1.4,
`opacityCurve` peak 0.65 at 18 % of life.

**Exceptions.** Short hits drop the handoff. Smoky requests put smoke over the fire (`sortOrder` higher) by 0.2–0.4 s.

**Common failure.** The smoke is far smaller or fainter than the fire, so the effect ends when the fire dies and the
tail is empty.

**Verify.** The timeline shows smoke first births 0.08–0.25 s in. Frames at 0.5–0.8 s should show a smoke mass where
the fire was.

**Evidence.** Dev review of fire-001-r1 (smoke lost early) and fire-004 (handoff at 0.8 s scored better in r2);
references R1, R3 and R4 (smoke 0.5–2 s, tinted from fire colour to grey).

## fire.scale-to-request · style

**Principle.** Read the request's scale and use case first, then scale R, the counts and the duration together:

| Scale | R | Particles | Length |
|---|---|---|---|
| Phone-sized prop pop | 0.3–0.5 m | 20–40 | ≤ 0.6 s |
| Standard | 0.8–1.2 m | 50–100 | 1.2–2 s |
| Large | 1.5–3 m | 100–250 | 2–3 s |

Hard limits in the request (maximum alive, maximum duration) override this table.

**Why.** Every size ratio above holds at any scale. The request decides the absolute numbers.

**Example.** For "no more than 40 alive": flash 1–2, fire 12–16, sparks 12–16, no smoke or 2–3 wisps. Check the sum
with lifecycle.peak-alive.

**Exceptions.** None. Follow the request.

**Common failure.** A small mobile pop with the particle count of a large explosion, or a large explosion with
puff sizes from a small one.

**Verify.** "peak alive" and "last death by" against the request, plus the ratios from `ratios.py`.

**Evidence.** Case limits in `evals/cases/index.json`; all were met in baseline a-20261208.
