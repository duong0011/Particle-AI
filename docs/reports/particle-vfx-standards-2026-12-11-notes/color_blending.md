# Colour and blending practice for real-time game particle VFX

Scope note: real-time games only. Each finding is labelled **[MATH]** (follows from the blend equation or
physics), **[DOC]** (engine/vendor documentation statement), or **[THUMB]** (artist rule of thumb / forum
practice). Items marked "(search snippet)" were seen only in a search-result summary, not in a fetched page;
treat them as weaker.

## 1. Additive vs alpha-blended vs premultiplied ("alpha-add") — which layers use which, and why

### Takeaway
Additive (`src*a + dst`) can only brighten, so it suits light-emitting layers (fire core, glow, sparks, magic) and
cannot draw dark smoke; alpha blend (`src*a + dst*(1-a)`) occludes, so it suits smoke, dust and anything that must
be darker than the background. Premultiplied alpha (`src + dst*(1-a)`, i.e. One/OneMinusSrcAlpha) is the
mathematically better general form: it filters correctly and lets one texture/material be part occluding, part
additive (alpha = 0 with non-zero RGB is pure additive).

### Cited Findings
- [DOC][MATH] Unity URP equations: Alpha `OutputRGB = SourceRGB*SourceAlpha + DestinationRGB*(1-SourceAlpha)`;
  Premultiply `OutputRGB = SourceRGBPremultiplied + DestinationRGB*(1-SourceAlpha)`; Additive
  `OutputRGB = SourceRGB*SourceAlpha + DestinationRGB`; Multiply `OutputRGB = SourceRGB*DestinationRGB` ("darker
  effect, like looking through coloured glass"; alpha < 1 blends toward white). — [Unity URP blending modes](https://docs.unity.com/en-us/engine/current/manual/materials-and-shaders/built-in/shaders-in-universalrp/reference/blending-modes)
- [DOC] Unity lists cost order fastest→slowest: Additive, Multiply, Premultiply, Alpha, and says overdraw may
  matter more than the blend mode, especially on mobile. In Additive, alpha only scales the source strength
  before adding. — [Unity URP blending modes](https://docs.unity.com/en-us/engine/current/manual/materials-and-shaders/built-in/shaders-in-universalrp/reference/blending-modes)
- [DOC] Unity: Premultiply "helps reduce artifacts that might appear at the edge of the overlap between opaque
  and transparent pixels". — [Unity URP blending modes](https://docs.unity.com/en-us/engine/current/manual/materials-and-shaders/built-in/shaders-in-universalrp/reference/blending-modes)
- [MATH] Premultiplied conversion: `rgb = rgb*a; a = a`. Without filtering it gives the same result as
  post-multiplied blending; with texture filtering/mipmaps it is correct where post-multiplied is not. NVIDIA's
  worked example: red (1,0,0,1) next to green with a = 0.1 averages to green 0.5 in a post-multiplied mip (far
  stronger than intended) vs green 0.05 premultiplied. — [NVIDIA, "Alpha blending: to pre or not to pre"](https://developer.nvidia.com/content/alpha-blending-pre-or-not-pre)
- [MATH] With premultiplied alpha, alpha = 0 gives pure additive and higher alpha gives normal transparency, so
  additive and blended particles can be drawn in one batch/atlas without render-state changes; premultiplied
  textures avoid dark/discoloured edge halos. Trade-off: lower relative RGB precision in integer formats.
  (search snippet) — [dtrebilco/PreMulAlpha (GitHub)](https://github.com/dtrebilco/PreMulAlpha); [Wikipedia: Alpha compositing](https://en.wikipedia.org/wiki/Alpha_compositing)
- [THUMB] RealtimeVFX practitioners: the "additive alpha blend" is blend `One OneMinusSrcAlpha`; in a
  premultiplied shader "black = Add, white = alpha-blend" — lowering alpha makes the particle more additive
  rather than invisible, so to fade it out you must also multiply vertex alpha into the emissive RGB. Plain
  additive in Shader Forge ignores opacity. Some use an "AddMul" shader with separate opacity and additive
  intensity controls. — [RealtimeVFX: Additive Alpha Blend in Unity?](https://realtimevfx.com/t/additive-alpha-blend-in-unity-shaderforge/2151)
- [THUMB] Same thread: alternative to pure additive is alpha-blended + emissive/HDR + bloom; or put a soft,
  saturated alpha-blended copy *under* the additive layer (technique attributed to Jason Keyser, Riot). —
  [RealtimeVFX thread](https://realtimevfx.com/t/additive-alpha-blend-in-unity-shaderforge/2151)
- [DOC] Unity six-way lit smoke uses standard alpha blending for semi-transparent smoke and lists additive as
  "ideal for light or glow effects"; emissive (fire glow inside smoke) is stored in a separate channel to
  control glow/colour at runtime. (search snippet) — [Unity blog: six-way lighting in VFX Graph](https://unity.com/blog/engine-platform/realistic-smoke-with-6-way-lighting-in-vfx-graph)
- [MATH][THUMB] Additive can only brighten; black smoke needs alpha, multiply or subtractive blending. Unity
  URP Particles Unlit offers subtractive for a "dark effect". (search snippet) — [Irrlicht forum: Dark smoke](https://irrlicht.sourceforge.io/forum/viewtopic.php?p=298909); [Unity URP Particles Unlit](https://docs.unity3d.com/Manual/urp/particles-unlit-shader.html)
- [THUMB] RealtimeVFX poster: with additive, darker colours disappear; suggested standard transparent blend with
  HDR values on glowing parts to keep saturation. (search snippet) — [RealtimeVFX: VFX graph colour intensity becomes white only](https://realtimevfx.com/t/vfx-graph-color-intensity-become-white-only/21679)

### Inferences
- Layer → blend default for an AI tuner: fire core / glow / sparks / embers / magic energy = additive (or
  premultiplied with alpha≈0); smoke / dust / soot / dark magic = alpha (or premultiplied with alpha≈rgb-occluding);
  heat-tinted "coloured glass" darkening = multiply. A layer that must read darker than its background must not
  be additive — no tint or opacity change can make an additive layer darken.
- On an additive layer, "opacity" and "brightness" are the same lever (alpha multiplies RGB before adding). On a
  premultiplied layer they are separate levers: alpha controls occlusion, RGB controls emitted light.
- When fading a premultiplied particle, scale RGB with alpha, or it turns into a lingering additive glow.

### Gaps
- Could not fetch Tom Forsyth's "Premultiplied alpha" post or Shawn Hargreaves' blog (page too large / not
  reached); the associativity/compositing argument is therefore cited only via NVIDIA and Wikipedia.
- No primary GDC source (Riot/Blizzard/Guerrilla) fetched that states which studio uses premultiplied
  "alpha-add" for which layers; the RealtimeVFX thread explicitly says League usage is unconfirmed.

## 2. Why stacked additive layers clip to white, and how to keep a saturated coloured core

### Takeaway
In LDR, each channel of an additive stack saturates independently at 1.0; the strongest channel clips first and the
weaker channels keep climbing, so hue drifts toward the secondary colour and then white. In HDR, the tonemapper
does the same thing deliberately (filmic/ACES roll bright colours to white, with hue skews). Artist fixes: lower
per-layer intensity/alpha, fewer overlapping particles, a saturated alpha-blended base under the additive glow,
colour ramps that keep white only in a small core, avoiding 100%-saturated colours, and engine-specific
tonemapper/gamut settings.

### Cited Findings
- [MATH] Additive equation `dst + src*a` (Unity doc above) is unbounded until written to an LDR target, where it
  clamps per channel. A Unity forum example shows a yellow flame over blue sky clipping to white. (search
  snippet) — [Unity URP blending modes](https://docs.unity.com/en-us/engine/current/manual/materials-and-shaders/built-in/shaders-in-universalrp/reference/blending-modes); [Babylon.js forum: Particle blend mode colours (whiteout)](https://forum.babylonjs.com/t/particle-blend-mode-colors-whiteout/4156)
- [DOC] Unreal filmic tonemapper: "if the final color is bright enough to start saturating the film / sensor, it
  will become white"; emissive power lightens colour rather than only intensifying it; the legacy tonemapper
  instead left bright areas "overly saturated", losing detail. Bloom keeps its primary colour and "is never
  overly saturated". — [Unreal: Color grading and the filmic tonemapper](https://dev.epicgames.com/documentation/unreal-engine/color-grading-and-the-filmic-tonemapper-in-unreal-engine)
- [DOC] Unreal "Blue Correction": electric blues shift toward violet in ACES; with correction "bright blue
  desaturates instead of going violet". Filmic defaults: Slope 0.88, Toe 0.55, Shoulder 0.26, Black Clip 0,
  White Clip 0.04; Exposure Bias +3 = 8× brighter. — [Unreal: filmic tonemapper](https://dev.epicgames.com/documentation/unreal-engine/color-grading-and-the-filmic-tonemapper-in-unreal-engine)
- [DOC/THUMB] ACES has a documented hue skew of the six primaries as brightness rises (red → orange → yellow →
  white); saturated colours shift from primaries to secondaries with luminance. AgX reported to keep hue more
  stable while rolling to white; Reinhard keeps highlights more saturated. UE forum: `r.HDR.Aces.GamutCompression 1`
  fixes violet shift in blue highlights; one answer: "avoid 100% saturated colors" in lights/materials. (search
  snippets; forum-level) — [StudioX ACES docs: highlights](https://sharktacos.github.io/OpenColorIO-configs/docs/highlight.html); [ACES Central: crushed colours from bright coloured lights](https://acescentral.com/knowledge-base-2/crushed-colors-caused-by-brightly-colored-lights/); [UE forum: over-exposed light colour](https://forums.unrealengine.com/t/over-exposured-light-color-is-calculated-wrong/99856)
- [THUMB] Saturation fixes from RealtimeVFX: soft, highly saturated layer under the additive layer; alpha-blended
  + emissive + HDR/bloom instead of pure additive; stack fewer, differently sized layers. —
  [RealtimeVFX: Additive Alpha Blend](https://realtimevfx.com/t/additive-alpha-blend-in-unity-shaderforge/2151)
- [THUMB] Anisoptera Games (Reassembly dev) HDR post: recommends premultiplied alpha; brightest/most saturated
  additive parts should go to white to read as brighter; a colour with a zero channel can never reach white when
  clamped per channel. (search snippet; page timed out on fetch) — [Anisoptera Games: HDR effects](https://www.anisopteragames.com/author/adanskin/page/8/)
- [THUMB] Riot-style guidance: save highest value spikes for the instant primary flash (impact/explosion core);
  body of the effect in mid-range values; avoid 0% black and 100% white. (secondary summary of Riot's VFX style
  guide) — [VFX Apprentice: 10 tips from the LoL VFX Style Guide](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips); [Riot Nexus: League's VFX style guide](https://nexus.leagueoflegends.com/en-us/2017/10/dev-leagues-vfx-style-guide/)

### Inferences
- [MATH, derived here] Worked LDR example: lime (0.5, 1.0, 0.2) added 3× at full alpha over black = (1.5, 3.0, 0.6)
  → clamped (1.0, 1.0, 0.6): green and red both cap, so the core reads pale yellow, not lime. The green channel
  caps after one layer; every further layer only raises R and B, i.e. desaturates. Keeping lime needs the *sum*
  of overlapping layers per pixel to stay ≤ 1 in the dominant channel, or a darker, more saturated tint (e.g.
  (0.15, 0.5, 0.05)) so several overlaps are needed before G clips and R/B stay low.
- Practical tuning order for a blown-out coloured core: (1) reduce overlap (count, size, spawn rate in the core);
  (2) lower per-layer alpha/intensity; (3) darken and saturate the tint (lower the non-dominant channels toward
  0 — they are what drives the drift to white); (4) move saturated body colour to an alpha/premultiplied layer and
  keep additive only for a small hot centre; (5) in HDR, cap emissive multipliers and check the tonemapper.
- A deliberately tiny white/near-white centre is consistent with practice (value hierarchy); a large white area is
  the failure mode.

### Gaps
- No source gave a numeric "max overlapping additive layers" or "max HDR intensity" for particles. Any such
  number would be a guess.
- Babylon.js-specific behaviour (the project's engine) was not researched beyond the forum snippet.

## 3. Fire colour ramps (physical) and stylised coloured-fire analogues; value hierarchy

### Takeaway
Physically, luminous flame colour comes from glowing soot (approximately blackbody): dull red → orange → yellow →
white as temperature rises, so the hottest (brightest) region is the lightest. VFX practice encodes this as a
grayscale heat/density mask remapped through a gradient (gradient map / LUT), which puts the lightest colour
where the mask is highest — the core. Stylised coloured fire follows the same value order with a different hue.

### Cited Findings
- [PHYSICS] Luminous flames emit from heated soot particles approximately as a blackbody; colour sequence red →
  orange → yellow → white with rising temperature; colour is only a rough temperature indicator (fuel chemistry,
  metal salts also tint). — [Wikipedia: Luminous flame](https://en.wikipedia.org/wiki/Luminous_flame); [Wikipedia: Flame](https://en.wikipedia.org/wiki/Flame)
- [PHYSICS, approximate] One chart: dull red 600–800 °C, orange 1,000–1,200 °C, white 1,400–1,600 °C; hottest
  flames bluish-white (~1,500 °C). Sources disagree on exact ranges. — [Sciencing](https://sciencing.com/colors-fire-hot-8631323.html); [Britannica](https://britannica.com/science/What-Color-Is-the-Hottest-Flame)
- [THUMB] Gradient mapping: remap a grayscale value (U) to a colour ramp; V can be driven by vertex colour or
  time; alpha can be remapped too. Benefits: colour variation without detail loss, consistent colour across
  flipbooks, fewer "5–10 colour over life nodes" to edit. Practitioners do alpha erosion in grayscale and apply
  the gradient last. Costs: hard to hit exact colours; dependent texture read is expensive on mobile, though a
  256×1 LUT fits cache. Riot (Shannon Berkes) moved away from lifetime gradient maps toward keyframed colour for
  speed. Texture tips: grayscale source in linear (not sRGB); 256-wide gradient = 256 levels; 1×256 avoids mips. —
  [RealtimeVFX: Particle gradient mapping](https://realtimevfx.com/t/particle-gradient-mapping/1952)
- [THUMB] Smaller white-to-yellow duplicates form the brighter middle of a fire. (search snippet) —
  [80.lv: Creating a flame burst effect in UE5](https://80.lv/articles/creating-a-flame-burst-effect-using-unreal-engine-5)
- [DOC] Houdini basic flame: volume density drives the colour ramp (high density → high colour). (offline
  renderer; cited only for the mechanism) — [Houdini basic flame](https://sidefx.com/docs/houdini/gallery/shop/vopmaterial/basicflame.html)
- [THUMB] Riot-derived guidance: primary elements high value, high opacity, sharp focal point; secondary
  elements lower value, lower opacity, blurrier; one dominant hue, complementary accent desaturated and small;
  leading edge/tip of a moving shape has the highest brightness and sharpest contrast; VFX get a higher
  saturation ceiling than environment art. — [VFX Apprentice](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)

### Inferences
- Realistic fire ramp (core → edge → end of life): near-white/pale yellow → yellow → orange → red → dark
  red/transparent, then hand off to smoke. Value falls monotonically outward and over lifetime.
- Stylised analogue (e.g. lime/green magic fire): keep the same *value* order but rotate hue: pale, slightly
  desaturated tint of the hue (or tiny white) at the core → saturated mid-value hue in the body → darker, more
  saturated (or hue-shifted toward a neighbour, e.g. green→teal/blue) at edges/end → alpha-blended dark tinted
  smoke. Saturation peaks in the body, not in the core, because the core is near the white end.
- Only the core is allowed near the top of the value range; body layers should sit mid-value so the core reads
  as the brightest.

### Gaps
- No primary studio source (GDC talk) giving exact ramp keys for stylised coloured fire was found.

## 4. Smoke visibility: alpha-blended, dark vs lit; colour of smoke for coloured fires; soft particles

### Takeaway
Smoke must be alpha-blended (or multiply/subtractive), never additive, because it has to occlude or darken. Lit
smoke (e.g. six-way lightmaps) is diffuse and reacts to scene light; fire glow inside smoke is handled as a
separate emissive term. Soft particles / depth fade remove hard intersection lines with geometry.

### Cited Findings
- [MATH] Additive only brightens, so dark smoke needs alpha, multiply or subtractive. Stacked dark pixels with
  partial alpha in normal alpha blending converge to a dark pixel (good for dense smoke). (search snippets) —
  [Irrlicht forum](https://irrlicht.sourceforge.io/forum/viewtopic.php?p=298909); [Babylon.js forum: particle colours](https://forum.babylonjs.com/t/particle-system-colors-do-not-seem-correct/5719)
- [DOC] Unity six-way lit smoke is treated as fully diffuse; coloured smoke can derive per-channel absorption
  from lightmaps or (cheapest) a simple multiply; fire glow stored as emissive in the alpha of lightmap B. (search
  snippets) — [Unity six-way lighting docs](https://docs.unity3d.com/Packages/com.unity.visualeffectgraph@17.6/manual/six-way-lighting.html); [Unity blog](https://unity.com/blog/engine-platform/realistic-smoke-with-6-way-lighting-in-vfx-graph)
- [DOC] Unity URP particles: Soft Particles with "Surface Fade" distance in world units; Camera Fading needs
  Transparent surface and the Depth Texture enabled. — [Unity URP Particles Unlit](https://docs.unity3d.com/Manual/urp/particles-unlit-shader.html)
- [DOC] Unreal DepthFade hides seams where translucent objects intersect opaque ones; FadeDistance is world
  space; only acts where a particle actually intersects opaque geometry. Forum reports: removes particle shadows
  (UE4-era bug), fails with some mobile settings. — [Unreal: Depth material expressions](https://dev.epicgames.com/documentation/unreal-engine/depth-material-expressions-in-unreal-engine); [UE forum: edges of particles in fire asset](https://forums.unrealengine.com/t/i-can-see-the-edges-of-particles-in-the-default-fire-asset-soft-particles/277918)
- [THUMB] Riot-derived: secondary elements (smoke, residue) use lower values, lower opacity and blurrier shapes
  so they don't compete with the primary. Don't stack too many alpha shapes. — [VFX Apprentice](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)

### Inferences
- Smoke for a coloured fire: a dark, low-saturation tint of the fire hue (or a hue-shifted neighbour) reads as
  "belonging" to the fire while staying darker than the flame; it must be darker than the fire's body to keep the
  value hierarchy, and darker or lighter than the *background* enough to be visible (pure-black smoke on a dark
  background vanishes; on light backgrounds dark alpha smoke reads strongly).
- If the engine/recipe has no lighting on smoke, fake the "lit by fire" look with a warmer/brighter tint near the
  base and darker tint as it rises (colour over life), not with additive blending.

### Gaps
- No numeric guidance found for smoke opacity or smoke-to-background contrast ratios.
- Babylon.js soft-particle support was not researched.

## 5. Overdraw budgets and fill-rate guidance (mobile/console)

### Takeaway
Transparent particles are fill-rate bound: cost scales with screen pixels covered × number of overlapping layers,
and overdraw (not blend mode) is usually the bottleneck, especially on mobile. Sources give levers (fewer/smaller
particles, trimmed geometry, cheaper shaders, distance LOD), but no authoritative public numeric overdraw budget
was found.

### Cited Findings
- [DOC] Unity: overdraw may matter more than blend mode, especially on mobile; Additive is the cheapest blend. —
  [Unity URP blending modes](https://docs.unity.com/en-us/engine/current/manual/materials-and-shaders/built-in/shaders-in-universalrp/reference/blending-modes)
- [DOC] Imagination (PowerVR): alpha-blended particle quads cause "a massive overdraw issue"; large on-screen
  particles matter even if few; measure overdraw in PVRTune and keep it as low as possible. Recommendations:
  reduce count; fit geometry to the texture's opaque shape (e.g. circular mesh for a smoke puff) so fully
  transparent texels don't cost fill; disable anisotropic filtering for distant particles. No numbers given. —
  [PowerVR: Optimal particle rendering](https://docs.imgtec.com/performance-guides/graphics-recommendations/html/topics/optimal-particle-rendering-on-powervr.html)
- [DOC] Arm (GDC 2026 blog): overdraw is one of the most common causes of fill-rate problems, worse on older/lower
  end devices. (search snippet) — [Arm community blog](https://developer.arm.com/community/arm-community-blogs/b/mobile-graphics-and-gaming-blog/posts/finding-and-fixing-hidden-performance-problems-in-mobile-games-with-arm-performance-studio)
- [MATH] Fill cost scales with area: a 100×100 px particle costs 4× the fill of a 50×50 px one; overlapping
  particles can draw a pixel 10–50 times. (search snippet; low-authority blog) — [bugnet.io: particle overdraw on mobile](https://bugnet.io/blog/how-to-fix-particle-overdraw-killing-mobile-performance)
- [THUMB] Azur Games lead VFX: budget by how many effects can be on screen simultaneously; larger particles raise
  overdraw. (search snippet; page 403 on fetch) — [PocketGamer.biz: VFX optimisation in midcore games](https://www.pocketgamer.biz/vfx-optimisation-in-midcore-games-commonly-overlooked-techniques-and-advanced-methods/)
- [DOC] Snap Lens Studio overdraw visualisation: set blend to Add and pixel colour to (0.1, 0.1, 0.1, 1) so
  brightness ≈ layer count (white ≈ 10 layers). Unreal docs list reducing particle screen scale as an overdraw
  lever. (search snippets) — [Snap: VFX graph optimization](https://developers.snap.com/lens-studio/features/graphics/particles/vfx-editor/vfx-graph-optimization); [Unreal 4.27 particle optimization](https://docs.unrealengine.com/4.27/en-US/RenderingAndGraphics/ParticleSystems/Optimization/Results)
- [THUMB] Riot-derived: lingering transparent layers make the GPU "repeatedly render overlapping transparent
  layers"; don't over-stack alpha shapes (also a readability problem). — [VFX Apprentice](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)

### Inferences
- The same lever fixes both blowout and fill cost: fewer, smaller overlapping particles in the core. A tuner that
  reduces overlap to rescue saturation also reduces overdraw.
- The Snap trick (add 0.1 per layer) is a usable, engine-agnostic way to measure per-pixel layer count; in this
  project's headless telemetry, an analogous metric would be particle overlap count, but that is a capability to
  check, not assume.

### Gaps
- No authoritative public numeric overdraw budget (e.g. "average N layers per pixel on mobile") was found from
  Unity, Epic, Arm, Imagination, Riot or Blizzard. Commonly quoted figures online are from low-authority blogs.
  Do not present a number as a standard.
- Unreal 4.27 optimization page and PocketGamer article returned 403; content known only from search snippets.
