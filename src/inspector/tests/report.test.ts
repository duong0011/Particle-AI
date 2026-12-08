// M3: report, overview budget and the query renderers (docs/particle-inspector-spec.md, sections 9, 10, 13.2, 13.3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkRecipe, type EmitterRecipe, type ParticleRecipe } from "../../recipe";
import { analyze } from "../analyzers/analyze";
import type { Analysis } from "../analyzers/types";
import { captureRecipe } from "../capture/capture";
import { round6 } from "../capture/round";
import { estTokens } from "../report/format";
import { EMITTER_BUDGET, EVENTS_BUDGET, EVIDENCE_BUDGET, renderEmitter, renderEvents, renderEvidence, SECTIONS, windowSummary } from "../report/queries";
import { buildReport, type ReportRun } from "../report/report";
import { OVERVIEW_BUDGET, renderMarkdown, renderOverview } from "../report/render";
import { ROOT } from "../node/store";
import type { CaptureResult } from "../schema";

const fire = JSON.parse(readFileSync(join(ROOT, "src", "inspector", "tests", "fixtures", "fire-explosion-v3.json"), "utf8")) as ParticleRecipe;
assert.deepEqual(checkRecipe(fire), []);

function runInfo(c: CaptureResult, id: string): ReportRun {
    const { samples: _s, events, unity_data: _u, ...rest } = c;
    return { ...rest, run_id: id, recipe: { name: c.recipe_name, path: "test.json", sha256: "0" }, events: events.length };
}

function all(r: ParticleRecipe, id = "test-000000000000") {
    const capture = captureRecipe(r);
    const analysis = analyze(capture, r, "test", id);
    const report = buildReport(runInfo(capture, id), analysis, r);
    return { capture, analysis, report, id };
}

/** "est. tokens: n of b" → [n, b] */
function claimed(text: string): [number, number] {
    const m = /est\. tokens: (\d+) of (\d+)/.exec(text);
    assert.ok(m, "no token line");
    return [Number(m[1]), Number(m[2])];
}

