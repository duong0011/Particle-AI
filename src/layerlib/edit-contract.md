# Editing one layer of a particle effect

You edit **one layer** (one Unity ParticleSystem) of an effect made of several layers. The other layers are locked:
code copies them unchanged, whatever you write. `context.md` describes the whole effect and where this layer sits in
it; `pictures/effect.png` is the whole effect and `pictures/layer.png` this layer alone (when present). Change what the
request asks for and keep everything else as it is. The engine is a Babylon.js re-implementation of Unity's Built-in
particle system, so the fields mean what they mean in Unity.

Only the files below are read back. Do not change `context.md`, `pictures/`, `CONTRACT.md` or `.check/`.

## layer.json

`{ "particleSystem": {...}, "renderer": {...}, "extra": {...} | null }`

- `particleSystem`: every module of the ParticleSystem by its Unity name (`main`, `emission`, `shape`,
  `colorOverLifetime`, `sizeOverLifetime`, `velocityOverLifetime`, `noise`, `textureSheetAnimation`, …). Booleans are
  0 / 1. A module that is `null` does not exist on this layer and cannot be added; a module with `"enabled": 0` can be
  turned on. Do not add or rename fields.
- MinMaxCurve: `{ mode: constant | twoConstants | curve | twoCurves, constantMin, constantMax, curveMultiplier,
  curveMin, curveMax }`. `constant` reads `constantMax`. Curve modes read the keys × `curveMultiplier`; a key is
  `{ time 0–1, value, inSlope, outSlope, tangentMode, leftMode, rightMode }` (0 for the last three is fine). `null`
  for a constant means Infinity.
- MinMaxGradient: `{ mode: color | twoColors | gradient | twoGradients | randomColor, colorMin, colorMax, gradientMin,
  gradientMax }`, colours `[r, g, b, a]` 0–1 (HDR above 1 allowed). A gradient is `{ mode: 0 blend | 1 fixed,
  colorKeys: [{ color: [r,g,b,a], time }], alphaKeys: [{ alpha, time }] }`, at most 8 keys each.
- Units: seconds, metres, degrees as radians in rotation fields, in the layer's own space. The effect then scales the
  whole layer by its `scale` (see context.md), so a size of 0.5 with scale 2 draws 1 m.
- Some enums: `main.simulationSpace` 0 local, 1 world; `main.scalingMode` 0 hierarchy, 1 local, 2 shape;
  `shape.shapeType` 0 sphere, 2 hemisphere, 4 cone, 5 box, 10 circle, 12 edge, 17 donut, 18 rectangle;
  `renderer.renderMode` 0 billboard, 1 stretched, 2 horizontal, 3 vertical, 4 mesh.
- `renderer`: the ParticleSystemRenderer (render mode, `lengthScale` / `velocityScale` for stretched, `sortingFudge`,
  `maxParticleSize` as a share of the screen, …). Its materials are in material.json.
- A particle whose shape must read (a star, a shuriken, a heart, a symbol) faces the camera: billboard
  (`renderMode` 0) with `renderer.alignment` 0 (view), or 3 (facing). Alignment 1 (world) or 2 (local) turns the quad
  with the layer's axes, so seen from the side it thins to a line. Spin it around z only (`rotationOverLifetime` with
  `separateAxes` 0, `startRotation3D` 0). Change the alignment only when the request wants particles that lie flat or
  turn in 3D.
- `extra`: the Luna particle patch's own settings for this layer (burst probability `bp`, ring buffer `rb`, sheet timing
  `tm`, curve wraps `cw`). Leave it unless you know you need it.

## material.json

`{ "materials": [ material | null, … ], "sprites": { file, rects, … } | null }`: one entry per renderer material slot,
in order (slot 0 draws the particles; a second slot, if any, is the trail material).

A material: `{ name, shader, renderQueue, floats, colors, textures, keywords }`

- `shader`: a folder under `shaders/` (see below). Several materials may share one.
- `floats`, `colors`: the shader's properties by name (`_TintColor`, `_Alpha`, …). A uniform of the GLSL with the same
  name reads them.
- `textures`: slot (`_MainTex`, …) → `{ "file": "<name>.png", "st": [scaleX, scaleY, offsetX, offsetY] }` or
  `{ "builtin": "Default-Particle" }` or `null`. The file is under `textures/`.

## textures/

PNG files (library textures may be JPEG; leave those as they are). `textures.json` holds per file the import settings:
`alphaUsage` (0 none: opaque, 1 the PNG's own alpha, 2 alpha from brightness), `mipmaps`, `wrapU` / `wrapV` (0 repeat,
1 clamp), `filterMode` (0 point, 1 bilinear).

A **new or changed texture** must be a PNG whose sides are powers of two, at most 1024 (256, 512 or 1024 square is
usual). To make one:

1. Generate it with your built-in image generation tool. Particle textures: the subject centred on a **pure black**
   background, soft edges that fade to black, nothing touching the borders, no text, no frame. A sprite sheet: an
   N × M grid of equal frames (and set `textureSheetAnimation`: `enabled` 1, `numTilesX`, `numTilesY`).
   Write the image prompt from the effect, not only from the subject: name the effect's style and colours
   (context.md), how its other layers are drawn (glowing, soft, painted, hand-drawn, … from the effect picture) and
   the blend (additive: light glowing on black). The texture must read as one more part of this effect. A user's
   reference picture gives the subject: describe its shape in words, do not hand the picture to the image tool to
   copy or edit. Report every image prompt you used in `imagePrompts`.
2. Copy the generated file (it is saved under `~/.codex/generated_images/…`) into `textures/` with a new name. Never
   overwrite a library texture another material might still want; give the new one its own name.
