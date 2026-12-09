# Batch b3 visual review

Baseline A, rubric v1. Pixel coordinates are in the original 800 × 600 PNGs with the origin at the top left. The camera is fitted per run. Inspector values refer to the fixed 60 Hz simulation.

## fire-007-r1

Anime fire explosion with saturated color, a sharp white-yellow flash, crisp outward sparks and a graphic fire burst.

Valid · 91 peak alive · last death 0.917 s · no inspector findings · 44.952 s · 1,909 output tokens · 19,375 input tokens · 0 tool calls · 0 retries.

| Dimension | Score | Frame evidence |
|---|---:|---|
| Intent & style match | 4 | [t0.017.png](fire-007-r1/t0.017.png) (x 365–420, y 267–325) shows a white-yellow star. [t0.200.png](fire-007-r1/t0.200.png) (x 315–470, y 235–385) has saturated pointed petals with fuzzy edges. |
| Timing & impact | 5 | [t0.017.png](fire-007-r1/t0.017.png) to [t0.100.png](fire-007-r1/t0.100.png) (x 335–445, y 245–355) step from flash to yellow-orange fire. [t0.500.png](fire-007-r1/t0.500.png) (x 220–575, y 165–460) is down to ember fragments. |
| Motion & dynamics | 5 | The needles separate from the origin in [t0.050.png](fire-007-r1/t0.050.png) (x 330–470, y 234–360) and cross a much wider radius by [t0.200.png](fire-007-r1/t0.200.png) (x 80–670, y 40–580), with varied lengths and directions. |
| Visual hierarchy | 4 | [t0.100.png](fire-007-r1/t0.100.png) (x 250–535, y 172–425) shows the bright center and distinct surrounding needles. In [t0.200.png](fire-007-r1/t0.200.png) (x 315–470, y 235–385), gold and scarlet overlap at the center. |
| Color & composition | 4 | [t0.200.png](fire-007-r1/t0.200.png) (x 315–470, y 235–385) has a vivid gold-to-scarlet core and darker outer tips. The peripheral needles (x 80–670, y 40–580) are already low contrast. |
| Polish | 3 | [t0.300.png](fire-007-r1/t0.300.png) (x 270–505, y 205–427) shows similar soft petals breaking up into dim spots by [t0.500.png](fire-007-r1/t0.500.png) (x 220–575, y 165–460). |

**Weighted score 4.30/5 · Unweighted total 25/30**

### Main quality problems

- The scarlet petals have feathered edges that soften the graphic silhouette in [t0.200.png](fire-007-r1/t0.200.png) (x 315–470, y 235–385). **Hypothesis** · `/emitters/1/render/texture`. The inspector confirms the stretched alpha layer and its slow spread (E36–E37). The edge profile is a pixel observation.
- The separated needles dim quickly in [t0.200.png](fire-007-r1/t0.200.png) (x 80–670, y 40–580), even though many are still in flight. **Frames + inspector** · `/emitters/3/colorGradient`. The inspector records 32 births, fast travel and a drop in simulated additive visibility from 0.986 to 0.0727 by age (E71–E73).

**Render observations.** No square quads or apparent blend faults. Flash, fire and outward sparks are visible.

## fire-007-r2

Anime fire explosion with saturated color, a sharp white-yellow flash, crisp outward sparks and a graphic fire burst.

Valid · 108 peak alive · last death 0.883 s · no inspector findings · 50.822 s · 2,156 output tokens · 19,377 input tokens · 0 tool calls · 0 retries.

