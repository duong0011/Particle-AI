// Gate 1 additions G1–G5 (checkRecipe) and Gate 2a static warnings W1–W7 (docs/testing-and-evaluation.md §2–3).
// Fixtures with one seeded defect each live in public/recipes/lint-fixtures/, so they can also be previewed and
// captured.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkRecipe, type ParticleRecipe } from "../recipe";
import { endEstimateSec, endPopShare, largeQuads, lastDrawnAge, recipeWarnings, relSpread } from "../recipe-warnings";

const ROOT = join(import.meta.dirname, "../..");
const read = (path: string): ParticleRecipe => JSON.parse(readFileSync(join(ROOT, path), "utf8"));
const fixture = (name: string) => read(`public/recipes/lint-fixtures/${name}.json`);
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const messages = (input: unknown) => checkRecipe(input).map((e) => `${e.path}: ${e.message}`);
const rules = (r: ParticleRecipe, limits = {}) => recipeWarnings(r, limits).map((w) => w.rule);

const clean = fixture("clean");

test("fixtures and repo recipes pass Gate 1", () => {
    for (const name of ["clean", "w1-end-pop", "w2-dark-additive", "w3-clone-ring", "w4-sync-death", "w5-flat-layers"]) {
        assert.deepEqual(checkRecipe(fixture(name)), [], name);
    }
    assert.deepEqual(checkRecipe(read("public/recipes/fire-explosion.json")), []);
});

test("G1: unknown fields are errors at every level", () => {
    const r = clone(clean) as unknown as Record<string, any>;
    r.extra = 1;
    r.emitters[0].lenghtScale = 2;
    r.emitters[0].render.glow = true;
    r.emitters[0].shape.height = 1;
    r.emitters[0].burst.cycles = 2;
    assert.deepEqual(messages(r), [
        "extra: unknown field",
        "emitters[0].lenghtScale: unknown field",
        "emitters[0].burst.cycles: unknown field",
        "emitters[0].shape.height: unknown field",
        "emitters[0].render.glow: unknown field",
    ]);
});

test("G2/G3: angleDeg belongs to cones, and a cone needs it", () => {
    const cone = clone(clean);
    cone.emitters[0].shape = { type: "cone", radius: 0.1 };
    assert.deepEqual(messages(cone), ["emitters[0].shape.angleDeg: a cone needs angleDeg"]);
    cone.emitters[0].shape.angleDeg = 30;
    assert.deepEqual(messages(cone), []);

    const sphere = clone(clean);
    sphere.emitters[0].shape.angleDeg = 30;
    assert.deepEqual(messages(sphere), ["emitters[0].shape.angleDeg: only a cone has angleDeg"]);
});

test("G4: stretched needs lengthScale > 0", () => {
    const r = clone(clean);
    delete r.emitters[1].render.lengthScale;
    assert.deepEqual(messages(r), ["emitters[1].render.lengthScale: stretched needs lengthScale > 0 (a multiple of the particle size)"]);
    r.emitters[1].render.lengthScale = 0;
    assert.deepEqual(messages(r), ["emitters[1].render.lengthScale: stretched needs lengthScale > 0"]);
});

test("G5: curves of two or more keys run from 0 to 1; one key is a constant", () => {
    const r = clone(clean);
    r.emitters[0].sizeCurve = [[0.1, 1], [1, 0.5]];
    r.emitters[0].opacityCurve = [[0, 1], [0.9, 0]];
    r.emitters[0].colorGradient = [[0.5, "#FFFFFF"]];
    assert.deepEqual(messages(r), [
        "emitters[0].sizeCurve[0][0]: a curve with two or more keys starts at time 0",
        "emitters[0].opacityCurve[1][0]: a curve with two or more keys ends at time 1",
    ]);
});

test("W1–W5: each seeded fixture raises its own rule and nothing else", () => {
    assert.deepEqual(rules(clean), []);
    assert.deepEqual(rules(fixture("w1-end-pop")), ["W1"]);
    assert.deepEqual(rules(fixture("w2-dark-additive")), ["W2"]);
    assert.deepEqual(rules(fixture("w3-clone-ring")), ["W3"]);
    assert.deepEqual(rules(fixture("w4-sync-death")), ["W4"]);
    assert.deepEqual(rules(fixture("w5-flat-layers")), ["W5"]);
});

test("W1 stays quiet when the particle has no size on its last frame or the colour goes dark", () => {
    const shrink = clone(fixture("w1-end-pop"));
    shrink.emitters[0].sizeCurve = [[0, 1], [0.8, 0], [1, 0]];
    assert.deepEqual(rules(shrink), []);
    const dark = clone(fixture("w1-end-pop"));
    dark.emitters[0].colorGradient = [[0, "#FFC060"], [1, "#000000"]];
    assert.deepEqual(rules(dark), []);
});

