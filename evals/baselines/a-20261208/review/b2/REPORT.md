# Baseline A visual review · Batch b2

Each repeat is scored against its own request under rubric v1. Evidence refers to the PNG files in each run folder. Pixel bounds are approximate unless given as measured, with the origin at the upper left of each 800 × 600 frame. Camera fit is per run. Inspector alpha and visibility describe the simulation. Pixel contrast and saturation come from the PNGs.

## Measured gates and run facts

All six recipes passed validation. No inspector findings, tool calls or retries were recorded. Peak alive is included for reference. These cases define no `maxAlive` limit.

| Run | Layers | Peak alive | Last death (s) | Case `endSec` gate | Latency (s) | Input tokens | Cached input tokens | Output tokens |
|---|---:|---:|---:|---|---:|---:|---:|---:|
| fire-004-r1 | 6 | 93 | 2.433 | — | 52.783 | 19378 | 0 | 2225 |
| fire-004-r2 | 5 | 83 | 2.033 | — | 46.620 | 19378 | 0 | 2038 |
| fire-005-r1 | 4 | 34 | 0.400 | Pass [0, 0.6] | 35.430 | 18432 | 0 | 1437 |
| fire-005-r2 | 4 | 33 | 0.417 | Pass [0, 0.6] | 36.859 | 19378 | 0 | 1458 |
| fire-006-r1 | 5 | 91 | 2.667 | Pass [2.4, 3.6] | 45.242 | 19376 | 0 | 1936 |
| fire-006-r2 | 5 | 88 | 2.783 | Pass [2.4, 3.6] | 44.989 | 19378 | 17792 | 1886 |

## fire-004-r1

Toxic cartoon fire explosion with lime and yellow-green fire, bright green sparks, dark olive smoke and a classic explosion shape and rhythm.

| Dimension | Weight | Score | Frame and pixel evidence |
|---|---:|---:|---|
| Intent & style match | 25% | 4 | A yellow-lime burst breaks outward into green sparks and gives way to dark olive. The round fire lobes read as glowing dots around the central tongues. `t0.300.png` (245,215)–(580,445) and `t0.800.png` (260,200)–(545,400). |
| Timing & impact | 20% | 4 | Compact ignition opens quickly, then leaves a clearly quieter smoke phase. `t0.017.png` (380,300)–(448,359) → `t0.200.png` (270,215)–(540,432) → `t0.800.png` (260,195)–(550,405). |
| Motion & dynamics | 20% | 3 | The fire expands around the hit, but the late spark streaks spread far outside the central effect. `t0.200.png` (270,215)–(540,432) → `t0.500.png` (45,115)–(765,579). |
| Visual hierarchy | 15% | 3 | The yellow-green tongues are an identifiable focus. Separate green fire lobes and peripheral sparks compete while smoke is hard to pick out. `t0.300.png` (195,170)–(615,452). |
| Color & composition | 10% | 4 | The center is yellow-lime, with greener outer marks and a distinctly duller olive tail. `t0.300.png` (197,172)–(612,452) and `t1.200.png` (330,175)–(542,310). |
| Polish | 10% | 3 | The tail becomes a few isolated, very dim soft spots. `t1.200.png` (215,134)–(556,354) → `t1.800.png` (296,104)–(505,267). |

**Weighted score 3.55/5 · Unweighted total 21/30**

### Quality problems

- The spark spray pulls apart from the blast. In `t0.500.png` isolated streaks reach (407,110)–(421,130) above the core and (745,345)–(764,363) at the far right. Likely field `/emitters/3/speedMps`. **Frames + inspector.** The sparks launch at a median of 5.22 m/s and reach 5.74 m maximum extent. The fireball reaches 1.99 m.
- At peak expansion the fire reads as soft circular lights around the tongues in `t0.300.png` (245,215)–(580,445). Likely field `/emitters/1/render/texture`. **hypothesis.** The inspector confirms a billboard layer. It does not sample the sprite silhouette.
- The olive smoke is hard to read as a plume in `t0.800.png` (260,195)–(550,405) and `t1.200.png` (215,134)–(556,354). Likely field `/emitters/5/opacityCurve`. **Frames + inspector.** The rising smoke has an early/late alpha summary of 0.129→0.0432, and the earlier smoke puffs are also subdued.