| Dimension | Score | Frame evidence |
|---|---:|---|
| Intent & style match | 4 | [t0.017.png](fire-007-r2/t0.017.png) (x 353–450, y 252–349) gives a hot center inside a round glow. [t0.200.png](fire-007-r2/t0.200.png) (x 242–515, y 181–442) shows saturated red lobes with blurred edges. |
| Timing & impact | 4 | [t0.050.png](fire-007-r2/t0.050.png) to [t0.100.png](fire-007-r2/t0.100.png) (x 330–473, y 225–385) brings the sparks and hot fire out quickly. The center breaks into individual red pieces in [t0.300.png](fire-007-r2/t0.300.png) (x 252–555, y 134–497). |
| Motion & dynamics | 4 | [t0.050.png](fire-007-r2/t0.050.png) to [t0.200.png](fire-007-r2/t0.200.png) (x 35–700, y 14–550) shows a fast, irregular radial throw. In [t0.300.png](fire-007-r2/t0.300.png) (x 252–555, y 134–497) the slower red lobes have a loose ring with a central gap. |
| Visual hierarchy | 4 | [t0.100.png](fire-007-r2/t0.100.png) (x 275–530, y 160–470) has a clear bright core and surrounding needles. By [t0.200.png](fire-007-r2/t0.200.png) the lobes (x 242–515, y 181–442) dominate the much dimmer peripheral sparks. |
| Color & composition | 4 | [t0.200.png](fire-007-r2/t0.200.png) (x 242–515, y 181–442) separates the red lobes and gold centers, with pronounced black gaps around the outer lobes. |
| Polish | 3 | [t0.200.png](fire-007-r2/t0.200.png) through [t0.300.png](fire-007-r2/t0.300.png) (x 242–555, y 134–497) repeats the same soft lobe profile as the burst fragments. |

**Weighted score 3.90/5 · Unweighted total 23/30**

### Main quality problems

- The early flash is surrounded by a broad soft disk in [t0.017.png](fire-007-r2/t0.017.png) (x 353–450, y 252–349), reducing the sharpness of its silhouette. **Hypothesis** · `/emitters/2/render/texture`. The inspector confirms a stationary additive halo whose size grows (E53–E55). Its contribution to the feathered outline is inferred from the texture and the frame.
- The red burst breaks into many similar soft lobes in [t0.200.png](fire-007-r2/t0.200.png) (x 242–515, y 181–442) and leaves a hollow ring in [t0.300.png](fire-007-r2/t0.300.png) (x 252–555, y 134–497). **Hypothesis** · `/emitters/0/render/texture`. The inspector records 34 lobes with a 1.89 m p95 radius and strong braking (E18–E19), supporting the spread. It does not quantify the repeated edge profile.
- The very fast needles are crispest close to the origin, then become dark peripheral dashes in [t0.200.png](fire-007-r2/t0.200.png) (x 35–700, y 14–550). **Frames + inspector** · `/emitters/4/colorGradient`. The inspector records 18.2 m/s median launch speed and simulated additive visibility falling from 0.986 to 0.0847 by age (E089–E091).

**Render observations.** No square quads or apparent blend faults. The flash core, lobes and needles are visible. Some far-flung needles approach the top edge in [t0.200.png](fire-007-r2/t0.200.png) (x 65–95, y 12–40).

## fire-008-r1

Stylized low-end mobile explosion with clear flash, fire and sparks and at most 40 simultaneous particles.

Valid · inspector peak 40 at 0.067 s, cap passes · sampled frames peak at 39 · last death 0.833 s · no inspector findings · 37.904 s · 1,557 output tokens · 19,380 input tokens · 0 tool calls · 0 retries.

| Dimension | Score | Frame evidence |
|---|---:|---|
| Intent & style match | 3 | [t0.017.png](fire-008-r1/t0.017.png) (x 344–409, y 267–337) has a clear flash. In [t0.200.png](fire-008-r1/t0.200.png) (x 305–465, y 200–370) the orange fire separates into soft balls and the sparks are faint. |
| Timing & impact | 4 | [t0.017.png](fire-008-r1/t0.017.png) to [t0.200.png](fire-008-r1/t0.200.png) (x 305–465, y 200–370) moves from white flash to orange fire quickly. [t0.500.png](fire-008-r1/t0.500.png) (x 200–580, y 150–475) is down to a sparse, dim tail. |
| Motion & dynamics | 4 | [t0.200.png](fire-008-r1/t0.200.png) to [t0.300.png](fire-008-r1/t0.300.png) (x 270–500, y 195–407) shows independent outward spark motion around a slower fire cluster, with a slight upward flame accent. |
| Visual hierarchy | 3 | [t0.200.png](fire-008-r1/t0.200.png) (x 305–465, y 200–370) shows a bright flame knot and peripheral dashes, though only a few dashes are readily legible. |
| Color & composition | 3 | [t0.200.png](fire-008-r1/t0.200.png) (x 320–439, y 247–373) has an identifiable warm ramp and rounded blobs with modest contrast between the orange fire and yellow flames. |
| Polish | 4 | [t0.300.png](fire-008-r1/t0.300.png) to [t0.500.png](fire-008-r1/t0.500.png) (x 270–500, y 195–420) shows a gradual breakup and fade. The circular fire sprite repeats visibly. |

