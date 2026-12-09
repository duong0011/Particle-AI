# Baseline A visual review · Batch b1

Each run was scored against its own request using rubric v1. Frame paths are relative to the run’s screenshot folder. Pixel coordinates refer to the original 800 × 600 frames, measured from the top left. Each recipe uses its own fitted camera. The crate scores assess readability in these previews. No phone or in-game crate context was captured. All six manifests record zero tool calls and the baseline ran without retries.

## fire-001-r1

Valid · peak 121 · last death 1.817 s · 62.8 s latency · 2,736 output tokens. Inspector R1 flags trailing ember emission at 10 observed births versus 11.16 expected.

**Weighted 3.50/5 · Unweighted 21/30**

| Dimension | Score | Frame and region |
|---|---:|---|
| Intent & style | 3 | t0.300.png, x208–602 y150–483. The outward burst and sparks are present, but the orange mass has already separated into small soft discs. |
| Timing & impact | 4 | t0.017.png and t0.100.png, x365–435 y297–355. A sharp white startup grows into a bright yellow burst with a clear early peak. |
| Motion & dynamics | 4 | t0.100.png to t0.300.png, x207–604 y146–486. The broad expansion and delayed upward accents give the burst direction and variation. |
| Visual hierarchy | 3 | t0.200.png, x259–528 y200–446. Small sparks leave the rim, but many overlap the similarly sized bright fire dots. |
| Color & composition | 4 | t0.100.png and t0.300.png, x240–558 y159–477. White-gold heat shifts to orange-red at the rim, with good contrast on black. |
| Polish | 3 | t0.500.png and t0.800.png, x284–504 y186–387. Warm particles fade continuously into smoke, though the smoke repeats the same circular profile. |

- The expanded fire reads as separate glowing beads, weakening the cartoon fire silhouette. `/emitters/1/render/texture` (hypothesis). t0.300.png, x208–602 y150–483. The soft billboard texture is the likely contributor. The inspector confirms the layer is alive through 0.717 s and does not measure silhouette.
- Secondary streaks are hard to pick out against the fire at peak expansion. `/emitters/4/startSize` (hypothesis). t0.200.png, x259–528 y200–446. The inspector confirms 31 sparks survive into this beat and does not measure effective streak width.

**Render.** The spark layer is visible at the rim. Sampled frames show no square edges or obvious blend faults.

## fire-001-r2

Valid · peak 84 · last death 1.767 s · 57.7 s latency · 2,357 output tokens. Inspector findings: none.

**Weighted 3.55/5 · Unweighted 22/30**

| Dimension | Score | Frame and region |
|---|---:|---|
| Intent & style | 3 | t0.300.png and t0.500.png, x235–575 y145–477. Fire, sparks and dissipation are visible. The large orange lobes read as isolated glow sprites. |
| Timing & impact | 3 | t0.017.png and t0.050.png, x387–449 y289–352. A small fuzzy opening gives way to a stronger center on the second frame. |
| Motion & dynamics | 4 | t0.100.png to t0.300.png, x235–583 y188–513. The fire expands radially and the thin sparks lead its edge, especially below and to the right. |
| Visual hierarchy | 4 | t0.200.png and t0.500.png, x195–620 y145–478. Thin outer streaks, orange lobes and compact inner embers have distinct scales and roles. |
| Color & composition | 4 | t0.500.png, x245–516 y173–467. Warm outer lobes frame a subdued grey center and keep the hot-to-cool transition legible. |
| Polish | 4 | t0.500.png, t0.800.png and t1.200.png, x330–497 y165–354. The fire resolves into softer smoke, which becomes faint without a visible hard cutoff. |

- The opening flash starts as a small soft point and gains punch only when the main burst joins it. `/emitters/0/sizeCurve` (frames+inspector). t0.017.png and t0.050.png, x387–449 y289–352. Only the flash is active in the first preview frame. The inspector records the flash starting at 0.867× its base size in its lifecycle sample and identifies the later fire births.
- The expanding lobes form a broken ring of similarly soft discs. `/emitters/1/render/texture` (hypothesis). t0.300.png and t0.500.png, x235–575 y145–477. The inspector confirms radial spread (2.77 m p95) and cannot establish the texture's contribution.

**Render.** Sparks and smoke are visible. Sampled frames show no square edges or obvious blend faults.

## fire-002-r1

Valid · 26/60 peak alive, passes · last death 0.500 s · 32.2 s latency · 1,204 output tokens. Inspector findings: none.

**Weighted 4.20/5 · Unweighted 25/30**