test("last drawn age: one 1/60 s step grid, ageing from the exact birth time (measured with the inspector)", () => {
    // Inspector: burst at 0 s, lifetime 0.09 s → end ratio 0.231; burst at 0.009 s → 0.544 (opacity keys below).
    assert.equal(Math.round(lastDrawnAge(0, 0.09) * 1000) / 1000, 0.926);
    assert.equal(Math.round(lastDrawnAge(0.009, 0.09) * 1000) / 1000, 0.826);
    assert.equal(Math.round(lastDrawnAge(0, 0.077) * 1000) / 1000, 0.866);
});

test("W1 sees a fade shorter than a step or two, as R2 does", () => {
    // Baseline a2-20261209 fire-007-r2 gold_flame_tongues: opacity 1 until 0.74, 0.67 at 0.9, 0 at 1, lifetime
    // 0.21–0.38 s, burst at 0.009 s. Inspector R2: 9 of 23 particles (39%) at ≥ 0.25 of peak on their last step.
    const r = clone(fixture("w1-end-pop"));
    Object.assign(r.emitters[0], {
        startSec: 0.009,
        lifetimeSec: [0.21, 0.38],
        opacityCurve: [[0, 1], [0.74, 1], [0.9, 0.67], [1, 0]],
        colorGradient: [[0, "#FFFFFF"], [1, "#FFFFFF"]],
        render: { mode: "billboard", blend: "alpha", texture: "soft" },
    });
    const share = endPopShare(r, r.emitters[0]).share;
    assert.ok(share > 0.3 && share < 0.45, `share ${share}`);
    assert.deepEqual(rules(r), ["W1"]);
    // A single flash whose last frame falls just under the ratio stays quiet (inspector: end ratio 0.231).
    const flash = clone(r);
    Object.assign(flash.emitters[0], { startSec: 0, burst: { count: [1, 1] }, lifetimeSec: [0.09, 0.09], opacityCurve: [[0, 1], [0.49, 1], [0.76, 0.75], [1, 0]] });
    assert.deepEqual(rules(flash), []);
});

test("W2 uses the brightest linear channel: saturated blue is not dark", () => {
    const r = clone(fixture("w2-dark-additive"));
    r.emitters[0].colorGradient = [[0, "#0000FF"], [1, "#0000C0"]];
    assert.deepEqual(rules(r), []);
});

test("W3 is broken by spawn radius or noise; W4 by rate emission", () => {
    const radius = clone(fixture("w3-clone-ring"));
    radius.emitters[0].shape = { type: "sphere", radius: 0.2 };
    assert.deepEqual(rules(radius), []);
    const noise = clone(fixture("w3-clone-ring"));
    noise.emitters[0].noise = { strength: 0.5, frequency: 1 };
    assert.deepEqual(rules(noise), []);
    const rate = clone(fixture("w4-sync-death"));
    rate.emitters[0].ratePerSec = 30;
    assert.deepEqual(rules(rate), []);
});

test("W6/W7 need case limits and compare against them", () => {
    assert.deepEqual(rules(clean), []);
    assert.equal(endEstimateSec(clean), 1.5); // smoke: start 0.1 + lifetime 1.4
    assert.deepEqual(rules(clean, { endSec: [0, 1] }), ["W6"]);
    assert.deepEqual(rules(clean, { endSec: [1, 2] }), []);
    assert.deepEqual(rules(clean, { maxAlive: 60 }), ["W7"]); // 3 × 30 caps
    assert.deepEqual(rules(clean, { maxAlive: 90 }), []);
});

test("rate emission ends at the emitter's own durationSec, else the recipe's", () => {
    const r = clone(clean);
    delete r.emitters[2].burst;
    r.emitters[2].ratePerSec = 10;
    assert.equal(endEstimateSec(r), 0.1 + 1.5 + 1.4);
    r.emitters[2].durationSec = 0.5;
    assert.equal(endEstimateSec(r), 0.1 + 0.5 + 1.4);
});

test("large-quad count on the reference recipe", () => {
    const lq = largeQuads(read("public/recipes/fire-explosion.json"));
    assert.equal(lq.total, 34);
    assert.deepEqual(lq.emitters.map((e) => [e.id, e.count]), [["flash", 1], ["fire-core", 19], ["smoke", 14]]);
});

test("relSpread", () => {
    assert.equal(relSpread([0, 0]), 0);
    assert.equal(relSpread([1, 2]), 0.5);
    assert.equal(relSpread([-4, -2]), 0.5);
});