function assertWithin(text: string, budget: number) {
    const [n, b] = claimed(text);
    assert.equal(b, budget);
    assert.ok(estTokens(text) <= budget, `${estTokens(text)} est. tokens > ${budget}`);
    assert.ok(Math.abs(n - estTokens(text)) <= 10, `claimed ${n}, measured ${estTokens(text)}`);
    assert.ok(!/NaN|undefined|\[object/.test(text), text);
}

/** Every E.. and A.. id in a text exists in the analysis. */
function assertIdsExist(text: string, a: Analysis) {
    const ev = new Set(a.evidence.map((e) => e.id));
    for (const m of text.matchAll(/\bE(\d{2,})\b/g)) {
        assert.ok(ev.has(m[0]), `${m[0]} is not an evidence id`);
    }
    const fs = new Set(a.findings.map((f) => f.id));
    for (const m of text.matchAll(/\bA(\d{2,})\b/g)) {
        assert.ok(fs.has(m[0]), `${m[0]} is not a finding id`);
    }
}

test("fire-explosion overview: within budget, every emitter and limitation, ids that exist", () => {
    const { analysis, report, id } = all(fire);
    const text = renderOverview(report);
    assertWithin(text, OVERVIEW_BUDGET);
    assertIdsExist(text, analysis);
    assert.match(text, new RegExp(`run: ${id}`));
    for (const e of fire.emitters) {
        assert.match(text, new RegExp(`- ${e.id}: `), e.id);
    }
    for (const l of report.limitations) {
        assert.ok(text.includes(l), l);
    }
    assert.match(text, /findings: none/);
    assert.doesNotMatch(text, /omitted:/);
    // The flash's single particle and 0.09 s life appear (spec 13.3).
    assert.match(text, /flash: additive billboard \| births 1 /);
    assert.match(text, /lifespan 0\.09 s/);
    assert.match(text, /timeline \(first birth, s\): flash 0 → fire-core 0\.02 → sparks 0\.05 → smoke 0\.12/);
    // With drag, the net acceleration (a median over mixed speeds) is not shown: it read like a gravity mismatch.
    assert.match(text, /fire-core.*\n.*forces: gravity \[0, 1\.5, 0\] \+ drag 3 m\/s² against the velocity, both applied as declared \(per-step checks E\d+, E\d+\)/);
    assert.doesNotMatch(text, /net accel/);
});

test("report.json and report.md are deterministic and complete", () => {
    const a = all(fire);
    const b = all(fire);
    assert.equal(JSON.stringify(a.report), JSON.stringify(b.report));
    const md = renderMarkdown(a.report, a.analysis.evidence);
    assert.equal(md, renderMarkdown(b.report, b.analysis.evidence));
    const conformance = a.analysis.evidence.filter((e) => e.verdict);
    for (const e of conformance) {
        assert.ok(md.includes(`| ${e.id} |`), `${e.id} missing from the conformance tables`);
    }
    assertIdsExist(md, a.analysis);
    assert.ok(!/NaN|undefined/.test(md));
});

test("emitter query: chosen sections within 800, omitted sections named, window from samples", () => {
    const { capture, analysis, id } = all(fire);
    const life = renderEmitter(analysis, fire, { run: id, emitter: "sparks", sections: ["lifecycle"] });
    assertWithin(life, EMITTER_BUDGET);
    assert.match(life, /^lifecycle \(E\d+\):$/m);
    assert.match(life, /alpha: \[1, 1, 1, 1, 1, 0\.898, /);
    assertIdsExist(life, analysis);

    const everything = renderEmitter(analysis, fire, { run: id, emitter: "sparks", sections: [...SECTIONS] });
    assertWithin(everything, EMITTER_BUDGET);
    assert.match(everything, /omitted: sections .* \(ask: npm run inspect -- emitter --run .* --sections /);

    const w = windowSummary(capture, fire, 2, 0.3, 0.5);
    assert.equal(w.steps, 13);
    assert.equal(w.births, 0);
    assert.equal(w.deaths, capture.events.filter((e) => e.type === "death" && e.emitter === "sparks" && e.t_range_s[1] >= 0.3 && e.t_range_s[1] <= 0.5).length);
    const windowed = renderEmitter(analysis, fire, { run: id, emitter: "sparks", sections: ["timing"], window: w });
    assertWithin(windowed, EMITTER_BUDGET);
    assert.match(windowed, /window 0\.3–0\.5 s \(measured from samples; sections below cover the whole run\)/);
});

test("evidence query: exact value, method, declared field and locator; budget cuts, never silently", () => {
    const { analysis, id } = all(fire);
    const gravity = analysis.evidence.find((e) => e.key === "sparks:conformance.gravityMps2")!;
    const text = renderEvidence(analysis, [gravity.id], id);
    assertWithin(text, EVIDENCE_BUDGET);
    assert.ok(text.includes(JSON.stringify(gravity.value)));
    assert.match(text, /declared: \/emitters\/2\/gravityMps2 = \[0,-6,0\]/);
    assert.match(text, /verdict: match · tolerance: /);
    assert.match(text, new RegExp(`locator: \\.inspector/runs/${id}/`));

    const many = renderEvidence(analysis, analysis.evidence.map((e) => e.id), id);
    assertWithin(many, EVIDENCE_BUDGET);
    assert.match(many, /omitted: \d+ items: E\d+/);
});

test("events query: filters, pages with a cursor, stays within budget", () => {
    const { capture, id } = all(fire);
    const deaths = capture.events.filter((e) => e.type === "death" && e.emitter === "sparks");
    const first = renderEvents(capture.events, { emitter: "sparks", type: "death" }, id, 10, 0);
    assertWithin(first.text, EVENTS_BUDGET);
    assert.equal(first.total, deaths.length);
    assert.equal(first.next, 10);
    assert.match(first.text, /--cursor 10/);
    const pages: string[] = [];
    let cursor: number | null = 0;
    while (cursor !== null) {
        const page = renderEvents(capture.events, { emitter: "sparks", type: "death" }, id, 10, cursor);
        assertWithin(page.text, EVENTS_BUDGET);
        pages.push(...page.text.split("\n").filter((l) => l.includes("· death sparks#")));
        cursor = page.next;
    }
    assert.equal(pages.length, deaths.length);
    assert.equal(new Set(pages).size, deaths.length);

    const window = renderEvents(capture.events, { from: 0, to: 0.06 }, id, 100);
    for (const line of window.text.split("\n").filter((l) => l.startsWith("t "))) {
        const t = Number(/^t ([\d.]+)/.exec(line)![1]);
        assert.ok(t <= 0.06 + 1e-9, line);
    }
    assert.equal(renderEvents(capture.events, { emitter: "flash", type: "saturation" }, id).total, 1);
});

// ------------------------------------------------------------------------------------------------ 13.2 large run

/** 20 emitters × 2,000 particles; emitters 3 and 11 get their alpha halved (R1, high); all have constant opacity (R2). */
function large() {
    const emitter = (k: number): EmitterRecipe => ({
        id: `layer-${String(k).padStart(2, "0")}`,
        startSec: round6(k * 0.01),
        lifetimeSec: [0.1, 0.15],
        speedMps: [1, 2],
        shape: { type: "sphere", radius: 0.2 },
        gravityMps2: [0, -2, 0],
        startSize: [0.05, 0.1],
        sizeCurve: [[0, 1], [1, 0.5]],
        colorGradient: [[0, "#FFFFFF"], [1, "#FF8800"]],
        opacityCurve: [[0, 1], [1, 1]],
        render: { mode: "billboard", blend: "additive", texture: "soft" },
        maxParticles: 2000,
        burst: { count: [2000, 2000] },
    });
    const r: ParticleRecipe = { schemaVersion: "0.1.0", name: "large", seed: 7, durationSec: 0.3, emitters: Array.from({ length: 20 }, (_, k) => emitter(k)) };
    assert.deepEqual(checkRecipe(r), []);
    // The size limit is pessimistic (every emitter full at every step) and would record every 24th step; raise it so
    // the per-step checks run on everything.
    const capture = captureRecipe(r, { maxSampleBytes: 2e9 });
    for (const s of capture.samples) {
        for (const k of [3, 11]) {
            for (const p of s.emitters[k].particles ?? []) {
                p.rgba[3] = round6(p.rgba[3] * 0.5);
            }
        }
    }
    const id = "large-000000000000";
    const analysis = analyze(capture, r, "test", id);
    return { r, capture, analysis, report: buildReport(runInfo(capture, id), analysis, r), id };
}

test("large run (20 emitters × 2,000 particles) at a 500-token budget: omitted counts and handles, high findings kept", () => {
    const started = performance.now();
    const { capture, analysis, report } = large();
    const ms = performance.now() - started;
    assert.equal(capture.emitters.reduce((a, e) => a + e.births, 0), 40000);
    assert.equal(capture.particle_stride, 1);
    const high = analysis.findings.filter((f) => f.severity === "high");
    assert.deepEqual(high.map((f) => `${f.rule} ${f.emitter_ids[0]}`), ["R1 layer-03", "R1 layer-11"]);
    assert.ok(analysis.findings.some((f) => f.severity === "medium"));

    const text = renderOverview(report, { budgetTokens: 500 });
    assertWithin(text, 500);
    for (const f of high) {
        assert.ok(text.includes(`${f.id} R1 high`), `high finding ${f.id} dropped`);
    }
    for (const l of report.limitations) {
        assert.ok(text.includes(l), "limitation dropped");
    }
    assert.match(text, /omitted: \d+ medium( and \d+ info)? findings \(see: npm run inspect -- report --run large-000000000000 --format md\)/);
    assert.match(text, /omitted: \d+ emitters: layer-\d\d.* \(see: npm run inspect -- emitter --run large-000000000000 --id <emitter>; all: npm run inspect -- report --run large-000000000000 --format md\)/);
    assert.match(text, /timeline: 20 emitters, first births 0 s \(layer-00\) to 0\.19 s \(layer-19\)/);
    // Emitters with a high finding are the ones kept when emitters are omitted.
    const shown = [...text.matchAll(/^ {2}- (layer-\d\d): /gm)].map((m) => m[1]);
    for (const e of ["layer-03", "layer-11"].slice(0, shown.length)) {
        assert.ok(shown.includes(e), `${e} (high finding) not shown; shown: ${shown}`);
    }
    // The default budget holds it too, in one-line emitter form.
    const full = renderOverview(report);
    assertWithin(full, OVERVIEW_BUDGET);
    console.log(`  large run: capture + analysis ${Math.round(ms)} ms, overview ${estTokens(text)} est. tokens at budget 500`);
});
