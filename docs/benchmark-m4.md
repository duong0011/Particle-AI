# Benchmark M4: inspector CLI vs. visual review (spec section 16)

Run 2026-12-08. Raw material is in `docs/benchmark-m4/`:
- `TASK.md`: the shared task.
- `truth.json`: the ground truth.
- `A/`: the Codex prompt, `capture.mjs` and each REPORT.
- `B/`: the agent prompt and each final answer verbatim.
- `B/summary.md`: my one-line summaries.

## Set-up

- **Recipes:** `public/recipes/bench/v1..v5.json`. Each is `fire-explosion` with at most one defect:

  | Variant | Defect | Field |
  |---|---|---|
  | v1 | sparks gravity sign flipped, `[0,-6,0]` → `[0,6,0]` | `/emitters/2/gravityMps2` |
  | v2 | none (control) | |
  | v3 | fire-core `maxParticles` 40 → 8, below its burst of `[15,19]` | `/emitters/1/maxParticles` |
  | v4 | sparks opacity ends at 0.9 instead of 0 (`[[0,1],[0.5,1],[0.72,0.95],[1,0.9]]`) | `/emitters/2/opacityCurve` |
  | v5 | smoke `startSec` 0.12 → 0.6 | `/emitters/3/startSec` |

  The `name` field is the same in every file, and the participants were not told which variants had a defect.
- **Same task** (`TASK.md`) for every run:
  - Describe each emitter.
  - Say what is wrong or "no defect found".
  - Name the JSON pointer and the new value.
  - List any other suspicions separately.
- **Condition A (visual review):**
  - Setup:
    - Codex CLI, `gpt-6.2-sol`, medium reasoning.
    - One session per variant; v1–v4 ran in parallel.
    - Codex visual-review workflow.
  - What it was allowed to use:
    - It ran `capture.mjs`: headless Chrome against the live preview (`npm run dev`, port 5174). This restarts the effect and saves about 12 fps real-time PNG frames at 960 × 540.
    - It could make contact sheets with ffmpeg and read the variant's recipe JSON.
    - It could not use the inspector, `src/` or other recipes.
  - Each capture needed a sandbox exception, approved by the user in chat.
- **Condition B (inspector):**
  - Setup:
    - Claude Code subagents on `sonnet`, one per variant, all five in parallel.
    - Each followed the repo `CLAUDE.md` protocol.
  - What it was allowed to use:
    - Only `npm run inspect -- …` output for its variant. No recipe file, no images, no source.
- **Grading:** I graded both conditions against `truth.json`, after each run finished.

## Results

| | A: defect / field | B: defect / field |
|---|---|---|
| v1 | ✓ sparks rise; `/emitters/2/gravityMps2/1` 6 → −6 | ✓ sparks never fall; `/emitters/2/gravityMps2` → `[0,-6,0]` (E43) |
| v2 | ✓ "no defect found" | ✓ "no defect found" (findings none, conformance clean) |
| v3 | ✓ sparse core that flares again late; `/emitters/1/maxParticles` 8 → 19 | ✓ R3 saturation; `/emitters/1/maxParticles` → ≥ 19 |
| v4 | ✓ sparks cut off at expiry; `/emitters/2/opacityCurve` → `…,[0.72,0.55],[1,0]` | ✓ R2, all 31 sparks visible at death; last key → `[1,0]` |
| v5 | ✓ smoke reads as a separate puff; `/emitters/3/startSec` 0.6 → 0.12 (rerun, see below) | ✓ smoke starts at 0.6 s, detached; `/emitters/3/startSec` → ~0.1 (from the timeline; no rule fired) |

Both conditions found 5 of 5 defects and named the correct field. Neither made a false defect claim on any variant, the control included. "Other suspicions" were all marked low confidence or "probably intended".

**Unsupported or unchecked claims.**
- **A, emitter descriptions:**
  - Counts, start times and lifetime windows were taken from the recipe; the reports say so.
  - Their image-based claims (pixel positions, "11 particles … and 14 in the replay" on v5) were not checked: I do not look at images.
  - The live preview uses unseeded `Math.random`, so its draws differ from any inspector run.
- **A v3, late flare:** A said bright fire-core lobes flare again at about 0.97–1.14 s, past the burst's 0.62 s nominal end, "as slots free up". The inspector's seeded run of v3 supports the mechanism:
  - Fire-core births continue until 0.833 s, deferred by the cap.
  - It saturates at 8 alive from 0.033 to 0.85 s.
  - The last particle lives to about 1.3 s.

  B named the saturation but did not mention the late births.
- **B, every variant:** each claim cites evidence ids from a seed-42 run. I spot-checked v3 as above. I did not re-derive every number.

## Cost and time

**Tokens.** Neither model logs the same thing, so these are the raw sums from each tool's logs:
- **A:** the last `token_count` event in `~/.codex/sessions/…jsonl` (`total_token_usage`), summed over every model request.
- **B:** usage summed over every request in the subagent transcript, counting each `message.id` once.

Both are measured, not estimated.