**Render observations.** Soft circular billboards are conspicuous in the expanded fire. Both smoke layers contribute dim pixels. No visible square quads or obvious blend defect.

## fire-004-r2

Toxic cartoon fire explosion with lime and yellow-green fire, bright green sparks, dark olive smoke and a classic explosion shape and rhythm.

| Dimension | Weight | Score | Frame and pixel evidence |
|---|---:|---:|---|
| Intent & style match | 25% | 4 | The yellow-green flash, lime fire, green sparks and dark olive smoke fit the requested palette. The expanded fire breaks into a diagonal cluster of round lights. `t0.300.png` (253,175)–(598,537) and `t0.800.png` (298,184)–(509,382). |
| Timing & impact | 20% | 4 | The tiny ignition grows into a visible burst by 0.1–0.2 s, then yields to smoke. `t0.017.png` (378,308)–(420,350), `t0.200.png` (299,226)–(522,458) and `t0.800.png` (298,184)–(509,382). |
| Motion & dynamics | 20% | 4 | The spray expands around the origin, including downward rays, as smoke rises after the hit. `t0.100.png` (335,272)–(453,392), `t0.300.png` (242,174)–(600,539) and `t1.200.png` (282,81)–(532,387). |
| Visual hierarchy | 15% | 3 | The two flame layers share a round sprite silhouette. The center blends into similarly shaped outer lobes while sparks are fine accents. `t0.300.png` (287,207)–(500,449). |
| Color & composition | 10% | 4 | The intense lime foreground and darker olive smoke are readable across the handoff, though smoke has little contrast late. `t0.500.png` (240,88)–(520,495) and `t1.200.png` (282,81)–(532,387). |
| Polish | 10% | 3 | Repeated circular lobes remain obvious at full expansion and the haze becomes barely visible by 1.8 s. `t0.300.png` (287,207)–(500,449) and `t1.800.png` (394,284)–(511,354). |

**Weighted score 3.75/5 · Unweighted total 22/30**

### Quality problems

- The rising fire and radial fire look like the same soft dots at peak spread in `t0.300.png` (287,207)–(500,449). Likely field `/emitters/2/render/texture`. **hypothesis.** The inspector confirms two billboard fire layers, but cannot test sprite shape or additive overlap.
- Olive smoke reads at 0.8 s, then loses most of its contrast in the same general plume region by `t1.800.png` (390,280)–(515,360). Likely field `/emitters/4/opacityCurve`. **Frames + inspector.** The inspector reports 0.23→0.0409 early/late alpha and median end visibility at 0.69% of peak. The preview still records ten live smoke particles at 1.8 s.

**Render observations.** No visible square quads or obvious blend defect. The late olive smoke contribution is faint.

## fire-005-r1

Brief, punchy and stylized mobile shooter hit with strong first impact, almost no lingering smoke and a 0.6 s ceiling.

