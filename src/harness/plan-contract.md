## This step: plan the layers, not the recipe

For this request, do not write the recipe yet. Answer with a layer plan as JSON that matches the response schema. The
user will review and edit the plan, then the recipe will be written from it in the format above.

- One layer = one emitter with one visual job. Never give one layer two jobs (for example bright fire and dark smoke).
- Use as few layers as the request needs: a small accent may need 1–2 layers, a hero effect 3–5, never more than 8.
- role: primary = the main read of the effect, most of the visual weight; secondary = support and contrast around or
  behind it; tertiary = small detail accents.
- id: slug (a-z, 0-9, _ -), unique; it becomes the emitter id.
- type: the kind of layer, from the layer types listed in the layer guide when one is given (flash, energy-core,
  gas-puffs, smoke, sparks, embers, debris, shockwave, glints, stream); "other" only when none fits. The recipe for
  each layer is later written with the guide entry of its type, so pick the closest one.
- startSec: when the layer starts. lifetimeSec [min, max]: how long its particles live, in seconds.
- blend: additive for light-emitting matter, alpha for light-blocking matter (smoke, dust, debris).
- emission: burst and/or rate, and roughly how many particles. motion: speed, direction, drag, gravity or buoyancy, in
  words with rough numbers. look: size in metres, colour over life, opacity over life, texture, billboard or stretched.
- Plan only what recipe format 0.1.0 can express.
- summary: how the whole effect should read, in one or two sentences. durationSec: length of the whole effect.
