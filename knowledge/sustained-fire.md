---
id: fire.sustained
version: 0.1.0
status: draft
tags: [fire, flame, campfire, torch, burning, loop, prewarm, sparks, smoke, recipe-0.2.0]
---

# Sustained fire: a flame that keeps burning

Kinds:
- **engine**: how the renderer behaves.
- **tested**: shown by a controlled comparison.
- **hypothesis**: not yet tested.
- **style**: a taste choice.

Sizes below are relative to **F**: the flame core's `startSize`, about the height of the visible flame. A campfire
has F ≈ 1.2 m, a torch F ≈ 0.4–0.6 m, a candle F ≈ 0.1–0.15 m. The numbers come from one looping reference
(`references/real-fire/`, library id `e07dd69edaa0`) with F = 1.2.

## fire.sustained-vs-explosion · style

**Principle.** A request for fire that **burns** (campfire, torch, brazier, burning object, a flame that flickers,
"a flame that keeps burning") is a sustained effect, not an explosion:
- every layer has `loop: true`, and every layer whose particles live longer than one frame or two has
  `prewarm: true`, so the fire is already burning on the first frame;
- the recipe's `durationSec` (4–6 s) is only the review window; each layer's own `durationSec` is its cycle;
- nothing bursts outward. The explosion entries (fire.layer-stack, fire.flash-size, R-based sizes) do not apply.

**Why.** Built like an explosion, a burning fire becomes a short jet of small, fast streaks that empties after 2–3 s.

**Example.** See fire.sustained-stack and the layer entries below.

**Exceptions.** A fire that ignites on screen may start its layers at different `startSec` without prewarm, then loop.

**Common failure.** One-shot layers with `durationSec` 2.7 s; flame particles 0.2–0.4 m wide rising at 1 m/s;
stretched flame streaks.

**Verify.** `npm run refscore -- --ref references/real-fire/target.json <recipe>`: "every emitter loops".

**Evidence.** `docs/reports/real-fire-gap-2026-12-09.html` (three generated recipes, none looping, 11–26 of 40 checks).

## fire.sustained-stack · style

**Principle.** Four layers, drawn back to front:

| Draw order | Layer | Job | Blend |
|---|---|---|---|
| 1 (`sortOrder` −1) | smoke | large, faint, rising fast from above the flame | alpha |
| 2 | glow | one quad at the base, flickering | additive |
| 3 | flame | a few large, nearly still quads that cross-fade | additive |
| 4 | sparks | small, rising, spinning, flickering | additive |

A heat-haze layer cannot be drawn (lifecycle.format-limits): leave it out.

**Why.** Each layer has one job, and the layers differ by size (smoke 2–3 F, glow 1.1 F, flame F, sparks 0.05 F)
and speed (flame still, sparks 1–2 m/s, smoke 2–3 m/s).

**Example.** `public/recipes/references/real-fire.json`.

**Exceptions.** A stylized or tiny fire (candle) may drop the smoke, or the sparks.

**Common failure.** Drawing heat haze as a visible brown or grey layer: dirt where nothing should be seen.

**Verify.** refscore: one emitter per role, "distortion: absent", "behindFire" passes for smoke.

**Evidence.** `references/real-fire/README.md` (layers and draw order).

## fire.flame-core · hypothesis

**Principle.** The flame is **a few large quads that hang and cross-fade**, not many small particles that fly.

| Field | Value |
|---|---|
| ratePerSec | 5–9; with lifetime 0.4–0.7 s that is 3–5 alive |
| speedMps | [0, 0.2 × F]: they hardly move; the fade in and out makes the flicker |
| startSize | F (e.g. [1.1, 1.3] for a campfire); `sizeCurve` slightly shrinking, 0.85 → 0.75 |
| startRotationDeg | [−10, 10] |
| opacityCurve | 0 → about 0.7 at mid-life → 0 |
| colour | warm yellow at the start to orange |
| shape | cone, `angleDeg` 0–5, radius ≈ 0, `offsetM` [0, 0.35 F, 0]: the quad's centre above the fuel |
| forces | gravity 0, no drag, no noise |
| render | billboard, additive (not stretched), `sortOrder` above the glow |

**Why.** With soft round textures a flame shape exists only where large quads overlap. Three to five quads at
different stages of their fade read as one body that flickers; small fast streaks read as a jet.

