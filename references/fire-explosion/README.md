# References: stylized fire explosion

Four fire explosions from Supercent's own shipped playables, found in the Playable Studio Asset Library on
2026-12-08 (`playable-asset-finder`: searches `explosion`, `explode`, `fire`, `boom`, `blast`, kind vfx, every game).
Internal company assets: use them as references inside the company; files are not copied into this repo, only
pointers (library id, repo, Unity path, commit).

What a reference here is, and is not:
- The layer tables come from the library's JSON reading of each Unity prefab (`approximate: true` in the library):
  delays, lifetimes, speeds, sizes, bursts, shapes, render modes, materials and colour-over-life keys. Values are
  Unity units of each game and ignore transform scale, so compare timing and layer structure, not absolute sizes.
- There is **no rendered picture or clip** of these effects yet. Library thumbnails are the main texture, not the
  effect. Rendered frames need Unity, or a converter from the library reading to this preview (not built).
- Target camera and context: mobile playables, game camera unknown per effect. Reviews in this repo use the preview's
  camera (Unity default view: from −Z, FOV 40°, 15° down; background black until D11, mid grey #474747 since).

Read the tables again with `python3 -I references/fire-explosion/summarize.py <library file>`; the library files are listed with each entry
(`<Playable Studio>` = `~/Library/Application Support/Playable Studio`).

## R1. explosion_stylized_Fire · XP Hero

- Library id `5c4d21b9d7c5`; search caption (library label of its picture, not checked): Red spark splatter over a dark grey smoke base, fire explosion
- Origin: `luna_devilhunter` `unity_project/luna_devilhunter/Assets/Supercent/XPHero/Playable024/Prefabs/FX/explosion_stylized_Fire.prefab`
- Used in XP Hero playable 24: branch `playable024` @ `839a4150fe`
- Used in XP Hero playable 34: branch `playable034` @ `b8b3bc8f3c`
- Used in XP Hero playable 35: branch `playable035` @ `a82389e8e7`
- Library file: `<Playable Studio>/cache/generations/assets/16/luna_devilhunter/files/5c4d21b9d7c5.json`
- Textures: `explodedecal`, `smoke_d`, `explode`

| layer | delay s | life s | speed | size | emission | shape | render | material | colour over life |
|---|---|---|---|---|---|---|---|---|---|
| fire_floaters | 0.05 | 0.1–1 | 2–3 | 0.1–0.12 | burst 10 @0s, burst 10 @0.05s | sphere | billboard | fire_additive | 0.00:#FFCB53 0.21:#E20600 1.00:#FF6700 / α 0.00:1.00 0.21:1.00 0.75:0.78 1.00:0.39 |
| inner_fire | 0 | 0.1–0.4 | 5–15 | 3–4 | burst 8 @0s, burst 6 @0.1s, burst 5 @0.2s | cone | billboard | fire_additive | 0.00:#FFCB53 0.21:#E20600 1.00:#FF6700 / α 0.00:1.00 0.21:1.00 0.75:0.78 1.00:0.39 |
| decal_heatedStrike | 0.05 | 2.5 | 0 | 6 | burst 1 @0s | sphere | billboard | decal_mobile_explode_additive | 0.00:#FFFFFF 0.12:#FF8D2F 0.43:#FF150B 1.00:#FF9F32 / α 0.01:1.00 0.55:0.95 0.79:0.30 1.00:0.00 |
| explosion_stylized_Fire | 0 | 0.05 | 0 | 1 | - | point | billboard | - | - |
| circularSmoke_component | 0.05 | 0.6–2 | 15–25 | 0.8–1.2 | burst 35 @0s | cone | billboard | cartoonSmoke_mobile_alphaBlend | 0.00:#FFCB53 0.10:#E20600 1.00:#FF6700 / α 0.00:1.00 0.10:1.00 0.46:1.00 0.99:0.00 |
| decal | 0 | 3 | 0 | 5 | burst 1 @0s | sphere | billboard | decal_alphaBlend | 0.00:#FFFFFF 1.00:#FFFFFF / α 0.00:1.00 0.89:1.00 1.00:0.00 |
| decals_group_component | 0 | 5 | 5 | 1 | rate 10/s | point | billboard | - | - |

## R2. explosion_stylized_small_originalFire · Smash Down

- Library id `4a785d7e9070`; search caption (library label of its picture, not checked): orange glow with flying orange chunks
- Origin: `luna_smashdown` `unity_project/luna_smashdown/Assets/Supercent/SmashDown/Main/Prefabs/Fx/Regacy/explosion_stylized_small_originalFire.prefab`
- Used in Smash Down playable 2: branch `playable002` @ `f3ff643f20`
- Used in Smash Down playable 3: branch `playable003` @ `21b0f49b2b`
- Used in Smash Down playable 4: branch `playable004` @ `f1aab904cd`
- Used in Smash Down playable 6: branch `playable006` @ `12a2d676f2`
- Used in Smash Down playable 11: branch `playable011` @ `bdd3de8fc7`
- Library file: `<Playable Studio>/cache/generations/assets/16/luna_smashdown/files/4a785d7e9070.json`
- Textures: `flarespark_New`, `T_FX_Fire`, `fire`, `circle`, `Common_Glow_Circle_White`

| layer | delay s | life s | speed | size | emission | shape | render | material | colour over life |
|---|---|---|---|---|---|---|---|---|---|
| sphereFlash | 0 | 0.28 | 0 | 2.8 | burst 1 @0s | box | mesh | empty_additive | 0.00:#FFFFFF 0.38:#FFCB5A 1.00:#FF4804 / α 0.00:1.00 0.42:1.00 1.00:0.00 |
| flarespikes | 0 | 0.3 | 0 | 0.05 | burst 1–2 @0s | sphere | mesh | flarespark_additive | 0.00:#FFFFFF 1.00:#FFAE00 / α 0.00:1.00 0.75:1.00 1.00:0.00 |
| fire_floaters | 0.05 | 0.1–1 | 2–3 | 0.04–0.04 | burst 3 @0s, burst 3 @0.05s | hemisphere | stretched | M_FX_Fire_Add | 0.00:#FFFADF 0.26:#FFDE23 0.48:#FF9500 0.74:#FF1300 1.00:#411C00 / α 0.00:1.00 1.00:1.00 |
| flarespikes_delayed | 0 | 0.2–0.2 | 0 | 0.05 | burst 1–2 @0s | sphere | mesh | flarespark_additive | 0.00:#FFFFFF 0.36:#FFD448 0.85:#FF0000 / α 0.00:1.00 0.53:1.00 0.75:0.86 1.00:0.00 |
| inner_fire | 0 | 0.1–0.4 | 11.32–12.4 | 0.6–1.4 | burst 4 @0s, burst 3 @0.1s, burst 2 @0.2s | cone | billboard | fire_additive | 0.00:#FFFFFF 0.16:#FFDA3F 0.52:#FF8700 1.00:#FF0300 / α 0.00:1.00 1.00:1.00 |
| circle | 0 | 0.4 | 0 | 25 | burst 1 @0s | box | mesh | circle_glow_legacy | 0.00:#FFFFFF 0.14:#FFD64F 0.61:#FF2B2B / α 0.00:1.00 0.61:1.00 1.00:0.00 |
| explosion_stylized_small_originalFire | 0 | 0.05 | 0 | 1 | - | point | billboard | - | - |
| fireballlamp | 0 | 0.25 | 0 | 7 | burst 1 @0s | box | 5 | hardBall_additive | 0.00:#FFFFFF 0.06:#FFFB67 0.19:#FF4F00 / α 0.00:1.00 0.21:1.00 1.00:0.00 |

## R3. Canon_Impact_Explode · XP Hero

- Library id `151fa33456fb`; search caption (library label of its picture, not checked): yellow fiery explosion with spiky light rays
- Origin: `luna_devilhunter` `unity_project/luna_devilhunter/Assets/Supercent/DevilHunter/Playable033/Prefabs/FX/Canon_Impact_Explode.prefab`
- Used in XP Hero playable 36: branch `VN/playable036` @ `32218a4f54`
- Library file: `<Playable Studio>/cache/generations/assets/16/luna_devilhunter/files/151fa33456fb.json`
- Textures: `ring`, `Glow`, `Fire_03`, `MainColor 1`, `Common_Glow_Circle_White`, `PolygonParticles_Sparkle`, `magic_orb2`, `lightray3`, `Smoke9`, `Impact11`, `circle`, `cloud_2x2_soft`, `Circle2`

| layer | delay s | life s | speed | size | emission | shape | render | material | colour over life |
|---|---|---|---|---|---|---|---|---|---|
| PathCell | 0 | 1.1–1.6 | 5–15 | 1–2 | burst 5–10 @0s | cone | mesh | - | 0.00:#FFFFFF 0.20:#181926 / α 0.00:1.00 1.00:1.00 |
| EndlDesbis | 0 | 0.5–1 | 3–10 | 0.1–0.3 | burst 30 @0s | hemisphere | billboard | - | - |
| ShockWave | 0 | 0.4 | 0 | 4 | burst 1 @0s | point | billboard | M_Ring | 0.00:#FFFFFF 1.00:#FFFFFF / α 0.24:1.00 0.57:0.25 1.00:0.00 |
| SideTrails | 0 | 0.1 | -0.01 | 0.6 | burst 1 @0.1s | hemisphere | stretched | - | - |
| PathStones | 0 | 1.5–2 | 5–15 | 0.1–0.25 | burst 10–15 @0s | cone | billboard | - | - |
| Sparks | 0 | 0.4–1 | 3–20 | 0.05–0.2 | burst 35 @0.0001s | hemisphere | billboard | fire | - |
| Canon_Impact_Explode | 0 | 0.5 | 0.5 | 1–2 | burst 1 @0s, burst 4 @0s | hemisphere | billboard | - | 0.36:#FFFFFF 0.88:#802C00 / α 0.00:0.00 0.21:1.00 0.82:1.00 1.00:0.00 |
| Glow | 0 | 1 | 0 | 6 | burst 1 @0s | box | billboard | - | 0.00:#FFFFFF 1.00:#FFFFFF / α 0.00:0.00 0.10:1.00 0.32:0.90 0.55:0.57 0.76:0.25 1.00:0.00 |
| Crater | 0 | 1 | 0 | 4.5 | burst 1 @0.1s | box | billboard | - | 0.00:#FFFFFF 0.40:#FFF97C 0.90:#FFCE6D / α 0.00:0.00 0.02:1.00 0.58:0.97 0.78:0.32 1.00:0.00 |
| DarkSmoke | 0 | 0.6 | 0.5 | 1–1 | burst 1 @0s | hemisphere | billboard | - | 0.00:#FFFFFF 1.00:#FFFFFF / α 0.00:0.00 0.21:1.00 0.82:1.00 1.00:0.00 |
| WaveColored | 0 | 0.3 | 0 | 3 | burst 1 @0s | point | mesh | - | - |
| Stones | 0 | 1.5–2 | 3–5 | 0.1–0.3 | burst 4–10 @0s | cone | mesh | MAINColor | - |
| GlowSphere | 0 | 0.3 | 0 | 3 | burst 1 @0s | point | billboard | glow1_ADD | 0.00:#FFFFFF 1.00:#FFFFFF / α 0.00:1.00 0.53:1.00 1.00:0.00 |
| xShapeImpact | 0 | 0.5 | 0 | 6 | burst 1 @0s | point | billboard | PolygonParticleFX_Sparkle | 0.00:#FFFFFF 1.00:#FFFFFF / α 0.00:1.00 0.53:1.00 1.00:0.00 |
| LateEmbers | 0.05 | 1–3 | 0.4–2 | 0.05–0.2 | burst 5–8 @0s | cone | billboard | magic_orb2_ADD | 0.00:#FFFFFF 1.00:#FFFFFF / α 0.00:1.00 0.22:1.00 1.00:0.00 |
| LightRays | 0 | 0.2–0.4 | 0.1–0.2 | 0.25–0.35 | burst 3–10 @0s | hemisphere | stretched | lightray3_ADD | 0.00:#FFFFFF 1.00:#FFFFFF / α 0.00:0.00 0.13:1.00 0.46:1.00 1.00:0.00 |
| LateSmoke | 0 | 1.5–2 | 0–1.19241 | 0.6–1.7 | burst 5–9 @0s | cone | billboard | M_Smoke | 0.00:#FFFFFF 1.00:#FFFFFF / α 0.00:1.00 0.31:1.00 1.00:0.00 |
| Burnmark | 0.1 | 1.5 | 0 | 5 | burst 1 @0s | point | billboard | M_Impact | 0.00:#000000 1.00:#000000 / α 0.00:0.00 0.18:1.00 0.57:1.00 1.00:0.00 |
| ShockwaveDistortion | 0 | 0.15 | 0 | 6.5 | burst 1 @0s | point | horizontal | - | 0.00:#FFFFFF 1.00:#FFFFFF / α 0.00:1.00 0.23:1.00 1.00:0.00 |
| Sparks | 0 | 0.25–0.5 | 5–20 | 0.15–0.2 | burst 15 @0s | cone | stretched | circle_AB | 0.31:#FFFFFF 0.83:#FF2500 / α 0.00:0.00 0.11:1.00 0.68:1.00 1.00:0.00 |
| SmokeSide | 0 | 0.6–1 | 2–3 | 1–1.3 | burst 12 @0s | cone | billboard | M_Smoke | 0.10:#521800 0.27:#222222 / α 0.00:0.59 1.00:0.00 |
| SmokeTop | 0 | 0.6–1.2 | 2–5 | 1.3–1.5 | burst 3 @0s | cone | billboard | cloud_2x2_soft_AB | 0.10:#521800 0.25:#1D1D1D / α 0.00:0.59 1.00:0.00 |
| Glow | 0 | 0.45 | 0 | 5 | burst 1 @0s | point | horizontal | glow1_ADD | 0.00:#FFF7BD 0.23:#FF8F00 0.41:#FF8800 0.79:#FF1C00 / α 0.17:1.00 1.00:0.00 |
| SmokeFlame | 0 | 0.4–1 | 3–5 | 1.2–2 | burst 5 @0s | cone | billboard | M_Smoke | 0.11:#FFDC69 0.34:#FF7C00 0.70:#FF3300 / α 0.00:0.00 0.22:1.00 0.43:1.00 1.00:0.00 |
| Shockwave | 0 | 0.6 | 0 | 6 | burst 1 @0s | point | billboard | M_Shockwave | 0.44:#FFE4B1 0.79:#FF2F00 / α 0.00:0.00 0.14:0.58 1.00:0.00 |

## R4. GrenadeExplosionFire 1 · Pizza Ready

- Library id `cb980806fd72`; search caption (library label of its picture, not checked): orange-red fire explosion with a bright white core
- Origin: `luna_pizza` `unity_project/luna_pizza/Assets/Supercent/PizzaReady/Creative/Pizza Hunt/VFX/Hit Splash/GrenadeExplosionFire 1.prefab`
- Used in Pizza Ready creative: branch `creative/pizza_hunt` @ `34d43adda7`
- Used in Pizza Ready creative: branch `creative/pizza_hunt_physic` @ `b0f2816264`
- Used in Pizza Ready creative: branch `creative/pizza_pulling` @ `6693fec6f9`
- Library file: `<Playable Studio>/cache/generations/assets/16/luna_pizza/files/cb980806fd72.json`
- Textures: `cloud_2x2_soft`, `glow1`

| layer | delay s | life s | speed | size | emission | shape | render | material | colour over life |
|---|---|---|---|---|---|---|---|---|---|
| Smoke | 0 | 0.5–0.8 | 1–21 | 1–1.3 | burst 11 @0s | cone | billboard | fries_effect | 0.00:#FFCE00 0.59:#3E4556 / α 0.00:1.00 0.90:1.00 1.00:0.00 |
| Glow | 0 | 0.2 | 0 | 6 | burst 1 @0s | point | billboard | glow1_ADD | 0.00:#FFE269 0.49:#FF8600 1.00:#FF3A00 / α 0.00:1.00 1.00:0.00 |
| Fire | 0 | 0.22–0.3 | 0.1 | 2–2.5 | burst 2 @0s | cone | stretched | - | 0.29:#FFFFFF 0.65:#FFE331 1.00:#FF5100 / α 0.00:1.00 0.95:1.00 |
| Sparks | 0 | 0.2–0.4 | 10–35 | 0.06 | burst 25 @0s | cone | stretched | - | 0.00:#FFFFFF 0.49:#FFFF00 1.00:#FF7500 / α 0.00:1.00 0.83:1.00 |
| GrenadeExplosionFire 1 | 0 | 0.4–0.8 | 8–11 | 0.85–1.1 | burst 14 @0s | circle | billboard | fries_effect | 0.00:#FFCE00 0.59:#3E4556 / α 0.00:1.00 0.90:1.00 1.00:0.00 |

## What the four have in common (read from the tables, not yet a rule)

- Everything starts at 0–0.1 s: the layers differ by lifetime and speed more than by start delay.
- A large, short additive glow or flash at the start: 0.05–0.45 s (sphereFlash, fireballlamp, Glow, GlowSphere).
- Fast fire puffs with short lives (0.1–0.4 s) emitted in 2–3 bursts 0.1 s apart (`inner_fire`), or one burst.
- Sparks are often stretched, fast (10–35), short-lived (0.2–1 s).
- Smoke is alpha-blended, cartoon smoke texture, 0.5–2 s, sometimes tinted from fire colour to dark grey.
- Several use shapes this recipe format cannot express: shockwave rings, decals, mesh flashes, flipbook textures.