| Dimension | Score | Frame and region |
|---|---:|---|
| Intent & style | 4 | t0.050.png and t0.100.png, x285–470 y225–428. The crate-sized pop reads as a compact gold puff with a few sparks, though the flame shape is soft. |
| Timing & impact | 5 | t0.017.png, t0.050.png and t0.300.png, x298–439 y254–397. A bright flash immediately hands off to fire, then the center is mostly dark by 0.300 s. |
| Motion & dynamics | 4 | t0.100.png to t0.200.png, x248–603 y146–465. The puff opens and the sparks peel outward with a clear upward component. |
| Visual hierarchy | 4 | t0.100.png and t0.200.png, x248–603 y146–465. A central warm mass stays distinct from the sparse perimeter streaks. |
| Color & composition | 4 | t0.200.png, x255–600 y146–452. Copper lobes sit apart from bright gold spark accents. The center becomes patchy. |
| Polish | 4 | t0.300.png and t0.500.png, x192–650 y99–471. The remaining lobes and sparks are subdued before the frame goes black. |

- The compact puff breaks into discrete, round orange lights in its final readable beat. `/emitters/1/render/texture` (hypothesis). t0.200.png and t0.300.png, x248–470 y150–465. The inspector confirms the puff still has particles and a 0.457 m p95 center displacement, but cannot establish the effect of the soft sprite.

**Render.** The few sparks are visible and render as short streaks. Sampled frames show no square edges or obvious blend faults.

## fire-002-r2

Valid · 26/60 peak alive, passes · last death 0.433 s · 29.7 s latency · 1,039 output tokens. Inspector findings: none.

**Weighted 3.80/5 · Unweighted 23/30**

| Dimension | Score | Frame and region |
|---|---:|---|
| Intent & style | 4 | t0.050.png and t0.200.png, x240–475 y168–400. The puff stays readable as a small soft fire mass under a sparse spark spray. |
| Timing & impact | 4 | t0.017.png and t0.050.png, x315–432 y247–359. The bright pop happens immediately, but the puff is already present in its first silhouette. |
| Motion & dynamics | 3 | t0.200.png to t0.300.png, x65–679 y168–469. The puff stays near center while a few sparks quickly travel to the margins. |
| Visual hierarchy | 4 | t0.200.png, x182–584 y168–415. Short gold dashes separate cleanly from the larger orange puff. |
| Color & composition | 4 | t0.100.png and t0.200.png, x256–476 y168–401. Gold transitions cleanly to copper, retaining a readable dark gap between fire and sparks. |
| Polish | 4 | t0.300.png and t0.500.png, x65–679 y187–469. The residual dashes and couple of faint lobes clear in the next sample. |

- The earliest bright frame already contains a scalloped puff, softening the separation between the bright pop and the fire. `/emitters/1/startSec` (frames+inspector). t0.017.png, x315–432 y247–359. The inspector records the puff beginning at 0.014 s and peaking at 0.017 s. The first preview sample contains 17 puff particles and one flash.
- Late spark travel makes the whole effect wide around the nearly stationary puff. `/emitters/2/drag` (frames+inspector). t0.200.png to t0.300.png, x65–679 y168–469. The inspector confirms 0.9 m/s² spark drag, a 2.23 m/s median death speed, and 0.692 m spark p95 displacement versus 0.238 m for the puff.

**Render.** The separate spark layer stays visible. Sampled frames show no square edges or obvious blend faults.

## fire-003-r1

Valid · peak 313 · last death 2.017 s, passes the 1.5–2.6 s gate · 57.3 s latency · 2,434 output tokens. Inspector R1 flags smoke rate emission at 14 observed births versus 15.66 expected.

**Weighted 3.30/5 · Unweighted 20/30**

| Dimension | Score | Frame and region |
|---|---:|---|
| Intent & style | 3 | t0.300.png and t1.200.png, x307–516 y165–376. The expanding fireball and smoke are visible, but the ring of outbound sparks is faint for a boss defeat. |
| Timing & impact | 3 | t0.017.png to t0.200.png, x340–467 y227–354. The flash persists into the rising fireball but starts with a tight bright nucleus and diffuse halo. At t1.800.png the smoke is nearly gone at x310–500 y165–373. |
| Motion & dynamics | 4 | t0.200.png to t0.800.png, x248–492 y145–394. Brightness shifts from a tight nucleus to broader lobes and upward drift, with subtle outward rays. |
| Visual hierarchy | 3 | t0.300.png, x290–515 y180–400. The center is easy to find, but the thin spark spokes just outside the fire are hard to read. |
| Color & composition | 4 | t0.300.png, x309–458 y215–346, and t1.200.png, x309–516 y165–373. The yellow center, orange fire edges and cool grey smoke make a clear heat transition. |
| Polish | 3 | t1.200.png to t1.800.png, x309–516 y165–373. Smoke dims smoothly in the samples, but individual soft grey dots stay visible as it thins. |

