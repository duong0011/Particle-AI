---
id: color.blending
version: 0.2.0
status: draft
tags: [color, alpha, additive, contrast, fade, palette]
---

# Colour and blending

Kinds:
- **engine**: how the renderer behaves.
- **tested**: shown by a controlled comparison.
- **hypothesis**: not yet tested.
- **style**: a taste choice.

The preview background is mid grey (#474747). Fire must read brighter than it, and smoke darker or lighter than it.

## color.temperature-hierarchy · style

**Principle.** Value and saturation follow heat:

| Layer | Colour |
|---|---|
| Flash | near white (#FFF6D8–#FFFFFF) |
| Hot core | pale yellow (#FFE27A) |
| Fire body | yellow → orange (#FFB028 → #FF6A10) |
| Edges and ends | deep red (#D42A0A) |
| Smoke | warm dark (#5A3A30) → grey (#3A3A3A) |

Each `colorGradient` moves from hot to cool over the particle's life.

**Why.** The brightest thing on screen is the centre of the impact. Cooling over life tells time without extra
layers.

**Example.** Fire body `colorGradient` [[0,"#FFE27A"],[0.3,"#FFA024"],[0.7,"#FF5A12"],[1,"#B8240C"]].

**Exceptions.**
- Recoloured requests (toxic green, blue magic) keep the same order of value: pale lime → lime → olive.
- "No harsh white flash" requests start at warm yellow instead of white.

**Common failure.**
- Every layer gets the same mid orange, so there is no centre and no hierarchy.
- Smoke is tinted the same as the fire.

**Verify.** Frames at 0.05–0.2 s should have the brightest pixels at the centre. In `inspect emitter --sections
lifecycle`, the "visible (luma × alpha)" trend.

**Evidence.** References R1–R4 colour keys (white → yellow → orange → red; smoke to dark grey); the rubric colour
dimension.

## color.fire-body-blend · hypothesis

**Principle.**
- With the soft texture, an **additive** fire body of a few large, overlapping puffs merges into one glowing mass.
- An **alpha** fire body of many small puffs shows each disc's edge, so the fire reads as beads.

Prefer additive for the fire body, and keep the puffs large (see stylized-fire-explosion/fire.puff-overlap).

**Why.** Additive overlap only adds light, so the edges between puffs disappear. Alpha discs paint over each other,
and every rim stays visible.

**Example.** Fire body: `blend` additive, 12–20 puffs, `startSize` [0.6, 1.1], `opacityCurve` peak 0.6–0.75 (not 1,
to avoid burning out to white).

**Exceptions.**
- Cartoon styles with solid, opaque, cel-like fire may use alpha, but then need fewer, bigger puffs.
- Dark or smoky requests keep their smoke as alpha.

**Common failure.** 25–40 small alpha puffs: the reviewer reported the fire as "separate glowing beads" in most dev
runs.

**Verify.** The inspector cannot see blending. Check frames at 0.2–0.3 s for a continuous silhouette.

**Evidence.**
- Dev runs with alpha fire bodies and many small puffs (fire-001, fire-004) drew the "beads" problem.
- The hand-tuned v4 (additive, 15–19 puffs at 0.65–1.1 m) did not.
- Not yet a controlled test: the puff size changed at the same time.

## color.smoke-visibility · hypothesis

**Principle.** Smoke needs a peak opacity of 0.5–0.8 to read. Make it clearly darker than the background, and
lighten its rim with a warmer, lighter early colour while it is next to the fire.
- On very dark scenes, use grey-brown rather than black.
- Draw smoke above fire (`sortOrder` higher) only when it should swallow the fire.

**Why.** Smoke below about 0.35 opacity disappears behind bright fire and against the background. Black smoke on a
dark background is invisible.

**Example.** Smoke `colorGradient` [[0,"#6B4A3A"],[0.4,"#4A4040"],[1,"#2E2E30"]] with `opacityCurve`
[[0,0],[0.2,0.65],[0.6,0.5],[1,0]].

**Exceptions.**
- "Almost no smoke" requests keep a few faint wisps at 0.15–0.25, on purpose.
- Smoke of a coloured fire (green, blue, violet) is a dark, desaturated version of the fire's hue, still alpha:
  additive smoke can only brighten, so it never reads as smoke.

**Common failure.** Smoke with peak opacity 0.33–0.38 (fire-001 runs) reaches only 0.36 in the inspector's alpha
by age, and it sits behind bright additive fire. The reviewer said the smoke handoff was lost early.

**Verify.** In `inspect emitter --id smoke --sections lifecycle`, "visible (alpha)" should reach 0.5 or more at some
age. Frames at 0.5–1.2 s should show a readable shape.

**Evidence.** Dev reviews of fire-001 (smoke handoff weak) and fire-012 (black smoke on a black preview, before
D11). Smoke must be alpha-blended (or multiply) to read darker than what is behind it
(https://docs.unity3d.com/Manual/urp/particles-unlit-shader.html); the coloured-smoke rule is an inference
(`docs/reports/particle-vfx-standards-2026-12-11.md`).

## color.additive-budget · hypothesis

**Principle.** Additive layers stack. Where many bright particles overlap, keep each one's opacity at 0.5–0.75 and
let the overlap make the white. Only the flash goes to 0.9–1.

**Why.** Full-opacity additive puffs that overlap clip to flat white, and the colour hierarchy is lost.

**Example.** Fire body peak opacity 0.7, hot core 0.6–0.8, flash 0.9, sparks 1 (thin, so they rarely overlap).

**Exceptions.** Graphic or anime styles may want large saturated white areas for a short time.

**Common failure.** A fire body of 30+ additive particles at opacity 1 on a small area: a white disc with no orange.

**Verify.** Check frames at 0.05–0.2 s for clipped white areas larger than the flash.

**Evidence.** Hand-tuned v4 (fire-core opacity 0.38 → 0.7); the Phase 0 review of v1–v3, where white saturation in
the flash area dropped from 649 to 101 px.

## color.saturated-core · hypothesis

**Principle.** A coloured core (lime, cyan, violet) that should not read white needs fewer overlaps before it needs
another colour. In this order:
1. Fewer additive particles overlapping in the core: lower `ratePerSec` or `startSize` of the brightest layer, or
   drop a layer that doubles it.
2. Lower opacity of the additive layers that overlap there (0.5–0.75 each, see color.additive-budget).
3. A darker, more saturated tint: pull the weaker channels toward 0 and keep the dominant channel (lime
   `#8CFF1A` rather than `#C8FF96`). Never a 100 % saturated, full-value colour on every layer.
4. Only then move the body colour to an alpha layer under the glow.

Keep white, if the request allows any, to a small centre on the flash or the hottest quad.

**Why.** Additive blending adds each channel on its own and the display clips each channel at 1. The strongest
channel clips first while the weaker ones keep rising, so the colour drifts toward white: lime (0.5, 1.0, 0.2) added
three times is (1, 1, 0.6), a pale yellow. Lowering only brightness of one layer while ten still overlap keeps the
white. Fewer overlaps also cut overdraw, the main cost of particles.

**Example.** A green magic flame whose centre is white over a large area: rate of the flame body 9 → 6 and opacity
1 → 0.7 before any tint change; then tint toward [0.55, 1, 0.3] if the hue is still pale.

**Exceptions.** A request for a white-hot core, or white in its colours, wants the white (`wantsWhite` in
`src/layerlib/light.ts`).

**Common failure.** Fixing a blown-out lime core only with a paler tint, which moves it further toward white; or
with opacity on one layer while the overlap count stays the same.

**Verify.** The white-core share the assemble step measures (`src/layerlib/light.ts`); frames at the effect's peak
show the dominant hue across the core, not only at the rim.

**Evidence.** Channel clipping is arithmetic on the blend equation
(https://docs.unity.com/en-us/engine/current/manual/materials-and-shaders/built-in/shaders-in-universalrp/reference/blending-modes);
practitioner advice to avoid 100 % saturated colours and reduce overlap
(https://realtimevfx.com/t/opacity-problems-when-layering-fx/786); filmic tonemapping also rolls bright colours to
white (https://dev.epicgames.com/documentation/unreal-engine/color-grading-and-the-filmic-tonemapper-in-unreal-engine);
summary in `docs/reports/particle-vfx-standards-2026-12-11.md`. Not yet tested in a controlled run here.
