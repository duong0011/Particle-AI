# Reference: Real Fire (sustained burning fire)

A looping campfire-style flame from the Particles Library app (ParticlePower), read on 2026-12-09. It is used in many
`hb_creative_xp_hero` playables. The effect comes from a third-party pack (AllIn1VfxToolkit demo). As with
`references/fire-explosion/`, this repo keeps pointers and the layer table only; the prefab, materials, shaders and
textures stay in the library.

- Library: ParticlePower, `ps_id` `e07dd69edaa0`, name `Real Fire`, kind creative, origin ThirdParty.
- Library caption (the library's label, not checked against a picture): "A small orange flame flickers beneath a
  rising plume of dark smoke." Labels: flame, smoke, fire, orange, yellow, environment.
- Origin: `hb_creative_xp_hero`, branch `playable012` @ `6dbaf0b5ec`,
  `Assets/_ThirdParty/VFXs/AllIn1VfxToolkit/Demo & Assets/Demo/Prefabs/Real Fire.prefab`, Unity 2023.2.20f1.
- Library pack: `~/Library/Application Support/ParticlePower/packs/e07dd69edaa0.ppk` (zstd; a JSON header, then the
  files in order).
- `target.json` holds the parameter checks that `npm run refscore` runs against a recipe.

## How the numbers were read

- From the prefab's Unity YAML (5 ParticleSystem + 5 ParticleSystemRenderer) and the 6 materials.
- `Fire` is rotated −90° about X, so its local +Z is world +Y (up). The four other systems are its children with
  identity rotation, so they emit up as well. Heights below = child position + shape position along local Z.
- Every system: simulation space local, scaling mode Hierarchy, transform scale 1.
- Not read: the shaders' look (noise scroll, UV distortion, colour grading, grab-pass distortion) beyond the material
  keywords and textures named below. **No rendered picture or clip** of the effect is kept here.

## Layers (recipe terms: metres, seconds, Y up)

| Layer | Loop / prewarm | Emission | Life s | Speed m/s | Size m | Emits from | Render |
|---|---|---|---|---|---|---|---|
| Fire (flame core) | loop 5 s, prewarm | rate 7 | 0.4–0.7 | 0–0.2 | 1.2 wide × 1–1.5 tall; size curve 0.83 → 0.76 | cone angle 0, radius ≈ 0, height 0.4 | billboard, additive (One One); flame texture 2×2 sheet, random tile; start rotation ±10° |
| Glow | loop 1 s, no prewarm | burst 1 per cycle | 1 | 0 | 1.3; size 1 → 0.89 → 0.96 → 1 | height 0.02, no shape | billboard, additive; red colour ramp, soft particle |
| FireSparks | loop 2 s, prewarm | rate 20 × curve (0.36 → 0.92 → 0.45 → 0.36) + burst 5 | 1–1.6 | 1–2 | 0.05–0.07 × 1.3, shrinking to 0.25 | cone 20.8°, radius 0.35, height 0.48 | billboard, additive (One OneMinusSrcAlpha); spark texture; spin ±1500°/s |
| Smoke | loop 5 s, prewarm | rate 6 | 1–1.5 | 2–3 | 2–4; size curve 0.37 → 1 | cone 23.75°, radius 0.2, height 0.89 | billboard, premultiplied (One OneMinusSrcAlpha), material alpha 0.075; smoke texture 2×2 sheet; start rotation 0–360°; drawn behind the fire (sorting fudge −10) |
| DistortionSmoke | loop 5 s, prewarm | rate 10 | 1.5–3 | 2–3 | 2–3; size curve 0.62 → 1 | cone 18.6°, radius 0.2, height 1 | screen distortion (grab pass) only: no colour of its own |

Colour and opacity over life:

| Layer | Start colour | Colour over life | Opacity over life |
|---|---|---|---|
| Fire | random #FF8B00–#FFF700 | white (keeps the start colour) | 0 → 0.71 (t 0.45) → 0 |
| Glow | white | white | 0.78 / 0.67 / 0.78 / 0.67 / 0.78 at t 0, 0.21, 0.55, 0.76, 1 |
| FireSparks | random #FF7F00–#FFC900 | white → white (0.48) → #3B00AF (0.88) | 0 → 1 (0.2) → 0.75 (0.41) → 0 (0.42–0.46) → 0.6 → 0 |
| Smoke | random #CCCCCC–#FFFFFF | white | 0.04 → 0.79 (0.19) → 0.86 (0.48) → 0 |
| DistortionSmoke | white | #54B1D8 → #1C004F | 0.04 → 0.67 (0.33) → 0.86 (0.59) → 0 |

## What recipe 0.2.0 can and cannot express

- Can: every rate, lifetime, speed, cone, size range, rotation, spin, opacity curve, looping, prewarm and emission
  height above.
- Cannot: the flame and smoke textures and their 2×2 sheets, the shaders, a size that differs per axis (the flame is
  taller than wide), an emission-rate curve, premultiplied blending, the screen distortion. The checks in
  `target.json` leave these out, except that a recipe must **not** draw the distortion layer as a visible one.