**Example.**
```json
{"id": "flame", "startSec": 0, "durationSec": 5, "loop": true, "prewarm": true, "ratePerSec": 7,
 "lifetimeSec": [0.4, 0.7], "speedMps": [0, 0.2],
 "shape": {"type": "cone", "radius": 0.001, "angleDeg": 0, "offsetM": [0, 0.4, 0]}, "gravityMps2": [0, 0, 0],
 "startSize": [1.1, 1.3], "sizeCurve": [[0, 0.83], [1, 0.76]], "startRotationDeg": [-10, 10],
 "colorGradient": [[0, "#FFC400"], [1, "#FF8B00"]], "opacityCurve": [[0, 0], [0.45, 0.71], [1, 0]],
 "render": {"mode": "billboard", "blend": "additive", "texture": "soft", "sortOrder": 1}, "maxParticles": 10}
```

**Exceptions.** A wind-blown flame may lean: a small sideways `gravityMps2` x. Keep it slow.

**Common failure.** startSize 0.2–0.4 with rate 16–27 and speed 0.5–1.1 (an explosion's fire tongues).

**Verify.** refscore flame checks; `inspect capture`: flame peak alive 3–6.

**Evidence.** `references/real-fire/README.md` (Fire layer). Not yet compared in a controlled run.

## fire.base-glow · hypothesis

**Principle.** One quad, always there, flickering: `burst.count` [1, 1], `loop: true`, `durationSec` 1 and
`lifetimeSec` [1, 1], so a new glow is born in the step the old one dies. `startSize` ≈ 1.1 F, speed 0,
`offsetM` y ≈ 0, `sizeCurve` breathing (1 → 0.89 → 0.96 → 1), `opacityCurve` 4–6 keys between about 0.65 and 0.8 that
start and end on the same value, deep red-orange, additive billboard. No prewarm is needed.

**Why.** It lights the base and hides where the flame quads begin.

**Example.** The `glow` emitter of `public/recipes/references/real-fire.json`.

**Exceptions.** None.

**Common failure.** A glow made of many small fading particles (4.5/s, 0.4–0.55 m): it pulses instead of breathing.

**Verify.** It ends at full opacity: W1 and inspector R2 skip it only when `lifetimeSec` min ≥ the cycle
(`loopHandoff`); a warning means a gap between two glows.

**Evidence.** `references/real-fire/README.md` (Glow layer); `src/tests/recipe-loop.test.ts` (hand-off).

## fire.sustained-sparks · hypothesis

**Principle.** `ratePerSec` 10–20 plus `burst.count` about [5, 5] per cycle (`durationSec` 2), `loop` and `prewarm`;
`lifetimeSec` [1, 1.6]; `speedMps` [1, 2]; cone `angleDeg` about 20, radius ≈ 0.3 F, `offsetM` y ≈ 0.4 F;
`startSize` 0.05–0.09 with `sizeCurve` shrinking to ≈ 0.25; `startRotationDeg` [0, 360] and `angularVelocityDeg`
[−1500, 1500]; weak noise (strength 0.1, frequency 1); colour orange to yellow, dark violet late; opacity that drops
out and comes back once (a flicker); additive billboard, `default` texture.

**Why.** Sparks give scale and life to a still flame; spin and the opacity drop-out make them twinkle.

**Example.** The `fire-sparks` emitter of `public/recipes/references/real-fire.json`.

**Exceptions.** A calm fire may halve the rate.

**Common failure.** 6–7 sparks per second, 0.02–0.04 m wide, no spin: invisible at playable size.

**Verify.** refscore sparks checks.

**Evidence.** `references/real-fire/README.md` (FireSparks layer).

## fire.sustained-smoke · hypothesis

**Principle.** Smoke starts **above** the flame and is **large and faint**: `offsetM` y ≈ 0.75 F; `startSize` 2–3.5 F
(e.g. [2, 4] at F = 1.2) growing from 0.37 to 1; `ratePerSec` about 6; `lifetimeSec` [1, 1.5]; `speedMps` [2, 3];
cone `angleDeg` about 24, radius 0.2; `startRotationDeg` [0, 360]; dark grey; alpha blend; `sortOrder` below the
flame. Keep each quad's peak opacity low (about 0.06–0.2): 6–9 of them overlap.

**Why.** Large rotated quads hide the round texture and read as a column; low opacity keeps the stack from turning
into a grey wall over the flame.

**Example.** The `smoke` emitter of `public/recipes/references/real-fire.json`.

**Exceptions.** color.smoke-visibility (peak 0.5–0.8) is for explosion smoke of 0.7–1.2 m puffs; it does not apply
to these 2–4 m quads. The opacity range here still needs a visual check: the reference multiplies it in its shader
(material alpha 0.075), so the number cannot be read directly.

**Common failure.** Smoke 0.2–0.4 m wide, rising at 0.5–1 m/s from the origin, through the flame.

**Verify.** refscore smoke checks; frames at 2 s and 4 s (Codex) once a smoke texture exists.

**Evidence.** `references/real-fire/README.md` (Smoke layer).
