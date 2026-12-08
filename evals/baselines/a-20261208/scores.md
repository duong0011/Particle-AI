# Baseline a-20261208: visual scores

Rubric `evals/rubric.md` (weights intent 25, timing 20, motion 20, hierarchy 15, color 10, polish 10). Reviewer frames and reports: `review/<batch>/`. Scored 24/24.

| group | runs | weighted mean | min | max | intent | timing | motion | hierarchy | color | polish |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| all | 24 | 3.76 | 3.05 | 4.30 | 3.75 | 4.08 | 3.83 | 3.42 | 3.75 | 3.50 |
| dev | 16 | 3.80 | 3.05 | 4.30 | 3.75 | 4.19 | 3.81 | 3.44 | 3.81 | 3.63 |
| holdout | 8 | 3.68 | 3.30 | 4.00 | 3.75 | 3.88 | 3.88 | 3.38 | 3.63 | 3.25 |

## Per case

| case | split | runs (weighted) | mean | spread |
|---|---|---|---:|---:|
| fire-001 | dev | r1 3.50, r2 3.55 | 3.52 | 0.05 |
| fire-002 | dev | r1 4.20, r2 3.80 | 4.00 | 0.40 |
| fire-003 | holdout | r1 3.30, r2 3.40 | 3.35 | 0.10 |
| fire-004 | dev | r1 3.55, r2 3.75 | 3.65 | 0.20 |
| fire-005 | dev | r1 4.10, r2 4.20 | 4.15 | 0.10 |
| fire-006 | holdout | r1 3.75, r2 3.90 | 3.83 | 0.15 |
| fire-007 | dev | r1 4.30, r2 3.90 | 4.10 | 0.40 |
| fire-008 | dev | r1 3.50, r2 3.85 | 3.67 | 0.35 |
| fire-009 | holdout | r1 3.65, r2 3.80 | 3.72 | 0.15 |
| fire-010 | dev | r1 4.10, r2 3.75 | 3.92 | 0.35 |
| fire-011 | holdout | r1 3.65, r2 4.00 | 3.83 | 0.35 |
| fire-012 | dev | r1 3.05, r2 3.65 | 3.35 | 0.60 |

## Problems in dev runs

Holdout runs are left out here on purpose: do not read their problems while writing skills or knowledge.