| Dimension | Weight | Score | Frame and pixel evidence |
|---|---:|---:|---|
| Intent & style match | 25% | 4 | The warm flash and radial streaks sell a fast hit, with no visible lingering smoke. The central fire resolves into soft dots by `t0.100.png` (300,165)–(510,390). The previous hit silhouette is visible in `t0.050.png` (309,200)–(477,375). |
| Timing & impact | 20% | 5 | A strong flash and streak crown appear immediately, with a near-empty frame at 0.3 s and complete visual clearance by 0.5 s. `t0.017.png` (309,220)–(458,370), `t0.300.png` (139,255)–(484,291) and `t0.500.png` (0,0)–(800,600). |
| Motion & dynamics | 20% | 4 | Spark rays open away from the core while the lobes expand more slowly. One faint ray reaches the lower frame edge. `t0.050.png` (309,200)–(477,375) → `t0.100.png` (250,152)–(570,457) → `t0.200.png` (520,575)–(535,600). |
| Visual hierarchy | 15% | 4 | White-gold flash, darker orange core and thin outer rays make the primary and secondary layers legible. `t0.050.png` (309,200)–(477,375) and `t0.100.png` (250,152)–(570,457). |
| Color & composition | 10% | 4 | Yellow-white ignition cools to orange-red with clear contrast. The very center flattens to white during ignition. `t0.017.png` (355,265)–(410,318) → `t0.100.png` (300,165)–(510,390). |
| Polish | 10% | 3 | Full-white pixels flatten the first flash and a faint spark is cut by the bottom edge later. `t0.017.png` (355,265)–(410,318) and `t0.200.png` (520,575)–(535,600). |

**Weighted score 4.10/5 · Unweighted total 24/30**

### Quality problems

- The lobes look like separated orange light spots at `t0.100.png` (300,165)–(510,390), making the hit's fire silhouette less defined. Likely field `/emitters/1/render/texture`. **hypothesis.** The inspector confirms the billboard layer and its spread. It cannot establish the final contour.
- The first flash has a flat white center in `t0.017.png` (359,269)–(406,315). Likely field `/emitters/0/opacityCurve`. **hypothesis.** Inspector visibility is high early and the flash is additive. The rendered frame establishes clipping in RGB, but the opacity curve's specific contribution is uncertain.
- A faint amber spark reaches the bottom crop at `t0.200.png` (525,595)–(530,600). Likely field `/emitters/2/render/lengthScale`. **hypothesis.** The streak layer is alive at 0.2 s. The inspector measures particle centers, and camera fit and stretch both affect crop.

**Render observations.** Three visibly nonblack amber pixels touch the bottom row near x526–528 at 0.2 s. The first flash has saturated whites. No visible square quads.

## fire-005-r2

Brief, punchy and stylized mobile shooter hit with strong first impact, almost no lingering smoke and a 0.6 s ceiling.

| Dimension | Weight | Score | Frame and pixel evidence |
|---|---:|---:|---|
| Intent & style match | 25% | 4 | A quick gold flash and orange hit with almost imperceptible smoke match the shooter brief. The fire lobes separate into round points. `t0.050.png` (327,246)–(460,385), `t0.100.png` (260,193)–(507,439) and `t0.300.png` (405,258)–(424,295). |
| Timing & impact | 20% | 5 | Impact is front-loaded and the frame is clear by 0.5 s. `t0.017.png` (335,268)–(440,373), `t0.050.png` (327,246)–(460,385) and `t0.500.png` (0,0)–(800,600). |
| Motion & dynamics | 20% | 4 | The thin streaks spread faster than the flame and balance the central cluster early. They separate into a wide, sparse fan late. `t0.100.png` (260,193)–(507,439) → `t0.200.png` (179,75)–(637,488). |
| Visual hierarchy | 15% | 4 | The dense gold hit leads into an orange core with a thin corona of sparks. The center is dim by the time the wisps are on their own. `t0.050.png` (327,246)–(460,385) and `t0.200.png` (179,75)–(637,488). |
| Color & composition | 10% | 4 | Good contrast between the warm flash, orange lobes and spark tips. The orange body becomes a cluster of similar circles. `t0.050.png` (327,246)–(460,385) → `t0.100.png` (285,220)–(490,390). |
| Polish | 10% | 4 | The smoke clears cleanly and only a small white patch flattens the initial impact. `t0.017.png` (373,311)–(396,331), `t0.300.png` (405,258)–(424,295) and `t0.500.png` (0,0)–(800,600). |

**Weighted score 4.20/5 · Unweighted total 25/30**

### Quality problems

