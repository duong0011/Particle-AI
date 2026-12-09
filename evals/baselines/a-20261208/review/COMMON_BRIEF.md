# Baseline A visual review: common rules

Repo `/Volumes/Volumes/Particle AI` (read only: do not edit, do not commit). Dev server `http://localhost:5173/`.
Write only inside your batch folder `/private/tmp/claude-501/s/619306167309/scratchpad/bl-a/<batch>/`.

What you review: baseline `evals/baselines/a-20261208/`. Each run folder `runs/<case>-r<n>/` holds the unmodified
model output (`recipe.json`), what the model was asked (`prompt.md`; the request is the part after `## Request`), the
simulation overview (`inspector.txt`, numbers, not pixels) and `manifest.json`. `summary.md` lists every run with its
measured limits. Variant A = the model with only the output contract: no skill, knowledge or examples.

Rubric: `evals/rubric.md` (locked v1). Score each run against **its own request**, not against other runs. Six
dimensions 1–5, weighted score, evidence (frame + pixel region) for each score. The two repeats of a case are separate
runs: score both, then say in one line how different they are.

Frames: your brief gives one command that shoots every run of the batch (still mode: fixed steps, seeded random, so
frames repeat exactly). It runs headless Chrome outside the sandbox: ask for permission once. Runs that are not valid
have no preview: record them as invalid (score none) with the reason from `manifest.json`.

For each run list the 1–3 most important quality problems: what is wrong, where (frame + region), the recipe field
most likely responsible (JSON pointer), and whether `inspector.txt` supports it. Say "hypothesis" unless frames and
numbers both show it. Also note render problems (square quads, wrong blend, a missing layer).

Outputs in your batch folder:
- `REPORT.md`: per run: score table, weighted score, problems, render problems; then a short batch summary (common
  problems across the runs, request details the model ignored).
- `scores.json`: `[{"run": "fire-002-r1", "valid": true, "scores": {"intent": n, "timing": n, "motion": n,
  "hierarchy": n, "color": n, "polish": n}, "weighted": x.xx, "problems": [{"what": "...", "pointer": "/emitters/..",
  "support": "frames+inspector|frames|hypothesis"}]}]`
- Last line of `REPORT.md`: `BATCH <X> DONE`.
