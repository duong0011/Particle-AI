---
id: layer.types
version: 0.1.2
status: draft
tags: [layers, layer-types, per-layer, constraints, recipe-0.2.0, playground]
---

# Layer types: how to build each kind of emitter

One entry per kind of layer. The prompt playground puts **only the entries a step needs** into the model's context:
the `layer.common` entries always, plus the entry of each layer type in the plan (build) or of the one layer being changed (layer
edit). So every entry stands on its own. Kinds:
- **engine**: how the renderer behaves, measured by the inspector.
- **tested**: a controlled comparison showed it.
- **hypothesis**: from references, reviews or general practice, not yet tested here.
- **style**: a taste choice.

Each type entry has: **Use for** (what the layer is), **Principle** (the field recipe), **Hard limits** (the format or
the engine forbids it, or a request rule), then why, example, exceptions, common failure, verify and evidence.

**R** is how far the main mass of the effect reaches: the radial p95 of the primary layer, shown as "radial … p95" by
`inspect emitter --sections spatial`. A standard effect has R ≈ 0.8–1.2 m; scale every size by R.

## layer.common · hypothesis

**Use for.** Every layer, whatever its type.

**Principle.**
- **One job per layer.** Its id names the job (`flash`, `sparks`, `smoke`). Never make one emitter both bright fire
  and dark smoke.
- **Random ranges.** speed max/min ≥ 1.6, lifetime max/min ≥ 1.4, startSize max/min ≥ 1.4. Only a 1–2 particle flash
  or glow may be constant.
- **Clean end.** The last `opacityCurve` key is `[1, 0]`, or the `sizeCurve` ends at ≤ 0.1. The fade takes the last
  25–40 % of life.
- **Staggered timing.** Layers do not all start, peak and end on the same frame: offset `startSec` by 0.02–0.1 s and
  let lifetimes differ.
- **Contrast between layers.** Layers differ clearly in size (large – medium – small), speed and blend; two layers
  with the same size and speed read as one muddy layer.
- **Budget.** Peak alive of the whole effect ≈ Σ (burst count + `ratePerSec` × mean lifetime) over layers alive at
  the same time. Set each layer's `maxParticles` at or above its own peak.

**Hard limits.**
- Only these fields exist: `id`, `startSec`, `durationSec`, `loop`, `prewarm`, `burst.count`, `ratePerSec`,
  `lifetimeSec`, `speedMps`, `shape` {type point | sphere | hemisphere | cone, radius, angleDeg, offsetM},
  `gravityMps2`, `drag`, `noise` {strength,
  frequency}, `startSize`, `sizeCurve`, `startRotationDeg`, `angularVelocityDeg`, `colorGradient`, `opacityCurve`,
  `render` {mode billboard | stretched, lengthScale, blend additive | alpha, texture soft | default, sortOrder},
  `maxParticles`. No rings, meshes, flipbooks, trails, sub-emitters, velocity-scaled streaks or local/world space.
- At least one of `burst` and `ratePerSec`. Curve and gradient keys: time 0–1, strictly increasing, at most 8 keys.
- `drag` removes a fixed speed per second: a particle at speed v stops after v / drag s, having travelled
  v² / (2 drag) m (lifecycle.drag-stop).
- A layer ends at `startSec` + emission time + max lifetime; with `ratePerSec`, emission time is the layer's own
  `durationSec`, or the recipe's when null (lifecycle.end-time). A `loop: true` layer never ends: it repeats that
  cycle, bursts included (lifecycle.loop).
- Hard limits in the request (maximum alive, maximum duration, no flash…) override every number in these entries.

**Why.** These rules hold for any effect; the type entries below only add what is particular to each kind of layer.

**Example.** A three-layer hit: `flash` (startSec 0), `burst-core` (0.03), `sparks` (0.02). Lifetimes [0.1, 0.14],
[0.3, 0.5], [0.25, 0.5]: no two layers die on the same frame.

**Exceptions.** Graphic or anime styles may use narrower ranges and sharper ends on purpose, but still not every
layer on one frame.

**Common failure.** A rate layer without its own `durationSec` emits for the whole effect and ends a full lifetime
after it. Narrow ranges such as speed [5, 5.5] make hollow rings that all vanish at once.

**Verify.** `inspect capture`: timeline order, "peak alive", "last death by", findings R1–R7. Per emitter
`--sections lifecycle` "end visible med" < 0.02 of peak.

