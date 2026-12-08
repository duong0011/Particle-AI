// M0 checks for the headless capture (docs/particle-inspector-spec.md, sections 5 and 14).
// Particles are recorded at every step here (default size limit), so particles is never null.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkRecipe, type ParticleRecipe } from "../../recipe";
import { captureRecipe } from "../capture/capture";
import { ROOT } from "../node/store";

function loadFixture(name: string): ParticleRecipe {
    const input: unknown = JSON.parse(readFileSync(join(ROOT, "src", "inspector", "tests", "fixtures", `${name}.json`), "utf8"));
    assert.deepEqual(checkRecipe(input), []);
    return input as ParticleRecipe;
}

// Frozen copy of fire-explosion v3: tuning public/recipes/fire-explosion.json must not move pinned numbers.
const recipe = loadFixture("fire-explosion-v3");

/** Every particle id seen per emitter. */
function births(capture: ReturnType<typeof captureRecipe>): Map<string, Set<number>> {
    const out = new Map<string, Set<number>>(capture.emitters.map((e) => [e.id, new Set<number>()]));
    for (const s of capture.samples) {
        for (const e of s.emitters) {
            for (const p of e.particles ?? []) {
                out.get(e.id)!.add(p.id);
            }
        }
    }
    return out;
}

test("same recipe and seed give identical captures in one process", () => {
    const a = captureRecipe(recipe);
    const b = captureRecipe(recipe);
    assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test("a different seed gives a different capture", () => {
    assert.notEqual(JSON.stringify(captureRecipe(recipe, { seed: 1 }).samples), JSON.stringify(captureRecipe(recipe, { seed: 2 }).samples));
});

test("Math.random is restored after a capture, also when it throws", () => {
    const original = Math.random;
    captureRecipe(recipe);
    assert.equal(Math.random, original);
    assert.throws(() => captureRecipe(recipe, { dt: -1 }));
    assert.equal(Math.random, original);
});

test("the capture ends when every emitter is done, before max-sec", () => {
    const c = captureRecipe(recipe);
    assert.equal(c.truncated, false);
    assert.ok(c.samples.at(-1)!.emitters.every((e) => !e.active && e.alive === 0));
});

test("max-sec truncates and says so", () => {
    const c = captureRecipe(recipe, { maxSec: 0.2 });
    assert.equal(c.truncated, true);
    assert.equal(c.steps, 12);
});

test("burst counts fall inside the recipe ranges over several seeds", () => {
    for (const seed of [1, 2, 3, 42, 99]) {
        const seen = births(captureRecipe(recipe, { seed }));
        for (const e of recipe.emitters) {
            const n = seen.get(e.id)!.size;
            const [min, max] = e.burst!.count;
            assert.ok(n >= min && n <= max, `${e.id} seed ${seed}: ${n} births, recipe [${min}, ${max}]`);
        }
    }
});

test("vel is the velocity that moved the particle during the step", () => {
    const c = captureRecipe(recipe);
    let checked = 0;
    for (let k = 1; k < c.samples.length; k++) {
        c.samples[k].emitters.forEach((e, i) => {
            const before = new Map(c.samples[k - 1].emitters[i].particles!.map((p) => [p.id, p]));
            for (const p of e.particles!) {
                const q = before.get(p.id);
                if (!q) {
                    continue;
                }
                for (let a = 0; a < 3; a++) {
                    assert.ok(Math.abs(p.pos[a] - q.pos[a] - p.vel[a] * c.dt_s) < 2e-5);
                }
                checked++;
            }
        });
    }
    assert.ok(checked > 1000);
});

test("burst particles carry their sub-step age: birth time = startSec", () => {
    const c = captureRecipe(recipe);
    recipe.emitters.forEach((e, i) => {
        const first = c.samples.find((s) => s.emitters[i].particles!.length)!;
        for (const p of first.emitters[i].particles!) {
            assert.ok(Math.abs(first.t_s - p.age_s - e.startSec) < 1e-5, `${e.id}: born ${first.t_s - p.age_s}, startSec ${e.startSec}`);
        }
    });
});
