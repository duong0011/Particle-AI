# Task (same for every condition)

Recipe `bench/vN` (file `public/recipes/bench/vN.json`) is a stylized fire explosion with 4 emitters: flash,
fire-core, sparks, smoke. It contains zero or one defect: one recipe value that makes the effect look or behave wrong
for a fire explosion.

1. Describe each emitter: when it starts and ends, how many particles, how they move, how they change over their life.
2. Say what is wrong, if anything, and the evidence for it. If nothing is wrong, say "no defect found".
3. Name the recipe field as a JSON pointer (for example `/emitters/2/opacityCurve`) and the value you would change it
   to. One main answer; list any other suspicions separately, marked lower confidence.
