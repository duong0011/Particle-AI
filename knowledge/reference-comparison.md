---
id: compare.reference
version: 0.1.0
status: draft
tags: [compare, reference, review, randomness, seed, silhouette, distribution, recipe-0.2.0]
---

# Comparing an effect with a reference or a blueprint

Kinds:
- **engine**: how the renderer behaves.
- **tested**: shown by a controlled comparison.
- **hypothesis**: not yet tested.
- **style**: a taste choice.

These entries are for any step that looks at a result next to what it should be (a reference effect, a blueprint, an
earlier version) and names what is off.

## compare.random-draws · engine

**Principle.** Where one particle sits in one frame is chance, not a setting. Never name it as a fault, and never
give the order of the layers as the cause of a difference in where particles are.
- Every emitter draws from shared random streams, so adding, removing or reordering a layer, or changing one layer's
  rate, changes the draws of every other layer. Two runs of the **same** recipe also differ: the live preview is
  not seeded at all.
- Layer order in the list changes only draw order between layers (which one paints over which), never their shape,
  size, speed, lifetime or density.

**Why.** A comparison that reads one frame particle by particle ("a wisp on the upper right is missing", "the tip
leans left in the reference") reports noise and then "fixes" it by reordering layers, which changes nothing that
lasts. The next play shows a different frame again.

**Example.** Faults that are real: the flame is 30 % shorter on average; smoke starts at the flame's foot instead of
its tip; embers are twice as dense; the core reads white where the request asks for lime. Not faults: one cluster of
smoke sits right rather than left at 1.4 s; an ember is lower in this frame; the layers are listed in another order.

**Exceptions.** Draw order does matter between an **alpha** layer (smoke, dust) and an **additive** one (flame,
glow): alpha smoke drawn over the flame dims it, drawn under it leaves the flame bright. That is `sortOrder`, a
visual check, not a cause of particle placement. Additive layers look the same in any order.

**Common failure.** Diffs whose cause is "the order of the layers changes how they receive random values" and whose
fix is "put the layers back in the reference's order, keep every setting". Seen in a compare answer of 2026-12-10
(`.model-log/20261210-135742-362-lmum`): three of six diffs were frame noise of this kind.

**Verify.** The difference holds over several frames (e.g. 25 %, 50 % and 75 % of a cycle) or over
`inspect capture --seeds 1,2,3`; otherwise it is noise.

**Evidence.** `docs/particle-inspector-spec.md` (Randomness: module-wide `SeedRandom`/`StartRandom` shared by every
system, 13 calls to `Math.random()`); CLAUDE.md (random draws differ from the live preview); additive blending is
order-independent, alpha blending is not (https://developer.nvidia.com/content/transparency-or-translucency-rendering,
https://realtimevfx.com/t/opacity-problems-when-layering-fx/786).

## compare.judge-distributions · hypothesis

**Principle.** Judge what stays the same from frame to frame and from play to play, in this order:
1. **Silhouette and extent**: the overall shape, height and width of the lit area, where each layer starts and ends
   next to the main flame (glow at the foot, embers from the foot, smoke from the tip).
2. **Timing**: when the effect peaks, how long it holds, when it fades; for a loop, whether it ever empties or pulses.
3. **Value hierarchy**: which layer is brightest; whether the core clips to white; whether bodies stay mid-value.
4. **Hue and saturation**: the dominant hue and its share, against the request's colours.
5. **Density and size**: how many particles of each layer are alive, how big they are next to the flame (F).

A difference counts only when it is larger than the reference's own variation between frames or seeds. Name it as a
layer and a setting that can change it (size, speed, lifetime, rate, opacity, tint, offset, `sortOrder`).

**Why.** No VFX source defines when two random effects "match". Image research shows that metrics comparing aligned
pixels (SSIM) score misaligned, stochastic images badly, while statistics that ignore position (histograms, texture
statistics) describe them well. Riot's and Blizzard's guidance puts shape and value first, colour after: two effects
that differed only in colour were reworked to differ in shape.

**Example.** "Smoke peak opacity is 0.3 against the reference's 0.6, over every frame": a fault, fix the smoke's
opacity. "Smoke cluster on the right at 1.4 s": not a fault.

**Exceptions.** A one-shot effect has one timeline: compare the same moments of it (flash, peak, fade), still by
shape and value, not by single particles.

**Common failure.** Listing every visible difference of one frame as a diff, with a fix that leaves every number as
it was.

**Verify.** Every diff names a measurable property and a field that changes it; frames at two other times show the
same difference.

**Evidence.** `docs/reports/particle-vfx-standards-2026-12-11.md` (Fair comparison section and its sources:
https://en.wikipedia.org/wiki/Structural_similarity_index_measure, https://arxiv.org/pdf/2410.01411,
https://arxiv.org/pdf/1811.01980, https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/,
https://gamedeveloper.com/art/video-defining-and-evolving-the-art-direction-of-i-overwatch-i-). The ordering of the
five checks is this project's inference, not a published standard.
