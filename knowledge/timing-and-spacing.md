---
id: timing.spacing
version: 0.2.0
status: draft
tags: [timing, impact, decay, layer-offsets, explosion]
---

# Timing and spacing

Kinds:
- **engine**: how the renderer behaves.
- **tested**: shown by a controlled comparison.
- **hypothesis**: not yet tested.
- **style**: a taste choice.

Times below are for a standard stylized explosion of about 1.2–2 s. Scale them for other lengths; see
timing.duration-by-use.

## timing.flash-first · tested (one recipe)

**Principle.** The flash peaks on the first frames, then fades before the fire body reaches full brightness. The fire
body peaks 0.05–0.1 s later.

**Why.** If flash and fire peak together, they merge into one blob and the impact loses its separate beat.

**Example.**
- **Flash:** `startSec` 0, `lifetimeSec` 0.10–0.15, `opacityCurve` [[0,0.9],[0.15,0.8],[0.35,0.34],[0.55,0.13],
  [0.75,0.04],[1,0]].
- **Fire body:** `startSec` 0.04–0.06. Its opacity starts at 0.35–0.5 and reaches its peak at 25–45 % of its life.

**Exceptions.**
- A soft puzzle burst with "no harsh flash" uses a warm glow instead.
- A very short hit (≤ 0.6 s) can start fire and flash together, keeping the flash short (≤ 0.1 s).

**Common failure.** The flash's `sizeCurve` grows for its whole life while the fire starts at the same frame. The
impact is then seen only once the fire arrives.

**Verify.**
- In `inspect capture`, the timeline line should show flash at 0, then fire 0.03–0.06 s later.
- At 0.05 s, the flash's alpha should be past its peak.
- Frames at 0.017, 0.05 and 0.1 s should show a separate pop.

**Evidence.**
- Hand-tuned v3 → v4 (`examples/fire-explosion`): staggering fire-core to 0.06 s and front-loading the flash opacity
  raised Codex scores from 23 to 24/30. Same seed, dt and camera (Phase 0 review).
