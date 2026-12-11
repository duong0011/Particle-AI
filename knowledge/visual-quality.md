---
id: visual.quality
version: 0.2.0
status: draft
tags: [readability, silhouette, hierarchy, composition, style-consistency]
---

# Visual quality

Kinds:
- **engine**: how the renderer behaves.
- **tested**: shown by a controlled comparison.
- **hypothesis**: not yet tested.
- **style**: a taste choice.

The rubric judges intent, timing, motion, hierarchy, colour and polish from frames at 0.017–2.5 s.

## quality.one-dominant-layer · hypothesis

**Principle.** At every moment, one layer dominates the frame and the others support it:

| Time | Dominant layer |
|---|---|
| 0–0.1 s | flash |
| 0.1–0.4 s | fire body |
| 0.3–0.6 s | sparks at the edge |
| afterwards | smoke and embers |

Supporting layers are smaller, thinner or fainter than the dominant one. Bodies stay in mid values (never pure black
or pure white); only the dominant element, and only at its peak, reaches the highest value. One dominant hue; an
accent colour stays small and less saturated.

**Why.** Hierarchy was the weakest rubric dimension in baseline A (3.42 / 5). Layers that are equal in size,
brightness and timing compete.

**Example.** At 0.2 s, the fire body (additive, about 0.9 m puffs) fills the centre. The sparks are thin streaks
outside it, and the smoke has not reached full opacity.

**Exceptions.** For smoky requests, smoke dominates from about 0.3 s, by design.

**Common failure.** A hot core, a fire body and rising flames all of similar size and colour. The reviewer cannot
name the main shape.

**Verify.** In frames at 0.05, 0.2, 0.5 and 1.2 s, name the dominant layer. If it cannot be named, fix sizes or
opacity.

**Evidence.** Dev scores (`evals/baselines/a-20261208/scores.md`): hierarchy 2–3 where layers overlap in role
(fire-001-r1, fire-004, fire-012-r1). Riot: one primary element with high value, opacity and a sharp silhouette,
secondary elements lower in value and simpler (https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips,
https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/).

## quality.silhouette · hypothesis

**Principle.** At its peak (about 0.2–0.3 s), the fire body has one clear outer shape:
- rounded and lumpy for cartoon styles;
- spiky for graphic or anime styles.

Its centre of mass sits at or slightly above the origin, and the upper half reaches further than the lower half:
fire leans up.

In this engine the lean comes from gravity **bending the paths while the puffs still move** (the first 0.2–0.3 s),
not from a rise after they stop: with gravity ≤ drag a stopped puff holds (lifecycle.drag-stop). Gravity +1.5–2.5
with drag 4 gives only a slight lean, smaller than the random spread of a 16-puff burst. For a lean that reads, use
gravity about equal to the drag or a little above it, and keep the fire's lifetime short (≤ 0.6 s) so it does not
float away.

**Why.** A silhouette is what reads at a small size on a phone. Scattered dots or a hollow ring do not. An upward lean
is what tells hot gas from a round ball.

**Example.** A sphere shape with radius 0.2, puff/R ≥ 0.7 (fire.puff-overlap), a fire speed range max/min ≥ 1.6 (a
filled ball, not hollow), drag 4 and gravity +4 to +5, lifetime [0.4, 0.6].

Measured at 0.2–0.3 s for 16 puffs, speed [1.6, 3.2], drag 4 (seeds 1–3, same seed compared):

| gravity y | centroid lift vs gravity 0 | top (p95 height) beyond bottom (\|p5\|) |
|---:|---:|---:|
| 0 | 0 | 0.07–0.16 m |
| +1.5 | +0.04 m | 0.17–0.25 m |
| +2.5 | +0.07 m | 0.23–0.30 m |
| +5 | +0.15 m | 0.38–0.45 m |

Between seeds, the random draw alone moved the centroid by up to 0.15 m.

**Exceptions.** Ground blasts use a hemisphere: a flat bottom with a dome above.

**Common failure.** A narrow speed range on a sphere gives a ring. Small puffs give beads. Strong noise breaks the
outline. Expecting gravity +1–2 under drag 4–8 to make the fire rise: it leans only a little and then holds.

**Verify.** `inspect emitter --id <fire> --sections spatial --from 0.2 --to 0.3`:
- radial med well below p95 (filled);
- window centroid y > 0, and height p95 above |p5| by about 0.2 R or more (leans up).

Frames at 0.2–0.3 s.

**Evidence.** Dev review problems "broken ring of similarly soft discs" (fire-001-r2) and "soft circular lights"
(fire-004-r1). Lean: controlled captures on 2026-12-09 (one emitter, sphere r 0.2, 16 puffs, speed [1.6, 3.2], drag 4,
lifetime [0.4, 0.6], seeds 1–3, dt 1/60 s; only gravity changed), table above. That a lean reads better is still a
hypothesis.

## quality.style-consistency · style

**Principle.** Pick one style from the request and apply it to every layer:

| Style | Puffs | Colours | Sparks | Edges |
|---|---|---|---|---|
| Cartoon | few, large, round | saturated, warm | chunky | soft rims |
| Anime / graphic | sharp stretched petals | bold, high-contrast | needle (`lengthScale` 8–12) | crisp; layers end faster |
| Soft / casual | alpha, rounded | warm, low contrast | few or none | no white |
| Realistic-leaning (rare here) | more, smaller | — | — | grey smoke, longer tail |

**Why.** A soft puzzle glow mixed with needle sparks, or an anime flash with realistic smoke, reads as two effects.

**Example.** For "soft, friendly, no harsh flash": a warm glow at opacity 0.3–0.5, alpha puffs, 4–8 embers, no
stretched sparks.

**Exceptions.** Requests that mix on purpose ("cute but explosive") keep the shapes from one style and the timing from
the other.

**Common failure.** Ignoring a stated style word: white flash in a "no harsh flash" request, or grey realistic smoke in
a cartoon one.

**Verify.** Re-read the request's adjectives and check each layer against them before answering.

**Evidence.** Rubric intent dimension (25 %); dev cases fire-007 (anime) and fire-010 (soft) scored 3.75–4.3 when the
style was applied to every layer.

## quality.readable-at-small-size · hypothesis

**Principle.** For mobile or small-on-screen effects, use fewer, bigger and brighter shapes. A layer smaller than
about 2 % of the effect's width disappears.

**Why.** Phone screens shrink the effect to a few hundred pixels. Fine detail turns into noise.

**Example.** Crate pop (R ≈ 0.4 m): flash 0.6–0.9 m, 8–12 fire puffs of 0.3–0.45 m, 6–10 sparks of 0.03–0.04 m width
with `lengthScale` 4–6.

**Exceptions.** None for mobile requests.

**Common failure.** Scaling a large effect down by count only, so dozens of tiny particles stay at the original size
ratios.

**Verify.** `ratios.py` ratios as for full-size effects, plus "peak alive" within the budget.

**Evidence.** Dev case fire-008 (budget-limited): the reviewer marked sparks "hard to pick out" at spark/p95
0.05–0.07. Dev case fire-002 (small) kept 0.14–0.18, with no such remark.
