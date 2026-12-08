// Run store (Node only): run ids, .inspector/runs/<id>/ files, reuse of an existing capture.
// docs/particle-inspector-spec.md, sections 6 and 12.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CaptureResult } from "../schema";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const RUNS_DIR = join(ROOT, ".inspector", "runs");

/** Files whose content changes what a capture produces. Any edit to them gives new run ids. */
const CODE_INPUTS = [
    "src/renderers/babylon-unity/toUnityData.ts",
    "src/renderers/babylon-unity/engine/BUILD.txt",
    "src/renderers/babylon-unity/engine/SOURCE.md",
    "src/renderers/babylon-unity/engine/src/unity",
    "src/inspector/capture",
    "src/inspector/schema.ts",
];

function sha256(data: string | Buffer): string {
    return createHash("sha256").update(data).digest("hex");
}

/** Hash of a file, or of every file in a folder (sorted by name). */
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

export interface RunInputs {
    recipeName: string;
    recipe: unknown;
    seed: number;
    dt: number;
    maxSec: number;
}

/** <recipe-name>-<12 hex>: equal inputs give the same id. */
export function runId(inputs: RunInputs, code: string): string {
    const key = JSON.stringify({ recipe: inputs.recipe, seed: inputs.seed, dt: inputs.dt, maxSec: inputs.maxSec, code });
    const slug = inputs.recipeName.replace(/[^a-z0-9_-]+/gi, "-").toLowerCase();
    return `${slug}-${sha256(key).slice(0, 12)}`;
}

export function runDir(id: string): string {
    if (!/^[a-z0-9_-]+$/i.test(id)) {
        throw new Error(`bad run id "${id}"`);
    }
    return join(RUNS_DIR, id);
}

/** One JSON line per step. */
export function samplesNdjson(capture: CaptureResult): string {
    return capture.samples.map((s) => JSON.stringify(s)).join("\n") + "\n";
}

export interface Manifest extends Omit<CaptureResult, "samples"> {
    run_id: string;
    recipe: { name: string; path: string; schemaVersion: string; sha256: string };
    code_hash: string;
    git: { head: string | null; dirty: boolean | null };
    capture_ms: number;
}

export function writeRun(id: string, manifest: Manifest, capture: CaptureResult): string {
    const dir = runDir(id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    writeFileSync(join(dir, "samples.ndjson"), samplesNdjson(capture));
    return dir;
}

export function readManifest(id: string): Manifest | null {
    const path = join(runDir(id), "manifest.json");
    return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Manifest) : null;
}

export function recipeHash(recipe: unknown): string {
    return sha256(JSON.stringify(recipe));
}