- **fire-001-r1** `/emitters/1/render/texture` (hypothesis): The expanded fire reads as separate glowing beads, weakening the cartoon fire silhouette.
- **fire-001-r1** `/emitters/4/startSize` (hypothesis): Secondary streaks are hard to pick out against the fire at peak expansion.
- **fire-001-r2** `/emitters/0/sizeCurve` (frames+inspector): The opening flash starts as a small soft point and gains punch only when the main burst joins it.
- **fire-001-r2** `/emitters/1/render/texture` (hypothesis): The expanding lobes form a broken ring of similarly soft discs.
- **fire-002-r1** `/emitters/1/render/texture` (hypothesis): The compact puff breaks into discrete, round orange lights in its final readable beat.
- **fire-002-r2** `/emitters/1/startSec` (frames+inspector): The earliest bright frame already contains a scalloped puff, softening the separation between the bright pop and the fire.
- **fire-002-r2** `/emitters/2/drag` (frames+inspector): Late spark travel makes the whole effect wide around the nearly stationary puff.
- **fire-004-r1** `/emitters/3/speedMps` (frames+inspector): The spark spray pulls apart from the blast. In `t0.500.png` isolated streaks reach (407,110)–(421,130) above the core and (745,345)–(764,363) at the far right.
- **fire-004-r1** `/emitters/1/render/texture` (hypothesis): At peak expansion the fire reads as soft circular lights around the tongues in `t0.300.png` (245,215)–(580,445).
- **fire-004-r1** `/emitters/5/opacityCurve` (frames+inspector): The olive smoke is hard to read as a plume in `t0.800.png` (260,195)–(550,405) and `t1.200.png` (215,134)–(556,354).
- **fire-004-r2** `/emitters/2/render/texture` (hypothesis): The rising fire and radial fire look like the same soft dots at peak spread in `t0.300.png` (287,207)–(500,449).
- **fire-004-r2** `/emitters/4/opacityCurve` (frames+inspector): Olive smoke reads at 0.8 s, then loses most of its contrast in the same general plume region by `t1.800.png` (390,280)–(515,360).
- **fire-005-r1** `/emitters/1/render/texture` (hypothesis): The lobes look like separated orange light spots at `t0.100.png` (300,165)–(510,390), making the hit's fire silhouette less defined.
- **fire-005-r1** `/emitters/0/opacityCurve` (hypothesis): The first flash has a flat white center in `t0.017.png` (359,269)–(406,315).
- **fire-005-r1** `/emitters/2/render/lengthScale` (hypothesis): A faint amber spark reaches the bottom crop at `t0.200.png` (525,595)–(530,600).
- **fire-005-r2** `/emitters/1/render/texture` (hypothesis): The flame body becomes a ring of separate orange spots in `t0.100.png` (285,220)–(490,390).
- **fire-005-r2** `/emitters/0/opacityCurve` (hypothesis): The center turns flat white in `t0.017.png` (373,311)–(396,331), making the small initial flash less textured.
- **fire-007-r1** `/emitters/1/render/texture` (hypothesis): The scarlet petals have feathered edges that soften the graphic silhouette in t0.200.png (x 315–470, y 235–385).
- **fire-007-r1** `/emitters/3/colorGradient` (frames+inspector): The separated needles dim quickly in t0.200.png (x 80–670, y 40–580), even though many are still in flight.
- **fire-007-r2** `/emitters/2/render/texture` (hypothesis): The early flash is surrounded by a broad soft disk in t0.017.png (x 353–450, y 252–349), reducing the sharpness of its silhouette.
- **fire-007-r2** `/emitters/0/render/texture` (hypothesis): The red burst breaks into many similar soft lobes in t0.200.png (x 242–515, y 181–442) and leaves a hollow ring in t0.300.png (x 252–555, y 134–497).
- **fire-007-r2** `/emitters/4/colorGradient` (frames+inspector): The very fast needles are crispest close to the origin, then become dark peripheral dashes in t0.200.png (x 35–700, y 14–550).
- **fire-008-r1** `/emitters/3/startSize` (hypothesis): The spark layer is hard to pick out outside the fire in t0.200.png (x 305–458, y 200–325) and t0.300.png (x 270–500, y 195–403).
- **fire-008-r1** `/emitters/1/render/texture` (hypothesis): Fire is a loose group of round glows in t0.200.png (x 320–439, y 247–373). The flame tongues read mainly as a narrow bright accent at the center.
- **fire-008-r2** `/emitters/3/startSize` (hypothesis): The spark tips are dim outside the flame in t0.200.png (x 298–530, y 212–365) and look like short flecks in t0.500.png (x 140–505, y 125–355).
- **fire-008-r2** `/emitters/1/lifetimeSec` (frames+inspector): The fire breaks into a long tail of round glows in t0.500.png (x 302–531, y 182–357), stretching the transition out after the strong early burst.
- **fire-010-r1** `/emitters/2/render/texture` (hypothesis): Gold centers merge into the orange puffs at `t0.100.png` (300,260)–(496,431), weakening the fire silhouette.
- **fire-010-r1** `/emitters/1/opacityCurve` (frames+inspector): The initial tile-clear cue is faint at `t0.017.png` (330,297)–(451,392) and builds by `t0.100.png` (300,260)–(496,431).
- **fire-010-r2** `/emitters/1/shape` (frames+inspector): The fire body spreads into a shallow row at `t0.200.png` (271,249)–(556,426) and `t0.300.png` (245,214)–(590,420).
- **fire-010-r2** `/emitters/0/render/sortOrder` (hypothesis): The warm glow is hard to distinguish behind the puffs at `t0.100.png` (304,285)–(515,422).
- **fire-012-r1** `/emitters/3/colorGradient` (frames+inspector): The soot takeover appears as a contrast drop at `t0.500.png` (317,281)–(469,427) and `t0.800.png` (288,233)–(508,476).
- **fire-012-r1** `/emitters/4/render/texture` (hypothesis): Rising smoke breaks into isolated fuzzy blobs at `t1.200.png` (251,141)–(574,473).
- **fire-012-r1** `/emitters/0/burst` (hypothesis): A white-hot patch dominates the first frame at `t0.017.png` (383,368)–(409,383), briefly hiding the orange.
- **fire-012-r2** `/emitters/3/colorGradient` (frames+inspector): The dark plume is visibly present but subdued at `t0.800.png` (234,247)–(585,400) and `t1.200.png` (181,176)–(632,401).
- **fire-012-r2** `/emitters/3/gravityMps2` (frames+inspector): The plume meets the top edge at `t2.500.png` (395,0)–(548,38).
