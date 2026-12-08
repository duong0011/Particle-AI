<!-- Visual review by Codex (gpt-6.2-sol, medium) on 2026-12-08, from still frames shot with npm run screenshot.
     Frames: preview/ (this run), examples/fire-explosion/preview/ (hand-tuned v4). Checked by Claude: frame hashes
     repeat, and problem 1's cause (lengthScale 0.12 × size 0.033–0.072 m) matches recipe.json and toUnityData.ts. -->

# Phase 0 · Cartoon Fireburst

Variant A (`gpt-6.2-sol`, medium reasoning) scored **3.05/5 weighted (61%)**. Hand-tuned v4 scored **3.90/5 weighted (78%)**. Both deliver a visible flash, expanding fire, and a fade. The largest gap is the secondary spark pass. In v4 it outlines the burst with distinct streaks. In A it mostly disappears into the fire or the background.

## Capture and repeatability

The review uses 800 × 600 Chrome/SwiftShader stills at fixed 1/60 s steps. The 0.017 s request maps to step 1. Each recipe uses its own fixed camera fit over 0–2 s, with radius 8.553 m for A and 6.598 m for v4. Pixel regions below use the original images and top-left origin, with endpoints included. The review covers A through 2.0 s and v4 through 1.0 s. The earlier v4 score used a different capture method. [A frames](preview/contact.png) · [v4 frames](../../../examples/fire-explosion/preview/contact.png) · [A render settings](preview/render-settings.json) · [v4 render settings](../../../examples/fire-explosion/preview/render-settings.json)

The screenshot runner and preview both reject uppercase recipe IDs. The A captures used a lowercase URL alias through a local proxy to the running dev server. The served JSON and the saved recipe shared SHA-256 `506efa23f8d0ca0544a0e1b2b645d56a321ffd02027598cecfcdce8df15d4f36`. All three commands wrote every expected PNG and `render-settings.json` before exiting with `ENOTEMPTY` during temporary Chrome profile cleanup.

**Repeatability passed.** All nine A PNGs and the settings file were byte-identical. `model-repeat` was used for hash comparison only.

| File | Shared SHA-256 in `model` and `model-repeat` |
| --- | --- |
| `t0.017.png` | `eb583bba07af0bb6b49b25152861f0e4c99240c16b16942226b2d1f6d13a5f04` |
| `t0.050.png` | `f49f2bb3c9f4dd59f13d8bb560ac13930467dfe7e4a6ae06a15e7a00884d4084` |
| `t0.100.png` | `1d3a2f999c668710206a6c86100a187869ab3b8949f98b3b4ea1c17a06d61a69` |
| `t0.150.png` | `47a74a7dbbccf8bf27dc30e172759fceb2eb2fde18812235d151d09d262f88cb` |
| `t0.300.png` | `36072cce97149c856e94a54d677acddeacac51588fc9c9211a65589a73049da3` |
| `t0.600.png` | `d2706b6746452cb1de233af2282690a68e31586753994d8703f7534d7a0bb213` |
| `t1.000.png` | `837c29520bbfc38bee2d0419715000b1843b39ba8bf583ca5cc74d65e4370492` |
| `t1.500.png` | `51c0d94175d15443e30fdbbc7036c01030e8ac2a42fb2ef106c1be0071919ff3` |
| `t2.000.png` | `6f01d6f2408bb6a0feeb8a16d6f7fae9ad16a319d9383f66c5eb2df44e05d854` |
| `render-settings.json` | `601560f4f0dfe9b8446b7d4f92624b35cc7f6e6f7e993ed82105c8e5f4653249` |

## Scores

The style comparison uses the shipped effects’ layer tables and four source textures. R1 has a jagged impact sprite and lobed smoke, R2 has irregular flame silhouettes, and R4 has soft cloud shapes with internal detail. The references provide timing, layering, and sprite-shape cues. Their final composites were unavailable. [Reference tables](../../../references/fire-explosion/README.md) (texture sheet kept outside the repo)

| Dimension | Weight | A | v4 | Frame evidence |
| --- | ---: | ---: | ---: | --- |
| Intent & style match | 25% | 3 | 4 | A reads as a warm explosion with a smoke tail, but its round puffs look like generic glows. v4 gets closer to the stylized hit through the early flare and distinct spark silhouettes. |
| Timing & impact | 20% | 4 | 4 | A flashes immediately and builds quickly, then gradually cools. Its first two stills hold a similar compact white hot spot. v4 adds a star-like beat at 0.05 s and peaks brightly around 0.15 s. Its 0.30–0.60 s fire-to-smoke transition is pronounced. |
| Motion & dynamics | 20% | 3 | 4 | A expands substantially from 0.10 to 0.30 s and later rises, but the fast trajectories are hard to read. v4 sends visible streaks outward and down while the smoke lifts. |
| Visual hierarchy | 15% | 2 | 4 | A’s center splits into similarly bright puffs and the secondary spark pass is hard to pick out. v4 gives the bright center, orange spread, thin sparks, and muted smoke distinct roles. |
| Color & composition | 10% | 3 | 4 | A has a clear white-to-orange-to-smoke progression, but the opening white patch has little internal color or shape and the mid-burst feels scattered. v4 has a more legible yellow-to-orange mass with a gray-brown tail. |
| Polish | 10% | 3 | 3 | A’s embers and smoke disappear gradually, but the mid-burst remains visibly stamped with round glows. v4 still looks soft, with a hollow center at 0.30 s and smoke made of similarly soft blobs. |
| **Unweighted total** | | **18/30** | **23/30** | |
| **Weighted score** | **100%** | **3.05/5 (61%)** | **3.90/5 (78%)** | Sum of dimension score × weight. |

