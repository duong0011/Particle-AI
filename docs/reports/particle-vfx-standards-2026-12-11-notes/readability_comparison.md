# Readability of real-time game particle VFX, and fair comparison of a generated effect against a reference

Scope: real-time games. Labels used below: **[Studio rule]** = published by a studio as its own standard; **[Vendor guidance]** = engine/GPU vendor documentation; **[Rule of thumb]** = practitioner or third-party advice with no measurement behind it; **[Measured/Research]** = a peer-reviewed or preprint finding with an experiment behind it. Inferences are kept in their own subsections and are not sourced claims.

Source caveat: Riot's official VFX style guide PDF (nexus.leagueoflegends.com/wp-content/uploads/2017/10/VFX_Styleguide_final_public_hidpjqwx7lqyx0pjj3ss.pdf) now redirects to the League homepage, and web.archive.org could not be fetched from here. Rules attributed to that guide below are taken from the Riot Nexus announcement, search-engine extracts of the PDF, and VFX Apprentice's summary, which paraphrases the guide (it credits Riot art director Jin Ho Yang). Where only the third-party summary supports a rule, that is stated.

## Q1. What do Riot, Blizzard, Supercell and mobile studios say about VFX readability, shape, value and noise?

### Takeaway
Riot has the most explicit published standard. VFX serves gameplay clarity first. Attention should scale with gameplay importance. Each spell has one primary (gameplay) element with high value, opacity and a sharp silhouette, plus subdued secondary elements. Bodies stay in mid values, with no pure black or pure white. Peak brightness goes only on the impact. Timing runs anticipation → impact → dissipation, and effects are kept short. Blizzard's public material says the same at a higher level ("VFX is the visual telling of gameplay"; readability drove hero/ability design) but gives no numeric rules. Nothing Supercell published itself on VFX readability turned up.

### Cited Findings

