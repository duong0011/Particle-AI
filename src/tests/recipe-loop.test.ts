// Recipe 0.2.0: looping emitters (loop, prewarm) and the emission offset (shape.offsetM), from the checker through
// the adapter to a headless capture.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRecipe, type EmitterRecipe, type ParticleRecipe } from "../recipe";
import { toUnityData } from "../renderers/babylon-unity/toUnityData";
import { captureRecipe, defaultMaxSec } from "../inspector/capture/capture";

const messages = (input: unknown) => checkRecipe(input).map((e) => `${e.path}: ${e.message}`);

function emitter(over: Partial<EmitterRecipe>): EmitterRecipe {
    return {
        id: "flame",
        startSec: 0,
        ratePerSec: 10,
        lifetimeSec: [0.5, 0.5],
        speedMps: [0, 0],
        shape: { type: "point", radius: 0 },
        gravityMps2: [0, 0, 0],
        startSize: [1, 1],
        sizeCurve: [[0, 1]],
        colorGradient: [[0, "#FF8800"]],
        opacityCurve: [[0, 0], [0.5, 1], [1, 0]],
        render: { mode: "billboard", blend: "additive", texture: "soft" },
        maxParticles: 50,
        ...over,
    };
}

const recipe = (emitters: EmitterRecipe[], over: Partial<ParticleRecipe> = {}): ParticleRecipe => ({
    schemaVersion: "0.2.0",
    name: "loop test",
    seed: 7,
    durationSec: 3,
    emitters,
    ...over,
});

test("0.2.0 accepts loop, prewarm and shape.offsetM; 0.1.0 does not know them", () => {
    const r = recipe([emitter({ loop: true, prewarm: true, shape: { type: "point", radius: 0, offsetM: [0, 0.4, 0] } })]);
    assert.deepEqual(messages(r), []);
    assert.deepEqual(messages({ ...r, schemaVersion: "0.1.0" }), [
        "emitters[0].loop: unknown field",
        "emitters[0].prewarm: unknown field",
        "emitters[0].shape.offsetM: unknown field",
    ]);
    assert.deepEqual(messages({ ...r, schemaVersion: "0.3.0" }), ['schemaVersion: must be one of "0.1.0", "0.2.0"']);
});

test("G6: only a looping emitter can prewarm; loop and offsetM are typed", () => {
    assert.deepEqual(messages(recipe([emitter({ prewarm: true })])), ["emitters[0].prewarm: only a looping emitter can prewarm"]);
    assert.deepEqual(messages(recipe([emitter({ loop: false, prewarm: true })])), ["emitters[0].prewarm: only a looping emitter can prewarm"]);
    assert.deepEqual(messages(recipe([emitter({ loop: true, prewarm: false })])), []);
    const bad = recipe([emitter({ loop: 1 as unknown as boolean, shape: { type: "point", radius: 0, offsetM: [0, 1] as unknown as [number, number, number] } })]);
    assert.deepEqual(messages(bad), ["emitters[0].loop: must be true or false", "emitters[0].shape.offsetM: must be [x, y, z]"]);
});

test("the adapter maps loop, prewarm and the offset; without them nothing changes", () => {
    const on = toUnityData(recipe([emitter({ loop: true, prewarm: true, durationSec: 1, shape: { type: "cone", radius: 0.2, angleDeg: 20, offsetM: [0.1, 1, -0.2] } })]), 0).data;
    assert.equal(on.main.loop, true);
    assert.equal(on.main.prewarm, true);
    assert.equal(on.main.duration, 1);
    assert.deepEqual(on.shape.position, [0.1, 1, -0.2]);
    const off = toUnityData(recipe([emitter({})]), 0).data;
    assert.equal(off.main.loop, false);
    assert.equal(off.main.prewarm, false);
    assert.deepEqual(off.shape.position, [0, 0, 0]);
});

test("a looping recipe is captured over its durationSec, keeps emitting, and says why it stopped", () => {
    const r = recipe([emitter({ loop: true, durationSec: 1 })]);
    assert.equal(defaultMaxSec(r), 3);
    const c = captureRecipe(r);
    assert.equal(c.truncated, true);
    assert.deepEqual(c.capture_window_s.map((t) => Math.round(t * 100) / 100), [0, 3]);
    // 10/s over 3 s of three 1 s cycles: emission did not stop after the first cycle.
    assert.ok(c.emitters[0].births >= 28 && c.emitters[0].births <= 31, `births ${c.emitters[0].births}`);
    assert.ok(c.limitations.some((l) => l.includes("looping emitters (flame) never end")), c.limitations.join("\n"));
});

