# Baseline A visual review · Batch b4

Rubric v1. Each run is scored against its own request. Frame paths are relative to the run directory. Pixel regions use `(x1,y1)–(x2,y2)` in the original 800 × 600 captures, with the origin at the upper left. All six previews matched their archived recipes byte for byte. Every run produced 10 frames at the requested times, using its own fixed camera fit over 0–2 s. Smoke contrast scores reflect the black preview backdrop. The oil-tank review covers the captured interval through 2.5 s, with remaining lifetimes taken from the inspector.

| Run | Valid | Peak alive | Last death | Case limit | Latency (s) | Input / output tokens | Inspector findings |
| --- | --- | ---: | ---: | --- | ---: | --- | --- |
| fire-010-r1 | Yes | 34 | 1.000 s | Pass, 0.6–1.4 s | 40.024 | 19,382 / 1,583 | None |
| fire-010-r2 | Yes | 21 | 1.000 s | Pass, 0.6–1.4 s | 30.092 | 19,380 / 1,098 | None |
| fire-011-r1 | Yes | 78 | 2.133 s | No case limit | 46.095 | 19,376 / 1,930 | R1, light brown smoke emitted 6 rate births vs. 7.25 expected, E85 |
| fire-011-r2 | Yes | 84 | 2.167 s | No case limit | 45.916 | 19,374 / 1,932 | R1, rising flames emitted 12 rate births vs. 13.64 expected, E47 |
| fire-012-r1 | Yes | 78 | 3.667 s | No case limit | 54.227 | 19,372 / 2,383 | None |
| fire-012-r2 | Yes | 62 | 4.000 s | No case limit | 47.516 | 19,374 / 2,061 | None |

All runs used zero tool calls and zero retries.

## fire-010-r1 · Honeyglow Fire Puff

| Dimension | Score | Frame evidence |
| --- | ---: | --- |
| Intent | 4 | `t0.200.png` (273,228)–(535,444) shows warm rounded puffs and fine embers. The soft, low-contrast mass reads partly as magic dust. |
| Timing | 4 | `t0.017.png` (330,297)–(451,392) shows a faint start. At `t0.100.png` (300,260)–(496,431) the bloom is established. `t0.800.png` (198,193)–(481,246) has only faint flecks. |
| Motion | 4 | From `t0.200.png` (273,228)–(535,444) to `t0.500.png` (191,127)–(599,430), rounded clumps spread and one puff rises well above the rest. |
| Hierarchy | 4 | `t0.300.png` (247,202)–(564,447) gives the large orange puffs priority and puts small embers around the edges. Gold centers merge into the puffs in the middle. |
| Color | 4 | `t0.100.png` (307,266)–(489,411) grades from honey gold to muted orange, with no white flash. Similar colors flatten some overlapping puffs. |
| Polish | 5 | `t0.500.png` (191,127)–(599,430) softens to faint traces in `t0.800.png` (136,192)–(482,366). The same region is black at `t1.200.png`. |

**Weighted 4.10 / 5 · Total 25 / 30**

- `hypothesis` — Gold centers merge into the orange puffs at `t0.100.png` (300,260)–(496,431), weakening the fire silhouette. Likely field `/emitters/2/render/texture`. The inspector confirms the centers are alive and overlap the puffs in time. It cannot test the texture's contribution to the image.
- `frames+inspector` — The initial tile-clear cue is faint at `t0.017.png` (330,297)–(451,392) and builds by `t0.100.png` (300,260)–(496,431). Likely field `/emitters/1/opacityCurve`. The puffs are already born at onset and the inspector records alpha rising from 0.302 in the early age sample.

**Render problems** — No clear quad, blend, or missing-layer artifact.

## fire-010-r2 · Soft Ember Bloom