- Dev review: fire-001-r2 and fire-002-r2 (`/emitters/1/startSec`).
- Industry practice agrees: a flash of 1–3 frames, then the next layers 2–3 frames apart (0.03–0.05 s at 60 fps)
  (https://realtimevfx.com/t/stylized-frag-launcher-explosion-overwatch-inspiration-breakdown-posted/1894?page=2,
  https://simonschreibt.de/gat/battlefront-ii-layered-explosion/).

## timing.front-loaded-growth · hypothesis

**Principle.** A one-shot effect is fully active within the first quarter of its life; after that it only
dissipates (anticipation, then a peak in the first 25 %, then a non-linear fade). Explosive layers reach their
largest size early, then hold or shrink:
- fire body: `sizeCurve` peak at 20–35 % of life;
- smoke: keeps growing to the end.

**Why.** Fast growth then a hold reads as force. Linear growth reads as inflation.

**Example.**
- Fire `sizeCurve` [[0,0.4],[0.25,1],[0.6,0.9],[1,0.6]].
- Smoke `sizeCurve` [[0,0.5],[0.4,1.1],[1,1.8]].

**Exceptions.** Slow magic or soft puzzle bursts can grow linearly.

**Common failure.** A fire whose `sizeCurve` keeps growing to 1.4–2× at the end of its life is largest exactly when it
is faint, and swells into a haze.

**Verify.** In `inspect emitter --sections lifecycle`, "size/startSize by age" should peak early for fire.

**Evidence.** References R1–R4: fire puffs live 0.1–0.4 s and are fast (`references/fire-explosion/README.md`). The
hand-tuned v4 fire-core uses [0.4,1,0.9,0.6]. Riot's VFX style guide asks for the peak within the first quarter of
the lifespan (via https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips; the original guide,
https://nexus.leagueoflegends.com/en-us/2017/10/dev-leagues-vfx-style-guide/, now redirects).

## timing.staged-bursts · hypothesis

**Principle.** The fire body can come in 2–3 bursts about 0.1 s apart, each smaller than the last, instead of one
large burst.

**Why.** Successive puffs make the burst feel like it is still pushing outward, and they break up a single uniform
ring.

**Example.** Three fire layers: `startSec` 0, 0.08 and 0.16, with `burst.count` [8,8], [5,6] and [3,4]. Each later
layer is slightly slower and smaller.

**Exceptions.** Budget-limited effects (≤ 40 particles) may keep one burst.

**Common failure.** All fire particles leave in one burst at the same speed, which reads as an expanding ring of dots.

**Verify.** The timeline shows the staged first births. In frames at 0.1–0.3 s, the centre stays filled while the
edge expands.

**Evidence.** References R1 and R2 `inner_fire`: bursts at 0, 0.1 and 0.2 s with counts 8/6/5 and 4/3/2.

## timing.overlapping-ends · hypothesis

**Principle.** Layers end in order: flash first, then fire, sparks, embers and smoke. Within a layer, lifetimes vary
±25–40 %, so deaths spread over at least 0.2 s.

**Why.** If everything ends on one frame, the effect cuts off. A staggered tail reads as a natural disappearance.

**Example.** Fire `lifetimeSec` [0.35, 0.6]; sparks [0.35, 0.7]; smoke [0.9, 1.4] starting at 0.12 s.

**Exceptions.** Graphic or anime styles may end layers sharply on purpose, but not all on the same frame.

**Common failure.** Narrow lifetime ranges such as [0.5, 0.55] make the whole layer vanish at once.

**Verify.** Per emitter, the "80% of deaths" window should be ≥ 0.15 s for fire and ≥ 0.25 s for smoke. The layers'
"last death" times should be ordered.

**Evidence.** Inspector timelines of dev runs; the rubric's polish dimension ("fades, transitions").

## timing.fade-out · hypothesis

**Principle.**
- Opacity reaches 0 at the end of life (last key `[1, 0]`).
- The final 25–40 % of life carries the fade.
- An additive layer can also shrink at the end (`sizeCurve` ending at 0.1–0.3), so it fades in two ways.

**Why.** A fade only in the last 5 % pops. One spread over the whole life makes the layer faint while it should
read.

**Example.** Sparks `opacityCurve` [[0,1],[0.5,1],[0.72,0.55],[0.9,0.15],[1,0]].

**Exceptions.** Smoke fades in as well: opacity starts at 0 and peaks at 15–25 % of its life.

**Common failure.**
- Smoke that starts at full opacity pops in.
- Smoke whose peak opacity is under 0.3 is never seen.

**Verify.** In `inspect emitter --sections lifecycle`, "end visible med" should be under 0.02 of peak.

**Evidence.** Hand-tuned v4 curves. Dev review problems on fading layers (see `evals/baselines/a-20261208/scores.md`).

## timing.duration-by-use · style

**Principle.** The total length follows the use case:

| Use case | Total length |
|---|---|
| Hit or impact effect | 0.3–0.6 s |
| Small prop or crate | 0.4–0.8 s |
| Standard cartoon explosion | 1.2–2.2 s |
| Large or smoky explosion | 2.5–4 s |

The extra length is almost all smoke or embers at low opacity.

**Why.** Gameplay effects must not cover the next action. The core fire beat stays about 0.3–0.6 s in every case.

**Example.** For a smoky explosion of about 3.5 s, keep fire ≤ 0.7 s. Start smoke at 0.07–0.25 s with lifetime
1.8–3 s, so the last death lands near 3.5–4 s.

**Exceptions.** Follow an explicit duration in the request over this table.

**Common failure.** Stretching every layer to fill a long duration. The fire then lingers and loses its punch.

**Verify.** Compare "last death by" with the request. The fire layers' last deaths should be ≤ 0.8 s.

**Evidence.** References (fire 0.1–0.4 s life, smoke 0.5–2 s); baseline case limits (`evals/cases/index.json`).