**Evidence.** Engine formulas: lifecycle.drag-stop, lifecycle.end-time, lifecycle.peak-alive (measured). Variation,
fades and staggering: motion.variation, timing.fade-out, timing.overlapping-ends (dev reviews of baseline
a-20261208). Layer contrast and one job per layer: fire.layer-stack and the user-supplied fundamentals note
(2026-12-09).

## layer.common.drag-gravity · engine

**Use for.** Every layer that sets both `drag` and `gravityMps2`.

**Principle.** Each step the engine adds gravity to the velocity, then removes `drag` × dt from the **speed**,
clamped at 0. So:
- while a particle moves, gravity bends its path;
- once it has stopped, it **stays where it is** when |gravity| ≤ `drag`;
- it keeps drifting only when |gravity| > `drag`, with a net acceleration of about |gravity| − `drag`.

**Why.** "Pop out, hang, then rise" needs gravity above drag. With drag 4 and gravity +1.8, a fire puff stops and
holds; it never rises afterwards.

**Example.**
- Hold after the pop: speed [2, 4], drag 4, gravity [0, 1.8, 0].
- Pop, then drift up slowly: speed [1, 2.2], drag 1.5, gravity [0, 2, 0] (net +0.5 m/s² once stopped).
- Smoke that keeps billowing up: drag 0.8, gravity [0, 1.2, 0].

**Exceptions.** None: this is how the engine steps. Noise still moves a stopped particle.

**Common failure.** Expecting buoyancy from gravity +0.5–1 together with drag 1–6: the layer freezes in place once its
launch speed is gone, and the "rise" never happens.

**Verify.** `inspect emitter --sections motion`: "at death" speed 0 m/s and a small "highest point above spawn" mean
the layer froze.

**Evidence.** Controlled runs on 2026-12-09, 20 particles, speed 3, drag 4, lifetime 2 s, same seed and dt; only
gravity y changed:
- +1.8: at death 0 m/s, highest point med 0.15 m (frozen);
- +4.1: at death med 1.48 m/s, highest point med 2.34 m;
- +6: at death med 4.97 m/s, highest point med 5.65 m.

Code: `src/renderers/babylon-unity/engine/src/unity/unityParticleSimulation.ts` (limit velocity: `speed − drag × dt`,
clamped at 0).

## layer.flash · hypothesis

**Use for.** The instant of impact: one big burst of light on the first frames (explosion flash, hit flash, magic
pop). Usually tertiary in weight but first in time.

**Principle.**

| Field | Use |
|---|---|
| emission | `burst.count` [1, 1] or [1, 2] at `startSec` 0 |
| lifetimeSec | 0.08–0.18 (constant is fine) |
| speedMps / shape | [0, 0], `point` |
| startSize | ≈ 0.8–1.2 × 2R (as wide as the mass it announces) |
| sizeCurve | starts at ≥ 0.6, reaches 1 by 30 % of life, may end at 1–1.1 |
| opacityCurve | front-loaded: 0.9 at 0, about 0.35 by 35 %, 0 at 1 |
| colorGradient | off-white or pale tint of the effect's hue, not pure #FFFFFF for long |
| render | billboard, additive, soft |

**Hard limits.** Additive only (an alpha flash cannot brighten). The engine has no mesh flash or light: one soft quad
is the whole flash. No gravity, drag or noise (nothing moves).

**Why.** The flash must cover the area the effect is about to fill, on frame 1. A small flash that grows reads as a
spark, not a blast; a flash that peaks with the main mass merges into it.

**Example.**
```json
{"id": "flash", "startSec": 0, "burst": {"count": [1, 1]}, "lifetimeSec": [0.12, 0.12], "speedMps": [0, 0],
 "shape": {"type": "point", "radius": 0}, "gravityMps2": [0, 0, 0], "startSize": [2.2, 2.2],
 "sizeCurve": [[0, 0.65], [0.3, 1], [1, 1.05]], "colorGradient": [[0, "#FFF6D8"], [1, "#FFB347"]],
 "opacityCurve": [[0, 0.9], [0.15, 0.8], [0.35, 0.34], [0.55, 0.13], [0.75, 0.04], [1, 0]],
 "render": {"mode": "billboard", "blend": "additive", "texture": "soft"}, "maxParticles": 2}
```

**Exceptions.** "No harsh flash" or soft puzzle effects: a warm glow at opacity 0.25–0.5 of the same size. A tiny prop
pop may use 0.4–0.6 × 2R.

