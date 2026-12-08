// M4: controlled comparison and seed groups (docs/particle-inspector-spec.md, sections 10, 12 and 13.2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkRecipe, type EmitterRecipe, type ParticleRecipe } from "../../recipe";
import { analyze } from "../analyzers/analyze";
import { captureRecipe } from "../capture/capture";
import { round6 } from "../capture/round";
import { estTokens } from "../report/format";
import { compareSides, DEFAULT_TOLERANCES, recipeDiff, renderComparison, type Conditions, type RunData, type Side } from "../report/compare";
import { renderGroupOverview } from "../report/group";
import { buildReport } from "../report/report";
import { ROOT } from "../node/store";
import type { CaptureOptions, CaptureResult } from "../schema";

const fire = JSON.parse(readFileSync(join(ROOT, "src", "inspector", "tests", "fixtures", "fire-explosion-v3.json"), "utf8")) as ParticleRecipe;

/** One emitter "e": burst of 20, fading opacity (no findings). */
function recipe(e: Partial<EmitterRecipe> = {}, extra: Partial<ParticleRecipe> = {}): ParticleRecipe {
    const r: ParticleRecipe = {
        schemaVersion: "0.1.0",
        name: "cmp",
        seed: 42,
        durationSec: 1,
        emitters: [
            {
                id: "e",
                startSec: 0,
                lifetimeSec: [0.5, 0.8],
                speedMps: [1, 2],
                shape: { type: "sphere", radius: 0.1 },
                gravityMps2: [0, -2, 0],
                startSize: [0.1, 0.1],
                sizeCurve: [[0, 1], [1, 1]],
                colorGradient: [[0, "#FFFFFF"], [1, "#FFFFFF"]],
                opacityCurve: [[0, 1], [1, 0]],
                render: { mode: "billboard", blend: "alpha", texture: "soft" },
                maxParticles: 100,
                burst: { count: [20, 20] },
                ...e,
            },
        ],
        ...extra,
    };
    assert.deepEqual(checkRecipe(r), []);
    return r;
}

function run(r: ParticleRecipe, options: CaptureOptions = {}, mutate?: (c: CaptureResult) => void): RunData {
    const c = captureRecipe(r, options);
    mutate?.(c);
    const seed = c.seed;
    const id = `${r.name}-${seed}-${String(c.dt_s).slice(2, 6)}`;
    const analysis = analyze(c, r, "test", id);
    const { samples: _s, events, unity_data: _u, ...rest } = c;
    const report = buildReport({ ...rest, run_id: id, recipe: { name: r.name, path: "x.json", sha256: "0" }, events: events.length }, analysis, r);
    return { run_id: id, seed, report, analysis, recipe: r };
}

function side(id: string, runs: RunData[], over: Partial<Conditions> = {}): Side {
    const r = runs[0].report;
    return {
        id,
        runs,
        conditions: {
            dt_s: r.conditions.dt_s,
            seeds: runs.map((x) => x.seed).sort((a, b) => a - b),
            engine: "engine",
            adapter: "adapter",
            code: "code",
            max_s: 2,
            truncated: runs.some((x) => x.report.conditions.truncated),
            particle_stride: r.conditions.particle_stride,
            ...over,
        },
    };
}

const one = (id: string, r: ParticleRecipe, options?: CaptureOptions, over?: Partial<Conditions>) => side(id, [run(r, options)], over);

test("a run against itself: controlled, no recipe diff, no change", () => {
    const s = one("a", fire);
    const c = compareSides(s, s);
    assert.equal(c.controlled, true);
    assert.deepEqual([c.recipe_changes, c.metrics, c.flips, c.findings], [[], [], [], []]);
    const text = renderComparison(c);
    assert.match(text, /^conditions: controlled/m);
    assert.match(text, /recipe diff:\n {2}none/);
    assert.match(text, /changed metrics: none beyond tolerance/);
});

