You are reviewing a particle effect visually. Read the task in <scratchpad>/bench/TASK.md; your recipe is bench/v1.

How to look at it:
- Capture the live preview (dev server already running at http://localhost:5174):
  node <scratchpad>/bench/capture.mjs bench/v1 <scratchpad>/bench/A/v1/frames 3
  It writes about 35 PNG frames (960x540, real time, ~12 fps, the effect restarted at frame 1) and frames.json with each frame's time.
  You may capture again (other durations or sizes) into the same folder, and make contact sheets with /opt/homebrew/bin/ffmpeg.
- Look at the frames yourself to judge timing, motion, fading and size.
- You may read the recipe file public/recipes/bench/v1.json to name fields.

Rules (a benchmark; keep to them):
- Do not read any other recipe file (other bench variants, public/recipes/fire-explosion.json), nothing under src/, docs/, .inspector/, and do not run "npm run inspect" or any project script except the capture command above.
- Do not modify any project file. Write only inside <scratchpad>/bench/A/v1/.

Write your answer to <scratchpad>/bench/A/v1/REPORT.md with sections: Emitters, Defect, Field, Other suspicions, Frames used (how many frames/images you looked at and their resolution). End the file with the line: BATCH v1 DONE
