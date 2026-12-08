## Emitters

Timing and counts below come from the recipe. End times are the configured birth time plus the particle lifetime range.

| Emitter | Burst and expiry | Configured motion and appearance |
| --- | --- | --- |
| Flash | 1 particle at 0.00 s, expiring at 0.09 s | Stationary soft glow at the origin. It grows sharply in its first 16 ms, changes from near-white to amber, and fades rapidly. |
| Fire-core | 15–19 particles at 0.02 s, expiring from 0.37 to 0.62 s | Soft billboards burst out from a small sphere, slow under drag, drift upward, and tumble with some variation in motion. They swell early, then shrink as pale yellow turns orange and dark red. Opacity rises briefly and then falls to zero. |
| Sparks | 24–32 particles at 0.05 s, expiring from 0.39 to 0.73 s | Fast outward streaks slow under drag and arc downward. They shrink and turn from pale yellow to orange-red. Opacity holds through the first half of life, then falls to zero. |
| Smoke | 10–14 particles at 0.60 s, with configured expiry from 1.40 to 1.80 s | Soft brown-gray puffs spread and rise from a hemisphere, with drag, noise, and some rotation. They start transparent, build opacity during the first 18% of life, and then fade and darken while expanding. |

## Defect

The likely defect is the late smoke burst. The recipe creates smoke at 0.60 s, near the end of the fire-core's 0.37–0.62 s expiry window. Smoke starts transparent and only reaches peak opacity around 0.74–0.82 s, after even the longest-lived sparks have expired at 0.73 s. This timing would make the smoke appear as a separate puff after the blast. Live visual verification was blocked by the capture failure.

## Field

Change `/emitters/3/startSec` from `0.6` to `0.12` seconds. The gradual fade-in would bring smoke up behind the expanding fire, with opacity peaking around 0.26–0.34 s.

## Other suspicions

None from the recipe.

## Frames used

0 frames or images inspected. The requested capture was 960 × 540. The capture exited before it could connect to Chrome, and the permission request for the retry remained unanswered.

BATCH v5 DONE