| | requests | input, summed (cached) | output | context at last request | images sent | tool calls (A: exec + wait; B: inspect commands) | wall time |
|---|---|---|---|---|---|---|---|
| A v1 | — | 1,336,340 (1,296,640) | 4,951 | 36,881 | 21 | 17 exec + 30 wait | 8 m 10 s |
| A v2 | — | 1,013,309 (984,576) | 2,621 | 33,200 | 11 | 12 + 25 | 7 m 54 s |
| A v3 | — | 1,570,216 (1,543,424) | 3,865 | 34,885 | 13 | 15 + 41 | 7 m 47 s |
| A v4 | — | 946,860 (908,928) | 3,489 | 34,300 | 14 | 17 + 17 | 7 m 48 s |
| A v5 attempt 1 | — | 975,428 (925,440) | 2,317 | 27,284 | 0 | 8 + 30 | 10 m 55 s (gave up) |
| A v5 rerun | — | 637,588 (610,176) | 2,484 | 33,360 | 23 | 13 + 10 | 2 m 18 s |
| B v1 | 5 | 266,169 (207,974) | 3,018 | 58,187 | 0 | 3 | 27 s |
| B v2 | 5 | 269,066 (209,058) | 3,601 | 60,000 | 0 | 3 | 31 s |
| B v3 | 4 | 206,993 (151,392) | 1,825 | 55,595 | 0 | 2 | 17 s |
| B v4 | 4 | 207,417 (151,374) | 2,053 | 56,037 | 0 | 2 | 18 s |
| B v5 | 4 | 207,774 (181,049) | 2,234 | 56,506 | 0 | 2 | 20 s |

**Frames captured (A).**
- **Number:** 30, 30, 30, 31 and 42 frames (v1–v5 rerun).
- **Format:** 960 × 540 PNG, about 3 s of real time covering the effect twice.
- **Timing:** the first frame arrived 105–174 ms after the restart. Every review therefore checked the flash on the replay, not the first burst.
- **What Codex viewed:** both frames and contact sheets, counted as `input_image` items in its logs (table column "images sent").

**What drives the A numbers.**
- **Waiting on approval.** v1–v4 asked for the capture exception at about 13:44, and the approvals reached them at 13:50:34. So about 6.5 of their roughly 8 minutes was spent waiting for a human.
- **Polling while waiting.** Codex polled with `wait` calls during that time, and each call re-sent its context. This polling makes up most of the summed input.
- **v5 attempt 1.** Its approval arrived 3 minutes after Codex had stopped waiting. It answered from the recipe alone (0 frames) and still named the right field (`A/v5-attempt1.md`). I then reran v5 with a fresh session.
- **The rerun is the cleanest A data point:**
  - About 1 minute of approval wait and 2 m 18 s in all.
  - About 638 k summed input and 23 images.

**What drives the B numbers.**
- Context at the last request is about 56–60 k, most of it the agent's fixed system prompt and tool definitions.
- The inspector output is budgeted at 1,500 est. tokens for the overview and 800 per emitter query. I did not measure it separately.
- Each B agent also read `TASK.md` and `CLAUDE.md`. Some inspect commands loop over several emitters in one shell
  call.
- A forced capture plus analysis of v2 took 0.26 s wall time; nearly all of the 17–31 s is model time.

## Caveats

- **Different models.** A ran on `gpt-6.2-sol` (Codex) and B on Claude `sonnet`, so differences in tokens, time or accuracy are not controlled results. The optional A′ (Claude given A's frames) was not run: the user's standing rule is that Claude does not analyse images.
- **Different inputs.** A could read the recipe JSON; B saw only CLI output, which includes declared values. A v5 attempt 1 shows the v5 defect can be named from the recipe alone. All four defects are visible to a careful reader of the recipe, so this set does not separate "read the recipe" from "observed the behaviour". A harder set would need defects that only show in motion, such as interactions between drag and gravity, or noise.
- **Blinding by instruction only.** The prompts forbade reading other variants, `src/`, `docs/` and `.inspector/`. That was not enforced: Codex had workspace-write in the repo, and the subagents had the repo. An audit of the logs
  found no such reads:
  - every Codex tool call was checked for other recipe files, `src/`, `docs/`, `.inspector/` and `npm run inspect`;
  - every B tool call was listed: only `TASK.md`, `CLAUDE.md` and inspect commands on its own variant.
- **I graded my own tool.** I built the inspector and the variant set and graded both conditions. The ground truth is mechanical (the diff from `fire-explosion`), but the judgement of "correct field" and "unsupported claim" is mine.
- **Real time and in parallel.** A's captures ran in real time on a shared machine, with v1–v4 in parallel. Frame timing jitter (about 80–230 ms between frames) is real-time, not simulated.
- **Small set.** Five variants with one run each per condition. Nothing here is a rate, and no savings figure is claimed beyond the table.

## What this says about the inspector

- **Defect coverage.** On this set it reached the same answers as visual review. Two defects came from its rules: R3 for v3 and R2 for v4. v1 came from the conformance and motion lines, and v5 from the timeline.
- **Cost on this set.**
  - B's summed input was 207–269 k, about a third to two fifths of the cleanest A run (v5 rerun, 638 k), and it
    used no images.
  - It finished in seconds rather than minutes. A's minutes were mostly approval waiting.
  - The models differ, so treat these numbers as observations on this set only.
- **Gaps it exposed:**
  - No rule fires for an emitter that starts after the others have mostly ended (v5). The agent had to judge it from the timeline. This is a candidate for a new rule, not added here.
  - The v3 report states the saturation but not that the excess births are deferred until about 0.83 s. That fact is in `events`, but the overview line could say it.
  - Appearance (how the cut-off or the late smoke reads on screen) is still a visual question (section 11).