**Riot: goals and hierarchy [Studio rule]**
- Riot's VFX style guide (Oct 2017) lists four goals. The first is "provide visual clarity for gameplay", followed by minimise visual clutter, promote the champion's themes, and surprise and delight. — [Riot Nexus: Dev: League's VFX style guide](https://nexus.leagueoflegends.com/en-us/2017/10/dev-leagues-vfx-style-guide/) (goal list from the PDF as extracted by search; PDF URL now redirects)
- "The amount of attention an ability grabs should match its level of importance." Importance factors are damage, crowd control (hard or long CC should stand out), dodgeability, and impact on play. The hierarchy also holds between champions and item effects. — [Riot, "Clarity in League" (bananaband1t, 12 Mar 2021)](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)
- Flashiness "comes at a cost". Spells with big gameplay effects may be noisier, but only to a degree. — [Riot, Clarity in League](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)
- Hitboxes must match the visible effect, and misalignment is named as a major source of frustration. — [Riot, Clarity in League](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)
- Shape language stays the same across skins (e.g. scrolling lines mean a spell shield). Projectiles should show travel direction even in a still frame, often with a blurred tail. Near-permanent glows can be mistaken for an active ability, so big visual transformations should appear mainly during empowered states. — [Riot, Clarity in League](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)

**Riot: primary vs secondary elements, value, saturation, colour [Studio rule, via secondary summary]**
- Every spell has primary elements (gameplay signal) and secondary elements (flavour). Primary elements get high value, a clear silhouette, high opacity and a sharp focal point. Secondary elements get lower value, lower opacity, simpler blurred shapes and subtle movement. — [VFX Apprentice summary of the Riot guide](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)
- Size and intensity scale with importance (a basic attack must never look like an ultimate). Ultimates stay bound to their ground-level play space. — [VFX Apprentice](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)
- Value: avoid absolute extremes (0% black, 100% white) so effects, characters, map and UI don't blend together. Paint effect bodies in mid values and keep the highest value spikes for the instant impact flash or explosion core. — [VFX Apprentice](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips); the black/white rule also appears in the search extract of the [Riot PDF](https://nexus.leagueoflegends.com/en-us/2017/10/dev-leagues-vfx-style-guide/)
- Saturation tiers: the environment gets low, muted saturation; UI gets controlled saturation; VFX gets the widest and highest saturation ceiling so it cuts through during combat. Higher saturation draws focus, and contrast creates the area of focus. — [VFX Apprentice](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)
- Colour: one dominant hue drives the theme. A complementary accent is desaturated and limited to small highlights or low-frequency secondary particles. Conventions: healing is green, frost is blue, gunpowder is orange-red. — [VFX Apprentice](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)
- Texture and shape: avoid photographic textures and noisy procedural detail, and use hand-painted shapes mixing soft and hard edges. Don't stack many alpha shapes or use contradictory shapes, because they become illegible in team fights. — [VFX Apprentice](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)
- Motion: blur moving shapes to show direction. Alternatively, give the leading tip the highest brightness and sharpest contrast against dark, low-frequency values so the eye is pulled forward. For a missile, the tip is the part enemies need to avoid. — [VFX Apprentice](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)
- Timing: no linear curves. Use three stages: anticipation/cast (alerts the enemy), then impact/pop (peak value and saturation, reached in the first quarter of the lifespan), then dissipation/erosion (a smooth fade). Jason Keyser (ex-Riot senior FX artist) is quoted: "Lead the brain with anticipation and then overload the brain…". — [VFX Apprentice](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)
- Keep effects short. Lingering effects clutter combat, hide enemy silhouettes and block later spells, and effect length itself signals significance. Lingering transparent layers also add overdraw. — [VFX Apprentice](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)

**Riot: review practice [Studio rule]**
- Every skin is checked on every map for legibility. Skins must reach "clarity parity" with the base champion. Cosmetic effects must not give a competitive advantage (Renekton's recall was limited to stay inside its circle). — [Riot, Clarity in League](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)

**Blizzard / Overwatch [Studio statements, qualitative]**
- Overwatch senior VFX artist Rachel Day: "VFX is the visual telling of gameplay", worked out hand in hand with designers. — cited via search extract of [Blizzard: What it's like to work on Overwatch](https://overwatch.blizzard.com/en-gb/news/23537427) / [Blizzard news (ko-kr)](https://news.blizzard.com/ko-kr/article/24239492/1) (exact attribution page not fetched; verify before quoting)
- GDC 2017 art-direction talk (Bill Petras, Arnold Tsang): readability, and whether abilities and effects would add too much visual complexity during gameplay, was a foundation of hero design. — [Game Developer: Defining and evolving the art direction of Overwatch](https://gamedeveloper.com/art/video-defining-and-evolving-the-art-direction-of-i-overwatch-i-)
- When Mercy's two beams differed only in colour, the developers changed the shape language. In other words, colour alone was not enough to tell effects apart. — search extract, [Fandom: Overwatch developers on Moira meta](https://www.fandom.com/articles/overwatch-moira-meta) (secondary source)

**Other practitioners [Rule of thumb]**
- PvP VFX is mainly about sharing information without getting in the way of play, so UX principles apply. — [Mighty Bear Games, "How UX design can help with VFX"](https://medium.com/mighty-bear-games/how-ux-design-can-help-with-vfx-a0925f80e0f0) (page returned 403; claim is from the search snippet only)
- Effects should be distinguishable by a unique silhouette, not by colour alone. — [Vinessa, VFX brainstorming notes (ArtStation)](https://vinessa.artstation.com/projects/VJYzX4) (search snippet)
- Shape, colour, timing, scale, contrast and diegesis are core VFX design principles, and shape is often among the most readily perceived attributes. — [Game Developer: VFX as game design tools (God of War Ragnarök, Halo Infinite)](https://gamedeveloper.com/design/vfx-as-game-design-tools-the-ludology-of-vfx-in-god-of-war-ragnarok-and-halo-infinite) (search snippet)
- Ask before adding an element whether it will make the effect noisy. Ask whether the effect tells the player "a slight hit or critical damage". — [80.lv: VFX for games in UE4](https://80.lv/articles/vfx-for-games-in-ue4/) (search snippet)

**Supercell / mobile**
- A third-party review says Brawl Stars looks busy in screenshots but reads clearly in play: threat zones, projectile paths and ability effects stay legible on a small, low-quality phone screen. It also says newer cosmetics make it messier. — [orcz.com Brawl Stars review](https://orcz.com/brawl-stars-review-is-this-the-best-quick-competitive-mobile-game/) (opinion, not Supercell)
- Supercell is said to keep the centre of the screen light and push less important elements to the edges. — [Medium/SWLH: Brawl Stars — what makes it great](https://medium.com/swlh/brawl-stars-what-makes-it-great-3861dfb169fb) (third-party analysis)

### Inferences
- A rule set an automated checker can test follows from the Riot material. (1) One element per effect should have clearly the highest value, opacity and saturation, the focal point. (2) Body values should sit in the mid range, with near-white allowed only briefly at impact. (3) Peak intensity should arrive early (within roughly the first 25% of life) and then decay non-linearly. (4) Total duration and lingering low-alpha layers should be minimised. These are translations of studio rules for a MOBA camera, not measured thresholds.
- "Screenshot looks busy, motion reads clearly" (the Brawl Stars observation) supports judging readability over time, not from a single frame.
- Telling effects apart by colour alone was not enough at Blizzard. A comparison against a reference should therefore weight silhouette/shape over hue.

### Gaps
- No primary text of the Riot VFX PDF could be fetched (it redirects; Wayback was blocked). Per-rule wording comes from secondary summaries.
- No Overwatch-specific VFX GDC talk content (numbers or rules) was retrieved. GDC Vault was not searched directly.
- No Supercell-authored talk or article on VFX readability was found.
- No source covered a greyscale "value check" of effects as studio practice, although it is widely assumed in the community.
- No published numeric guidance for small-screen readability (minimum on-screen size of a focal element, minimum contrast ratio against the background) was found for game VFX.

## Q2. Practical overdraw and particle budgets for mobile games

### Takeaway
Vendors give the cost model and tools (fill rate = pixels × shader cost × overdraw; transparency is the main cause; prefer opaque/unlit; cut particle count and size). They do not give a numeric overdraw ceiling. The only numeric budgets found are third-party rules of thumb: Niagara tick under 1 ms on mobile, 80–120 pixel-shader instructions recommended for mobile particles, and smoke/magic clouds easily hitting 5–20× overdraw.

### Cited Findings
- Frame budget: 60 fps leaves 16.66 ms per frame, 30 fps about 33.33 ms. Devices can exceed the budget briefly but not for long (thermal throttling). [Vendor guidance] — [Unity: Mobile game optimization tips part 2](https://unity.com/how-to/mobile-game-optimization-tips-part-2)
- "Rendering an object with transparency always uses more GPU resources than rendering an opaque object", especially when transparent objects stack. Use opaque materials whenever possible on mobile, and use Unlit (Opaque, half precision) where possible. To reduce overdraw, "reduce the number and/or size of particles". Full-screen post effects like glow "can dramatically slow down performance". Check overdraw with RenderDoc. [Vendor guidance] — [Unity: Mobile optimization tips part 2](https://unity.com/how-to/mobile-game-optimization-tips-part-2)
- Overlapping transparent elements (UI, particles, sprites) are the most common source of overdraw. Use the Overdraw draw mode in the editor. [Vendor guidance] — [Unity Manual: Optimizing graphics performance](https://docs.unity3d.com/Manual/OptimizingGraphicsPerformance.html)
- Older Unity mobile guide: "fillrate = screen pixels * shader complexity * overdraw". It flags "high density on large particles" as an overdraw problem. [Vendor guidance] — [Unity 2018.3 Manual: Practical guide to optimization for mobiles](https://docs.unity3d.com/2018.3/Documentation/Manual/MobileOptimisation.html)
- Unreal: the cost is layers of translucency × pixels covered × shader instructions. Remedies are fewer particles, fewer material instructions, and smaller particle scale ("fill less of the screen"). [Vendor guidance] — [Unreal 4.27: Particle optimization results](https://docs.unrealengine.com:443/4.27/en-US/RenderingAndGraphics/ParticleSystems/Optimization/Results)
- Niagara Effect Types can cull or scale systems once a global budget is exceeded, by distance, instance count and system count. On mobile the GPU is often the bottleneck, so CPU simulation may suit better. [Vendor guidance] — [Epic: Performance budgeting using Effect Types](https://dev.epicgames.com/documentation/unreal-engine/performance-budgeting-using-effect-types-in-niagara-for-unreal-engine); [Epic: Scalability and best practices for Niagara](https://dev.epicgames.com/documentation/en-us/unreal-engine/scalability-and-best-practices-for-niagara)
- Android: overdraw is "usually unnecessary, and it's best to eliminate it". The overdraw debug overlay uses blue = 1×, green = 2×, pink = 3×, red = 4+× (this is a visualisation legend, not a threshold). [Vendor guidance] — [Android: Reduce overdraw](https://developer.android.com/topic/performance/rendering/overdraw); [Amazon Vega: Avoid overdraw](https://developer.amazon.com/docs/vega/0.24/avoid-overdraw.html)
- Third-party UE5 tech-art handbook (numbers labelled "rough guidelines", no external source). Niagara tick time: Mobile/VR < 1 ms, PS4/XB1 < 1.5 ms, PS5/XSX < 2 ms. Pixel-shader instructions: mobile 80–120 recommended, 150–180 max. Smoke/magic clouds "can reach 5–20x overdraw easily". Large effects should keep materials to about 100–150 instructions. "A 300-instruction material on a tiny spark is fine; the same material on a full-screen smoke is a problem." Emitter costs: 1–5 emitters ≈ 0.3–0.6 ms CPU, 10–15 ≈ 0.8–1.2 ms, 30 ≈ 1.5–2.5 ms. GPU emitters pay off only at 1000+ particles. [Rule of thumb] — [Adam Komarowski, Unreal Tech Art book: VFX](https://adamkomarowski.github.io/unrealtechart/book/vfx/)
- Community advice: use masked/cutout materials where they look acceptable (e.g. a masked flame core with translucent edges) to cut overdraw. [Rule of thumb] — [Unreal forums: Particle shader optimization](https://forums.unrealengine.com/t/particle-shader-optimization/457551)

### Inferences
- Cost is coverage × layers × shader, not particle count alone. For a generated effect, the useful telemetry is screen-area-weighted transparent layer count over time (mean and peak overdraw in the effect's bounding region), plus particle count and emitter count. Few large soft sprites can cost more than many small ones.
- Riot's "keep FX short" readability rule and the overdraw cost model point the same way. Long low-alpha tails cost both clarity and fill rate.

### Gaps
- No vendor (Unity, Epic, Arm, Qualcomm, Apple) gives a numeric mobile overdraw ceiling (e.g. "≤ N× average over the screen"). Arm's Mali best-practices guide was not fetched.
- No published mobile per-effect particle-count budget from a studio was found. Any such number would be a guess.

## Q3. How practitioners review effects (frame strips, multiple frames over time, greyscale, silhouette, game speed and slow motion)

### Takeaway
Published review practice is thin and mostly qualitative. It covers checking in context (every map, against the base version), watching in slow motion to see when events happen, playing at game speed for readability, and outside feedback including non-gamers. No source found describes a formal greyscale or silhouette pass for VFX, even though both are common art-critique habits.

### Cited Findings
- Riot checks every skin on all maps for legibility and requires "clarity parity" with the base champion's effects. [Studio rule] — [Riot, Clarity in League](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)
- Slow-motion videos are "very helpful as it is possible to see when certain events in an effect take place". This applies both to studying reference footage and to reviewing your own work. [Rule of thumb] — [Creative Assembly: Creative Chronicles: VFX](https://creative-assembly.com/node/4446) (search snippet)
- View effects in slow motion when the engine allows it. Get feedback from artists, gamers and people who rarely play games. [Rule of thumb] — [80.lv: VFX for games in UE4](https://80.lv/articles/vfx-for-games-in-ue4/) (search snippet)
- More is not always better, and too many effects become noise. [Rule of thumb] — [itch.io: Satisfying player feedback with VFX and sound](https://itch.io/blog/1063213/satisfying-player-feedback-with-vfx-and-sound) (search snippet)
- Profile first and judge material cost by screen coverage. Use Shader Complexity / Quad Overdraw view modes and the Niagara Debug HUD. [Rule of thumb] — [Unreal Tech Art book: VFX](https://adamkomarowski.github.io/unrealtechart/book/vfx/)
- Brawl Stars "busy in screenshots, readable in play" shows a still frame can misjudge readability. [Opinion] — [orcz.com review](https://orcz.com/brawl-stars-review-is-this-the-best-quick-competitive-mobile-game/)

### Inferences
- A defensible review protocol built from these sources: (a) watch at game speed in context and on the target background(s); (b) watch slowed down to check the timing of anticipation, impact and dissipation; (c) look at a strip of frames at fixed times through the effect's life rather than one frame. The protocol is put together from these sources; no single source states it.
- Greyscale and silhouette checks are consistent with Riot's value and silhouette rules (mid-value bodies, sharp primary silhouette). They are inferred practice, not sourced.

### Gaps
- No primary source on flipbook/frame-strip review as a formal studio step.
- No source on a VFX greyscale/value pass or a binary-alpha silhouette pass.
- RealtimeVFX.com threads on critique practice were not retrieved.

## Q4. Methods for automated comparison of stochastic visuals (temporal averaging, multiple seeds, distribution statistics, histograms, SSIM limits)

### Takeaway
No source describes how VFX artists compare two random particle effects. The vision and graphics literature agrees that pixel-aligned metrics (MSE, PSNR, SSIM) suit aligned images, and that stochastic content is compared through statistics. Texture work uses Gram matrices, subband statistics and SIFID, all of which discard exact spatial position. Video work uses distribution distances (FVD, JEDi), which need many samples and are known to miss some temporal faults.

### Cited Findings
- SSIM compares local windows of luminance, contrast and structure between aligned images (Wang et al. 2004). [Research] — [Wikipedia: SSIM](https://en.wikipedia.org/wiki/Structural_similarity_index_measure)
- SSIM mainly captures local structure. Even multi-scale SSIM reflects only structure carried by nearby pixels. [Research] — [S3IM: Stochastic Structural SIMilarity (arXiv 2308.07032)](https://arxiv.org/pdf/2308.07032)
- Known SSIM failure modes: it may fit complex textures poorly and give high scores to misaligned images, stronger blur can raise similarity, and small local changes on uniform backgrounds are hard for it to catch. [Research] — [CSIM (arXiv 2410.01411)](https://arxiv.org/pdf/2410.01411)
- SSIM is not a true metric (it does not satisfy the triangle inequality). The same paper analyses its behaviour and limits. [Research] — [Understanding SSIM (arXiv 2006.13846)](https://arxiv.org/pdf/2006.13846)
- Texture-similarity measures (STSIM family) replace pixel comparison with subband statistics over a multiscale decomposition. This makes them tolerant to texture-preserving pixel differences, which SSIM is not. [Research] — [Content-adaptive non-parametric texture similarity measure (arXiv 1811.01980)](https://arxiv.org/pdf/1811.01980)
- The Gram matrix (feature-channel correlations) discards spatial information and gives a statistical description of a texture. It is the basis of exemplar texture synthesis and its losses. Because textures are stochastic, evaluation uses small kernels, and SIFID scores show high standard deviations at low resolution. [Research] — [GramGAN (arXiv 2006.16112)](https://arxiv.org/pdf/2006.16112)
- SIFID (single-image FID), LPIPS and DISTS, plus user studies, are the usual evaluation set in texture-synthesis papers. [Research] — [Geometry-aware auto-encoder for multi-texture synthesis (arXiv 2302.01616)](https://arxiv.org/pdf/2302.01616); [By-example synthesis of vector textures (arXiv 2501.13812)](https://arxiv.org/pdf/2501.13812)
- Caution: one 2026 preprint finds no correlation between how good the Gram texture representation is (against human-annotated clusters) and Brain-Score. Gram statistics may not track human perception well. [Research, preprint] — [arXiv 2604.01341](https://arxiv.org/html/2604.01341v1)
- FVD (video distribution distance) has three reported problems: I3D features are insensitive to some temporal distortions, it needs impractically large sample sizes for stable estimates, and it misses motion collapse. The proposed JEDi (MMD on V-JEPA features) is reported to stabilise with about 16% of the samples FVD needs. FVD is also sensitive to clip length, so papers fix the frame count. [Research] — [Beyond FVD (arXiv 2410.05203)](https://arxiv.org/html/2410.05203v2); [arXiv 2606.25344](https://arxiv.org/pdf/2606.25344)
- Seed handling in generative evaluation: one paper fixes a global seed and derives per-sample seeds by hashing so runs are reproducible. Another notes its bootstrap intervals reflect clip sampling, not seed variance. In practice seed variance is often left unreported. [Research] — [arXiv 2607.00525](https://arxiv.org/pdf/2607.00525); [arXiv 2611.07481](https://arxiv.org/pdf/2611.07481)

### Inferences (not sourced as VFX practice, derived from the findings above)
- Do not score a generated particle effect against a reference with per-frame SSIM/PSNR on single frames. Particle positions are random draws, so a perfect match of the rules gives low pixel similarity, while blur or misalignment can inflate SSIM.
- Compare statistics that are invariant to the particular random draw:
  - per time bin: alpha-coverage mask (silhouette) and its area, bounding extent, centroid and spread;
  - luminance/value histogram and peak value (Riot mid-value plus impact-spike rule);
  - hue/saturation histogram and dominant-hue ratio;
  - particle count and overdraw (layer count) curves;
  - timing landmarks: time to peak, peak duration, fade end (anticipation, impact, dissipation).
- Reduce randomness before comparing. Either average over time windows (temporal accumulation of alpha/luminance gives a "density field" per window), or average over several seeds and compare means with spreads (min/median/max). Count a difference only when it exceeds the seed-to-seed spread of the reference itself. This mirrors the FVD finding that small samples give unstable estimates.
- Emitter order and seed differences change which particle lands where, not the distributions above. They should not be reported as visual faults. Draw order of overlapping additive vs alpha-blended layers can change appearance, though, and needs a visual check.
- If a learned metric is used, prefer distribution or texture metrics (SIFID-like, Gram/STSIM-like, MMD on features) over aligned-image metrics. Remember their own limits: high variance at low resolution, weak correlation with perception in at least one study, and large sample requirements.

### Gaps
- No source describes how VFX or technical artists formally decide that two particle effects "match". No studio review rubric was found for it.
- No paper was found that evaluates metrics specifically for real-time particle effects or for game VFX similarity. The above is carried over from texture synthesis and video generation.
- No study of SSIM measured specifically on stochastic particle renders was found. The SSIM limits cited come from general image-quality and texture literature.
