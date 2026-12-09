---
id: motion.forces
version: 0.1.1
status: draft
tags: [motion, speed, drag, gravity, noise, distribution, secondary-motion]
---

# Motion and forces

Kinds:
- **engine**: how the renderer behaves.
- **tested**: shown by a controlled comparison.
- **hypothesis**: not yet tested.
- **style**: a taste choice.

For the stop time and stop distance of a particle under `drag`, see particle-lifecycle/lifecycle.drag-stop.

## motion.per-layer-profile · hypothesis

**Principle.** Each layer has its own motion signature. Starting values for a standard explosion with a fire radius
of about 1 m:

| Layer | speedMps | drag | gravity y | Shape |
|---|---|---|---|---|
| Flash | 0 | none | 0 | point |
| Fire body | 2–5 | 3–8 | +1 to +2.5: bends the burst upwards, then holds (gravity ≤ drag) | sphere r 0.1–0.3 |
| Sparks | 5–14 | 1–3 | −5 to −10 (arcs down) | sphere or hemisphere |
| Embers | 1–4 | 0.3–1 | small − for falling cinders; for rising embers above drag (e.g. drag 0.5, +0.9); noise 0.3–0.8 | — |
| Smoke | 0.5–2 | 0.3–1 | at or above drag, +0.8 to +1.5 (billows up and keeps rising) | hemisphere or cone |

A stopped particle moves again only when gravity exceeds drag (lifecycle.drag-stop); a layer that should keep
rising needs gravity ≥ drag.

Every speed range has a max/min of at least 1.6.

**Why.** Separate speeds and forces separate the layers in motion as well as in colour. That is visual hierarchy.

**Example.** Sparks: speed [6, 12], drag 2, gravity [0, −8, 0]. They travel about 2–4 m in an arc before fading.

**Exceptions.** For ground blasts, use a `hemisphere` so nothing goes under the floor. For an upward plume, use a
`cone` (angle 25–40).

**Common failure.**
- Sparks and fire share one speed range, so they move as a single cloud.
- Smoke falls (gravity y < 0).
- Gravity below drag on a layer that should rise: it freezes in place once its launch speed is gone.

**Verify.** Run `inspect emitter --sections motion` for each layer:
- "% upward" should be about 100 for smoke and about 50 for sphere fire;
- the radial p95 of sparks should be well above that of fire.

**Evidence.** References R1–R4 (sparks 3–35, fire puffs 2–15 with short life, smoke 0–5); the hand-tuned v4.

## motion.variation · hypothesis

**Principle.** Use wide random ranges:
- speed max/min ≥ 1.6;
- lifetime max/min ≥ 1.4;
- startSize max/min ≥ 1.4.

**Why.** Equal values make rings, shells and dots that all die together, which reads as repetitive and digital.

**Example.** Fire speed [2.2, 4.5], lifetime [0.35, 0.6], size [0.6, 1.0].

**Exceptions.**
- A single-particle flash or glow can be constant.
- A graphic style may use narrower ranges for crisper shapes.

**Common failure.** Speed [5, 5.5] on a sphere turns the fire into a hollow ring at 0.2 s.

**Verify.** In `inspect emitter --sections motion`, "start" min to max. In `--sections spatial`, radial med vs p95:
a filled ball has a median well below its p95.

**Evidence.** Dev review problems about uniform rings and beads (fire-001, fire-004); rubric motion dimension.

## motion.hang-then-rise · hypothesis

**Principle.** Hot gas reads as an outward pop, a hold, then a rise. In this engine a stopped particle only moves
again when gravity exceeds drag (lifecycle.drag-stop), so choose one of two set-ups:
- **Pop and hold, smoke rises (default).** Fire with high speed, high drag and gravity below drag: it pops out and
  holds while it fades. The smoke layer carries the rise, with gravity at or above its drag.
- **Pop, then the fire itself rises.** Lower drag and gravity above it, with a lifetime long enough to see the rise
  (≥ 0.8 s). The fire travels further, so lower its speed if it spreads too wide.

**Why.** It is the classic cartoon read of hot gas: an outward burst, then it rises. With gravity below drag, the
fire never rises after its pop, however long it lives.

**Example.**
- Pop and hold: fire speed [2.5, 4.5], drag 6, gravity [0, 1.8, 0], lifetime [0.4, 0.6]. Puffs are still slowing
  when they die (median 0.63 m/s) and rise only 0.07 m (median).
- Fire that rises: speed [2.5, 4.5], drag 3, gravity [0, 4, 0], lifetime [0.8, 1.2]: median rise 1.3 m.
- Smoke: speed [0.6, 1.4], drag 0.8, gravity [0, 1.2, 0]: median rise 1.07 m and still rising at death (1.25 m/s).
  With drag 1 and gravity 0.8 it rises 0.67 m and is slowing down (0.57 m/s at death).

**Exceptions.** In zero-gravity or space settings, keep gravity 0. Short hits (≤ 0.6 s) need no rise at all.

**Common failure.**
- Low drag with high speed: the fire keeps flying outward and the explosion has no body.
- Gravity below drag with the rise expected from the fire (drag 6, gravity +1.8): it holds and never rises.

**Verify.** In `inspect emitter --sections motion`:
- fire: the speed "at death" is low (< 1.5 m/s median);
- the layer that should rise: "highest point above spawn" median ≥ 0.3 m, and gravity ≥ drag in its config.

**Evidence.** Controlled captures on 2026-12-09, one emitter of 30 particles, seed 3, dt 1/60 s, only speed, drag,
gravity and lifetime as listed in the example. Engine behaviour: lifecycle.drag-stop. Most dev runs used fire drag
3–10 with gravity +1 to +2.7 (mean motion score 3.8): they pop and hold; their rise came from the smoke layer. That
the read is good is still a hypothesis.

## motion.noise-for-embers · hypothesis

**Principle.** Use `noise` mainly on slow, light layers: embers, wisps and late smoke, at strength 0.2–0.8 and
frequency 0.5–1.5. A fire body takes only light noise (≤ 0.4). Keep it off sparks and flash.

**Why.** Noise adds flutter to slow particles. On fast ones it is invisible, or makes them jitter.

**Example.** Embers: noise { strength: 0.5, frequency: 1.0 }, gravity [0, 0.6, 0], lifetime [0.6, 1.2].

**Exceptions.** Magical or cursed fire may use strong noise on purpose.

**Common failure.** Strong noise (> 0.6) on the fire body breaks the ball's silhouette into scattered blobs.

**Verify.** Check the frames at 0.5–1.2 s for flutter. The inspector reports noise as declared, under conformance.

**Evidence.** Not yet in a controlled test. Most baseline runs used no noise. The hand-tuned v4 fire-core uses 0.4 /
1.5 and kept a solid silhouette.
