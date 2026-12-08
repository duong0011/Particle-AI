// M1: run ids, retention, and the CLI end to end (docs/particle-inspector-spec.md, sections 6, 10, 12).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pruneRuns, ROOT, RUN_FILES, runDir, runId, type Manifest, type RunInputs } from "../node/store";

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
    const id = /^run (\S+)/m.exec(first.out)![1];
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