| Dimension | Score | Frame evidence |
| --- | ---: | --- |
| Intent | 4 | `t0.200.png` (271,249)–(556,426) shows a gentle, rounded orange bloom with gold flecks. The shallow shape reads partly as embers drifting. |
| Timing | 4 | `t0.050.png` (327,304)–(490,411) establishes a warm cue quickly. `t0.500.png` (224,192)–(626,366) is mostly dim puffs and tiny embers, with faint points left at `t0.800.png` (412,124)–(511,178). |
| Motion | 3 | The row at `t0.200.png` (271,249)–(556,426) spreads more sideways than upward by `t0.300.png` (245,214)–(590,420). The small embers provide the clearest upward motion at `t0.800.png` (412,124)–(511,178). |
| Hierarchy | 3 | `t0.100.png` (304,285)–(515,422) reads as one soft row of puffs, with little distinction between the warm glow and the puff body. |
| Color | 4 | `t0.300.png` (261,226)–(572,400) is consistently warm amber and orange. The bright flecks stay golden. |
| Polish | 5 | The low-opacity puffs and flecks at `t0.500.png` (224,192)–(626,366) decay to two faint traces at `t0.800.png` (412,124)–(511,178), then clear at `t1.200.png`. |

**Weighted 3.75 / 5 · Total 23 / 30**

- `frames+inspector` — The fire body spreads into a shallow row at `t0.200.png` (271,249)–(556,426) and `t0.300.png` (245,214)–(590,420). Likely field `/emitters/1/shape`. The hemispherical puffs have a median rise of 0.175 m and radial p95 of 0.436 m, consistent with the visible spread.
- `hypothesis` — The warm glow is hard to distinguish behind the puffs at `t0.100.png` (304,285)–(515,422). Likely field `/emitters/0/render/sortOrder`. The inspector confirms the glow is alive and almost stationary. It cannot establish whether draw order or overlapping color and texture account for the weak separation.

**Render problems** — No clear quad, blend, or missing-layer artifact.

## fire-011-r1 · Treasure Chest Fire Trap

| Dimension | Score | Frame evidence |
| --- | ---: | --- |
| Intent | 4 | `t0.300.png` (269,209)–(520,391) contains orange fire and gold sparks after the obvious flash in `t0.017.png` (363,295)–(425,357). Muted brown smoke reads on its own at `t1.200.png` (252,202)–(545,339). |
| Timing | 4 | `t0.050.png` (346,278)–(444,376) hits hard and `t0.300.png` (269,209)–(520,391) opens into a burst. A few sparks travel well beyond the smoke at `t0.800.png` (269,200)–(646,540). |
| Motion | 4 | The gold streaks separate from the central mass in `t0.300.png` (269,209)–(520,391) and arc down and away at `t0.500.png` (188,170)–(617,440), with visible spread and speed variation. |
| Hierarchy | 3 | `t0.200.png` (312,243)–(475,385) has several strong competing highlights. At `t0.500.png` (300,245)–(470,365), brown smoke is still tangled with orange puffs. |
| Color | 3 | `t0.100.png` (387,330)–(398,345) clips to white in the core. The orange body and tan smoke are better separated later, in `t0.500.png` (300,245)–(490,400). |
| Polish | 3 | `t0.800.png` (224,580)–(238,599) contains a faint cut-off streak near the bottom. The smoke trail dims smoothly from `t1.200.png` (252,202)–(545,339) to `t1.800.png` (440,211)–(478,286). |

**Weighted 3.65 / 5 · Total 21 / 30**

- `hypothesis` — The fire core turns white at `t0.050.png` (389,315)–(398,326) and `t0.100.png` (387,330)–(398,345), losing some of the requested warm gold. Likely field `/emitters/0/opacityCurve`. The inspector confirms strong early simulated flash visibility and overlapping additive births. It cannot isolate which emitter causes pixel saturation.
- `frames+inspector` — Light brown smoke reads as a modest cluster underneath the fire at `t0.500.png` (300,245)–(470,365). Likely field `/emitters/4/ratePerSec`. The inspector records 15 smoke births including a rate shortfall of 6 vs. 7.25 expected, consistent with sparse coverage. The shortfall alone does not establish the size of its visual effect.

