// M1: exact lifecycle events, coverage, truncation and the size limit (docs/particle-inspector-spec.md, 6.3 and 13.1).
// Recipe fixtures live in ./fixtures and go through the real adapter mapping and engine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkRecipe, type ParticleRecipe } from "../../recipe";
import { captureRecipe } from "../capture/capture";
import { EventTracker } from "../capture/events";
import { ROOT } from "../node/store";
import type { CaptureEvent, CaptureResult, ParticleSample } from "../schema";

function load(path: string): ParticleRecipe {
    const input: unknown = JSON.parse(readFileSync(path, "utf8"));
    assert.deepEqual(checkRecipe(input), [], path);
    return input as ParticleRecipe;
}
const fixture = (name: string) => load(join(ROOT, "src/inspector/tests/fixtures", `${name}.json`));
const fireExplosion = load(join(ROOT, "src/inspector/tests/fixtures/fire-explosion-v3.json"));

type Of<T extends CaptureEvent["type"]> = Extract<CaptureEvent, { type: T }>;
const ofType = <T extends CaptureEvent["type"]>(c: CaptureResult, type: T, emitter?: string) =>
    c.events.filter((e): e is Of<T> => e.type === type && (emitter === undefined || e.emitter === emitter));
const near = (a: number, b: number, tol = 1e-5) => Math.abs(a - b) <= tol;

/** Births − deaths up to each step must equal the alive count the engine reports at that step. */
function assertAliveFromEvents(c: CaptureResult) {
    c.emitters.forEach((cov, i) => {
        const delta = new Map<number, number>();
        for (const e of c.events) {
            if (e.emitter === cov.id && (e.type === "birth" || e.type === "death")) {
                delta.set(e.step, (delta.get(e.step) ?? 0) + (e.type === "birth" ? 1 : -1));
            }
        }
        let alive = 0;
        for (const s of c.samples) {
            alive += delta.get(s.step) ?? 0;
            assert.equal(alive, s.emitters[i].alive, `${cov.id} step ${s.step}`);
        }
        assert.equal(cov.births - cov.deaths, cov.alive_at_end, cov.id);
    });
}

test("events are in step order and rebuild every alive count (all fixtures + fire-explosion)", () => {
    for (const name of ["burst-100", "capacity", "rate-30", "steady", "staggered", "short-life", "empty"]) {
        const c = captureRecipe(fixture(name));
        assert.ok(c.events.every((e, n) => n === 0 || c.events[n - 1].step <= e.step), name);
        assertAliveFromEvents(c);
    }
    assertAliveFromEvents(captureRecipe(fireExplosion));
});

test("burst of 100: exactly 100 births at startSec and 100 lifetime deaths at startSec + lifetime", () => {
    const c = captureRecipe(fixture("burst-100"));
    const births = ofType(c, "birth");
    assert.equal(births.length, 100);
    assert.ok(births.every((b) => near(b.t_s, 0.1)));
    const deaths = ofType(c, "death");
    assert.equal(deaths.length, 100);
    for (const d of deaths) {
        assert.equal(d.reason, "lifetime");
        assert.ok(near(d.t_expected_s!, 0.6));
        assert.ok(d.t_expected_s! > d.t_range_s[0] - 1e-5 && d.t_expected_s! <= d.t_range_s[1] + 1e-5, `death ${d.id} expected ${d.t_expected_s} in ${d.t_range_s}`);
    }
    const start = ofType(c, "emitter_start");
    assert.equal(start.length, 1);
    assert.ok(near(start[0].t_s, 0.1));
    assert.equal(ofType(c, "emitter_end").length, 1);
    assert.deepEqual(
        { births: c.emitters[0].births, deaths: c.emitters[0].deaths, unobserved: c.emitters[0].unobserved, truncated: c.truncated },
        { births: 100, deaths: 100, unobserved: 0, truncated: false }
    );
});

test("burst over maxParticles is deferred, not dropped: 50 into a cap of 20 spawn as 20, 20, 10", () => {
    // The engine adds the burst to its emission accumulator and spawns only up to maxParticles; the rest stays in the
    // accumulator and spawns once particles die (unityParticleSimulation.ts, _emit).
    const c = captureRecipe(fixture("capacity"));
    const perStep = new Map<number, number>();
    for (const b of ofType(c, "birth")) {
        perStep.set(b.step, (perStep.get(b.step) ?? 0) + 1);
    }
    assert.deepEqual([...perStep.values()], [20, 20, 10]);
    assert.equal(c.emitters[0].peak_alive, 20);
    const sat = ofType(c, "saturation");
    assert.equal(sat.length, 1);
    assert.equal(sat[0].max_particles, 20);
    assert.ok(sat[0].steps > 1);
    assert.equal(c.emitters[0].saturated_steps, sat[0].steps);
});

test("rate 30/s for 1 s: 30 ± 1 births, evenly spaced", () => {
    const c = captureRecipe(fixture("rate-30"));
    const times = ofType(c, "birth").map((b) => b.t_s);
    assert.ok(times.length >= 29 && times.length <= 31, `${times.length} births`);
    for (let k = 1; k < times.length; k++) {
        assert.ok(near(times[k] - times[k - 1], 1 / 30, 1e-4), `gap ${times[k] - times[k - 1]}`);
    }
});

test("steady state: births and deaths both counted while the alive count stays flat", () => {
    const c = captureRecipe(fixture("steady"));
    const cov = c.emitters[0];
    assert.ok(cov.births >= 119 && cov.births <= 121, `${cov.births} births`);
    assert.equal(cov.deaths, cov.births);
    const plateau = c.samples.filter((s) => s.t_s >= 0.6 && s.t_s <= 1.9).map((s) => s.emitters[0].alive);
    assert.ok(plateau.every((n) => n >= 29 && n <= 31), `plateau ${Math.min(...plateau)}–${Math.max(...plateau)}`);
    const deathsOnPlateau = ofType(c, "death").filter((d) => d.t_range_s[1] >= 0.6 && d.t_range_s[1] <= 1.9);
    assert.ok(deathsOnPlateau.length > 60);
});

