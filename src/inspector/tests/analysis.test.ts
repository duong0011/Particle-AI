// M2: analyzers and finding rules (docs/particle-inspector-spec.md, sections 7, 8, 13.1 and 13.2).
// The first part runs recipes through the real adapter and engine; the second feeds hand-built sample streams.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkRecipe, type EmitterRecipe, type ParticleRecipe } from "../../recipe";
import { analyze } from "../analyzers/analyze";
import type { Analysis, Stats } from "../analyzers/types";
import { captureRecipe } from "../capture/capture";
import { EventTracker } from "../capture/events";
import { round6 } from "../capture/round";
import { ROOT } from "../node/store";
import type { CaptureOptions, CaptureResult, ParticleSample, StepSample } from "../schema";

type Vec3 = [number, number, number];

function load(path: string): ParticleRecipe {
    const input: unknown = JSON.parse(readFileSync(join(ROOT, path), "utf8"));
    assert.deepEqual(checkRecipe(input), []);
    return input as ParticleRecipe;
}

const fixture = (name: string) => load(join("src", "inspector", "tests", "fixtures", `${name}.json`));
const fire = load(join("src", "inspector", "tests", "fixtures", "fire-explosion-v3.json"));

/**
 * One emitter "e": a burst of `count` at t = 0, point shape, no gravity, fading opacity (so R2 stays quiet).
 * maxParticles 400 keeps the size limit at stride 1 (particles recorded at every step) for captures up to ~4 s.
 */
function recipe(e: Partial<EmitterRecipe> = {}, count = 20): ParticleRecipe {
    const r: ParticleRecipe = {
        schemaVersion: "0.1.0",
        name: "test",
        seed: 42,
        durationSec: 1,
        emitters: [
            {
                id: "e",
                startSec: 0,
                lifetimeSec: [1, 1],
                speedMps: [2, 2],
                shape: { type: "point", radius: 0 },
                gravityMps2: [0, 0, 0],
                startSize: [0.1, 0.1],
                sizeCurve: [[0, 1], [1, 1]],
                colorGradient: [[0, "#FFFFFF"], [1, "#FFFFFF"]],
                opacityCurve: [[0, 1], [1, 0]],
                render: { mode: "billboard", blend: "alpha", texture: "soft" },
                maxParticles: 400,
                burst: { count: [count, count] },
                ...e,
            },
        ],
    };
    assert.deepEqual(checkRecipe(r), []);
    return r;
}

function run(r: ParticleRecipe, options?: CaptureOptions): { a: Analysis; c: CaptureResult } {
    const c = captureRecipe(r, options);
    return { a: analyze(c, r, "test"), c };
}

function evidence(a: Analysis, emitter: string | null, metric: string) {
    const e = a.evidence.find((x) => x.emitter_id === emitter && x.metric === metric);
    assert.ok(e, `no evidence ${emitter}:${metric}`);
    return e;
}

