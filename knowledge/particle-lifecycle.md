---
id: particle.lifecycle
version: 0.1.2
status: draft
tags: [emission, lifetime, velocity, gravity, drag, rendering, loop, recipe-0.2.0]
---

# Particle lifecycle in recipe 0.2.0

How the recipe fields turn into what is on screen. Kinds:
- **engine**: how the renderer behaves, measured by the inspector.
- **tested**: a controlled comparison showed it.
- **hypothesis**: from references or review, not yet tested.
- **style**: a taste choice for this concept.

## lifecycle.end-time · engine

**Principle.** A layer's last particle dies at `startSec` + emission time + the largest `lifetimeSec`.
- Emission time is 0 for a burst only.
- With `ratePerSec`, emission time is the layer's own `durationSec`. When that is null, it is the recipe's
  `durationSec`.

Emission starts at `startSec`. The effect ends when its latest layer ends.

**Why.** Requests often give a total duration. Every layer has to fit inside it, including the slow smoke.

**Example.** Smoke with `startSec` 0.15, a rate of 15/s, its own `durationSec` 0.3 and `lifetimeSec` [0.9, 1.3]
ends by 0.15 + 0.3 + 1.3 = 1.75 s.
- With `durationSec` null in a 2.0 s recipe, the same layer ends by 3.45 s.

**Exceptions.** None. This is how the engine counts.

**Common failure.** A rate layer has no `durationSec` of its own, so it keeps emitting for the whole recipe. The
effect then ends a full lifetime after `durationSec`.

**Verify.** In `inspect capture`, read "last death by" in the `effect:` line.

**Evidence.** Rubric hard gate `endSec`; all 12 checks in baseline a-20261208 passed (`summary.md`).
- In run fire-001-r1, `trailing_embers` (start 0.15, own `durationSec` 0.31, life up to 0.94) ends inside the
  1.82 s effect.

## lifecycle.drag-stop · engine

**Principle.** `drag` removes a fixed amount of speed every second, regardless of the speed.
- A particle launched at speed v with drag d (ignoring gravity) stops after **v / d seconds**.
- It has then travelled **v² / (2d) metres**.

**Why.** This is how to plan a fire puff that pops out and then hangs.
- High `speedMps` with high `drag`: the puff covers its distance in the first frames, then holds.

**Example.** Speed [3, 5] with drag 6 stops in 0.5–0.83 s, after 0.75–2.1 m.
- If the lifetime ends before the stop time, the particle is still moving when it vanishes.

**Exceptions.** Gravity changes this. Each step the engine adds gravity to the velocity, then removes d × dt from
the speed and clamps it at 0:
- while the particle moves, gravity bends its path;
- once it has stopped, it **stays where it is when |gravity| ≤ d**. It keeps drifting only when gravity exceeds d,
  at about |gravity| − d;
- a particle moving along gravity's direction (smoke launched upwards with gravity up) slows at only d − gravity,
  so it can keep rising for a long time before it stops.

So a fire puff with drag 6 and gravity +1.8 pops out and holds; it does not drift up afterwards.

**Common failure.** Speed 8 with drag 1 travels 32 m before stopping. The fire flies off screen instead of forming
a ball.

**Verify.** In `inspect emitter --id <layer> --sections motion`, compare "at death" speed and the radial p95 with
the formula.

**Evidence.** Inspector per-step check of drag "applied as declared", for example E024 in the fire-001-r2 capture.

Gravity after the stop: controlled runs on 2026-12-09 (same seed and dt, only gravity changed; 20 particles, speed 3,
drag 4, lifetime 2 s): gravity +1.8 ended at 0 m/s with a median rise of 0.15 m; +4.1 kept rising (2.3 m), +6 more
(5.7 m). Code: `src/renderers/babylon-unity/engine/src/unity/unityParticleSimulation.ts`, limit velocity
(`speed − drag × dt`, clamped at 0). Same finding as layer-types/layer.common.drag-gravity (D14).

## lifecycle.peak-alive · engine

**Principle.** For a layer:
- Peak live particles ≈ burst count + `ratePerSec` × mean lifetime.
- When the shortest lifetime is longer than the time between two layers' starts, the peaks add up.

**Why.** Requests with a particle budget ("at most 40 alive") are hard limits.

**Example.** Burst 16 plus a 12-particle spark burst at 0.025 s, both living longer than 0.3 s, gives 28 alive at
once. A 2-particle flash on top gives 30.

**Exceptions.** Layers that die before the next layer starts do not add.

**Common failure.**
- Planning the budget per layer and not for the sum.
- Forgetting the `maxParticles` cap. It silently drops births, which shows as "at maxParticles" in the inspector.

**Verify.** Read "peak alive" in the `effect:` line, and "at maxParticles" per emitter.

**Evidence.** fire-008 (40 cap) runs a-20261208 peaked at 40 and passed.

## lifecycle.size-diameter · engine

**Principle.** `startSize` is a diameter in metres. `sizeCurve` multiplies it over the particle's life.
- On-screen size is diameter × curve value.
- The soft texture's visible core is smaller than the quad.

**Why.** Puffs, flashes and sparks are planned in metres against the effect's spread (see stylized-fire-explosion).