test("staggered lifetimes with swap-remove: every id lives one unbroken run of steps and never jumps", () => {
    const c = captureRecipe(fixture("staggered"));
    const runs = new Map<number, number[]>();
    let previous = new Map<number, ParticleSample>();
    for (const s of c.samples) {
        const now = new Map(s.emitters[0].particles!.map((p) => [p.id, p]));
        for (const [id, p] of now) {
            const steps = runs.get(id) ?? [];
            steps.push(s.step);
            runs.set(id, steps);
            const q = previous.get(id);
            if (q) {
                for (let a = 0; a < 3; a++) {
                    assert.ok(Math.abs(p.pos[a] - q.pos[a] - p.vel[a] * c.dt_s) < 5e-5, `id ${id} step ${s.step}`);
                }
            }
        }
        previous = now;
    }
    for (const [id, steps] of runs) {
        assert.equal(steps.at(-1)! - steps[0] + 1, steps.length, `id ${id} reappeared`);
    }
    assert.equal(runs.size, c.emitters[0].births);
    assert.deepEqual([...runs.keys()].sort((a, b) => a - b), Array.from({ length: runs.size }, (_, k) => k + 1));
});

test("lifetimes shorter than a step: every particle still seen once, none unobserved", () => {
    const c = captureRecipe(fixture("short-life"));
    const cov = c.emitters[0];
    assert.equal(cov.births, 60);
    assert.equal(cov.unobserved, 0);
    assert.equal(ofType(c, "unobserved").length, 0);
    assert.ok(ofType(c, "death").every((d) => d.reason === "lifetime" && d.step === ofType(c, "birth").find((b) => b.id === d.id)!.step + 1));
});

test("empty emitter: no births, an end event, no NaN", () => {
    const c = captureRecipe(fixture("empty"));
    assert.equal(c.truncated, false);
    assert.deepEqual(
        c.events.map((e) => e.type),
        ["emitter_end"]
    );
    const cov = c.emitters[0];
    for (const [k, v] of Object.entries(cov)) {
        assert.ok(v === null || typeof v === "string" || Number.isFinite(v), `${k} = ${v}`);
    }
    assert.equal(cov.first_birth_t_s, null);
});

test("truncated capture: particles alive at the end have no death and are counted", () => {
    const c = captureRecipe(fireExplosion, { maxSec: 0.2 });
    assert.equal(c.truncated, true);
    assert.ok(c.emitters.some((e) => e.alive_at_end > 0));
    for (const e of c.emitters) {
        assert.equal(e.births, e.deaths + e.alive_at_end, e.id);
    }
    assert.ok(c.limitations.some((l) => l.includes("max-sec")));
});

test("size limit: particles kept every k-th step, events and alive counts unchanged", () => {
    const full = captureRecipe(fireExplosion);
    const small = captureRecipe(fireExplosion, { maxSampleBytes: 200_000 });
    assert.equal(full.particle_stride, 1);
    assert.ok(small.particle_stride > 1);
    assert.deepEqual(small.events, full.events);
    assert.deepEqual(small.emitters, full.emitters);
    small.samples.forEach((s, k) => {
        assert.deepEqual(
            s.emitters.map((e) => e.alive),
            full.samples[k].emitters.map((e) => e.alive)
        );
        const kept = (s.step - 1) % small.particle_stride === 0;
        assert.ok(s.emitters.every((e) => (kept ? e.particles !== null : e.particles === null)), `step ${s.step}`);
    });
    assert.ok(small.limitations.some((l) => l.includes(`every ${small.particle_stride}th step`)));
});

// ------------------------------------------------------------------------------------- EventTracker on its own

function particle(id: number, age: number, lifetime: number): ParticleSample {
    return { id, age_s: age, lifetime_s: lifetime, pos: [0, 0, 0], vel: [0, 0, 0], base_vel: [0, 0, 0], size: [1, 1, 1], rot_z_deg: 0, rgba: [1, 1, 1, 1] };
}

test("ids missing from the birth sequence are reported as unobserved", () => {
    const t = new EventTracker([{ id: "e", maxParticles: 10 }], 0.1);
    t.step(1, 0.1, [{ alive: 2, active: true, particles: [particle(1, 0.1, 1), particle(2, 0.1, 1)] }]);
    t.step(2, 0.2, [{ alive: 3, active: true, particles: [particle(1, 0.2, 1), particle(2, 0.2, 1), particle(5, 0.05, 1)] }]);
    const { events, coverage } = t.finish();
    const unobserved = events.filter((e) => e.type === "unobserved");
    assert.deepEqual(unobserved, [{ type: "unobserved", emitter: "e", ids: [3, 4], step_range: [1, 2], step: 2 }]);
    assert.equal(coverage[0].unobserved, 2);
    assert.equal(coverage[0].alive_at_end, 3);
});

test("a particle removed before its lifetime is a death with reason unknown", () => {
    const t = new EventTracker([{ id: "e", maxParticles: 10 }], 0.1);
    t.step(1, 0.1, [{ alive: 1, active: true, particles: [particle(1, 0.1, 1)] }]);
    t.step(2, 0.2, [{ alive: 0, active: false, particles: [] }]);
    const death = t.finish().events.find((e) => e.type === "death");
    assert.ok(death && death.type === "death");
    assert.equal(death.reason, "unknown");
    assert.equal(death.t_expected_s, null);
    assert.deepEqual(death.t_range_s, [0.1, 0.2]);
});