**Weighted score 3.50/5 · Unweighted total 21/30**

### Main quality problems

- The spark layer is hard to pick out outside the fire in [t0.200.png](fire-008-r1/t0.200.png) (x 305–458, y 200–325) and [t0.300.png](fire-008-r1/t0.300.png) (x 270–500, y 195–403). **Hypothesis** · `/emitters/3/startSize`. The inspector shows all 14 sparks born with median launch speed 4.84 m/s (E72 and E74). It does not resolve on-screen width. The configured 0.026–0.054 m size is a likely contributor.
- Fire is a loose group of round glows in [t0.200.png](fire-008-r1/t0.200.png) (x 320–439, y 247–373). The flame tongues read mainly as a narrow bright accent at the center. **Hypothesis** · `/emitters/1/render/texture`. The inspector confirms 16 fireball particles with a p95 radial extent of 0.946 m and eight rising flames (E37 and E56). It does not measure softness.

**Render observations.** Flash, fire and sparks are present. No square quads or apparent blend faults.

## fire-008-r2

Stylized low-end mobile explosion with clear flash, fire and sparks and at most 40 simultaneous particles.

Valid · 40 peak alive at 0.050 s, cap passes · last death 1.117 s · no inspector findings · 37.645 s · 1,522 output tokens · 19,376 input tokens · 0 tool calls · 0 retries.

| Dimension | Score | Frame evidence |
|---|---:|---|
| Intent & style match | 4 | [t0.017.png](fire-008-r2/t0.017.png) (x 375–445, y 281–353) has a white ignition. [t0.200.png](fire-008-r2/t0.200.png) (x 298–530, y 212–369) gives a warm flame tongue, orange fire and thin outward sparks. |
| Timing & impact | 4 | [t0.050.png](fire-008-r2/t0.050.png) to [t0.200.png](fire-008-r2/t0.200.png) (x 342–490, y 234–369) hands off from white-yellow flash to a stretched gold flame. The fire still shows as scattered dim glows in [t0.500.png](fire-008-r2/t0.500.png) (x 302–531, y 182–357). |
| Motion & dynamics | 4 | [t0.200.png](fire-008-r2/t0.200.png) through [t0.500.png](fire-008-r2/t0.500.png) (x 140–565, y 125–390) shows sparks moving beyond the fire and a looser, slower-rising cluster of amber fire. |
| Visual hierarchy | 3 | [t0.200.png](fire-008-r2/t0.200.png) (x 342–490, y 234–369) has a strong yellow tongue, but the needle layer is dim across the perimeter (x 298–530, y 212–365). |
| Color & composition | 4 | [t0.200.png](fire-008-r2/t0.200.png) (x 342–490, y 234–369) separates the hot yellow accent from the softer amber mass. The right-hand glows partially merge. |
| Polish | 4 | [t0.300.png](fire-008-r2/t0.300.png) to [t0.500.png](fire-008-r2/t0.500.png) (x 302–531, y 182–390) fades gradually, with a repeated round profile in the main fire. |

**Weighted score 3.85/5 · Unweighted total 23/30**

### Main quality problems

- The spark tips are dim outside the flame in [t0.200.png](fire-008-r2/t0.200.png) (x 298–530, y 212–365) and look like short flecks in [t0.500.png](fire-008-r2/t0.500.png) (x 140–505, y 125–355). **Hypothesis** · `/emitters/3/startSize`. The inspector records 17 sparks and a p95 radial extent of 2.7 m (E73–E74), confirming spread. Their configured 0.022–0.052 m starting size may limit readability.
- The fire breaks into a long tail of round glows in [t0.500.png](fire-008-r2/t0.500.png) (x 302–531, y 182–357), stretching the transition out after the strong early burst. **Frames + inspector** · `/emitters/1/lifetimeSec`. The fireball remains alive to 0.700 s, with a 0.565 s median lifespan and 80% of deaths between 0.511 and 0.657 s (E35 and E38).

**Render observations.** All three requested layers appear. No square quads or apparent blend faults.

## fire-009-r1

Grounded cartoon barrel explosion with upward fire, outward sparks that fall back, and rising smoke.

Valid · 86 peak alive · last death 2.217 s · R1 rising_fireballs emitted 6 rate births versus 7.22 expected (E48) · 45.873 s · 1,912 output tokens · 19,373 input tokens · 0 tool calls · 0 retries.