**Render problems** — Additive highlights saturate in the center. Faint spark pixels reach the bottom edge at `t0.800.png` (230,599)–(231,599). No clear square quads or missing layer.

## fire-011-r2 · Treasure Chest Fire Trap

| Dimension | Score | Frame evidence |
| --- | ---: | --- |
| Intent | 4 | `t0.200.png` (312,247)–(507,389) reads as a warm cartoon explosion. `t1.200.png` (285,188)–(487,365) supplies the requested brown smoke, with a fairly faint silhouette. |
| Timing | 4 | `t0.017.png` (391,313)–(440,361) gives a quick flash. The orange body opens at `t0.300.png` (273,216)–(549,391) and hands off to brown smoke by `t0.800.png` (310,230)–(460,380). |
| Motion | 4 | The mass expands in an upward fan between `t0.100.png` (350,282)–(470,388) and `t0.300.png` (273,216)–(549,391). Fine sparks pull away on both sides. |
| Hierarchy | 4 | `t0.300.png` (273,216)–(549,391) separates the orange body from gold streaks and the bright base. `t0.500.png` (330,262)–(450,366) shows smoke tucked beneath scattered orange puffs. |
| Color | 4 | `t0.200.png` (316,252)–(502,383) has distinct rich amber and orange. The small initial highlight reaches white at `t0.050.png` (409,329)–(422,340). |
| Polish | 4 | `t1.200.png` (285,188)–(487,365) falls away naturally into soft traces at `t1.800.png` (280,170)–(489,347), with the same region clear at `t2.500.png`. The smoke breaks into discrete soft spots along the way. |

**Weighted 4.00 / 5 · Total 24 / 30**

- `frames+inspector` — The smoke has a weak silhouette during the handoff at `t0.500.png` (330,262)–(450,366) and after the fire fades at `t0.800.png` (310,230)–(460,380). Likely field `/emitters/4/opacityCurve`. The inspector's median smoke alpha is 0.127 early and 0.0291 late, consistent with subdued coverage.
- `hypothesis` — A small white patch interrupts the gold flash at `t0.050.png` (409,329)–(422,340). Likely field `/emitters/0/opacityCurve`. The inspector confirms a bright flash and concurrent additive sparks. It cannot attribute white pixels to either layer individually.

**Render problems** — Brief local additive saturation. No clear square quads or missing layer.

## fire-012-r1 · Oil Tank Fireburst

| Dimension | Score | Frame evidence |
| --- | ---: | --- |
| Intent | 3 | `t0.100.png` (351,323)–(447,410) gives the requested orange fire. The later soot at `t0.800.png` (288,233)–(508,476) is dark but reads as sparse puffs instead of a heavy mass. |
| Timing | 4 | From `t0.100.png` (351,323)–(447,410) to `t0.300.png` (319,291)–(473,405), soot covers the center and leaves orange on its edges. By `t0.500.png` (317,281)–(469,427), the fire has disappeared. |
| Motion | 3 | Smoke rises between `t0.800.png` (288,233)–(508,476) and `t1.800.png` (283,88)–(643,323), but the trajectory resolves as scattered, independently drifting puffs. |
| Hierarchy | 2 | At `t0.500.png` (317,281)–(469,427), the intended main layer nearly disappears into the background as the bright fire gives way. |
| Color | 3 | `t0.200.png` (332,306)–(462,409) has orange fire threading through charcoal. At `t1.200.png` (251,141)–(574,473), the charcoal is barely distinct against black. |
| Polish | 3 | `t0.017.png` (383,368)–(409,383) contains a saturated white core. The very soft smoke at `t2.500.png` (297,50)–(432,212) has faded evenly in the captured portion of its tail. |

**Weighted 3.05 / 5 · Total 18 / 30**