test("an opacity edit: the recipe diff names the field, R2 is added, end-of-life alpha changes", () => {
    const c = compareSides(one("base", recipe()), one("cand", recipe({ opacityCurve: [[0, 1], [1, 0.9]] })));
    assert.equal(c.controlled, true);
    assert.deepEqual(c.recipe_changes.map((x) => x.pointer), ["/emitters/0/opacityCurve"]);
    assert.deepEqual(c.findings.map((f) => [f.rule, f.base_count, f.cand_count]), [["R2", 0, 1]]);
    const metrics = c.metrics.map((m) => m.metric);
    assert.ok(metrics.includes("alpha at end of life"), metrics.join());
    assert.ok(!metrics.includes("births"), "the burst did not change");
    const text = renderComparison(c);
    assert.match(text, /\/emitters\/0\/opacityCurve \(e\): \[\[0,1\],\[1,0\]\] → \[\[0,1\],\[1,0\.9\]\]/);
    assert.match(text, /added: R2 medium e · /);
});

test("different dt or seed: UNCONTROLLED, and nothing attributed to the recipe", () => {
    const r = recipe();
    const dt = compareSides(one("a", r), one("b", r, { dt: 1 / 120 }));
    assert.equal(dt.controlled, false);
    assert.match(dt.differences.join(), /^dt 1\/60 s vs 1\/120 s/);
    const text = renderComparison(dt);
    assert.match(text, /^UNCONTROLLED: dt 1\/60 s vs 1\/120 s\. Changes below are not attributed to the recipe edit\.$/m);
    assert.doesNotMatch(text, /follow from the recipe diff/);

    const seed = compareSides(one("a", r), one("b", r, { seed: 7 }));
    assert.deepEqual(seed.differences, ["seeds [42] vs [7]"]);
    assert.equal(seed.paired_by, "position");
});

test("engine, adapter, capture code, size limit and a truncated window are conditions too", () => {
    const r = recipe();
    const base = one("a", r);
    const cases: Array<[Partial<Conditions>, RegExp]> = [
        [{ engine: "other" }, /engine build or source/],
        [{ adapter: "other" }, /adapter \(toUnityData\)/],
        [{ code: "other" }, /inspector capture code/],
        [{ particle_stride: 3 }, /particles recorded every 1 vs 3 steps/],
        [{ truncated: true, max_s: 0.2 }, /capture window \(max-sec 2 vs 0\.2 s, truncated\)/],
    ];
    for (const [over, re] of cases) {
        const c = compareSides(base, { ...base, id: "b", conditions: { ...base.conditions, ...over } });
        assert.equal(c.controlled, false, re.source);
        assert.match(c.differences.join("; "), re);
    }
    // An engine change also changes the code hash; it is reported once, as the engine.
    const both = compareSides(base, { ...base, conditions: { ...base.conditions, engine: "x", code: "y" } });
    assert.deepEqual(both.differences, ["engine build or source"]);
});

test("a start time moved by less than one step is not a change; by more, it is", () => {
    const base = one("a", recipe());
    assert.deepEqual(compareSides(base, one("b", recipe({ startSec: 0.005 }))).metrics.filter((m) => m.metric === "first birth"), []);
    const moved = compareSides(base, one("b", recipe({ startSec: 0.1 })));
    const first = moved.metrics.find((m) => m.metric === "first birth");
    assert.ok(first);
    assert.deepEqual([first.base, first.cand], [[0], [0.1]]);
});

test("a check that stops matching shows as a conformance change and an added R1", () => {
    const r = recipe();
    const halve = (c: CaptureResult) => {
        for (const s of c.samples) {
            for (const p of s.emitters[0].particles ?? []) {
                p.rgba[3] = round6(p.rgba[3] * 0.5);
            }
        }
    };
    const c = compareSides(side("a", [run(r)]), side("b", [run(r, {}, halve)]));
    assert.deepEqual(c.flips.map((f) => `${f.check}: ${f.base} → ${f.cand}`), ["opacityCurve: match → mismatch"]);
    assert.ok(c.findings.some((f) => f.rule === "R1" && f.severity === "high" && f.cand_count === 1));
    assert.equal(c.findings[0].rule, "R1", "high findings first");
});

