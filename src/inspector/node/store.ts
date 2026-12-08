// Run store (Node only): run ids, .inspector/runs/<id>/ files, reuse of an existing capture, retention.
// docs/particle-inspector-spec.md, sections 6 and 12.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ParticleRecipe } from "../../recipe";
import type { Analysis } from "../analyzers/types";
import type { CaptureEvent, CaptureResult, StepSample } from "../schema";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const RUNS_DIR = join(ROOT, ".inspector", "runs");
/** Newest runs kept; older run folders are deleted after each new capture. */
export const KEEP_RUNS = 50;

const ENGINE = "src/renderers/babylon-unity/engine";
const ADAPTER = "src/renderers/babylon-unity/toUnityData.ts";
/** Files whose content changes what a capture produces. Any edit to them gives new run ids. */
const CODE_INPUTS = [ADAPTER, `${ENGINE}/BUILD.txt`, `${ENGINE}/SOURCE.md`, `${ENGINE}/src/unity`, "src/inspector/capture", "src/inspector/schema.ts"];

/** Files of a complete run, in the order they are written; manifest.json last, so a run with a manifest is whole. */
export const RUN_FILES = ["recipe.json", "unity-data.json", "samples.ndjson", "events.ndjson", "manifest.json"] as const;

function sha256(data: string | Buffer): string {
    return createHash("sha256").update(data).digest("hex");
}

/** Hash of a file, or of every file in a folder (sorted by name, dot files skipped). */
function hashPath(path: string): string {
    const abs = join(ROOT, path);
    if (!existsSync(abs)) {
        throw new Error(`missing capture input ${path}`);
    }
    if (statSync(abs).isFile()) {
        return sha256(readFileSync(abs));
    }
    const names = readdirSync(abs).filter((n) => !n.startsWith(".")).sort();
    return sha256(names.map((n) => `${n}:${hashPath(join(path, n))}`).join("\n"));
}

/** One hash over the engine copy, the adapter mapping and the capture code. */
export function codeHash(): string {
    return sha256(CODE_INPUTS.map((p) => `${p}:${hashPath(p)}`).join("\n"));
}

export function engineInfo(): Manifest["engine"] {
    const babylon = JSON.parse(readFileSync(join(ROOT, "node_modules/@babylonjs/core/package.json"), "utf8")) as { version: string };
    return {
        build_sha256: hashPath(`${ENGINE}/BUILD.txt`),
        source_sha256: hashPath(`${ENGINE}/src/unity`),
        babylon_core: babylon.version,
    };
}

export function adapterHash(): string {
    return hashPath(ADAPTER);
}

/** Hash of the analyzer code: a stored analysis.json with another version is recomputed from the stored capture. */
export function analyzerVersion(): string {
    return `analyzers-${hashPath("src/inspector/analyzers").slice(0, 12)}`;
}

export interface RunInputs {
    /** Recipe file name without .json: the readable part of the run id. */
    recipeName: string;
    recipe: unknown;
    seed: number;
    dt: number;
    maxSec: number;
    maxSampleBytes: number;
}

/** <recipe-name>-<12 hex>: equal inputs give the same id. */
export function runId(inputs: RunInputs, code: string): string {
    const { recipeName: _name, ...rest } = inputs;
    const key = JSON.stringify({ ...rest, code });
    const slug = inputs.recipeName.replace(/[^a-z0-9_-]+/gi, "-").toLowerCase();
    return `${slug}-${sha256(key).slice(0, 12)}`;
}

export function runDir(id: string): string {
    if (!/^[a-z0-9_-]+$/i.test(id)) {
        throw new Error(`bad run id "${id}"`);
    }
    return join(RUNS_DIR, id);
}

function ndjson(lines: Array<StepSample | CaptureEvent>): string {
    return lines.map((l) => JSON.stringify(l)).join("\n") + (lines.length ? "\n" : "");
}