- `frames+inspector` — The soot takeover appears as a contrast drop at `t0.500.png` (317,281)–(469,427) and `t0.800.png` (288,233)–(508,476). Likely field `/emitters/3/colorGradient`. The inspector records 25 rolling-soot births with early median alpha 0.531. Together with the recipe's near-black middle gradient and the low pixel values, this supports weak contrast despite a populated layer.
- `hypothesis` — Rising smoke breaks into isolated fuzzy blobs at `t1.200.png` (251,141)–(574,473). Likely field `/emitters/4/render/texture`. The inspector confirms upward motion and size growth, but cannot test whether the soft sprite is the principal cause of the loose silhouette.
- `hypothesis` — A white-hot patch dominates the first frame at `t0.017.png` (383,368)–(409,383), briefly hiding the orange. Likely field `/emitters/0/burst`. The inspector confirms 14 additive flash births at onset. It cannot isolate the final pixel contribution of one emitter.

**Render problems** — Initial additive saturation and weak contrast between the smoke and preview background. Smoke remains present, with no clear square quads or missing layer.

## fire-012-r2 · Oil Tank Fireball and Black Smoke

| Dimension | Score | Frame evidence |
| --- | ---: | --- |
| Intent | 4 | `t0.100.png` (359,302)–(453,377) gives a short, readable orange fireball. `t1.800.png` (215,63)–(545,353) shows a larger, climbing charcoal plume with weak contrast. |
| Timing | 4 | At `t0.200.png` (342,285)–(477,387) the fire remains briefly visible above the soot, leaving two faint orange remnants at `t0.300.png` (372,285)–(447,371). The smoke takes over by `t0.500.png` (293,288)–(536,401). |
| Motion | 4 | From `t0.800.png` (234,247)–(585,400) to `t1.800.png` (215,63)–(545,353), the broad base gives way to a taller column with visible upward billowing. |
| Hierarchy | 3 | At `t0.500.png` (293,288)–(536,401), the smoke is the sole main layer, but it comes into focus slowly against black. Its center is more legible at `t1.800.png` (290,105)–(515,330). |
| Color | 3 | `t0.200.png` (342,285)–(477,387) separates warm orange from charcoal. The smoke at `t0.800.png` (234,247)–(585,400) is so dark that its lobe boundaries are weak. |
| Polish | 3 | At `t2.500.png` (395,0)–(548,38), the rising lobe cuts into the upper frame edge. The surrounding smoke retains soft edges within the frame. |

**Weighted 3.65 / 5 · Total 21 / 30**

- `frames+inspector` — The dark plume is visibly present but subdued at `t0.800.png` (234,247)–(585,400) and `t1.200.png` (181,176)–(632,401). Likely field `/emitters/3/colorGradient`. The inspector's early median column alpha is 0.702 and the recipe gradient descends to `#111114`, consistent with a dense simulated layer and a low-contrast image.
- `frames+inspector` — The plume meets the top edge at `t2.500.png` (395,0)–(548,38). Likely recipe contributor `/emitters/3/gravityMps2`. The inspector verifies upward acceleration and a 4.87 m median rise for the column. The capture camera's 0–2 s fit also contributes to late clipping.

**Render problems** — Late camera clipping at the top edge and brief ignition saturation. No clear square quads or missing layer.

## Repeat comparison

- **fire-010** · r1 spreads into a fuller orange bloom with clearer gold accents, while r2 spreads into a shallower row and leaves a sparse upward ember tail. Both meet the one-second fade request.
- **fire-011** · r1 sustains a hotter central highlight and throws a faint spark to the bottom edge. r2 has a broader upward fire fan and somewhat clearer layer separation.
- **fire-012** · r1 shows loose, faint soot after the handoff. r2 builds a more coherent ascending column, with its late head clipped by the frame.

## Batch summary

The two puzzle bursts get the warm palette, rounded silhouettes, and one-second fade. Their weakest request detail is a clear fire shape, especially in the flatter second run. Both chest traps include all four requested layers. Some early highlight pixels lose their gold tint, and the light brown smoke remains subdued. Both oil-tank runs time the fire-to-smoke handoff quickly. The heavy black smoke has weak separation against the preview background in both, and only r2 forms a clearly rising column. The same soft sprite profile helps the tile effects feel gentle and makes the smoke lobes in the other cases less defined.

BATCH b4 DONE