- The flame body becomes a ring of separate orange spots in `t0.100.png` (285,220)–(490,390). Likely field `/emitters/1/render/texture`. **hypothesis.** The inspector confirms that the fire uses billboards. It cannot test the contour left by overlapping sprites.
- The center turns flat white in `t0.017.png` (373,311)–(396,331), making the small initial flash less textured. Likely field `/emitters/0/opacityCurve`. **hypothesis.** The inspector reports high early flash visibility. It does not resolve the contributions of flash, flame and sparks to pixel saturation.

**Render observations.** Small saturated white patch at ignition. Wisps are barely perceptible as intended. No visible square quads or edge crop.

## fire-006-r1

Stylized lingering fire explosion with rising glowing embers and slowly rising, fading smoke over about 3 s.

| Dimension | Weight | Score | Frame and pixel evidence |
|---|---:|---:|---|
| Intent & style match | 25% | 4 | The opening reads as fire and gives way to upward smoke and orange flecks. By 1.8 s the smoke carries almost the entire effect. `t0.200.png` (230,190)–(560,484), `t1.200.png` (222,171)–(567,373) and `t1.800.png` (185,64)–(590,353). |
| Timing & impact | 20% | 4 | Strong front-loaded ignition and a distinct smoke handoff. The 2.5 s frame is almost black. `t0.050.png` (342,277)–(471,407), `t0.800.png` (265,229)–(515,369) and `t2.500.png` (0,0)–(800,600). |
| Motion & dynamics | 20% | 4 | The fire and rays move outward, then the smoke mass drifts higher and widens. `t0.300.png` (145,121)–(640,543) and `t0.800.png` (265,229)–(515,369) → `t1.800.png` (185,64)–(590,353). |
| Visual hierarchy | 15% | 3 | By 0.8 s the smoke clearly sits behind the embers. Most ember points are small and are difficult to pick out against the plume by 1.2 s. `t0.800.png` (265,229)–(515,369) and `t1.200.png` (222,171)–(567,373). |
| Color & composition | 10% | 4 | Orange fire cools into gray smoke with warm specks. White saturation at ignition reduces detail. `t0.050.png` (385,315)–(430,368) and `t1.200.png` (222,171)–(567,373). |
| Polish | 10% | 3 | Smoke falls away smoothly across the late samples, but is barely above the background at 2.5 s. The initial flash has a flat white patch. `t1.800.png` (185,64)–(590,353), `t2.500.png` (0,0)–(800,600) and `t0.050.png` (385,315)–(430,368). |

**Weighted score 3.75/5 · Unweighted total 22/30**

### Quality problems

- Glowing embers are difficult to follow by `t1.800.png` (185,64)–(590,353) and effectively disappear from `t2.500.png` (0,0)–(800,600). Likely field `/emitters/4/opacityCurve`. **Frames + inspector.** Late inspector visibility is 0.0259 and median end visibility is 0.33% of peak. The preview still records 13 live embers at 1.8 s and two at 2.5 s.
- The visual smoke tail has mostly disappeared by `t2.500.png` (0,0)–(800,600). The brightest red-channel pixel is 3/255, following a visible veil at `t1.800.png` (185,64)–(590,353). Likely field `/emitters/3/opacityCurve`. **Frames + inspector.** Smoke survives to 2.667 s, with median end visibility at 0.36% of peak. The 2.5 s preview still records five smoke particles.
- The white center loses flame detail across both opening frames, `t0.017.png` (388,320)–(428,361) and `t0.050.png` (387,318)–(428,366). Likely field `/emitters/0/burst`. **hypothesis.** The inspector records six overlapping high-visibility additive flash particles near the origin. It does not measure channel saturation or attribute it to one layer.

**Render observations.** Saturated white opening. The rising smoke and embers render, with very low late contrast. No visible square quads.

## fire-006-r2

Stylized lingering fire explosion with rising glowing embers and slowly rising, fading smoke over about 3 s.

