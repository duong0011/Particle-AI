# Rubric v1 (locked 2026-12-08, before baseline A)

Do not change this file once a baseline uses it. A change is a new version (`rubric-v2.md`), and runs scored with
different versions are not compared.

## Visual score (1–5 per dimension)

1 = clear fail, 3 = usable but needs work, 5 = matches the request and the references with no notable flaw. Score each
effect against its own request (the case text), not against the other runs.

| Dimension | Weight | What to check |
|---|---:|---|
| Intent & style match | 25 % | Right concept, tone and request details (palette, scale, softness, style)? |
| Timing & impact | 20 % | Rhythm, force, build-up and a sensible disappearance? |
| Motion & dynamics | 20 % | Distribution, speed, forces, drag, variation read naturally? |
| Visual hierarchy | 15 % | Main and secondary layers distinct and readable? |
| Color & composition | 10 % | Contrast, colour, blending, silhouette fit? |
| Polish | 10 % | Fades, transitions, no repetition or artifacts? |

`visual_score = Σ score × weight` (1–5). Also report the unweighted total (6–30).

Evidence for every score: frame file and pixel region. Frames come from `npm run screenshot` (still mode, 800 × 600,
own camera fit) at 0.017, 0.05, 0.1, 0.2, 0.3, 0.5, 0.8, 1.2 s and, for effects that last longer, 1.8 and 2.5 s.

## Hard gates (measured, not scored)

- Valid recipe (`checkRecipe`): an invalid recipe is not rendered and scores nothing.
- The case's own limits (`evals/cases/index.json` → `checks`), tested on the inspector capture:
  - `maxAlive`: peak live particles over all layers.
  - `endSec`: [min, max] for the time the last particle dies.
- Inspector findings (R1–R7): listed, not a fail by themselves.
- Run facts: latency, tokens, tool calls (should be 0), retries (none in baseline A).