3. Resize it to a power of two with `python3` and PIL (installed), e.g. 512 × 512, and save it as PNG.
4. Alpha: for an additive shader black already adds nothing. For an alpha-blended one either set `"alphaUsage": 2` for
   the file in `textures.json` or write an RGBA PNG whose alpha is the brightness.
5. Point the material slot at the file.
6. Look at the final file (open the image) next to the effect picture. If it looks pasted in (a photo, a flat or
   dark solid object, a hard cut-out among soft glowing layers), generate it again with a better prompt.

Prefer a texture that is neutral (white / grey) when the colour comes from the particle colour (startColor,
colorOverLifetime); bake colour into the texture only when the request needs it. Neutral means bright where the
particle should show or glow: do not darken it to imitate a material (metal, wood, stone); the particle colour tints
it.

## shaders/<folder>/

`program.json`, `vertex.glsl`, `fragment.glsl`. You may edit a shader, or make a new folder (start from
`templates/additive` or `templates/alpha-blended`) and point the material's `shader` at it.

- **GLSL ES 1.0**: `attribute`, `varying`, `texture2D`, `gl_FragColor`; no `#version`, no `in` / `out`.
- Vertex inputs the engine fills: `in_POSITION` (world position), `in_COLOR` (particle colour), `in_TEXCOORD0` (uv;
  vec4 for some layouts), `in_TEXCOORD1`, `in_TEXCOORD2`, `in_NORMAL`, `in_TANGENT`. Nothing else.
- Varyings: same name and type in both stages (convention `xlv_<NAME>`).
- Uniforms the engine sets: `unity_MatrixVP`, `unity_MatrixV`, `unity_ObjectToWorld` (identity: positions are already
  in world space), `_Time` (t/20, t, 2t, 3t), `_SinTime`, `_CosTime`, `unity_DeltaTime`, `_WorldSpaceCameraPos`,
  `_ScreenParams`, `_ProjectionParams`, `_ZBufferParams`. `<tex>_ST` and `<tex>_TexelSize` follow the texture slot.
  Any other uniform reads the material's float / colour of that name, else the property's default in program.json.
- One `uniform sampler2D` per texture slot, with the slot's name.
- `program.json`: `shaderName` (use `Edit/<something>` for a new shader), `properties` (name → `{ type: Float | Range |
  Color | Vector | 2D, value: [...], texture?: "white" }`), `state`: `blend` `[src, dst]` as Unity BlendMode numbers
  (additive `[5, 1]` or `[1, 1]`, alpha blended `[5, 10]`, premultiplied `[1, 10]`; 0 Zero, 1 One, 5 SrcAlpha,
  10 OneMinusSrcAlpha), `zWrite` 0, `zTest` 4, `cull` 0. Keep `keywords`, `queue`, `grabTextures` as they are.
- Library shaders are long (Unity's includes): change only the part you need.

## Building a new layer

When the prompt says the effect needs a layer the library does not have, this layer is a stand-in: the library layer
that emits and moves most like it. Build the layer the prompt describes; nothing of the stand-in's look has to stay.

- **Texture first**: generate the particle's shape (a petal, a leaf, a raindrop…) as in "textures/" above. For variety
  (petals of a few shapes or angles) make a sheet of 2 × 2 or 4 × 4 frames and turn on `textureSheetAnimation` with a
  random start frame (`startFrame` twoConstants 0 … frames, `frameOverTime` constant 0) instead of an animation.
- **Material and shader**: point slot 0 at the new texture. Keep the stand-in's shader when its blend suits the look
  (a soft glow: additive; a solid shape that must read on a light background: alpha blended); else start a new folder
  from `templates/`.
- **Motion from the description**, not from the stand-in. Every module exists on every layer (`"enabled": 0` is off):
  turn on what the motion needs. Falling over an area: `shape` box (`shapeType` 5, its size in `scale`) or rectangle wide and
  above the effect (`position`), low `startSpeed`, `main.gravityModifier` small and positive; swaying: `noise` (low frequency, strength about the sway
  width) or `velocityOverLifetime` with curves; tumbling: `main.startRotationZ` twoConstants 0–2π and `rotationOverLifetime.z`;
  fade in and out: `colorOverLifetime` alpha keys; a sustained effect: `main.loop` 1, `main.prewarm` 1, emission by
  `emission.rateOverTime`.
- **Size and place**: context.md gives this layer's scale and the other layers' numbers; size the particles and the
  emitter so that, once scaled, they sit with the others as the prompt says.
- **Measure**: run the check and read speed, lifetime, alive, height and width against the description (a gentle fall
  of about 1 m/s, a curtain 3 m wide…); adjust until they match.

Say in `summary` what the new layer draws and how it moves, with the measured numbers.

## Before you finish

Run the check and fix everything it reports until it prints `OK`:

```
{{CHECK}}
```

It reads the files back the way the effect will (unknown fields, wrong types, texture sizes, GLSL conventions). The
shader is compiled for real only in the browser afterwards; if it fails you get the compiler's message in a next round.

It is also your measuring tool. Once the files are valid it runs the layer in the engine and prints, before → after
and as the effect draws it (its scale applied): particle size, speed, max lifetime, particles alive, height, width
and particle colour (start colour × colour over lifetime; textures and shaders are not measured). Run it whenever you
want the numbers, not only at the end. When the request asks for something measurable ("slower", "twice as big",
"lasts longer", "denser"), change the settings, run the check, read the numbers and adjust until they show the change
asked for; say the measured before → after in your summary. A number that changed when the request did not ask for it
is a side effect: fix it unless it is needed.

Your final answer is the JSON report: `summary` (English, what changed and why, as the user will read it),
`changed` (files), `notes` (English: anything you could not do as asked; empty if nothing). Write every text
field in English, even when the request is in another language.
