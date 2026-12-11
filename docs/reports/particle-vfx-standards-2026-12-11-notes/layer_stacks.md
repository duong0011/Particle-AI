# Layer stacks for real-time fire, sustained flames, explosions and magic/energy VFX

Scope note: real-time games only. Each finding below has a source URL. Numbers are labelled one of three ways:
**[tutorial value]** is a concrete parameter from an official or tutorial setup (one artist's working value, not a standard);
**[rule of thumb from X]** is practitioner advice; **[measured]** is a value someone actually observed or measured.
Sources were read in full unless marked "(search snippet only)". Overall, public practitioner sources are rich in *which*
layers to use and *in what order*. They are poor in *numeric ratios* between layers. Most breakdowns (80.lv, RealtimeVFX)
explicitly omit counts, sizes and lifetimes, so many numbers an AI would want are gaps rather than findings.

---

## 1. Which layers practitioners use for sustained stylized fire vs fire explosion vs magic flame, and the job of each

### Takeaway
Sources agree on the core stack. A sustained fire is a flame body (often several flame emitters), plus embers or sparks,
smoke, a glow or light layer, and optionally heat distortion. An explosion is a time-staged stack: shockwave or light
filler, a 2–3 frame flash, a burst core or fireball, a burst ring, sparks, smoke that lasts the whole effect, and
debris and dust. Magic flames reuse the fire stack and add an overexposed core, small particles and trails, plus a
bright core glow. Riot's style guide frames every layer as "primary" (the gameplay read) or "secondary" (flavour).

### Cited Findings
**Sustained fire / campfire / torch**
- Erik Forsström's UE4 campfire uses **14 emitters**: 6 fire, 3 ember, 1 heat distortion, 2 smoke and 2 light. Four of
  the fire emitters spawn from parts of a skeletal-mesh "rig" of the fire. It uses 6 shaders: flames, smoke, embers,
  heat distortion, burning wood (emissive flicker mask) and fake shadows (a texture that moves to imitate firelight).
  **[measured from one shipped portfolio piece]** — [80.lv: Creating a Campfire VFX in UE4](https://80.lv/articles/creating-a-campfire-vfx-in-ue4)
- In the same piece, particles "spawn invisible and fade in very quickly to avoid popping". Embers are "a square
  gradient with cloud noise that flickers" via a sine curve. Heat-distortion refraction fades over life from 1.1 to 1.0.
  — [80.lv campfire](https://80.lv/articles/creating-a-campfire-vfx-in-ue4)
- A stylized Zelda-style campfire (Unity) is split into **3 elements**: "Fire embers", "Camp fire" (main body) and
  "Smoke". — [RealtimeVFX: Stylized Zelda camp fire breakdown](https://realtimevfx.com/t/stylized-zelda-camp-fire-breakdown/9613)
- Undertone FX's commercial fire pack (David Johnson) builds on a filmed-fire flipbook base and adds "fire licks",
  glow/light, "popping embers (high-particle-count GPU particles)", smoke, distortion and ember bursts. The primary fire
  texture is "Fresneled out, so it disappears when looking straight down on it". Emissive gets "overdrive so it's nice
  and bright and glowy". Phase randomization keeps flipbook particles out of sync. — [80.lv: Creating a VFX fire pack for Unity & Unreal](https://80.lv/articles/creating-a-vfx-fire-pack-for-unity-unreal-engine/)
- Floyd Bishop's campfire sketch used a separate emitter for hot embers and sparks, camera bloom for the glow, and
  animated emission on the logs and burn pit (search snippet only). — [RealtimeVFX Sketch #10: Floyd Bishop](https://realtimevfx.com/t/sketch-10-floyd-bishop/4230)
- Bruno Afonseca's campfire made the **center glow** with a material function (an XYZ position plus a falloff
  distance) instead of a particle. Smoke was kept minimal, and blob shadows were faked at contact points (search
  snippet only). — [RealtimeVFX: Bruno Afonseca Sketch #48](https://realtimevfx.com/t/bruno-afonseca-sketch-48/19028/24)
- A UE brazier showcase lists its layers as flame, embers, small flames, glow and smoke (search snippet only). —
  [Epic forum: Fire Forest stylized fires](https://forums.unrealengine.com/t/fire-forest-stylized-fires-vfx/2598779)
- Unity Learn's fire challenge treats fire as flames, smoke and sparks, each built as its own particle system (search
  snippet only). — [Unity Learn: Challenge: Creating Fire with Particle Systems](https://learn.unity.com/tutorial/challenge-creating-fire-with-particle-systems)

**Fire explosion**
- Atif's Overwatch-inspired frag-launcher explosion has **18 layers in 6 groups**: shockwave, smoke, instant flash,
  burst ring, burst core and sparks. Each group's job:
  - The shockwave fires first and "provides background light", acting as a light filler for the flash.
  - Dark brown smoke fills the back of the explosion and lasts to the end.
  - The instant flash is the initial blast.
  - The burst core is high-velocity particles with heavy drag that slow to nearly a stop before fading, textured to
    read as burning gas.
  - The burst ring moves outward while dissolving. It has no flipbook, only a soft-edged shader mask.
  - There are two spark types, one with trails and one with stretched sprites.

  — [RealtimeVFX: Stylized Frag Launcher Explosion breakdown](https://realtimevfx.com/t/stylized-frag-launcher-explosion-overwatch-inspiration-breakdown-posted/1894?page=2)
- In an explosion critique, cEssex says a fireball should not spawn already round. He advises a spikier smoke or dirt
  flipbook "to break up the uniform roundness of the core fireball", plus "small/high frequency/crispy elements"
  (debris and dust) that raise perceived resolution. Ground dust should "linger on the ground and just coat the ground
  with a thin haze". — [RealtimeVFX: Looking for feedback on Explosion VFX](https://realtimevfx.com/t/looking-for-feedback-on-explosion-vfx/29528)
- Laura Legras's LoL-inspired UE5 effect runs in four phases: build-up, launch, projectile and impact.
  - The build-up has inward-moving shapes that gather into a "ball of energy".
  - The launch is a small explosion "larger than the buildup but smaller than the impact".
  - The impact has a star that shrinks from big to small, an expanding Fresnel "light bubble", and dark emissive
    particles inside for contrast. Larger spheres with a panning texture act as smoke and dust that "break the round
    silhouette".
  - A dark star spawns right after the main stars disappear, to add dissipation.

  — [80.lv: Creating League of Legends-inspired explosion VFX with UE5](https://80.lv/articles/creating-league-of-legends-inspired-explosion-vfx-with-ue5)
- Simon Trümpler's analysis of the Star Wars Battlefront II explosion: "There are two flipbooks for the same
  smoke/explosion". The alpha of the first is the smoke transparency, and the alpha of the second "contains the emissive
  fire part". The fire is drawn as a separate particle over the smoke, and "The effect consists of more single particles
  than one would think". — [simonschreibt.de: Battlefront II Layered Explosion](https://simonschreibt.de/gat/battlefront-ii-layered-explosion/)

**Magic / energy flame**
- Evgeny Starostin's Unity magic fire (80.lv) builds it in steps:
  - one base flame shape, assembled into a sprite with 4 variations;
  - a simple fire particle system with a dissolve shader;
  - "To make the fire magical, I prepared two copies of the emitter and slightly changed the size of the particles";
  - "a few new emitters with overexposure, small particles, and trails";
  - a noise-shader "leak" mesh and extra particles that use the same fire material with different behaviour.

  — [80.lv: Breakdown: Magic Fire Effect in Unity](https://80.lv/articles/breakdown-magic-fire-effect-in-unity)
- A Godforge (Hellhades) breakdown adds "a second particle system" for "a bright core glow, giving the impression of
  intense, concentrated energy", plus a bright central flash as the focal point (search snippet only). —
  [Hellhades: Godforge Guan Yu's Radiance VFX](https://hellhades.com/godforge/news/godforge-how-guan-yus-radiance-vfx-was-brought-to-life/)
- An asset-pack listing names a fire-magic stack of procedural flames, simulated bursts, lit smoke, embers, sparks,
  heat shimmer and "shells of flame" (search snippet only, commercial listing). — [Epic forum: Mythforge Games Fire Magic VFX](https://forums.unrealengine.com/t/mythforge-games-fire-magic-vfx/2855802)

**Primary vs secondary layering (Riot / League of Legends style guide, via VFX Apprentice summary)**
- **Primary** elements carry the gameplay signal and hitbox: "high color values, clear silhouettes, high opacity, and a
  sharp focal point". **Secondary** elements add flavour: "lower color values, decreased opacity", simpler blurred
  shapes and subtle movement. — [VFX Apprentice: 10 Design Tips from the League of Legends VFX Style Guide](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)
- "Don't stack or layer too many alpha shapes", and avoid contradictory shapes. — [VFX Apprentice LoL tips](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)
- Value: avoid "0% pure black or 100% pure white". Paint the core body in mid-range values, and "reserve the highest
  value spikes for the instantaneous primary flash". **[rule of thumb from Riot via VFX Apprentice]** — [VFX Apprentice LoL tips](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)
- Colour: use a dominant-to-submissive ratio for complementary hues. The accent hue is desaturated and limited to small
  highlights or low-frequency secondary particles (no numeric ratio given). — [VFX Apprentice LoL tips](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)
- The original Riot style guide PDF on nexus.leagueoflegends.com now redirects to the homepage, so I could not verify
  these points against the primary source. Riot's own Art Edu VFX page states there is "no standard way to build a
  visual effect" and stresses restraint and gameplay clarity. — [Riot Art Edu: Visual Effects](https://www.riotgames.com/en/artedu/visual-effects); [Riot Dev: VFX style guide post](https://nexus.leagueoflegends.com/en-us/2017/10/dev-leagues-vfx-style-guide/)

### Inferences
- A practical canonical **sustained fire** stack, consistent with every breakdown above:
  1. Flame body: 1–6 flame emitters, usually flipbook or noise-masked sprites. This is the primary layer.
  2. Glow: a soft additive sprite, a light, or a material falloff at the base.
  3. Embers: small, flickering, rising.
  4. Smoke: secondary, low value, often minimal in stylized work.
  5. Optional heat distortion, burning-fuel emissive and fake light or shadow on the ground.
- **Magic flame** = the same stack, with the hue changed, an extra overexposed (white-hot) core and glow layer, and
  "small particles + trails" in place of realistic smoke (Starostin, Godforge). The flame body may be duplicated at a
  slightly different size for density.
- **Explosion** = a phase-ordered stack, not a looped one. The flash is the only element allowed to hit peak value. The
  fireball must have a broken silhouette. Smoke and ground dust are the longest-lived layers.

### Gaps
- No public primary source (GDC talk transcript, studio doc) giving a full numeric layer list for a shipped game's
  campfire or torch was found. Riot, Blizzard (Overwatch), Naughty Dog and Bungie GDC talks were not accessible as text
  in this session.
- No source specific to green or arcane flame that differs structurally from fire was found. The "magic = fire +
  overexposed core + trails" structure rests on one 80.lv article and two snippets.

---

## 2. Size ratios, counts, lifetimes and start offsets between layers

### Takeaway
Hard numbers exist mostly as single-tutorial parameter values (Epic and Unity docs, Kodeco) and a handful of timing
rules: flash 1–3 frames, layer offsets of 2–3 frames, smoke lasting the whole effect, and the impact peaking within the
first quarter of the effect's life. **No source gives an explicit glow-to-core or smoke-to-flame size ratio.** The
ratios below can only be derived from tutorial values and should be treated as weak.

### Cited Findings
**Timing and start offsets (explosions / bursts)**
- Flash: "The instant flash literally lasts about 2-3 frames". Layers differ only slightly in start time, but "had to
  be set apart literally by 2-3 number of frames to get the right feel". Order: shockwave first; smoke "pretty much
  right from the beginning" until the end; burst core and sparks together; burst ring expands outward; sparks die
  "slightly after the Burst Ring dies". **[measured by the author on his own effect]** — [RealtimeVFX: Frag Launcher breakdown](https://realtimevfx.com/t/stylized-frag-launcher-explosion-overwatch-inspiration-breakdown-posted/1894?page=2)
- Flash spikes should last "1-2 frames", be bright enough for bloom, and spawn "from the exact same spot". Avoid "an
  odd delay after the flash to when fireball comes out", and "tighten up the timing so they are closer together".
  **[rule of thumb from cEssex, RealtimeVFX]** — [RealtimeVFX: Looking for feedback on Explosion VFX](https://realtimevfx.com/t/looking-for-feedback-on-explosion-vfx/29528)
- Riot's three-stage lifetime is anticipation/cast, then impact/pop, then dissipation. The impact should be "fully
  activating within the first quarter of the effect's lifespan". "Linear timing curves" are discouraged, and effects
  should not linger. **[rule of thumb from Riot via VFX Apprentice]** — [VFX Apprentice LoL tips](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)
- The explosion fireball "scales up really fast but then slows down" and is "super bright for a couple of frames but then
  turns darker". A common fix is a shorter lifetime. **[rule of thumb from Limeslushie, RealtimeVFX]** — [RealtimeVFX: How do I make my timing better?](https://realtimevfx.com/t/how-do-i-make-my-timing-better/17547)
- GameDev.net's particle explosion tutorial suggests a flash of about 0.2 s and sparks of about 0.5–1.5 s (search snippet
  only; the page returned 403). — [GameDev.net: Make a particle explosion effect](https://gamedev.net/articles/visual-arts/make-a-particle-explosion-effect-r2701)
- Shockwave: "The shockwave is too fast to be visible", and making it visible "looks very gamey". Instead, animate the
  *spawn radius* with a curve so smoke and dust are "kicked up as the expanding shockwave passes by". Those sprites
  "linger in position and drift" with slight outward velocity and heavy drag. — [RealtimeVFX explosion feedback](https://realtimevfx.com/t/looking-for-feedback-on-explosion-vfx/29528)
- Ground dust: start it at "50% size and fade it in really quickly". **[rule of thumb from cEssex]** — [RealtimeVFX explosion feedback](https://realtimevfx.com/t/looking-for-feedback-on-explosion-vfx/29528)
- Slow the flipbook of the spiky early smoke "so your eye has enough time to read the shape" (a speed curve on the
  flipbook). Increase lifetime randomization on the big fireball sprites so some burn out faster. — [RealtimeVFX explosion feedback](https://realtimevfx.com/t/looking-for-feedback-on-explosion-vfx/29528)

**Sparks: size, count, lifetime**
- "I tend to make my sparks fairly small, only a few pixels big". Use "one leader spark that is emitting secondary
  (short lived) sparks", with a cone-shaped spread and more speed randomization. Secondary sparks should inherit the
  parent's velocity. **[rule of thumb from cEssex]** — [RealtimeVFX explosion feedback](https://realtimevfx.com/t/looking-for-feedback-on-explosion-vfx/29528)
- Epic's official Niagara sparks tutorial **[tutorial value]**, all in UE units (cm):
  - Radial sparks: spawn rate **500/s**, lifetime **0.2–0.7 s**, sprite size **0.25 × 0.5**, spawn sphere radius **2**,
    velocity Z **300–500** (XY −100…90), gravity Z **−4500**, drag **1.7**, sprites stretched by speed (Y ×3–6).
  - Spark burst (core glow-flash): spawn rate 50, lifetime **0.2 s**, sprite size **10–30 × 10–25**, scaled 1–3.5 ×
    2.5–5.
  - Accompanying smoke: spawn rate **20/s**, lifetime **2–3 s**, size **20–40**, velocity Z 25–35, acceleration Z 20,
    grey 0.3.

  — [Epic: How to create a sparks effect in Niagara](https://dev.epicgames.com/documentation/en-us/unreal-engine/how-to-create-a-sparks-effect-in-niagara-for-unreal-engine)
- Debris: "Never just spawn them in a sphere and use a point force". Spawn clumps in cone bursts, with "the majority
  of the force … directed upwards at about a 45 degree cone". — [RealtimeVFX explosion feedback](https://realtimevfx.com/t/looking-for-feedback-on-explosion-vfx/29528)

**Sustained flame and smoke values (single tutorials)**
- Epic's official smoke tutorial **[tutorial value]**:
  - spawn rate **50/s**, lifetime **2–3 s**, sprite size **75–200** (random so sprites overlap);
  - spawn sphere radius **64**, velocity Z **50–200**, acceleration Z **500**;
  - an 8×8 (64-frame) flipbook.

  — [Epic: How to create a smoke effect using sprite particles in Niagara](https://dev.epicgames.com/documentation/en-us/unreal-engine/how-to-create-a-smoke-effect-using-sprite-particles-in-niagara-for-unreal-engine)
- Epic's AT12 fire trap **[tutorial value]**:
  - one lightweight fire emitter, spawn rate **20/s** (blueprint default 10), lifetime **5 s**;
  - a Plane spawn shape **100 × 100**, velocity Z **5–10**, sprite size scale **5–8**;
  - a 6×6 SubUV flipbook, velocity-aligned sprites;
  - material: Translucent, Unlit, depth fade **60**.

  — [Epic: AT12 Adding visual effects to your game](https://dev.epicgames.com/documentation/unreal-engine/at12-adding-visual-effects-to-your-game?lang=en-US)
- Kodeco's Unity torch flame **[tutorial value]**: looping, start lifetime **4 s** ("ensures the flame won't be too
  tall"), start speed **0.75** ("slower and denser"), emission rate **15/s**, shape radius **0.2** so flames start inside
  the fuel holder, and Size over Lifetime enabled to taper the flame. — [Kodeco: Introduction to Unity Particle Systems](https://www.kodeco.com/138-introduction-to-unity-particle-systems)
  (the rate, radius and size-over-lifetime values come from a search summary of pages 2–4, which I could not fetch)
- Unity Learn fire challenge **[tutorial value]**: duration about 10, start speed 0, start size about 2, rate over time
  about **1/s**, circle shape radius **0.1**, world space (search snippet only). This is the "few large particles" end of
  the spectrum. — [Unity Learn fire challenge](https://learn.unity.com/tutorial/challenge-creating-fire-with-particle-systems)
- Kodeco's explosion **[tutorial value]**: start lifetime **0.7 s**, start speed 10, start size 2, a burst rather than a
  rate, non-looping (search snippet only). — [Kodeco: Introduction to Unity Particle Systems](https://www.kodeco.com/138-introduction-to-unity-particle-systems)

**Density / overlap**
- "You want just enough sprites for coverage" without heavy overlap, so each sprite stays readable. Avoid a "big
  difference in texel density between the elements". — [RealtimeVFX explosion feedback](https://realtimevfx.com/t/looking-for-feedback-on-explosion-vfx/29528)
- Many large, mostly transparent particles cost overdraw "even though there is no visual gain". One small particle per
  dust flake is cheaper (forum discussion in Trümpler's sketchbook; search snippet only). — [RealtimeVFX: Simon Trümpler VFX sketchbook](https://realtimevfx.com/t/simon-trumpler-vfx-sketchbook/4177?page=6)

### Inferences (derived, NOT stated by sources: flag as hypotheses)
- From Epic's sparks tutorial: radial spark sprite (0.25–0.5) to smoke sprite (20–40) is about **1:80**, and spark
  lifetime (0.2–0.7 s) to smoke lifetime (2–3 s) is about **1:4 to 1:10**. From the frag-launcher breakdown, smoke lives
  for the whole effect while the flash lives 2–3 frames (about 0.03–0.05 s at 60 fps). Together these support the
  ordering **flash < sparks < burst core/fireball < smoke** in lifetime. Exact ratios are not standardized.
- Spark count to smoke count in Epic's tutorial is 500:20, about **25:1**. Sparks are the high-count, tiny layer, and
  smoke and flame are low-count, large layers. This matches Undertone's "high-particle-count GPU" embers.
- An AI rule consistent with the sources: the explosion flash and fireball start at t=0 within 1–3 frames of each
  other. The shockwave or light filler starts at or before the flash. Sparks start with the burst core and die slightly
  after the burst ring. Smoke starts within the first few frames and outlives everything. Ground dust starts at 50% size
  and fades in fast. The peak should occur within the first ~25% of the effect's lifetime (Riot).
- Glow vs core size: no source quantifies it (see Gaps). One defensible approach is to treat glow as a secondary,
  lower-value, lower-opacity, simpler-shaped layer (Riot primary/secondary rule), sized to frame the core rather than
  compete with it. Any ratio such as "glow ≈ 2–3× core" would be an unsourced guess.

### Gaps
- **No source gives glow:core, smoke:flame, or ember:flame size ratios.** This was searched specifically; none was
  found in RealtimeVFX, 80.lv, Epic or Unity docs, or Riot summaries.
- No source gives ember count, rate or lifetime for a campfire or torch (Undertone only says "high-particle-count").
- The Overwatch GDC talks and Riot style guide PDF were not retrievable as text. The Riot PDF URL now redirects.
- The PC Gamer article "How great game explosions are made" loaded without body text, so its developer quotes are
  unverified. The GameDev.net explosion tutorial returned 403.

---

## 3. Where each layer sits, and draw order/sorting between additive and alpha layers

### Takeaway
Placement guidance is mostly qualitative:
- Flames spawn from the fuel and are kept inside it with a small spawn radius.
- Smoke fills the back of an explosion and rises above a fire.
- Glow is a central, base-anchored falloff.
- Dust hugs the ground.
- Debris goes up in a ~45° cone.

For sorting, additive layers are order-independent. Problems come from alpha-blended smoke. The practitioner fixes are:
- merge emitters so their draw order is fixed;
- use sort priority or camera offset;
- use a sprite that turns from fire into smoke over its life;
- use premultiplied alpha so additive fire and alpha smoke share one sorted draw call.

### Cited Findings
**Placement**
- The torch flame emitter sits on the fuel container. A small spawn radius "ensures the flames will start inside the fuel
  holder of the torch" (radius part from a search summary). — [Kodeco: Introduction to Unity Particle Systems](https://www.kodeco.com/138-introduction-to-unity-particle-systems)
- Campfire flames spawn from points on a skeletal mesh fitted to the logs, so flames emerge from the fuel, not from a
  single point. — [80.lv campfire](https://80.lv/articles/creating-a-campfire-vfx-in-ue4)
- The center glow is placed at an XYZ point with a falloff distance (a material function, not a particle) (search snippet
  only). — [RealtimeVFX: Bruno Afonseca Sketch #48](https://realtimevfx.com/t/bruno-afonseca-sketch-48/19028/24)
- In explosions, dark smoke "fills the back of the explosion". — [RealtimeVFX: Frag Launcher breakdown](https://realtimevfx.com/t/stylized-frag-launcher-explosion-overwatch-inspiration-breakdown-posted/1894?page=2)
- Debris and smoke favour an upward ~45° cone. Ground dust lingers as a "thin haze" on the ground. Smoke should be lit
  "brighter on the top of the sprite and darker on the bottom". Render a side view to check the "mushroom cloud/rolling
  of the smoke". — [RealtimeVFX explosion feedback](https://realtimevfx.com/t/looking-for-feedback-on-explosion-vfx/29528)
- In Battlefront II the emissive fire is a separate particle placed exactly over the matching smoke particle ("If you
  take the emissive fire part and put it on top of the smoke, it fits perfectly"). — [simonschreibt.de: Battlefront II Layered Explosion](https://simonschreibt.de/gat/battlefront-ii-layered-explosion/)
- Undertone fades the primary fire with a Fresnel term so it vanishes when seen from directly above, and adds "fire
  licks" so it reads in 3D. — [80.lv fire pack](https://80.lv/articles/creating-a-vfx-fire-pack-for-unity-unreal-engine/)

**Draw order / sorting**
- "Translucent sort ordering problems like this are super common". "masked, modulate and additive dont have this
  problem due to how they're added to the frame". Recommended fixes (tharlevfx):
  - Translucent Sort Priority, which is "probably safer than just moving the emitters";
  - merging into one emitter so "emitters on the right draw in front of emitters on the left";
  - a single sprite that "starts out as fire and then becomes smoke over it's lifetime".

  Per-emitter sort mode (oldest first, closest to camera) is "not actually what you need to fix this problem". Camera
  offset per emitter is also used. — [RealtimeVFX: Opacity problems when layering FX](https://realtimevfx.com/t/opacity-problems-when-layering-fx/786)
- With depth writes off, additive particles don't obscure each other, so "with additive blending though, the order isn't
  important" (search snippet only). — [Microsoft: Alpha Blending, Part 2](https://learn.microsoft.com/en-us/archive/blogs/etayrien/alpha-blending-part-2)
- Premultiplied alpha lets ADDITIVE and OVER blending mix in one draw call. The canonical use case is an explosion with
  additive fire and non-additive smoke intermixed in one sorted system (search snippet only). — [NVIDIA: Transparency or Translucency Rendering](https://developer.nvidia.com/content/transparency-or-translucency-rendering)
- Particles in different systems cannot be sorted against each other because they are separate draw calls. Use render
  order or sorting layers instead (Unity) (search snippet only). — [Unity Discussions: VFX Graph Sorting Order](https://discussions.unity.com/t/vfx-graph-sorting-order/750060)
- A stylized campfire deliberately "avoided translucent materials" (search summary of the 80.lv article). — [80.lv campfire](https://80.lv/articles/creating-a-campfire-vfx-in-ue4)
- Epic's tutorial fire material is Translucent/Unlit with Depth Fade 60, which softens intersections with geometry.
  Undertone uses "depth fade noise" against clipping. — [Epic AT12](https://dev.epicgames.com/documentation/unreal-engine/at12-adding-visual-effects-to-your-game?lang=en-US); [80.lv fire pack](https://80.lv/articles/creating-a-vfx-fire-pack-for-unity-unreal-engine/)

### Inferences
- A rule an AI can apply:
  - Alpha-blended smoke is the only layer whose order matters. Draw it **behind** the emissive and additive layers.
    Explosion: smoke "fills the back". Battlefront: fire laid on top of smoke.
  - Additive glow, flame, sparks and embers can be drawn in any order among themselves.
  - When smoke and fire must interleave in depth, use one emitter with a fire-to-smoke lifetime transition, or
    premultiplied alpha. Do not rely on per-emitter sort mode.
- Placement defaults consistent with the sources:
  - flame spawns at the fuel and inside it (small radius);
  - glow is anchored at the base or center;
  - embers and sparks come from the flame body or base;
  - smoke rises from above the flame, or behind it in explosions;
  - ground dust sits at ground level.

  "Embers from the base" and "smoke from the tip" are consistent with these breakdowns, but **no source states them
  explicitly**.

### Gaps
- No source gives an explicit placement rule such as "glow at base" or "smoke starts at the flame tip" with distances.
- Overwatch, League and Bungie engine-specific sorting conventions (e.g. sort-priority bands per layer type) were not
  found in public text.

---

## 4. Typical particle counts and emission rates for a sustained flame (few large flipbook quads vs many small particles)

### Takeaway
Real-time sustained flames are built from **few, large, flipbook-animated quads**: about 1–20 particles per second with
multi-second lifetimes, so only a handful to a few dozen are alive at once. Detail comes from flipbooks, noise masks and
several layered emitters. **High counts are reserved for embers and sparks** (GPU particles, hundreds per second). Smoke
sits in between (tens per second). Overdraw from large overlapping transparent quads, not raw count, is the main cost.

### Cited Findings
- Epic fire trap: **20 particles/s × 5 s lifetime**, so about 100 live sprites on a 100 × 100 plane, with a 6×6
  flipbook. **[tutorial value]** — [Epic AT12](https://dev.epicgames.com/documentation/unreal-engine/at12-adding-visual-effects-to-your-game?lang=en-US)
- Kodeco torch: **15/s × 4 s**, so about 60 live sprites. **[tutorial value]** (rate from a search summary) — [Kodeco: Introduction to Unity Particle Systems](https://www.kodeco.com/138-introduction-to-unity-particle-systems)
- Unity Learn fire challenge: **about 1/s**, start size about 2, zero speed: a very sparse, large-quad flame
  **[tutorial value]** (search snippet only). — [Unity Learn fire challenge](https://learn.unity.com/tutorial/challenge-creating-fire-with-particle-systems)
- Epic smoke: **50/s × 2–3 s**, so about 100–150 live sprites, sized 75–200. Epic spark smoke: **20/s × 2–3 s**.
  **[tutorial value]** — [Epic smoke tutorial](https://dev.epicgames.com/documentation/en-us/unreal-engine/how-to-create-a-smoke-effect-using-sprite-particles-in-niagara-for-unreal-engine); [Epic sparks tutorial](https://dev.epicgames.com/documentation/en-us/unreal-engine/how-to-create-a-sparks-effect-in-niagara-for-unreal-engine)
- Epic radial sparks: **500/s × 0.2–0.7 s**, so about 100–350 live tiny sprites. **[tutorial value]** — [Epic sparks tutorial](https://dev.epicgames.com/documentation/en-us/unreal-engine/how-to-create-a-sparks-effect-in-niagara-for-unreal-engine)
- Undertone embers are "high-particle-count GPU particles". Ember bursts cause a CPU spike because they "spawn a lot of
  particles in a single frame". The flame base is a filmed flipbook packed "in rows and columns in a single 4k texture",
  with 4 variants per fire. Texture memory is about 300 MB at full resolution, about 75 MB capped at 2k or with 1–2
  variants, and about 19 MB with both **[measured by the vendor]**. — [80.lv fire pack](https://80.lv/articles/creating-a-vfx-fire-pack-for-unity-unreal-engine/)
- Campfire: 6 fire emitters plus 3 ember emitters plus 2 smoke emitters. The author spreads *emitter variety* rather than
  raising particle count. — [80.lv campfire](https://80.lv/articles/creating-a-campfire-vfx-in-ue4)
- Flipbook resolution trade-off: a 2048² flipbook with 8×8 = 64 frames gives 256 px per frame. Motion-vector
  interpolation lets a 6×6 grid (32 frames in the author's example) replace an 11×11 (121-frame) one at "close to double
  the resolution per frame". **[measured by author]** — [Lorenzo HS: Creating optimized, convincing explosions for UE5](https://loronsodev.github.io/posts/explosion-fx)
- Overdraw trade-off: large mostly transparent sprites cost overdraw without visual gain, so prefer small particles for
  fine detail (search snippet only). — [RealtimeVFX: Simon Trümpler VFX sketchbook](https://realtimevfx.com/t/simon-trumpler-vfx-sketchbook/4177?page=6)
- "Just enough sprites for coverage" without heavy overlap. — [RealtimeVFX explosion feedback](https://realtimevfx.com/t/looking-for-feedback-on-explosion-vfx/29528)
- Riot: effects should not linger, because lingering particles cause overdraw costs and clutter. — [VFX Apprentice LoL tips](https://www.vfxapprentice.com/blog/10-league-of-legends-vfx-design-tips)

### Inferences
- Live-particle budget implied by the tutorial values (rate × lifetime, steady state; hypothesis, not a standard):
  - flame body: about 5–100 large flipbook quads per emitter;
  - smoke: about 40–150 large quads;
  - sparks and embers: about 100–350 tiny quads.

  The spark-to-flame ratio by count is high (roughly 3–25×), and the reverse holds by size.
- For an AI assembler, "few large flipbook quads" is the default for the flame body and smoke, and "many small
  particles" is the default for embers, sparks and glints. A flame built from many tiny particles would contradict
  every source here.

### Gaps
- No shipped-game profiling numbers (e.g. "a torch in game X uses N particles") were found publicly.
- No source states ember rates or lifetimes for a sustained campfire or torch.
- Glint layers (tiny star-shaped sparkles) are only mentioned qualitatively. The flickering star particles in Legras's
  impact alternate light and dark values. No count or size was given ([80.lv LoL explosion](https://80.lv/articles/creating-league-of-legends-inspired-explosion-vfx-with-ue5)).