test("a looping burst fires again at the start of every cycle", () => {
    const r = recipe([emitter({ loop: true, durationSec: 1, ratePerSec: undefined, burst: { count: [4, 4] }, lifetimeSec: [0.3, 0.3] })], { durationSec: 3.5 });
    const c = captureRecipe(r);
    const births = c.events.filter((e) => e.type === "birth").map((e) => e.step);
    assert.equal(births.length, 16, "4 particles × cycles starting at 0, 1, 2 and 3 s");
});

test("prewarm: particles of every age are alive on the first step; without it the emitter starts empty", () => {
    const warm = captureRecipe(recipe([emitter({ loop: true, prewarm: true, durationSec: 1 })]));
    const first = warm.samples[0].emitters[0];
    assert.ok(first.alive >= 4, `alive on step 1: ${first.alive}`);
    assert.ok(Math.max(...first.particles!.map((p) => p.age_s)) > 0.3, "the oldest particle is already well into its life");
    const cold = captureRecipe(recipe([emitter({ loop: true, durationSec: 1 })]));
    assert.ok(cold.samples[0].emitters[0].alive <= 1);
});

test("the offset moves where particles are born", () => {
    const c = captureRecipe(recipe([emitter({ ratePerSec: undefined, burst: { count: [1, 1] }, shape: { type: "point", radius: 0, offsetM: [0, 1.5, 0] } })], { durationSec: 0.5 }));
    const p = c.samples[0].emitters[0].particles![0];
    assert.deepEqual(p.pos.map((v) => Math.round(v * 1000) / 1000), [0, 1.5, 0]);
});

test("conformance: the hand translation of Real Fire (loop, prewarm, looping bursts, offsets) has no mismatch", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { analyze } = await import("../inspector/analyzers/analyze");
    const r = JSON.parse(readFileSync(join(import.meta.dirname, "../../public/recipes/references/real-fire.json"), "utf8")) as ParticleRecipe;
    assert.deepEqual(checkRecipe(r), []);
    const a = analyze(captureRecipe(r), r, "test");
    assert.deepEqual(a.evidence.filter((x) => x.verdict === "mismatch").map((x) => `${x.emitter_id}:${x.metric}`), []);
    const burst = a.evidence.find((x) => x.emitter_id === "fire-sparks" && x.metric === "conformance.burst.count")!;
    assert.equal(burst.verdict, "match");
});

test("refscore: the hand translation passes every Real Fire check; an explosion-style recipe does not", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { scoreRecipe } = await import("../harness/refscore");
    const root = join(import.meta.dirname, "../..");
    const target = JSON.parse(readFileSync(join(root, "references/real-fire/target.json"), "utf8"));
    const ref = JSON.parse(readFileSync(join(root, "public/recipes/references/real-fire.json"), "utf8")) as ParticleRecipe;
    const s = scoreRecipe(ref, target);
    assert.equal(s.passed, s.total);
    const boom = JSON.parse(readFileSync(join(root, "public/recipes/fire-explosion.json"), "utf8")) as ParticleRecipe;
    const b = scoreRecipe(boom, target);
    assert.ok(b.passed < b.total / 2, `${b.passed}/${b.total}`);
});

test("W1 and R2 skip a looping burst that hands off to the next cycle; a one-shot glow still warns", async () => {
    const { recipeWarnings, loopHandoff } = await import("../recipe-warnings");
    const { analyze } = await import("../inspector/analyzers/analyze");
    const glow = emitter({ id: "glow", ratePerSec: undefined, burst: { count: [1, 1] }, lifetimeSec: [1, 1], opacityCurve: [[0, 0.78], [0.5, 0.67], [1, 0.78]] });
    const looping = recipe([{ ...glow, loop: true, durationSec: 1 }]);
    assert.equal(loopHandoff(looping, looping.emitters[0]), true);
    assert.deepEqual(recipeWarnings(looping).map((w) => w.rule), []);
    assert.deepEqual(analyze(captureRecipe(looping), looping, "test").findings.filter((f) => f.rule === "R2"), []);
    // A cycle longer than the lifetime leaves a gap: the glow does vanish, so the warnings stay.
    const gap = recipe([{ ...glow, loop: true, durationSec: 1.5 }]);
    assert.equal(loopHandoff(gap, gap.emitters[0]), false);
    assert.deepEqual(recipeWarnings(gap).map((w) => w.rule), ["W1"]);
    const once = recipe([glow]);
    assert.deepEqual(recipeWarnings(once).map((w) => w.rule), ["W1"]);
});