## Model quality problems, in priority order

1. **Secondary sparks barely register outside the fire.** In `preview/t0.300.png`, the right-side region x 530–620, y 285–370 peaks at RGB channel value 5/255. The step-18 inspector sample places at least five secondary spark centers there once projected with the recorded camera. `inspector.txt` records 26 births and survival through 0.917 s. The detailed inspector records a median initial speed of 7.84 m/s and outward spread, supporting that there are fast particles in flight. **Cause hypothesis:** `/emitters/4/render/lengthScale` is 0.12. The adapter multiplies the along-velocity quad dimension by this value and sets `velocityScale` to zero. The inspector cannot measure the rendered streak length. **Retest:** change only this field to 5, keep the A camera from `render-settings.json`, and recapture step 18. In that same region, look for at least three distinct streaks with a long-to-short axis ratio of 2:1 or more in the max-RGB ≥16 mask, following the projected travel directions. The baseline has zero pixels above that threshold there. [Frame](preview/t0.300.png) · [Adapter mapping](../../../src/renderers/babylon-unity/toUnityData.ts:122)

2. **The main fire loses its connected silhouette too early.** In `preview/t0.300.png`, x 298–518, y 199–458, the upper cluster and two lower clumps are separated at max-RGB ≥32. Their three connected regions contain 15,907, 5,370, and 3,043 pixels. The eye moves among repeated soft puffs after the hot center fades. `inspector.txt` reports 46 fire-lobe births in one burst and only 19 starting hot-interior particles. At step 18 all 46 lobes and 13 interior particles are alive. Median lobe distance from origin increases from 0.59 m at step 9 to 1.05 m at step 18, while step-18 hot-interior median alpha is 0.12. Those numbers support a spreading shell and waning core. **Cause hypothesis:** `/emitters/1/speedMps` spreads the synchronized lobes faster than their `/emitters/1/sizeCurve` maintains coverage, and `/emitters/2/opacityCurve` leaves too little central glow to tie them together. The inspector confirms the motion and alpha, while the exact contribution of each field to the breaks is unisolated. [Frame](preview/t0.300.png)

3. **The opening flash has a flat white center and a round outline.** At `preview/t0.017.png` the near-white patch, defined as all three channels ≥245, is 1,215 pixels within x 390–429, y 319–357. At `preview/t0.050.png` it is still a single hot spot, with 1,281 near-white pixels within x 391–429, y 318–360. The inspector reports five additive flash births. The first sample contains only those five particles, with median alpha 0.984 and median distance from origin 0.067 m. That supports dense, bright overlap at the flash. **Cause hypothesis for the full pixel effect:** `/emitters/0/burst/count` in combination with `/emitters/0/opacityCurve` drives the white plateau. `/emitters/0/render/texture` supplies the smooth profile and limits the flare’s silhouette compared with R1’s jagged sprite. The simulation does not quantify channel clipping or sprite contours. [First frame](preview/t0.017.png) · [0.05 s frame](preview/t0.050.png)

4. **The cooling smoke reads as separate faint spots.** In `preview/t1.000.png`, x 274–580, y 170–374, the eye can pick out individual brown-gray dots with dark gaps instead of a shaped smoke wisp. `inspector.txt` reports 22 smoke births and deaths through 2.317 s. At step 60, all 22 are alive and their median alpha is 0.222, consistent with a gradual tail. By 2 s only six remain and the frame peaks at 6/255, so the residual smoke is already faint. **Cause hypothesis:** `/emitters/6/render/texture` and `/emitters/6/opacityCurve` contribute the uniform soft-dot silhouette and weak separation from black. The counts and alpha support the fade, but the inspector cannot identify the screen-space smoke shape. [1 s frame](preview/t1.000.png) · [2 s frame](preview/t2.000.png)

## Render problems

No visible square quads, blend-mode fault, or completely missing layer in the sampled frames. The captured live counts match the recorded inspector samples at all nine A steps. The faint secondary sparks have a recipe-level stretch hypothesis above. V4 visibly renders stretched streaks through the same adapter. `inspector.txt` also flags drifting-ember emission (E102, 12 births versus 13.64 expected). The ember layer is visible at 0.60–1.00 s, and the stills do not establish a visual defect from that discrepancy. [Run inspector](inspector.txt) · [v4 spark frame](../../../examples/fire-explosion/preview/t0.300.png)

REVIEW P0 DONE
