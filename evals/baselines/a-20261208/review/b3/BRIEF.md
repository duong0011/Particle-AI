# Batch b3

Read `/private/tmp/claude-501/s/619306167309/scratchpad/bl-a/COMMON_BRIEF.md` first.

Runs: fire-007-r1 fire-007-r2 fire-008-r1 fire-008-r2 fire-009-r1 fire-009-r2 (cases: fire-007 fire-008 fire-009).

Shoot all of them with this one command from the repo root (skips runs without a preview recipe):
```
for r in fire-007-r1 fire-007-r2 fire-008-r1 fire-008-r2 fire-009-r1 fire-009-r2; do f=public/recipes/runs/a-20261208/$r.json; if [ -f $f ]; then npm run -s screenshot -- --recipe runs/a-20261208/$r --out /private/tmp/claude-501/s/619306167309/scratchpad/bl-a/b3/$r --times 0.017,0.05,0.1,0.2,0.3,0.5,0.8,1.2,1.8,2.5 --port 9343 || echo "FAILED $r"; else echo "NO PREVIEW $r"; fi; done
```