| Dimension | Score | Frame evidence |
|---|---:|---|
| Intent & style match | 4 | From ignition in [t0.017.png](fire-009-r1/t0.017.png) (x 375–414, y 326–362), fire rises into a tall cluster by [t0.300.png](fire-009-r1/t0.300.png) (x 326–451, y 230–358). The gray trail in [t1.200.png](fire-009-r1/t1.200.png) (x 313–505, y 125–286) is visible but faint. |
| Timing & impact | 4 | [t0.100.png](fire-009-r1/t0.100.png) to [t0.300.png](fire-009-r1/t0.300.png) (x 325–460, y 230–360) shows a quick ignition and rising burst. [t0.800.png](fire-009-r1/t0.800.png) (x 347–474, y 218–333) shows the smoke takeover. |
| Motion & dynamics | 4 | The fire climbs above the flash height by [t0.300.png](fire-009-r1/t0.300.png) (x 326–451, y 230–358). Peripheral sparks spread and reach below the ignition height in [t0.500.png](fire-009-r1/t0.500.png) (x 215–585, y 340–385), while smoke continues upward in [t1.200.png](fire-009-r1/t1.200.png) (x 313–505, y 125–286). |
| Visual hierarchy | 3 | [t0.300.png](fire-009-r1/t0.300.png) (x 285–500, y 230–358) has a clear fire mass but only a few readable sparks on the edges. In [t0.800.png](fire-009-r1/t0.800.png) (x 347–474, y 218–333) the residual smoke separates weakly from the background. |
| Color & composition | 3 | Warm gold and orange identify the fire in [t0.300.png](fire-009-r1/t0.300.png) (x 326–451, y 230–358). In [t1.200.png](fire-009-r1/t1.200.png) (x 313–505, y 125–286), dark gray gives weak separation from the black background. |
| Polish | 3 | [t0.300.png](fire-009-r1/t0.300.png) (x 326–451, y 230–358) repeats the same round fire sprite. [t0.800.png](fire-009-r1/t0.800.png) to [t1.200.png](fire-009-r1/t1.200.png) (x 313–505, y 125–333) shows smoke as isolated dots. |

**Weighted score 3.65/5 · Unweighted total 21/30**

### Main quality problems

- The spark descent is difficult to see. A few thin, dim lines detach at [t0.300.png](fire-009-r1/t0.300.png) (x 285–500, y 299–357) and remain sparse across the lower edge in [t0.500.png](fire-009-r1/t0.500.png) (x 215–585, y 340–385). **Hypothesis** · `/emitters/3/startSize`. The inspector shows deceleration and falling under −10.8 m/s², with a median apex age of 0.288 s (E73). The 0.022–0.051 m start size is a likely readability constraint.
- Smoke reads as separate dark beads in [t0.800.png](fire-009-r1/t0.800.png) (x 347–474, y 218–333) and [t1.200.png](fire-009-r1/t1.200.png) (x 313–505, y 125–286). **Frames + inspector** · `/emitters/4/opacityCurve`. The smoke lifecycle shows median alpha going from 0.226 to 0.0486 across its age buckets (E89). The inspector supports the weak opacity but does not measure sprite contours.
- The repeated round fire puffs produce a dotted contour in [t0.300.png](fire-009-r1/t0.300.png) (x 326–451, y 230–358). **Hypothesis** · `/emitters/2/render/texture`. The inspector confirms a large alpha billboard layer with a 1.4 m median rise (E54). It does not measure the profile of each puff.

**Render observations.** No square quads or apparent blend faults. The smoke and falling sparks are present at low contrast.

## fire-009-r2

Grounded cartoon barrel explosion with upward fire, outward sparks that fall back, and rising smoke.

Valid · 106 peak alive · last death 2.700 s · R1 flame_tongues emitted 7 rate births versus 8.28 expected (E048) · 51.658 s · 2,251 output tokens · 19,373 input tokens · 0 tool calls · 0 retries.