/** Same bytes as the parity page prints a hash of. */
export function samplesNdjson(capture: CaptureResult): string {
    return ndjson(capture.samples);
}

export interface Manifest extends Omit<CaptureResult, "samples" | "events" | "unity_data"> {
    run_id: string;
    recipe: { name: string; path: string; schemaVersion: string; sha256: string };
    engine: { build_sha256: string; source_sha256: string; babylon_core: string };
    adapter_sha256: string;
    code_hash: string;
    git: { head: string | null; dirty: boolean | null };
    capture_ms: number;
    events: number;
    /** Bytes of each data file (the manifest itself not included). */
    files: Record<Exclude<(typeof RUN_FILES)[number], "manifest.json">, number>;
}

/**
 * Writes a run into a temporary folder and renames it into place, so a crash never leaves half a run under its id.
 * @returns the run folder
 */
export function writeRun(manifest: Omit<Manifest, "files">, capture: CaptureResult, recipe: unknown): string {
    const dir = runDir(manifest.run_id);
    const tmp = `${dir}.tmp-${process.pid}`;
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    const contents: Record<string, string> = {
        "recipe.json": JSON.stringify(recipe, null, 2) + "\n",
        "unity-data.json": JSON.stringify(capture.unity_data) + "\n",
        "samples.ndjson": samplesNdjson(capture),
        "events.ndjson": ndjson(capture.events),
    };
    const files = Object.fromEntries(RUN_FILES.filter((f) => f !== "manifest.json").map((f) => [f, Buffer.byteLength(contents[f])])) as Manifest["files"];
    for (const f of RUN_FILES) {
        if (f !== "manifest.json") {
            writeFileSync(join(tmp, f), contents[f]);
        }
    }
    const full: Manifest = { ...manifest, files };
    writeFileSync(join(tmp, "manifest.json"), JSON.stringify(full, null, 2) + "\n");
    rmSync(dir, { recursive: true, force: true });
    renameSync(tmp, dir);
    return dir;
}

/** Reads a stored run back into the shape captureRecipe() returned. */
export function loadRun(id: string): { manifest: Manifest; capture: CaptureResult; recipe: ParticleRecipe } {
    const dir = runDir(id);
    if (!runComplete(id)) {
        throw new Error(`run ${id} is missing or incomplete`);
    }
    const read = (f: string) => readFileSync(join(dir, f), "utf8");
    const lines = <T>(f: string): T[] =>
        read(f)
            .split("\n")
            .filter((l) => l.length)
            .map((l) => JSON.parse(l) as T);
    const manifest = JSON.parse(read("manifest.json")) as Manifest;
    const { run_id: _id, recipe: _recipe, engine: _engine, adapter_sha256: _a, code_hash: _c, git: _g, capture_ms: _ms, events: _n, files: _f, ...rest } = manifest;
    const capture: CaptureResult = {
        ...rest,
        unity_data: JSON.parse(read("unity-data.json")) as CaptureResult["unity_data"],
        samples: lines<StepSample>("samples.ndjson"),
        events: lines<CaptureEvent>("events.ndjson"),
    };
    return { manifest, capture, recipe: JSON.parse(read("recipe.json")) as ParticleRecipe };
}

/** The stored analysis of a run, if its analyzer version matches. */
export function readAnalysis(id: string, version: string): Analysis | null {
    const path = join(runDir(id), "analysis.json");
    if (!existsSync(path)) {
        return null;
    }
    const a = JSON.parse(readFileSync(path, "utf8")) as Analysis;
    return a.analyzer_version === version ? a : null;
}

export function writeAnalysis(id: string, analysis: Analysis): void {
    writeRunFile(id, "analysis.json", JSON.stringify(analysis, null, 2) + "\n");
}

/** Writes a derived file (analysis.json, report.json, report.md) into a complete run folder, atomically. */
export function writeRunFile(id: string, name: "analysis.json" | "report.json" | "report.md", text: string): void {
    const path = join(runDir(id), name);
    writeFileSync(`${path}.tmp-${process.pid}`, text);
    renameSync(`${path}.tmp-${process.pid}`, path);
}

