// M1–M3: run ids, retention, the stored analysis and report, and the CLI end to end (docs/particle-inspector-spec.md, sections 6, 10, 12).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkRecipe, type ParticleRecipe } from "../../recipe";
import { analyze } from "../analyzers/analyze";
import type { Analysis } from "../analyzers/types";
import { captureRecipe } from "../capture/capture";
import { analyzerVersion, loadRun, pruneRuns, readAnalysis, ROOT, RUN_FILES, runDir, runId, writeAnalysis, type Manifest, type RunInputs } from "../node/store";

const base: RunInputs = { recipeName: "fire-explosion", recipe: { a: 1 }, seed: 42, dt: 1 / 60, maxSec: 2, maxSampleBytes: 50e6 };

test("run ids: equal inputs give equal ids; any input or code change gives a new one", () => {
    const id = runId(base, "code");
    assert.match(id, /^fire-explosion-[0-9a-f]{12}$/);
    assert.equal(runId({ ...base }, "code"), id);
    const variants: Array<[string, string]> = [
        ["seed", runId({ ...base, seed: 43 }, "code")],
        ["dt", runId({ ...base, dt: 1 / 120 }, "code")],
        ["maxSec", runId({ ...base, maxSec: 3 }, "code")],
        ["maxSampleBytes", runId({ ...base, maxSampleBytes: 1e6 }, "code")],
        ["recipe", runId({ ...base, recipe: { a: 2 } }, "code")],
        ["code", runId(base, "other code")],
    ];
    for (const [what, other] of variants) {
        assert.notEqual(other, id, what);
    }
    assert.equal(runId({ ...base, recipeName: "copy" }, "code").slice(-12), id.slice(-12), "the file name is only a label");
});

test("retention keeps the newest runs and the current one, and only touches run folders", () => {
    const dir = mkdtempSync(join(tmpdir(), "inspector-runs-"));
    try {
        const old = Date.now() / 1000 - 3600;
        for (let k = 0; k < 5; k++) {
            mkdirSync(join(dir, `run-${k}`));
            writeFileSync(join(dir, `run-${k}`, "manifest.json"), "{}");
            utimesSync(join(dir, `run-${k}`, "manifest.json"), old + k, old + k); // run-4 newest
        }
        mkdirSync(join(dir, "not-a-run"));
        mkdirSync(join(dir, "run-9.tmp-1"));
        utimesSync(join(dir, "run-9.tmp-1"), old, old);
        mkdirSync(join(dir, "run-8.tmp-2")); // fresh: may belong to a running capture

        const removed = pruneRuns("run-0", 3, dir);
        assert.deepEqual(removed.sort(), ["run-1", "run-2"]);
        for (const kept of ["run-0", "run-3", "run-4", "not-a-run", "run-8.tmp-2"]) {
            assert.ok(existsSync(join(dir, kept)), kept);
        }
        assert.ok(!existsSync(join(dir, "run-9.tmp-1")));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

function cli(...args: string[]) {
    const r = spawnSync(process.execPath, ["--import", "tsx", join(ROOT, "src/inspector/node/cli.ts"), ...args], { cwd: ROOT, encoding: "utf8" });
    return { code: r.status, out: r.stdout, err: r.stderr };
}

test("CLI capture writes a complete run, reuses it, and recaptures it byte for byte", () => {
    const recipe = "src/inspector/tests/fixtures/burst-100.json";
    const first = cli("capture", "--recipe", recipe, "--force");
    assert.equal(first.code, 0, first.err);
    const id = /^run: (\S+)/m.exec(first.out)![1];
    const dir = runDir(id);
    for (const f of RUN_FILES) {
        assert.ok(existsSync(join(dir, f)), f);
    }
    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Manifest;
    const events = readFileSync(join(dir, "events.ndjson"), "utf8").trim().split("\n");
    assert.equal(manifest.events, events.length);
    assert.equal(manifest.files["events.ndjson"], Buffer.byteLength(readFileSync(join(dir, "events.ndjson"))));
    assert.equal(manifest.emitters[0].births, 100);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "recipe.json"), "utf8")), JSON.parse(readFileSync(join(ROOT, recipe), "utf8")));
    assert.equal(manifest.recipe.path, recipe);
    assert.ok(manifest.limitations.length >= 3);

    const samples = readFileSync(join(dir, "samples.ndjson"));
    const cached = cli("capture", "--recipe", recipe);
    assert.equal(cached.code, 0);
    assert.match(cached.out, /cached/);
    const again = cli("capture", "--recipe", recipe, "--force");
    assert.equal(again.code, 0);
    assert.ok(readFileSync(join(dir, "samples.ndjson")).equals(samples));
    assert.ok(!existsSync(`${dir}.tmp-${process.pid}`));
});