**Example.** `startSize` [0.6, 1.0] with `sizeCurve` peaking at 1.4 gives 0.84–1.4 m puffs at their largest.

**Exceptions.** For a stretched streak, the length comes from `lengthScale` (next entry).

**Common failure.** A flash whose `sizeCurve` starts at 0.45 is small on the first frames, which are exactly where it
should be strongest.

**Verify.** In `inspect emitter --sections lifecycle`, read "size/startSize by age".

**Evidence.** Review problem in fire-001-r2: "opening flash starts as a small soft point" (`/emitters/0/sizeCurve`).

## lifecycle.stretched-length · engine

**Principle.** With `render.mode` `stretched`, the streak is (startSize × sizeCurve) wide and **lengthScale times
that** long. Speed does not lengthen it.

**Why.** Sparks need a visible length. With a 0.04 m spark and `lengthScale` 5, the streak is only 0.2 m.

**Example.** For 0.4–0.6 m streaks, use a width of 0.06–0.08 m and `lengthScale` 7.

**Exceptions.** None in 0.1.0. There is no velocity-based stretch.

**Common failure.**
- Reading `lengthScale` as metres: 0.12 gives millimetre streaks.
- A `sizeCurve` that shrinks to 0.1 also shortens the streak to a tenth.

**Verify.** Streak length = mean startSize × lengthScale. Compare it with the spark layer's radial p95.

**Evidence.** D9 (`lengthScale` 0.12 made the sparks vanish in the first model run).

## lifecycle.blend · engine

**Principle.**
- `additive` adds light: overlapping particles get brighter and can reach white. Use it for anything that glows
  (flash, hot core, sparks, embers). For the fire body, see color-and-blending/fire-body-blend.
- `alpha` covers what is behind. Use it for smoke, soot and anything darker than its surroundings.
- `sortOrder` decides which layer draws on top.

**Why.** On screen, the brightness of an additive layer is colour × opacity. An alpha layer can darken what is behind
it; an additive layer cannot.

**Example.** For dark smoke over fire, use alpha smoke with a higher `sortOrder` than the fire.

**Exceptions.** None in the engine. Which blend suits a fire body is a design choice, not an engine fact.

**Common failure.**
- Additive smoke: it brightens the scene instead of darkening it.
- Many large additive particles stacked on one point: they burn out to flat white.

**Verify.** The inspector does not measure blending. Check frames.

**Evidence.** The inspector limits line "texture, blend mode, stretched length and draw order act after the
simulation".

## lifecycle.loop · engine

**Principle.** `loop: true` repeats an emitter's cycle (its `durationSec`, else the recipe's) until the effect is
stopped. Rate emission never pauses, and a burst fires again at the start of every cycle. `prewarm: true` (looping
only) runs the emitter for one longest lifetime before the first frame, so particles of every age are already alive.
`shape.offsetM` moves where the shape sits; it does not change the emission direction.

**Why.** A fire, torch, aura or smoke column keeps going. Without loop the effect empties after its last lifetime;
without prewarm the first second shows an empty or half-built fire.

**Example.** A glow that never fades out: `burst.count` [1, 1], `loop: true`, `durationSec` 1, `lifetimeSec` [1, 1].
A new glow is born in the step the old one dies.

**Exceptions.** Prewarm shifts a looping burst: its cycles then start one longest lifetime (modulo the cycle) earlier.
A looping recipe never ends, so `durationSec` of the recipe is only how long the review watches it, and the
inspector's capture window.

**Common failure.** A "burning" fire built from one-shot layers with `durationSec` 2–3 s: it burns once and dies.
Prewarm without loop: rejected by `checkRecipe` (G6).

**Verify.** `inspect capture`: the overview ends "Capture stopped at max-sec … looping emitters … never end";
conformance `burst.count` lists the births of every cycle.

**Evidence.** `src/tests/recipe-loop.test.ts` (births per cycle, prewarm ages, offset positions);
`public/recipes/references/real-fire.json` captured with no conformance mismatch.

## lifecycle.format-limits · engine

**Principle.** Recipe 0.2.0 cannot express:
- shockwave rings, decals or ground marks, mesh flashes;
- flipbook or flame textures, light rays, shader effects (scrolling noise, UV distortion, colour grading);
- screen distortion or heat haze;
- velocity-scaled streaks, size by speed, sub-emitters;
- a size that differs per axis, an emission-rate curve, premultiplied blending.

The only textures are `soft` (round blurred dot) and `default`.

**Why.** Shipped references use these elements. Approximate them with what exists; do not invent fields.

**Example.** For a ground shockwave, use a short, wide `hemisphere` burst of flat-moving additive particles (speed
6–10, drag 15), or leave it out.

**Exceptions.** None until the format changes. Leave out a layer whose only job is one of these (heat haze):
drawing it with soft dots adds a visible layer that was never meant to be seen.

**Common failure.** Expecting a single soft particle to read as a flame shape. Flames must be built from several
overlapping puffs.

**Verify.** `checkRecipe` rejects unknown fields.

**Evidence.** `references/fire-explosion/README.md` ("shapes this recipe format cannot express");
`references/real-fire/README.md` ("What recipe 0.2.0 can and cannot express").
