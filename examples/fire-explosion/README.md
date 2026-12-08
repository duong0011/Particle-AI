# Example: stylized fire explosion (candidate, not approved)

Recipe: `public/recipes/fire-explosion.json` (`stylized_fire_explosion_manual_v4`), tuned by hand in four review rounds
(Codex scores 18 → 21 → 23 → 24/30). Status: **candidate**. It becomes an approved example only after a human VFX
review (Phase 2), and it is never part of a baseline prompt (`docs/decisions.md` D8).

`preview/`: still frames from `npm run screenshot -- --recipe fire-explosion --times 0.017,0.05,0.1,0.15,0.3,0.6,1`
(800 × 600, own camera fit, see `render-settings.json`). Codex scored these frames 23/30, 3.90/5 weighted, in the
Phase 0 review: `evals/runs/fire-001-a-20261208t075550/review.md`.
