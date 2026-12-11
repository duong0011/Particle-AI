---
id: common.mistakes
version: 0.2.0
status: draft
tags: [mistakes, checklist, validation, overdraw, uniform-motion]
---

# Common mistakes: checklist before answering

Each line is a check, the fix and where it is explained. Seen in baseline a-20261208 (dev runs) unless marked
otherwise.

| # | Mistake | Check | Fix | See |
|---|---|---|---|---|
| 1 | Fire made of many small round puffs ("beads") | puff diameter at peak / fire spread R | Fewer (10–20), larger (≥ 0.7 R) puffs; additive body | fire.puff-overlap, color.fire-body-blend |
| 2 | Sparks too thin or short to see | streak length / spark spread | Length ≥ 0.12 × spread; width ≥ 0.05 m; raise `lengthScale` | fire.spark-visibility |
| 3 | Flash small on its first frames, or peaking with the fire | flash diameter at t=0 vs 2R; fire `startSec` | Flash ≈ 2R from frame 1 (`sizeCurve` starts ≥ 0.6); fire starts 0.04–0.06 s later | fire.flash-size, timing.flash-first |
| 4 | Smoke too faint, or black on a dark scene | smoke peak opacity, colour vs background | Peak opacity 0.5–0.8; grey-brown, lighter rim early | color.smoke-visibility |
| 5 | Too many look-alike layers | can each layer's role be named? | 4–6 layers, one job each | fire.layer-stack, quality.one-dominant-layer |
| 6 | Uniform motion: rings and shells | speed max/min | ≥ 1.6; size and lifetime ≥ 1.4 | motion.variation |
| 7 | Everything dies on the same frame | lifetime ranges, layer end order | Ranges ±25–40 %; end order flash → fire → sparks → smoke | timing.overlapping-ends |
| 8 | Fire flies away instead of forming a ball | speed, drag (stop distance v²/2d) | Higher drag (3–8) or lower speed | lifecycle.drag-stop |
| 9 | Over-bright additive stack (white disc) | many additive particles at opacity 1 | Opacity 0.5–0.75; only the flash near 1 | color.additive-budget |
| 10 | Rate layer runs to the end of the recipe | rate layers without their own `durationSec` | Set the layer's `durationSec` | lifecycle.end-time |
| 11 | Particle budget broken | sum of overlapping bursts + rate × lifetime, and `maxParticles` caps | Plan the total first | lifecycle.peak-alive |
| 12 | `lengthScale` read as metres | `lengthScale` < 1 on a streak | It is a multiple of width: 3–10 | lifecycle.stretched-length |
| 13 | Request words ignored (palette, "no white", "almost no smoke", style) | re-read the request | Apply the words to every layer | quality.style-consistency |
| 14 | Fields the format does not have (rings, decals, flipbooks, heat haze, velocity stretch) | anything not in recipe 0.2.0 | Approximate, or leave out | lifecycle.format-limits |
| 15 | A fire that should keep burning built like an explosion | one-shot layers, tiny fast flames | `loop` + `prewarm`, few large slow flame quads | fire.sustained-vs-explosion |
| 16 | A coloured core (lime, cyan) that reads white | white share of the core at peak | Fewer overlaps, then opacity 0.5–0.75, then a more saturated tint | color.saturated-core |
| 17 | One frame's particle positions, or layer order, named as a fault | does the diff hold over several frames or seeds? | Judge shape, timing, value, hue, density; never reorder layers to move particles | compare.random-draws, compare.judge-distributions |

Status:
- Rows 10–12 and 14 are **engine** facts, and so is the randomness behind row 17.
- Rows 1–9, 13 and 16 are **hypotheses** drawn from baseline reviews and references, not yet tested by a controlled
  comparison, except row 3 (tested once on the hand-tuned recipe, v3 → v4).