**Common failure.** `sizeCurve` starting at 0.3–0.45 so the flash is small exactly when it matters; flash lifetime
≥ 0.3 s so it lingers over the main mass.

**Verify.** `ratios.py` "flash/fire" ≥ 0.6; timeline shows the flash at 0 and the main mass 0.03–0.06 s later; at
0.05 s the flash's alpha is past its peak.

**Evidence.** fire.flash-size, timing.flash-first (v3 → v4, same seed, dt and camera).

## layer.energy-core · hypothesis

**Use for.** The primary glowing mass: fire body, plasma ball, magic burst, energy core. It carries most of the
visual weight (60–70 %).

**Principle.**

| Field | Use |
|---|---|
| emission | burst 10–20 (standard), optionally staged in 2–3 bursts 0.08–0.1 s apart, each smaller |
| startSec | 0.03–0.06 (just after the flash) |
| lifetimeSec | 0.35–0.7, max/min ≥ 1.4 |
| speedMps / drag | high speed + strong drag: [2, 5] with drag 3–8, so puffs stop near R |
| shape | sphere r 0.1–0.3 (hemisphere for ground blasts) |
| gravity | bends the burst upward while it moves: about equal to drag (e.g. drag 4, gravity +4) for a clear upward lean at the peak; well below drag (+1.5–2.5) leans only slightly (centroid +0.04–0.07 m) and then holds; above drag it also rises after stopping, so keep lifetime ≤ 0.6 s; 0 for pure energy |
| startSize | each puff's largest diameter ≥ 0.7 R (fewer, larger, overlapping puffs) |
| sizeCurve | peak at 20–35 % of life, then hold or shrink to 0.6 |
| opacityCurve | start 0.35–0.5, peak 0.6–0.75 at 25–45 % of life, 0 at 1 |
| colorGradient | hot to cool: pale core colour → saturated hue → darker hue |
| render | billboard, additive, soft |

**Hard limits.** Only soft round dots: a flame or energy shape exists only where puffs overlap. Stop distance is
v² / (2 drag); keep it near R. A stopped puff stays put unless gravity exceeds drag. Additive overlap adds up: opacity 1 on many overlapping puffs clips to flat white.

**Why.** High speed with high drag gives a punch then a hold. Large overlapping additive puffs merge into one glowing
silhouette; many small ones read as separate beads.

**Example.**
```json
{"id": "fire-core", "startSec": 0.04, "burst": {"count": [14, 18]}, "lifetimeSec": [0.38, 0.62],
 "speedMps": [1.6, 3.2], "shape": {"type": "sphere", "radius": 0.2}, "gravityMps2": [0, 1.8, 0], "drag": 4,
 "noise": {"strength": 0.3, "frequency": 1.2}, "startSize": [0.65, 1.05], "sizeCurve": [[0, 0.45], [0.25, 1], [0.6, 0.9], [1, 0.6]],
 "startRotationDeg": [0, 360], "colorGradient": [[0, "#FFF3B0"], [0.25, "#FFB13B"], [0.6, "#F06A1F"], [1, "#8C2A14"]],
 "opacityCurve": [[0, 0.45], [0.3, 0.72], [0.7, 0.4], [1, 0]],
 "render": {"mode": "billboard", "blend": "additive", "texture": "soft"}, "maxParticles": 24}
```

**Exceptions.** Cel or solid cartoon fire may be alpha, then with fewer, bigger puffs (see layer.gas-puffs). Slow
magic may grow linearly and use less drag.

**Common failure.** 25–40 small puffs spread to 2–3 m (puff/R ≈ 0.3): beads and a broken ring. Speed 8 with drag 1:
the mass flies 32 m and never forms. Peak opacity 1: white disc, no colour.

**Verify.** `ratios.py` "puff/p95" ≥ 0.7; `--sections motion` speed at death median < 1.5 m/s; frames at 0.2–0.3 s
show one continuous silhouette.

**Evidence.** fire.puff-overlap, color.fire-body-blend, color.additive-budget, motion.hang-then-rise,
timing.staged-bursts (dev reviews, v4, references R1–R4). Confounded by case scale: not yet a controlled test.

## layer.gas-puffs · hypothesis

**Use for.** A primary or secondary mass of light-blocking puffs: poison or toxic cloud, cartoon dust burst, cel-shaded
smoke puffs, steam bubbles. Opaque body that must read on bright backgrounds too.