/** The recipe a run was captured from (recipe.json), without loading its samples. */
export function readRunRecipe(id: string): ParticleRecipe {
    return JSON.parse(readFileSync(join(runDir(id), "recipe.json"), "utf8")) as ParticleRecipe;
}

export function readManifest(id: string): Manifest | null {
    const path = join(runDir(id), "manifest.json");
    return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Manifest) : null;
}

/** A run folder with every file present. */
export function runComplete(id: string): boolean {
    return RUN_FILES.every((f) => existsSync(join(runDir(id), f)));
}

export function recipeHash(recipe: unknown): string {
    return sha256(JSON.stringify(recipe));
}

/**
 * Deletes run folders beyond the newest `keep` (by manifest time), never `current`. Only touches folders inside
 * .inspector/runs that hold a manifest.json, plus .tmp- folders older than 10 minutes.
 * @returns the deleted run ids
 */
/**
 * Keeps the newest `keep` runs (and every id in `current`), deletes older run folders, stale .tmp- folders, and seed
 * groups that lost a member.
 * @returns the deleted run ids
 */
export function pruneRuns(current: string | string[], keep = KEEP_RUNS, runsDir = RUNS_DIR): string[] {
    const protect = new Set(typeof current === "string" ? [current] : current);
    if (!existsSync(runsDir)) {
        return [];
    }
    const runs: Array<{ id: string; time: number }> = [];
    for (const name of readdirSync(runsDir)) {
        const dir = join(runsDir, name);
        if (!statSync(dir).isDirectory()) {
            continue;
        }
        if (name.includes(".tmp-")) {
            // Left by a crashed capture; a fresh one may belong to a capture still running.
            if (Date.now() - statSync(dir).mtimeMs > 10 * 60_000) {
                rmSync(dir, { recursive: true, force: true });
            }
            continue;
        }
        const manifest = join(dir, "manifest.json");
        if (existsSync(manifest)) {
            runs.push({ id: name, time: statSync(manifest).mtimeMs });
        }
    }
    runs.sort((a, b) => b.time - a.time || a.id.localeCompare(b.id));
    const doomed = runs.filter((r) => !protect.has(r.id)).slice(Math.max(0, keep - protect.size));
    for (const r of doomed) {
        rmSync(join(runsDir, r.id), { recursive: true, force: true });
    }
    for (const name of readdirSync(runsDir)) {
        const file = join(runsDir, name, "group.json");
        if (existsSync(file)) {
            const g = JSON.parse(readFileSync(file, "utf8")) as Group;
            if (g.runs.some((m) => !existsSync(join(runsDir, m.run_id, "manifest.json")))) {
                rmSync(join(runsDir, name), { recursive: true, force: true });
            }
        }
    }
    return doomed.map((r) => r.id);
}

// ------------------------------------------------------------------------------------------------ seed groups

export interface Group {
    schema: "ps-inspector-group/1";
    group_id: string;
    recipe_path: string;
    seeds: number[];
    runs: Array<{ seed: number; run_id: string }>;
}

/** <recipe-name>-seeds-<12 hex> over the member run ids. */
export function groupId(recipeName: string, memberIds: string[]): string {
    const slug = recipeName.replace(/[^a-z0-9_-]+/gi, "-").toLowerCase();
    return `${slug}-seeds-${sha256(memberIds.join(",")).slice(0, 12)}`;
}

/** A group folder holds only group.json; it is removed by pruneRuns once a member run is gone. */
export function writeGroup(group: Group): void {
    const dir = runDir(group.group_id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "group.json"), JSON.stringify(group, null, 2) + "\n");
}

export function readGroup(id: string): Group | null {
    const file = join(runDir(id), "group.json");
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Group) : null;
}
