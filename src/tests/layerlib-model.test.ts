// Model choices on Claude (model.ts claudeChoice): a Codex model name (a step's default, a playground pick) runs as
// CLAUDE_MODEL with its effort, a Claude model or alias as it is; efforts Claude lacks become the nearest one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CLAUDE_MODEL, claudeChoice } from "../layerlib/model";

test("claudeChoice: Codex names run as the default Claude model; Claude names stay", () => {
    assert.deepEqual(claudeChoice({ model: "gpt-6-luna", reasoningEffort: "low" }), { model: CLAUDE_MODEL, effort: "low" });
    assert.deepEqual(claudeChoice({ model: "gpt-6.2-sol", reasoningEffort: "minimal" }), { model: CLAUDE_MODEL, effort: "low" });
    assert.deepEqual(claudeChoice({ model: "claude-opus-5-5", reasoningEffort: "xhigh" }), { model: "claude-opus-5-5", effort: "xhigh" });
    assert.deepEqual(claudeChoice({ model: "haiku", reasoningEffort: "odd" }), { model: "haiku", effort: "medium" });
});