- Many far-traveling sparks render as barely visible hairlines. `/emitters/3/startSize` (hypothesis). t0.300.png, x290–515 y180–400. The inspector confirms 141 births, 14.9 m/s median launch and activity through 1.400 s. Thin base sizes at this camera fit are a likely cause. The inspector does not measure streak pixel brightness.
- The boss flash occupies a small bright footprint within its soft halo. `/emitters/0/startSize` (hypothesis). t0.017.png, x360–445 y247–332. The inspector confirms the flash is active at the first step with nominal alpha 0.981. Its screen coverage relative to the camera fit is inferred from the frame.
- The smoke breaks into wisps and is almost gone visually by 1.8 s. `/emitters/5/opacityCurve` (frames+inspector). t1.200.png and t1.800.png, x309–516 y165–373. The inspector reports smoke lifespan median 1.49 s and terminal visible alpha median under 1% of peak. The preview still records 9 smoke particles at 1.800 s.

**Render.** Outbound streaks render, but their contrast is very low. Sampled frames show no square edges or clear blend fault.

## fire-003-r2

Valid · peak 322 · last death 2.067 s, passes the 1.5–2.6 s gate · 71.5 s latency · 3,167 output tokens. Inspector findings: none.

**Weighted 3.40/5 · Unweighted 21/30**

| Dimension | Score | Frame and region |
|---|---:|---|
| Intent & style | 3 | t0.017.png, x354–444 y254–344, and t0.500.png, x200–560 y140–460. A small-footprint flash leads to a substantial warm mass, but the far-flying sparks are hard to see. |
| Timing & impact | 4 | t0.050.png, t0.300.png and t1.800.png, x297–485 y164–401. The flash-to-fire-to-smoke phases are distinct and smoke is still legible late. |
| Motion & dynamics | 3 | t0.300.png to t0.800.png, x290–526 y143–401. The fire expands and lifts, but its round lobes mostly swell and drift in the sampled frames. |
| Visual hierarchy | 3 | t0.500.png, x200–560 y140–460. The orange fireball is clearly dominant and the outer spark rays carry very little visible contrast. |
| Color & composition | 4 | t0.500.png, x299–512 y180–385, and t1.200.png, x283–489 y143–305. The orange clusters separate well from the grey plume. Individual lobes share much the same soft shape. |
| Polish | 4 | t1.200.png, t1.800.png and t2.500.png, x283–489 y143–305. Smoke fades in stages to a clean black frame. |

- The requested long-range spark spray reads as faint narrow rays around the fireball. `/emitters/4/startSize` (hypothesis). t0.500.png, x200–560 y140–460. The inspector confirms 176 spark births and survival through 1.217 s. The preview records all 176 at 0.500 s, but neither count establishes streak brightness.
- The initial flash reads as a small, pale glow for a boss defeat. `/emitters/0/sizeCurve` (hypothesis). t0.017.png and t0.050.png, x335–464 y235–365. The first preview sample contains just the flash. The inspector confirms it starts at 0 s and survives to 0.250 s. Its early screen coverage comes from the frames.
- The fireball expands but has little visible rolling shape. `/emitters/3/render/texture` (hypothesis). t0.300.png to t0.800.png, x290–526 y143–401. Repeated circular lobes dominate the silhouette. The inspector confirms the rolling flame layer persists through 1.150 s and does not measure apparent rolling.

**Render.** The radial streaks are present at low contrast. Smoke stays readable at 1.8 s. Sampled frames show no square edges or clear blend fault.

## Batch summary

- **fire-001 repeats.** r1 hits earlier and expands into a denser, faster-scattering burst. r2 opens more softly, then gives the orange lobes and smoke a clearer handoff.
- **fire-002 repeats.** Both peak at 26 particles. r1 has a distinct flash before the puff. r2 reads as a combined pop and puff and leaves a wider late spark footprint.
- **fire-003 repeats.** Both last about two seconds in the inspector. r1 is hotter and more compact mid-burst. r2 keeps the grey plume visible for longer.
- **Common issues.** Soft round sprites repeatedly break the intended fire silhouette into glowing beads. Both boss runs simulate many outbound sparks, yet most are hard to see in the fitted frame. Both also underdeliver the requested huge flash. The first boss run loses the impression of thick smoke earlier than requested.

BATCH b1 DONE
