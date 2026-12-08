# Inspecting particle recipes

When asked to explain, diagnose or change a recipe's behaviour (`public/recipes/*.json`):

1. Run `npm run inspect -- capture --recipe <name>` first. Do not start from screenshots. It prints an overview
   (≤ 1,500 est. tokens): run conditions, limitations, timeline, one block per emitter, findings.
2. Read the conditions, limitations, timeline, per-emitter blocks and findings. Findings R1–R7 are reasons to look,
   not defect verdicts; each names its evidence ids and a `next:` query.
3. Query only what the question needs, with the run id the overview printed:
   - `npm run inspect -- emitter --run <id> --id <emitter> [--sections timing,motion,lifecycle,spatial,conformance,config] [--from s --to s]`
   - `npm run inspect -- evidence --run <id> --id E07[,E08]` (exact values, method, declared field, locator)
   - `npm run inspect -- events --run <id> [--emitter e] [--type birth|death|saturation] [--from s --to s] [--limit n --cursor n]`
   - `npm run inspect -- report --run <id> [--format md|json]` (everything, no budget)
   - `npm run inspect -- capture --recipe <name> --seeds 1,2,3` (min/median/max over seeds; findings per seed)
4. Tie each claim to an evidence id and a recipe field (JSON pointer such as `/emitters/2/opacityCurve`). Say
   "hypothesis" unless a controlled re-run confirmed it.
5. Appearance questions (texture, blending, streak look, draw order) need a visual check: pick the time from the
   report and use the codex-visual-review workflow; say why telemetry was not enough.
6. Change a recipe only when asked. Before claiming an improvement, capture baseline and candidate with the same seed
   (or the same `--seeds a,b,c`) and `--dt`, then run
   `npm run inspect -- compare --baseline <id> --candidate <id>`. If it prints `UNCONTROLLED`, do not attribute the
   changes to the edit. For behaviour that depends on random draws (burst counts, spread), use `--seeds` groups.
7. If a capability is missing, say so. Never present an estimate or a guess as a measurement.

What the numbers are: simulation state from a headless run of the real engine (`babylon-unity`) at a fixed `dt` with a
seeded `Math.random`, not pixels. Random draws differ from the live preview; the rules and distributions are the same.
Specification: `docs/particle-inspector-spec.md`.