| Dimension | Score | Frame evidence |
|---|---:|---|
| Intent & style match | 4 | [t0.200.png](fire-009-r2/t0.200.png) (x 298–509, y 256–381) reads as a broad orange burst from the flash origin. By [t0.300.png](fire-009-r2/t0.300.png) (x 264–571, y 210–385) sparks rise and fan out around the fire. Smoke is visible in [t1.200.png](fire-009-r2/t1.200.png) (x 308–481, y 156–365). |
| Timing & impact | 4 | [t0.017.png](fire-009-r2/t0.017.png) to [t0.200.png](fire-009-r2/t0.200.png) (x 298–509, y 256–382) moves quickly from ignition to a broad fire burst. [t0.500.png](fire-009-r2/t0.500.png) through [t1.200.png](fire-009-r2/t1.200.png) (x 290–485, y 155–373) shows the gradual handoff to smoke. |
| Motion & dynamics | 4 | [t0.300.png](fire-009-r2/t0.300.png) (x 264–571, y 210–385) has sparks fanning outward above the flash origin. Lower peripheral streaks appear in [t0.500.png](fire-009-r2/t0.500.png) (x 180–645, y 370–440), while the smoke continues to rise in [t1.800.png](fire-009-r2/t1.800.png) (x 306–486, y 49–345). |
| Visual hierarchy | 4 | [t0.300.png](fire-009-r2/t0.300.png) (x 264–571, y 210–385) separates bright orange fire, thin outward streaks, and a subdued gray base. The smoke in [t0.800.png](fire-009-r2/t0.800.png) (x 325–439, y 262–365) is readable as a later layer. |
| Color & composition | 3 | [t0.300.png](fire-009-r2/t0.300.png) (x 277–525, y 238–385) has a warm gold-orange cluster, but a broad, shallow contour. Smoke in [t1.800.png](fire-009-r2/t1.800.png) (x 306–486, y 49–345) has little contrast. |
| Polish | 3 | [t0.300.png](fire-009-r2/t0.300.png) (x 277–525, y 238–385) shows repeated soft fire circles. The tail in [t1.800.png](fire-009-r2/t1.800.png) to [t2.500.png](fire-009-r2/t2.500.png) (x 306–512, y 16–345) fades into dim isolated specks. |

**Weighted score 3.80/5 · Unweighted total 22/30**

### Main quality problems

- The main fire spreads into a shallow fan in [t0.300.png](fire-009-r2/t0.300.png) (x 277–525, y 238–376), making the upward burst less distinct than the lateral spread. **Frames + inspector** · `/emitters/1/shape/angleDeg`. The fireball uses a 63° cone. The inspector confirms all particles launch upward and reach a median height of 0.944 m, while the narrower flame tongues reach 1.46 m (E018 and E036).
- The smoke tail gets very faint in [t1.800.png](fire-009-r2/t1.800.png) (x 306–486, y 49–345) and [t2.500.png](fire-009-r2/t2.500.png) (x 431–512, y 16–260). **Frames + inspector** · `/emitters/5/opacityCurve`. The inspector records alpha decreasing from 0.169 to 0.0463 across age buckets, with median end visibility under 1% of peak (E109).
- The sparks fall across a wide area in [t0.500.png](fire-009-r2/t0.500.png) (x 180–645, y 370–440), but their faint final traces provide little sense of returning to the base. **Frames + inspector** · `/emitters/3/opacityCurve`. The inspector verifies negative gravity and a 0.342 s median apex age (E073), while late-age alpha drops to 0.126 and median end visibility is 1.33% of peak (E072).

**Render observations.** No square quads or apparent blend faults. Fire, sparks and rising smoke are visible. Ground puffs are subtle below the fire in [t0.300.png](fire-009-r2/t0.300.png) (x 290–463, y 335–385).

## Repeat comparison

- **fire-007.** r1 has a cleaner star flash and more coherent pointed fire. r2 throws the needles farther and breaks into larger, softer red lobes.
- **fire-008.** Both peak at 40. r2 has a stronger central flame tongue and a longer amber and spark tail. r1 clears faster.
- **fire-009.** r1 has a narrower upward fire column. r2 fans wider and has a clearer spark spread and longer smoke tail.

## Batch summary

All six recipes are valid and both mobile runs meet the 40-particle cap. Soft, repeated fire sprites weaken the requested graphic style in fire-007 and the cartoon silhouette in fire-009. Both mobile runs include the three requested layers, but their fine sparks are harder to pick out than the flash or fire. The barrel runs launch fire upward and send sparks outward and down. Their smoke rises, but low contrast makes the late plume hard to read. No square quads or apparent blend faults were visible in the captured frames.

BATCH b3 DONE