const value = <T = Record<string, unknown>>(a: Analysis, emitter: string | null, metric: string) => evidence(a, emitter, metric).value as T;
const rules = (a: Analysis) => a.findings.map((f) => f.rule);
const mismatches = (a: Analysis) => a.evidence.filter((x) => x.verdict === "mismatch").map((x) => `${x.emitter_id}:${x.metric}`);
const near = (a: number, b: number, tol: number, what = "") => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} vs ${b} (± ${tol})`);
const len = (v: readonly number[]) => Math.hypot(v[0], v[1], v[2]);

/** Every number in the analysis is finite (JSON.stringify would hide NaN as null). */
function assertFinite(x: unknown, path = "analysis"): void {
    if (typeof x === "number") {
        assert.ok(Number.isFinite(x), `${path} = ${x}`);
    } else if (Array.isArray(x)) {
        x.forEach((v, i) => assertFinite(v, `${path}[${i}]`));
    } else if (x && typeof x === "object") {
        for (const [k, v] of Object.entries(x)) {
            assertFinite(v, `${path}.${k}`);
        }
    }
}

// ------------------------------------------------------------------------------------------------ 13.1 through the engine

test("fire-explosion: every conformance check matches or is explained, no findings", () => {
    const { a } = run(fire);
    assert.deepEqual(mismatches(a), []);
    assert.deepEqual(a.findings, []);
    for (const e of a.emitters) {
        assert.equal(e.conformance.mismatch, 0, e.id);
    }
    for (const x of a.evidence.filter((y) => y.verdict === "not_testable")) {
        assert.ok(x.limitations.length > 0, `${x.emitter_id}:${x.metric} is not testable without a reason`);
    }
    assertFinite(a);
});

test("the same capture always gives the same analysis and evidence ids; effect evidence comes first", () => {
    const c = captureRecipe(fire);
    const a = analyze(c, fire, "v");
    assert.equal(JSON.stringify(analyze(captureRecipe(fire), fire, "v")), JSON.stringify(a));
    assert.equal(a.evidence[0].id, "E01");
    assert.equal(a.evidence[0].emitter_id, null);
    assert.deepEqual(
        a.evidence.map((e) => e.id),
        a.evidence.map((_, i) => `E${String(i + 1).padStart(2, "0")}`)
    );
    assert.equal(new Set(a.evidence.map((e) => e.key)).size, a.evidence.length);
    for (const e of a.emitters) {
        for (const [metric, id] of Object.entries(e.evidence)) {
            assert.equal(a.evidence.find((x) => x.id === id)?.metric, metric);
        }
    }
});

test("constant velocity: speed 2 at every age, acceleration ≈ 0, no discontinuities", () => {
    const { a } = run(recipe({ speedMps: [2, 2] }));
    const m = value<{ start_speed: Stats; speed_by_age: number[]; total_acceleration_median: Vec3; discontinuities: { count: number } }>(a, "e", "motion");
    near(m.start_speed.min, 2, 1e-4, "start speed min");
    near(m.start_speed.max, 2, 1e-4, "start speed max");
    for (const s of m.speed_by_age) {
        near(s, 2, 1e-4, "speed by age");
    }
    assert.ok(len(m.total_acceleration_median) < 0.01, `acceleration ${m.total_acceleration_median}`);
    assert.equal(m.discontinuities.count, 0);
    assert.deepEqual(mismatches(a), []);
    assert.deepEqual(rules(a), []);
});

test("gravity: fitted acceleration ≈ g, apex at ≈ v₀/g", () => {
    const g = 9.81;
    const v0 = 5;
    const { a } = run(recipe({ speedMps: [v0, v0], shape: { type: "cone", radius: 0, angleDeg: 0 }, gravityMps2: [0, -g, 0], lifetimeSec: [1.5, 1.5] }));
    const m = value<{ total_acceleration_median: Vec3; apex_age_s: Stats; start_direction: { upward_fraction: number } }>(a, "e", "motion");
    near(m.total_acceleration_median[1], -g, 0.01, "a_y");
    near(m.total_acceleration_median[0], 0, 0.01, "a_x");
    assert.equal(m.start_direction.upward_fraction, 1);
    near(m.apex_age_s.median, v0 / g, 1 / 60, "apex age");
    assert.equal(evidence(a, "e", "conformance.gravityMps2").verdict, "match");
    assert.deepEqual(mismatches(a), []);
});

test("drag 2, no gravity: speed falls 2 m/s per second and stops at 0", () => {
    const { a, c } = run(recipe({ speedMps: [3, 3], drag: 2, lifetimeSec: [2, 2] }, 5));
    let checked = 0;
    for (const s of c.samples) {
        for (const p of s.emitters[0].particles ?? []) {
            near(len(p.vel), Math.max(3 - 2 * p.age_s, 0), 2e-3, `speed at age ${p.age_s}`);
            checked++;
        }
    }
    assert.ok(checked > 100);
    const m = value<{ speed_at_death: Stats }>(a, "e", "motion");
    assert.equal(m.speed_at_death.max, 0);
    assert.equal(evidence(a, "e", "conformance.drag").verdict, "match");
    assert.deepEqual(mismatches(a), []);
});

test("hemisphere starts in the upper half-space; cone 20° within 20° of +Y", () => {
    const hemi = run(recipe({ speedMps: [1, 1], shape: { type: "hemisphere", radius: 0.5 } }, 300)).a;
    assert.equal(evidence(hemi, "e", "conformance.shape").verdict, "match");
    assert.equal(value<{ start_direction: { upward_fraction: number } }>(hemi, "e", "motion").start_direction.upward_fraction, 1);

    const { a, c } = run(recipe({ speedMps: [1, 1], shape: { type: "cone", radius: 0, angleDeg: 20 } }, 300));
    assert.equal(evidence(a, "e", "conformance.shape").verdict, "match");
    for (const b of c.events) {
        if (b.type === "birth") {
            const angle = (Math.acos(Math.min(1, b.first.vel[1] / len(b.first.vel))) * 180) / Math.PI;
            assert.ok(angle <= 20.5, `particle ${b.id} starts ${angle}° from +Y`);
        }
    }
});

test("opacity [[0,1],[1,1]] fires R2, [[0,1],[1,0]] does not", () => {
    const constant = run(recipe({ opacityCurve: [[0, 1], [1, 1]] })).a;
    assert.deepEqual(rules(constant), ["R2"]);
    assert.deepEqual(constant.findings[0].emitter_ids, ["e"]);
    assert.ok(constant.findings[0].evidence_ids.length > 0);
    assert.deepEqual(rules(run(recipe({ opacityCurve: [[0, 1], [1, 0]] })).a), []);
});

test("every M1 fixture: no conformance mismatch, no NaN; R3 on capacity, R6 on empty", () => {
    for (const name of ["burst-100", "capacity", "rate-30", "steady", "staggered", "short-life", "empty"]) {
        const r = fixture(name);
        const { a } = run(r);
        assert.deepEqual(mismatches(a), [], name);
        assert.ok(!rules(a).includes("R1"), name);
        assert.ok(!rules(a).includes("R4"), `${name}: ${JSON.stringify(a.findings)}`);
        assertFinite(a, name);
        for (const f of a.findings) {
            assert.equal(f.evidence_ids.length > 0, true, `${name} ${f.id} has no evidence`);
        }
    }
    assert.ok(rules(run(fixture("capacity")).a).includes("R3"));
    const empty = run(fixture("empty")).a;
    const r6 = empty.findings.find((f) => f.rule === "R6");
    assert.ok(r6);
    assert.equal(r6.severity, "info", "burst [0,0] allows no births");
});

test("a truncated capture fires R7 naming the emitters still alive", () => {
    const { a, c } = run(fire, { maxSec: 0.2 });
    assert.equal(c.truncated, true);
    const r7 = a.findings.find((f) => f.rule === "R7");
    assert.ok(r7);
    assert.deepEqual(r7.emitter_ids, c.emitters.filter((e) => e.alive_at_end > 0).map((e) => e.id));
    assertFinite(a);
});

test("with particles recorded every 2nd step, step-pair checks are not testable, not mismatches", () => {
    const r = recipe({ speedMps: [3, 3], drag: 2, gravityMps2: [0, -9.81, 0], lifetimeSec: [2, 2] }, 5);
    const { a, c } = run(r, { maxSampleBytes: 1e5 });
    assert.ok(c.particle_stride > 1);
    assert.deepEqual(mismatches(a), []);
    for (const metric of ["conformance.drag", "conformance.gravityMps2"]) {
        const x = evidence(a, "e", metric);
        assert.equal(x.verdict, "not_testable", metric);
        assert.ok(x.limitations.length > 0);
    }
    assert.equal(value<{ total_acceleration_median: Vec3 | null }>(a, "e", "motion").total_acceleration_median, null);
});

// ------------------------------------------------------------------------------------------------ 13.2 hand-built streams

function particle(id: number, age: number, pos: Vec3, vel: Vec3, opts: { base?: Vec3; lifetime?: number; alpha?: number } = {}): ParticleSample {
    const lifetime = opts.lifetime ?? 10;
    return {
        id,
        age_s: round6(age),
        lifetime_s: lifetime,
        pos: pos.map(round6) as Vec3,
        vel: vel.map(round6) as Vec3,
        base_vel: (opts.base ?? vel).map(round6) as Vec3,
        size: [0.1, 0.1, 0.1],
        rot_z_deg: 0,
        rgba: [1, 1, 1, round6(opts.alpha ?? 1 - age / lifetime)],
    };
}

/**
 * A capture made from hand-built frames for the one-emitter recipe `r`: events and coverage come from the real
 * EventTracker, everything else from a one-step capture of `r`.
 */
function synthetic(r: ParticleRecipe, frames: Array<{ t: number; particles: ParticleSample[] }>, truncated = false): CaptureResult {
    const meta = captureRecipe(r, { maxSec: 1 / 60 });
    const tracker = new EventTracker([{ id: "e", maxParticles: r.emitters[0].maxParticles }], meta.dt_s);
    const samples: StepSample[] = frames.map((f, k) => {
        const active = k < frames.length - 1 || truncated;
        tracker.step(k + 1, f.t, [{ alive: f.particles.length, active, particles: f.particles }]);
        return { step: k + 1, t_s: f.t, emitters: [{ id: "e", alive: f.particles.length, active, particles: f.particles }] };
    });
    const { events, coverage } = tracker.finish();
    const end = frames.length ? frames[frames.length - 1].t : 0;
    return { ...meta, steps: frames.length, capture_window_s: [0, end], max_s: end, truncated, samples, events, emitters: coverage };
}

test("hand-built: constant velocity with irregular timestamps has no discontinuities", () => {
    const r = recipe({ speedMps: [1, 1], lifetimeSec: [10, 10] }, 3);
    const v: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0.6, 0.8]];
    const times = [0.01, 0.03, 0.04, 0.07, 0.1, 0.16, 0.17, 0.25];
    const frames = times.map((t) => ({ t, particles: v.map((d, i) => particle(i + 1, t, [d[0] * t, d[1] * t, d[2] * t], d)) }));
    const a = analyze(synthetic(r, frames, true), r, "test");
    const m = value<{ start_speed: Stats; total_acceleration_median: Vec3; discontinuities: { count: number } }>(a, "e", "motion");
    assert.equal(m.discontinuities.count, 0);
    near(m.start_speed.median, 1, 1e-4, "start speed");
    assert.ok(len(m.total_acceleration_median) < 1e-3);
    assert.equal(evidence(a, "e", "conformance.speedMps").verdict, "match");
    assert.ok(!rules(a).includes("R4"));
    assertFinite(a);
});

test("hand-built: analytic gravity (the engine's integrator) fits g and the apex", () => {
    const g = -9.81;
    const v0 = 4;
    const h = 1 / 60;
    const r = recipe({ speedMps: [v0, v0], gravityMps2: [0, g, 0], lifetimeSec: [1, 1], shape: { type: "cone", radius: 0, angleDeg: 0 } }, 1);
    const frames: Array<{ t: number; particles: ParticleSample[] }> = [];
    let y = 0;
    for (let k = 1; k <= 59; k++) {
        const t = round6(k * h);
        const vy = v0 + g * (k === 1 ? h : t); // first step: gravity × frame time, as in the engine
        y += vy * h;
        frames.push({ t, particles: [particle(1, t, [0, y, 0], [0, vy, 0], { lifetime: 1 })] });
    }
    frames.push({ t: round6(60 * h), particles: [] });
    const a = analyze(synthetic(r, frames), r, "test");
    const m = value<{ total_acceleration_median: Vec3; apex_age_s: Stats; discontinuities: { count: number } }>(a, "e", "motion");
    near(m.total_acceleration_median[1], g, 0.01, "a_y");
    near(m.apex_age_s.median, -v0 / g, h, "apex");
    assert.equal(m.discontinuities.count, 0);
    assert.equal(evidence(a, "e", "conformance.gravityMps2").verdict, "match");
});

test("hand-built: a single step and a single particle give no NaN and n = 1 stats", () => {
    const r = recipe({ speedMps: [1, 1] }, 1);
    const one = analyze(synthetic(r, [{ t: 1 / 60, particles: [particle(1, 1 / 60, [1 / 60, 0, 0], [1, 0, 0])] }], true), r, "test");
    assertFinite(one);
    const m = value<{ start_speed: Stats; total_acceleration_median: Vec3 | null }>(one, "e", "motion");
    assert.equal(m.start_speed.n, 1);
    assert.equal(m.total_acceleration_median, null, "no step pairs in a single step");
    assert.ok(rules(one).includes("R7"));
    const life = value<{ end_visible_ratio: Stats | null }>(one, "e", "lifecycle");
    assert.equal(life.end_visible_ratio, null, "no deaths, no end ratio");
});

test("hand-built: a stream truncated mid-effect fires R7 and has no deaths", () => {
    const r = recipe({ speedMps: [1, 1] }, 2);
    const frames = [1, 2, 3].map((k) => ({ t: round6(k / 60), particles: [1, 2].map((id) => particle(id, k / 60, [k / 60, 0, 0], [1, 0, 0])) }));
    const a = analyze(synthetic(r, frames, true), r, "test");
    assert.ok(rules(a).includes("R7"));
    assert.equal(value<{ deaths_not_by_lifetime: number; lifespan_s: Stats | null }>(a, "e", "lifecycle").lifespan_s, null);
    assertFinite(a);
});

test("alpha that deviates from the declared opacity curve fires R1 on opacityCurve", () => {
    const r = recipe({}, 20);
    const c = captureRecipe(r);
    for (const s of c.samples) {
        for (const p of s.emitters[0].particles ?? []) {
            p.rgba[3] = round6(p.rgba[3] * 0.5);
        }
    }
    const a = analyze(c, r, "test");
    assert.deepEqual(mismatches(a), ["e:conformance.opacityCurve"]);
    const r1 = a.findings.find((f) => f.rule === "R1");
    assert.ok(r1);
    assert.equal(r1.severity, "high");
    assert.deepEqual(r1.recipe_refs, ["/emitters/0/opacityCurve"]);
    assert.deepEqual(r1.evidence_ids, [evidence(a, "e", "conformance.opacityCurve").id]);
});