test("CLI exit codes: invalid recipe 1, bad arguments 2", () => {
    const dir = mkdtempSync(join(tmpdir(), "inspector-bad-"));
    try {
        const bad = join(dir, "bad.json");
        writeFileSync(bad, JSON.stringify({ schemaVersion: "0.1.0", name: "bad", seed: 1, durationSec: 1, emitters: [] }));
        const invalid = cli("capture", "--recipe", bad);
        assert.equal(invalid.code, 1);
        assert.match(invalid.err, /invalid recipe/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
    assert.equal(cli("capture").code, 2);
    assert.equal(cli("capture", "--recipe", "fire-explosion", "--dt", "zero").code, 2);
    assert.equal(cli("report").code, 2);
    assert.equal(cli("nonsense").code, 2);
});

test("CLI capture stores analysis.json; it equals an analysis of the in-memory capture and is redone for new analyzer code", () => {
    const path = "src/inspector/tests/fixtures/capacity.json";
    const out = cli("capture", "--recipe", path);
    assert.equal(out.code, 0, out.err);
    assert.match(out.out, /^ {2}- A01 R2 medium · e · /m);
    assert.match(out.out, /^ {2}- A02 R3 medium · e · .*30 burst particles spawned late/m);
    const id = /^run: (\S+)/m.exec(out.out)![1];
    const version = analyzerVersion();
    const stored = readAnalysis(id, version);
    assert.ok(stored);

    // Stored files round-trip: the analysis of the loaded run is the analysis of the capture itself.
    const recipe = JSON.parse(readFileSync(join(ROOT, path), "utf8")) as ParticleRecipe;
    assert.deepEqual(checkRecipe(recipe), []);
    const { capture } = loadRun(id);
    assert.deepEqual(analyze(capture, recipe, version, id), stored);
    assert.deepEqual(JSON.parse(JSON.stringify(analyze(captureRecipe(recipe), recipe, version, id))), stored);

    // An analysis made by other analyzer code is not used, and the next capture command replaces it.
    writeAnalysis(id, { ...stored, analyzer_version: "analyzers-old", findings: [] } satisfies Analysis);
    assert.equal(readAnalysis(id, version), null);
    const again = cli("capture", "--recipe", path);
    assert.equal(again.code, 0);
    assert.match(again.out, /cached/);
    assert.deepEqual(readAnalysis(id, version), stored);
});

test("CLI queries: report (text, md, json), emitter, evidence, events; exit code 3 for unknown ids", () => {
    const out = cli("capture", "--recipe", "src/inspector/tests/fixtures/capacity.json");
    assert.equal(out.code, 0, out.err);
    const id = /^run: (\S+)/m.exec(out.out)![1];
    assert.match(out.out, /^est\. tokens: \d+ of 1500$/m);
    for (const f of ["report.json", "report.md", "analysis.json"]) {
        assert.ok(existsSync(join(runDir(id), f)), f);
    }

    const text = cli("report", "--run", id, "--budget-tokens", "400");
    assert.equal(text.code, 0, text.err);
    assert.match(text.out, /est\. tokens: \d+ of 400/);
    const json = cli("report", "--run", id, "--format", "json");
    assert.deepEqual(JSON.parse(json.out), JSON.parse(readFileSync(join(runDir(id), "report.json"), "utf8")));
    const md = cli("report", "--run", id, "--format", "md");
    assert.equal(md.out, readFileSync(join(runDir(id), "report.md"), "utf8"));

    const emitter = cli("emitter", "--run", id, "--id", "e", "--sections", "lifecycle,conformance", "--from", "0.1", "--to", "0.3");
    assert.equal(emitter.code, 0, emitter.err);
    assert.match(emitter.out, /^window 0\.1–0\.3 s/m);
    assert.match(emitter.out, /^lifecycle \(E\d+\):$/m);
    assert.match(emitter.out, /^ {2}E\d+ maxParticles match: /m);

    const evidence = cli("evidence", "--run", id, "--id", "E01,e02");
    assert.equal(evidence.code, 0, evidence.err);
    assert.match(evidence.out, /^E01 /m);
    assert.match(evidence.out, /^E02 /m);

    const events = cli("events", "--run", id, "--type", "saturation");
    assert.equal(events.code, 0, events.err);
    assert.match(events.out, /saturation e · alive = maxParticles 20 for \d+ steps/);
    assert.match(events.out, /showing 1–1 of 1/);

    assert.equal(cli("report", "--run", "nope-000000000000").code, 3);
    assert.equal(cli("emitter", "--run", id, "--id", "nope").code, 3);
    assert.equal(cli("evidence", "--run", id, "--id", "E999").code, 3);
    assert.equal(cli("events", "--run", id, "--emitter", "nope").code, 3);
    assert.equal(cli("report", "--run", "../etc").code, 2);
    assert.equal(cli("report", "--run", id, "--format", "pdf").code, 2);
    assert.equal(cli("emitter", "--run", id, "--id", "e", "--sections", "colour").code, 2);
    assert.equal(cli("events", "--run", id, "--type", "explosion").code, 2);
    assert.equal(cli("evidence", "--run", id, "--id", "E01", "--extra").code, 2);
    assert.equal(cli("compare", "--baseline", id, "--candidate", id).code, 2, "compare is M4");
});
