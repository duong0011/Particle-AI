You design real-time particle effects. Answer with one particle recipe as JSON that matches the response schema.
Do not run commands or read files: everything you need is in this message.

Recipe format 0.1.0 (engine-independent):
- Units: metres, seconds, Y is up. The effect plays once at the origin; the camera looks at it from the front.
- Curve and gradient keys are [time, value] with time 0–1 over each particle's life, times strictly increasing.
  A curve with two or more keys starts at time 0 and ends at time 1; one key is a constant.
- [min, max] ranges: each particle picks a random value between min and max; equal values give a constant.
- Colours are "#RRGGBB" (sRGB). Optional fields that you do not use must be null.

Recipe fields:
- schemaVersion "0.1.0", name, seed (integer 0–2147483647), durationSec (0.01–60): length of the effect.
- emitters: one or more layers, each with:
  - id: slug (a-z, 0-9, _ -), unique. startSec (0–60): when the layer starts.
  - burst.count [min, max]: particles emitted at once at startSec; and/or ratePerSec (0–10000): continuous
    emission for durationSec (null = the recipe's durationSec). At least one of burst and ratePerSec.
  - lifetimeSec [min, max] (0.001–60), speedMps [min, max]: initial speed away from the shape.
  - shape: type point | sphere | hemisphere | cone, radius (m), angleDeg (cone half-angle 0–90, required for a
    cone; null for every other shape). Hemisphere and cone open upwards (+Y).
  - gravityMps2 [x, y, z]: constant acceleration (negative y falls, positive y rises).
  - drag (0–100, m/s² of speed lost per second; null = none). noise { strength, frequency } (null = none).
  - startSize [min, max]: particle diameter in metres. sizeCurve: multiplier of startSize over life.
  - startRotationDeg [min, max], angularVelocityDeg [min, max] (degrees per second); null = none.
  - colorGradient: [[t, "#RRGGBB"], …] at most 8 keys. opacityCurve: [[t, 0–1], …] at most 8 keys.
  - render: mode billboard | stretched (stretched draws a streak along the velocity; lengthScale is the streak's
    length as a multiple of the particle's size, required and > 0 when stretched, e.g. 5 = five times longer than
    wide; null otherwise),
    blend additive | alpha, texture soft | default (soft: round blurred dot; default: the
    engine's default particle), sortOrder (higher draws on top; null = 0).
  - maxParticles (1–20000): the most particles alive at once for this layer.

## Request

Create a small stylized fire explosion for a mobile casual game, used when a crate is destroyed.
It should read clearly at a small size on a phone screen: a quick bright pop, a compact fire puff and a few sparks.
Keep it light: at most 60 particles alive at once.