test("emitters matched by id: a renamed emitter is listed on each side, not compared", () => {
    const a = recipe();
    const b: ParticleRecipe = { ...a, emitters: [{ ...a.emitters[0], id: "renamed" }] };
    const c = compareSides(one("a", a), one("b", b));
    assert.deepEqual([c.only_in_baseline, c.only_in_candidate], [["e"], ["renamed"]]);
    assert.deepEqual(c.metrics, []);
    assert.match(renderComparison(c), /emitters only in baseline: e\n {2}emitters only in candidate: renamed/);
    const diff = recipeDiff(fire, { ...fire, emitters: [...fire.emitters].reverse() });
    assert.deepEqual(diff.changes.map((x) => x.pointer).at(-1), "/emitters (order)");
});

test("seed groups: paired by seed; a burst change counts on every seed, a seed-dependent one on some", () => {
    const seeds = [1, 2, 3];
    const group = (r: ParticleRecipe) => side("g", seeds.map((seed) => run(r, { seed })));
    const base = group(recipe({ burst: { count: [10, 30] } }));
    const fixed = compareSides(base, group(recipe({ burst: { count: [40, 40] } })));
    assert.equal(fixed.controlled, true);
    assert.equal(fixed.paired_by, "seed");
    const births = fixed.metrics.find((m) => m.metric === "births")!;
    assert.equal(births.changed_pairs, 3);
    assert.deepEqual(births.cand, [40, 40, 40]);
    assert.match(renderComparison(fixed), /births: med \d+ → med 40 \(on 3\/3 seeds\)/);

    const same = compareSides(base, group(recipe({ burst: { count: [10, 30] } })));
    assert.deepEqual(same.metrics, []);
});

test("group overview: min/median/max over seeds, findings with the seeds they fired on", () => {
    const seeds = [1, 2, 3, 4];
    // burst [0, 2]: some seeds draw 0 (R6 info), others not.
    const r = recipe({ burst: { count: [0, 2] }, opacityCurve: [[0, 1], [1, 1]] });
    const members = seeds.map((seed) => run(r, { seed }));
    const text = renderGroupOverview("cmp-seeds-000000000000", members.map((m) => ({ seed: m.seed, run_id: m.run_id, report: m.report })));
    assert.ok(estTokens(text) <= 1500);
    assert.match(text, /seeds 1, 2, 3, 4/);
    assert.match(text, /values: a\/b\/c = min\/median\/max over the seeds/);
    const births = members.map((m) => m.report.emitters[0].timing.births).sort();
    assert.match(text, new RegExp(`births ${births[0] === births[3] ? births[0] : `${births[0]}/[\\d.]+/${births[3]}`} \\(recipe burst \\[0,2\\]\\)`));
    for (const rule of new Set(members.flatMap((m) => m.analysis.findings.map((f) => f.rule)))) {
        const k = members.filter((m) => m.analysis.findings.some((f) => f.rule === rule)).length;
        assert.match(text, new RegExp(`${rule} \\w+ · e · fired on ${k}/4 seeds`), rule);
    }
});

test("comparison budget: within 1,500 by default; a small budget cuts lines and says how to see them", () => {
    const changed: ParticleRecipe = {
        ...fire,
        emitters: fire.emitters.map((e) => ({ ...e, speedMps: [e.speedMps[0] * 2, e.speedMps[1] * 2] as [number, number], lifetimeSec: [e.lifetimeSec[0] * 1.5, e.lifetimeSec[1] * 1.5] as [number, number] })),
    };
    const c = compareSides(one("a", fire), one("b", changed));
    const full = renderComparison(c);
    assert.ok(estTokens(full) <= 1500, `${estTokens(full)}`);
    const small = renderComparison(c, { budgetTokens: 300, allCommand: "npm run inspect -- compare --baseline a --candidate b --all" });
    assert.ok(estTokens(small) <= 340, `${estTokens(small)}`);
    assert.match(small, /^recipe diff:/m, "the recipe diff is never dropped");
    assert.match(small, /omitted: \d+ lines \(see: npm run inspect -- compare --baseline a --candidate b --all\)/);
    const all = renderComparison(c, { all: true });
    assert.doesNotMatch(all, /omitted:/);
    assert.match(all, /est\. tokens: \d+ of no budget \(--all\)/);
});

test("default tolerances are the ones in the spec", () => {
    assert.deepEqual(DEFAULT_TOLERANCES, { time_steps: 1, relative: 0.05, speed_mps: 0.01, distance_m: 0.01, accel_mps2: 0.05, curve: 0.02, fraction: 0.05 });
});
