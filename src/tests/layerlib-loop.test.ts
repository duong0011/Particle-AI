// A layer's cycle as the model decides it (tune.ts Tune.loop, assemble.ts cleanTune and endlessLayers): tune loop sets
// main.loop (prewarm off for one cycle), keep leaves the layer's cycle (an earlier answer's included), and code finds
// what still loops in a one-shot so compare can see it. The regression: s-20261211-021948-e167, an explosion with two
// looping layers (sparkles, smoke) that never finished, so the preview burst once on load and never replayed. Tests
// that need the Particles Library app skip when it is not running.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkTune, tuneDto } from "../layerlib/tune";
import { cleanTune, endlessLayers, loopAnswer, type TuneAnswer } from "../layerlib/assemble";
import { Library } from "../layerlib/library";
import { API, ROOT } from "../layerlib/paths";
import type { AssembledLayers } from "../layerlib/types";

const T = "Luna.Unity.DTO.UnityEngine.";
const schema: { fields: Record<string, Record<string, number>> } = {
    fields: {
        [T + "Components.ParticleSystem"]: { main: 0 },
        [T + "ParticleSystemModules.MainModule"]: { duration: 0, loop: 1, prewarm: 2 },
    },
};

test("tune loop: false plays one cycle (prewarm off), true loops; the source DTO is untouched", () => {
    const dto = [[1, true, true]];
    assert.deepEqual(tuneDto(schema, dto, { loop: false }), [[1, false, false]]);
    assert.deepEqual(tuneDto(schema, [[1, false, false]], { loop: true }), [[1, true, false]]);
    assert.deepEqual(dto, [[1, true, true]]);
    assert.deepEqual(checkTune({ loop: "once" as unknown as boolean }), ["loop: once is not true or false"]);
});

test("cleanTune: once and loop are the model's; keep leaves the cycle the layer has", () => {
    const neutral: TuneAnswer = { lifetime: 1, duration: 1, speed: 1, size: 1, rate: 1, opacity: 1, tint: [1, 1, 1], gravityUp: 0, brightness: 1, recolorTo: "", loop: "keep" };
    assert.deepEqual(cleanTune({ ...neutral, loop: "once" }, "no-such-layer").tune, { loop: false });
    assert.deepEqual(cleanTune({ ...neutral, loop: "loop" }, "no-such-layer").tune, { loop: true });
    assert.equal(cleanTune(neutral, "no-such-layer").tune, undefined);
    assert.deepEqual(cleanTune(neutral, "no-such-layer", { loop: false }).tune, { loop: false });
    assert.deepEqual([undefined, { loop: false }, { loop: true }].map(loopAnswer), ["keep", "once", "loop"]);
});

test("library: the e167 explosion still loops in two layers; once the model plays them one cycle, none", async (t) => {
    const lib = new Library(API);
    const s = await lib.schema().catch(() => null);
    if (!s) return t.skip("Particles Library app not running");
    const recipe = JSON.parse(readFileSync(join(ROOT, "public/recipes/playground/s-20261211-021948-e167/t01.json"), "utf8")) as AssembledLayers;
    assert.deepEqual((await endlessLayers(lib, recipe.layers, s)).sort(), ["2b863191d461-sparkles", "7d55cd851613-smoke"]);
    const once = recipe.layers.map((l) => (/sparkles|smoke/.test(l.layerId) ? { ...l, tune: { ...l.tune, loop: false } } : l));
    assert.deepEqual(await endlessLayers(lib, once, s), []);
});

test("tune duration: × the cycle; a relay and a shared source hold it", async () => {
    const { TUNE_LIMITS } = await import("../layerlib/tune");
    const { RELAY_HELD, SHARED_TUNE } = await import("../layerlib/assemble");
    const dto = [[5, true, false]];
    assert.deepEqual(tuneDto(schema, dto, { duration: 0.2 }), [[1, true, false]]);
    assert.deepEqual(dto, [[5, true, false]]);
    assert.deepEqual(TUNE_LIMITS.duration, [0.1, 4]);
    assert.deepEqual(checkTune({ duration: 0.2 }), []);
    assert.ok(RELAY_HELD.includes("duration") && SHARED_TUNE.includes("duration"));
});