**Principle.**

| Field | Use |
|---|---|
| emission | burst 8–16, fewer than an additive core (alpha rims stay visible) |
| lifetimeSec | 0.6–1.4, max/min ≥ 1.4 |
| speedMps / drag | [0.8, 2.5] with drag 1.5–3: swell out, then hang or bob |
| gravity | light gas bobs up only with gravity y > drag (e.g. drag 1.5, gravity +2); 0 for dust that hangs |
| startSize | largest diameter 0.8–1.2 R; puffs overlap |
| sizeCurve | grows: 0.5 → 1 by 30–40 %, ends 1.1–1.4 |
| opacityCurve | fade in: 0 → 0.6–0.85 by 15–25 %, hold, 0 at 1 |
| colorGradient | mid-value hue (not black, not white): lighter early, darker and greyer late |
| render | billboard, alpha, soft; `sortOrder` decides whether it covers the core |

**Hard limits.** Alpha cannot glow: a bright accent on top needs its own additive layer. Each alpha disc shows its
rim, so many small puffs read as beads. Black (#000000) or near-black on a dark scene is invisible; additive dark
colours add nothing and are invisible too.

**Why.** Alpha puffs give a solid, graphic body and keep contrast on bright maps; swelling and hanging reads as gas.

**Example.**
```json
{"id": "gas-puffs", "startSec": 0.03, "burst": {"count": [10, 13]}, "lifetimeSec": [0.8, 1.25],
 "speedMps": [0.9, 2.2], "shape": {"type": "sphere", "radius": 0.25}, "gravityMps2": [0, 2, 0], "drag": 1.5,
 "startSize": [0.6, 0.95], "sizeCurve": [[0, 0.5], [0.35, 1], [1, 1.3]], "startRotationDeg": [0, 360],
 "angularVelocityDeg": [-30, 30], "colorGradient": [[0, "#B8F25A"], [0.4, "#5FBF3A"], [1, "#3B5E34"]],
 "opacityCurve": [[0, 0], [0.2, 0.8], [0.7, 0.6], [1, 0]],
 "render": {"mode": "billboard", "blend": "alpha", "texture": "soft", "sortOrder": 1}, "maxParticles": 16}
```

**Exceptions.** Very soft mist may use 0.3–0.5 peak opacity on purpose; then it is a backing layer, not the primary.

**Common failure.** Starting at full opacity (pops in); 25+ tiny alpha puffs (beads); a near-black gradient on the
grey preview (reads as a hole, not gas).

**Verify.** `--sections lifecycle` "visible (alpha)" reaches ≥ 0.5; frames at 0.3–0.8 s show one cloud, not discs.
Blend and rims are not in telemetry: check frames.

**Evidence.** Transfers color.fire-body-blend (alpha beads) and color.smoke-visibility to non-fire gas; no
playground run measured yet.

## layer.smoke · hypothesis

**Use for.** The secondary, light-blocking tail that takes over after the main mass: smoke, soot, dust column.
Gives value contrast behind bright layers and a natural ending.

**Principle.**

| Field | Use |
|---|---|
| startSec | 0.08–0.25 s after the flash, at or inside the main mass |
| emission | burst 8–15, or a short rate with its own `durationSec` |
| lifetimeSec | outlives the main mass by 0.5–1.5 s (e.g. [0.9, 1.4]) |
| speedMps / drag | slow: [0.5, 2] with drag 0.3–1 |
| gravity | y above drag by 0.2–0.8 (e.g. drag 0.8, gravity +1.2), so it keeps billowing up |
| startSize | 1–1.5 × the main puffs, growing to 1.5–2.5 × |
| sizeCurve | keeps growing to the end (0.5 → 1.8) |
| opacityCurve | 0 at 0, peak 0.5–0.8 at 15–25 %, 0 at 1 |
| colorGradient | warm grey-brown near the fire → neutral dark grey; never pure black |
| render | billboard, alpha, soft; `sortOrder` above the fire only if it should swallow it |
| noise | late wisps may take 0.2–0.5 |

**Hard limits.** Smoke must be alpha (additive smoke brightens the scene). Gravity y must not be negative (smoke never
falls). With gravity below drag, upward smoke slows at drag − gravity and freezes once stopped; set gravity ≥ drag for
a column that keeps rising. Its end time counts in the effect's total length: rate smoke needs its own `durationSec`.

**Why.** The eye follows one continuous event: the main mass fades while smoke fills the same space.

**Example.**
```json
{"id": "smoke", "startSec": 0.12, "burst": {"count": [9, 12]}, "lifetimeSec": [0.8, 1.2],
 "speedMps": [0.6, 1.4], "shape": {"type": "hemisphere", "radius": 0.3}, "gravityMps2": [0, 1.2, 0], "drag": 0.8,
 "noise": {"strength": 0.3, "frequency": 0.8}, "startSize": [0.7, 1.15], "sizeCurve": [[0, 0.5], [0.4, 1.1], [1, 1.8]],
 "startRotationDeg": [0, 360], "angularVelocityDeg": [-20, 20],
 "colorGradient": [[0, "#6B4A3A"], [0.4, "#4A4040"], [1, "#2E2E30"]], "opacityCurve": [[0, 0], [0.2, 0.65], [0.6, 0.5], [1, 0]],
 "render": {"mode": "billboard", "blend": "alpha", "texture": "soft"}, "maxParticles": 14}
```

**Exceptions.** "Almost no smoke": 2–3 faint wisps at 0.15–0.25. Smoky requests: two smoke layers (rolling base and
rising column). Short hits (≤ 0.6 s) drop smoke.

**Common failure.** Peak opacity 0.33–0.38: lost behind bright fire. Smoke smaller than the fire: the tail is empty.
Smoke from frame 0 at full opacity: pops in over the flash.

**Verify.** Timeline: smoke first births 0.08–0.25 s; `--sections lifecycle` "visible (alpha)" ≥ 0.5; its last death
is the effect's last.

**Evidence.** fire.smoke-handoff, color.smoke-visibility, timing.fade-out (dev reviews of fire-001, fire-004, v4).

## layer.sparks · hypothesis

**Use for.** Tertiary, fast, thin streaks flying outward: sparks, shards of light, speed lines, impact needles. They
sell force and break the silhouette.

**Principle.**

| Field | Use |
|---|---|
| emission | burst 15–35 (standard), `startSec` 0.01–0.03 |
| lifetimeSec | 0.25–0.7 |
| speedMps / drag | [5, 14] with drag 1–4; most sparks die within about 3 R |
| shape | sphere or hemisphere r 0.05–0.2 |
| gravity | y −5 to −10 (arcs down); 0 for energy needles |
| startSize | width ≥ 0.05 m (standard); 0.03–0.04 for tiny effects |
| render | stretched, `lengthScale` 5–10, additive, `default` or soft |
| sizeCurve | hold, then shrink to 0.3–0.5 at the end (shrinking also shortens the streak) |
| opacityCurve | 1 for half the life, then fade: [[0,1],[0.5,1],[0.72,0.55],[0.9,0.15],[1,0]] |
| colorGradient | near-white → yellow → the effect's hue |
| noise | none |

**Hard limits.** Streak length = startSize × sizeCurve × `lengthScale`; speed does not lengthen it, and
`lengthScale` is a multiple, not metres. `lengthScale` only works with `stretched`. Alpha sparks are nearly
invisible over bright layers.

**Why.** A streak shorter than a few pixels vanishes behind the main mass; streak length should be ≥ 0.12 × the
spark spread (radial p95).

**Example.**
```json
{"id": "sparks", "startSec": 0.02, "burst": {"count": [18, 24]}, "lifetimeSec": [0.3, 0.6],
 "speedMps": [5, 11], "shape": {"type": "sphere", "radius": 0.1}, "gravityMps2": [0, -7, 0], "drag": 2.5,
 "startSize": [0.05, 0.085], "sizeCurve": [[0, 1], [0.6, 0.9], [1, 0.4]],
 "colorGradient": [[0, "#FFFBE6"], [0.3, "#FFD36B"], [1, "#FF7A2E"]],
 "opacityCurve": [[0, 1], [0.5, 1], [0.72, 0.55], [0.9, 0.15], [1, 0]],
 "render": {"mode": "stretched", "lengthScale": 7, "blend": "additive", "texture": "default", "sortOrder": 2},
 "maxParticles": 28}
```

**Exceptions.** Anime needles: thinner with `lengthScale` 8–12. Tiny mobile effects keep the ratio, not the absolute
width.

**Common failure.** `lengthScale` 0.12 (read as metres): sparks vanish. 0.1–0.25 m streaks across a 5 m spread: hard
to see. Speed 14 with drag 0.5: sparks leave the effect.

**Verify.** `ratios.py` "spark/p95" ≥ 0.12; `--sections motion` radial p95 well above the main mass's; frames at
0.1–0.5 s show distinct streaks outside the mass.

**Evidence.** fire.spark-visibility, lifecycle.stretched-length (D9), dev runs fire-001-r1, fire-002-r2, fire-004-r1.

## layer.embers · hypothesis

**Use for.** Tertiary, slow, small glowing motes that linger: embers, cinders, magic dust, fireflies. They carry the
late part of the effect.

**Principle.**

| Field | Use |
|---|---|
| startSec | after the main mass peaks (0.1–0.3 s) |
| emission | burst 6–20, or a low rate with its own `durationSec` |
| lifetimeSec | 0.6–1.5, wide range |
| speedMps / drag | [1, 4] with drag 0.3–1 |
| gravity | rising embers: y above drag (e.g. drag 0.5, +0.9); falling cinders: −0.5 to −1.5 |
| noise | strength 0.3–0.8, frequency 0.5–1.5 (flutter) |
| startSize | 0.03–0.08 m |
| opacityCurve | quick fade in, long hold, fade out; may flicker with 2–3 dips (≤ 8 keys) |
| colorGradient | bright hue → darker hue (cooling) |
| render | billboard, additive, soft |

**Hard limits.** Additive: dark ember colours become invisible. Noise is the only flutter; there is no turbulence
field or per-particle wind.

**Why.** Slow, light particles with noise read as being carried by the air; they give the ending a texture after
the bright beats are gone.

**Example.**
```json
{"id": "embers", "startSec": 0.15, "burst": {"count": [8, 12]}, "lifetimeSec": [0.7, 1.3],
 "speedMps": [1, 3], "shape": {"type": "sphere", "radius": 0.3}, "gravityMps2": [0, 0.9, 0], "drag": 0.5,
 "noise": {"strength": 0.5, "frequency": 1}, "startSize": [0.035, 0.07], "sizeCurve": [[0, 1], [1, 0.5]],
 "colorGradient": [[0, "#FFE08A"], [0.5, "#FF8A2B"], [1, "#B8321A"]],
 "opacityCurve": [[0, 0], [0.1, 1], [0.45, 0.7], [0.6, 0.95], [0.85, 0.4], [1, 0]],
 "render": {"mode": "billboard", "blend": "additive", "texture": "soft", "sortOrder": 2}, "maxParticles": 14}
```

**Exceptions.** Magical dust may use stronger noise on purpose. Embers can be dropped in short hits.

**Common failure.** Embers as fast as sparks (they become sparks); too many embers (a second fire); ember colours so
dark they vanish.

**Verify.** `--sections motion` speed at death low; frames at 0.5–1.2 s show flutter; "last death" after the main
mass.

**Evidence.** motion.noise-for-embers, motion.per-layer-profile (references R1–R4); not yet a controlled test.

## layer.debris · hypothesis

**Use for.** Heavy matter thrown out and falling: rock or wood chips, droplets, goo, dark beads, coins. Ballistic
arcs that ground the effect physically.

**Principle.**

| Field | Use |
|---|---|
| startSec | 0.02–0.06 |
| emission | burst 6–20 |
| lifetimeSec | 0.4–1.0 (long enough to see the arc) |
| shape / speed | hemisphere or cone (angle 30–60) so most go up first; speed [2, 6] |
| gravity | y −6 to −10 (strong; heavy things fall) |
| drag | 0–1 (heavy things keep their speed) |
| startSize | 0.04–0.15 m, wide range |
| rotation | `startRotationDeg` [0, 360], `angularVelocityDeg` [−360, 360] for chips |
| render | chips: billboard alpha `default`; droplets: stretched `lengthScale` 1.5–2.5 (teardrop along the motion) |
| opacityCurve | full until 70–80 % of life, then fade; `sizeCurve` may shrink at the end |
| colorGradient | the material's colour, mid to dark value; molten debris may be additive |

**Hard limits.** No collision or ground plane: debris passes through the floor, so the lifetime must end it before
it falls far below the origin (about v²/(2g) up, then down). No meshes: chips are flat quads; rotation hides it.

**Why.** Gravity-driven arcs read as weight and give contrast to the gas layers that rise.

**Example.**
```json
{"id": "droplets", "startSec": 0.05, "burst": {"count": [10, 14]}, "lifetimeSec": [0.42, 0.62],
 "speedMps": [1.6, 3.2], "shape": {"type": "cone", "radius": 0.15, "angleDeg": 45}, "gravityMps2": [0, -8, 0], "drag": 0.2,
 "startSize": [0.035, 0.055], "sizeCurve": [[0, 1], [0.8, 0.9], [1, 0.4]],
 "colorGradient": [[0, "#4E6B1E"], [1, "#1F2B12"]], "opacityCurve": [[0, 0.9], [0.65, 0.9], [1, 0]],
 "render": {"mode": "stretched", "lengthScale": 1.7, "blend": "alpha", "texture": "default", "sortOrder": 2},
 "maxParticles": 16}
```

**Exceptions.** Slow-motion or floaty styles may use weaker gravity on purpose; say so in the purpose.

**Common failure.** Gravity −1 (debris floats like smoke); high drag (it stops mid-air); 3 s lifetime (it falls
through the floor for seconds).

**Verify.** `--sections motion` "highest point above spawn" > 0 and "lowest" not far below the ground; deaths
before falling more than about R below the origin.

**Evidence.** Not yet measured or reviewed in a run. Physics from the engine's constant gravity and drag
(lifecycle.drag-stop).

## layer.shockwave · hypothesis

**Use for.** A fast flat expanding ring or wave at the base of an impact. **The format has no ring shape**: this
layer is an approximation, and often better left out.

**Principle.**

| Field | Use |
|---|---|
| emission | burst 16–30 at `startSec` 0–0.03 |
| shape | hemisphere r 0.05–0.2 (or sphere when airborne) |
| speedMps / drag | [6, 9] with drag 30–40: it reaches about R in 0.2 s and stops (v / drag s, v² / (2 drag) m) |
| gravity | 0 |
| lifetimeSec | 0.2–0.3, at least v / drag so it stops before it fades; narrow range is acceptable here |
| startSize | 0.2–0.4 R, `sizeCurve` growing 0.6 → 1.3 |
| opacityCurve | 0.7 at 0, 0 by 1, fast |
| render | billboard, additive, soft (or alpha dust for a ground puff ring) |

**Hard limits.** Hemisphere and sphere emit in all directions, not in a flat plane: the result is a quick dome or
shell, not a decal ring. No ground decals.

**Why.** A short, fast, high-drag shell marks the radius of the impact on the first frames.

**Example.**
```json
{"id": "shock", "startSec": 0.01, "burst": {"count": [20, 24]}, "lifetimeSec": [0.24, 0.3],
 "speedMps": [6, 9], "shape": {"type": "hemisphere", "radius": 0.1}, "gravityMps2": [0, 0, 0], "drag": 35,
 "startSize": [0.25, 0.35], "sizeCurve": [[0, 0.6], [1, 1.3]], "colorGradient": [[0, "#FFF1C9"], [1, "#FFB45C"]],
 "opacityCurve": [[0, 0.7], [0.4, 0.35], [1, 0]],
 "render": {"mode": "billboard", "blend": "additive", "texture": "soft"}, "maxParticles": 28}
```

**Exceptions.** Drop it for small or soft effects, or when the main mass already shows the radius.

**Common failure.** Drag too low for the lifetime (drag 15 at speed 8 needs 0.53 s to stop): the shell is still flying
outward when it fades and reads as another cloud layer.

**Verify.** `--sections motion` speed at death near 0 by 0.15 s; radial p95 about R. Check frames: a dome, not a
second fireball.

**Evidence.** lifecycle.format-limits (shockwave approximation). Guide example capture 2026-12-09: drag 16 with
speed 7–9.4 and 0.2 s life was still at 3.4–6.5 m/s at death, so the example now uses drag 35.

## layer.glints · hypothesis

**Use for.** Small, crisp twinkles that pop in and out: magic sparkles, stars, coin glints, healing motes. Tertiary
accent with a bright, short life.

**Principle.**

| Field | Use |
|---|---|
| emission | burst 5–15, or a low rate over the effect with its own `durationSec` |
| lifetimeSec | 0.2–0.5, wide range (twinkles must not sync) |
| speedMps / drag | slow: [0.2, 1.5] with drag 1–2 |
| shape | sphere r ≈ R (spread over the area, not from the centre) |
| startSize | 0.06–0.2 m |
| sizeCurve | pop: 0 → 1 by 20–30 %, back to 0 at 1 |
| opacityCurve | 1 while large; may end with [1, 0] for safety |
| rotation | `startRotationDeg` [0, 360]; `angularVelocityDeg` [−180, 180] |
| colorGradient | white core tint → the effect's hue |
| render | billboard, additive, `default` (crisper than soft) |

**Hard limits.** No star or cross texture: only `soft` and `default`. The twinkle comes from size and rotation, not
the texture.

**Why.** Size pops spread over time read as sparkle; stars all popping together read as a flash.

**Example.**
```json
{"id": "glints", "startSec": 0.05, "burst": {"count": [8, 12]}, "lifetimeSec": [0.2, 0.45],
 "speedMps": [0.2, 1], "shape": {"type": "sphere", "radius": 0.8}, "gravityMps2": [0, 0.3, 0], "drag": 1.5,
 "startSize": [0.08, 0.16], "sizeCurve": [[0, 0], [0.25, 1], [1, 0]], "startRotationDeg": [0, 360],
 "angularVelocityDeg": [-180, 180], "colorGradient": [[0, "#FFFFFF"], [1, "#9FD4FF"]],
 "opacityCurve": [[0, 1], [0.6, 1], [1, 0]],
 "render": {"mode": "billboard", "blend": "additive", "texture": "default", "sortOrder": 3}, "maxParticles": 14}
```

**Exceptions.** A healing or ambient aura uses a rate over the whole duration instead of one burst (see
layer.stream).

**Common failure.** Narrow lifetimes (all pop at once); glints as big as the main mass (they compete with it).

**Verify.** `--sections timing` deaths spread over ≥ 0.2 s; frames show separate twinkles.

**Evidence.** General practice and the user-supplied fundamentals note (2026-12-09); no run measured yet.

## layer.stream · hypothesis

**Use for.** A continuous emitter rather than a burst: aura, fountain, rising wisps, looping fire, trail of a
moving effect, steady drizzle. Any layer whose particles keep being born over time.

**Principle.**

| Field | Use |
|---|---|
| emission | `ratePerSec` with the layer's own `durationSec`; no burst, or a small opening burst |
| lifetimeSec | sets the density: alive ≈ rate × mean lifetime |
| shape | cone (angle 10–40) for a fountain or plume; sphere for an aura; point for a jet |
| speed / gravity | fountain: speed [3, 6], gravity y −8, little drag; plume: speed [0.5, 1.5], gravity y above drag |
| sizeCurve / opacity | fade in over the first 10–20 % and out over the last 30 %: the stream must not pop |
| render | additive for light, alpha for matter |

**Hard limits.** End time = `startSec` + own `durationSec` + max lifetime; a null `durationSec` means the recipe's
whole duration. Peak alive = rate × mean lifetime (+ burst): set `maxParticles` above it or births are dropped
silently. Without `loop` the layer plays once; with `loop: true` it repeats its `durationSec` cycle until the
effect stops, and `prewarm: true` makes it start full (lifecycle.loop).

**Why.** A steady rate with overlapping lifetimes gives a continuous look; the end time must still fit the request.

**Example.**
```json
{"id": "plume", "startSec": 0.1, "durationSec": 0.6, "ratePerSec": 25, "lifetimeSec": [0.6, 1],
 "speedMps": [0.6, 1.4], "shape": {"type": "cone", "radius": 0.2, "angleDeg": 25}, "gravityMps2": [0, 1.2, 0], "drag": 0.8,
 "noise": {"strength": 0.3, "frequency": 1}, "startSize": [0.25, 0.4], "sizeCurve": [[0, 0.5], [1, 1.4]],
 "colorGradient": [[0, "#BFE8FF"], [1, "#6FA8D6"]], "opacityCurve": [[0, 0], [0.15, 0.6], [0.7, 0.4], [1, 0]],
 "render": {"mode": "billboard", "blend": "additive", "texture": "soft"}, "maxParticles": 24}
```

**Exceptions.** A layer meant to last the whole effect may leave `durationSec` null on purpose; then check the total
end time.

**Common failure.** Rate 200 with lifetime 1 s: 200 alive and a capped, choppy stream. Null `durationSec` in a 3 s
recipe: the stream runs 3 s plus a lifetime.

**Verify.** `inspect capture` "peak alive" and "at maxParticles" (should be 0); "last death by" within the request.

**Evidence.** lifecycle.end-time, lifecycle.peak-alive (engine, measured).