| Dimension | Weight | Score | Frame and pixel evidence |
|---|---:|---:|---|
| Intent & style match | 25% | 4 | The hot burst gives way to a rising orange ember spread and gray smoke. Very little is visible by 2.5 s. `t0.200.png` (257,218)–(512,510), `t1.800.png` (174,53)–(697,366) and `t2.500.png` (341,135)–(563,258). |
| Timing & impact | 20% | 4 | The flash is immediate, orange fire continues at 0.5 s, and a quieter tail takes over. That tail is nearly gone by 2.5 s. `t0.017.png` (359,325)–(428,397), `t0.500.png` (198,82)–(542,520) and `t2.500.png` (341,135)–(563,258). |
| Motion & dynamics | 20% | 4 | The radial lobe expansion gives way to upward movement. Both the warm points and the gray patches move higher between `t0.800.png` (237,216)–(526,396) and `t1.800.png` (174,53)–(697,366). |
| Visual hierarchy | 15% | 4 | Separate orange ember points are readable over the smoke veil after the initial sparks have dispersed. `t0.800.png` (237,216)–(526,396) and `t1.200.png` (175,115)–(577,386). |
| Color & composition | 10% | 4 | Orange flecks against neutral smoke give the late section a legible color contrast. The initial white core loses internal detail. `t1.200.png` (175,115)–(577,386) and `t0.050.png` (370,330)–(417,379). |
| Polish | 10% | 3 | The opening saturates and the tail dims dramatically between late samples. `t0.050.png` (370,330)–(417,379), `t1.800.png` (174,53)–(697,366) and `t2.500.png` (341,135)–(563,258). |

**Weighted score 3.90/5 · Unweighted total 23/30**

### Quality problems

- The lingering glow drops to a few points by `t1.800.png` (174,53)–(697,366) and no visible orange embers by `t2.500.png` (0,0)–(800,600). Likely field `/emitters/4/opacityCurve`. **Frames + inspector.** End visibility is 0.41% of peak. Embers end at 2.417 s in the inspector and none are alive in the 2.5 s preview, so lifetime also contributes.
- The remaining smoke at `t2.500.png` (341,135)–(563,258) reads as a few barely visible patches. The brightest red-channel pixel is 10/255. Likely field `/emitters/3/opacityCurve`. **Frames + inspector.** Smoke remains alive up to 2.783 s. Median end visibility is 0.46% of peak, and four particles remain at 2.5 s in the preview.
- The ignition loses detail inside a flat white center in `t0.050.png` (370,330)–(417,379). Likely field `/emitters/0/burst`. **hypothesis.** The inspector records six high-visibility additive flash particles. The simultaneous additive fire layer can also contribute, and the inspector does not measure saturation.

**Render observations.** Saturated ignition and very faint final smoke. Both smoke and ember layers are visible in the middle of the tail. No visible square quads.

## Batch summary

The toxic repeats capture the requested palette, with increasingly faint olive smoke. The classic expanding silhouette is weakest once the flames break into soft circles. The short repeats deliver the initial punch and clear well within 0.6 s, with no visible smoke tail of consequence. Both lingering repeats show upward drift and pass the measured duration gate, but the glowing ember phase fades early and the last visible smoke is very faint at 2.5 s. Soft circular fire lobes recur across all three cases.

- **fire-004** · r1 has more distinct rising flame tongues and a wider, longer spark spray. r2 has tighter early spread and a stronger smoke handoff at 0.8 s (3.55 vs. 3.75).
- **fire-005** · r1 has a larger white impact center and a faint spark at the lower crop. r2 has a smaller saturated center, a more even early streak pattern and barely visible wisps (4.10 vs. 4.20).
- **fire-006** · r2 carries a wider, more readable upward ember field into 1.8 s. Both fade strongly before 2.5 s, with slightly more smoke still visible in r2 (3.75 vs. 3.90).

BATCH b2 DONE
