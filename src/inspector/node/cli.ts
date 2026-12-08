// Particle inspector CLI.  npm run inspect -- <command> [options]
// M2: capture (+ analysis). The other commands of docs/particle-inspector-spec.md section 10 come with M3–M4.
//
//   capture --recipe <name|path> [--seed n] [--dt 1/60] [--max-sec s] [--max-sample-mb n] [--force]
//
// Writes .inspector/runs/<run-id>/: manifest.json, recipe.json, unity-data.json, samples.ndjson, events.ndjson,
// and analysis.json (recomputed from the stored files when the analyzer code changes).
//
// Exit codes: 0 ok, 1 invalid recipe, 2 bad arguments, 3 unknown run or emitter.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { checkRecipe, type ParticleRecipe } from "../../recipe";
import { captureRecipe, defaultMaxSec, DEFAULT_DT, DEFAULT_MAX_SAMPLE_BYTES } from "../capture/capture";
import { analyze } from "../analyzers/analyze";
import type { Analysis } from "../analyzers/types";
import { adapterHash, analyzerVersion, codeHash, engineInfo, loadRun, pruneRuns, readAnalysis, readManifest, recipeHash, ROOT, runComplete, runDir, runId, writeAnalysis, writeRun, type Manifest } from "./store";

class UsageError extends Error {}

const USAGE = `usage: npm run inspect -- capture --recipe <name|path> [--seed n] [--dt 1/60] [--max-sec s] [--max-sample-mb n] [--force]`;

function parseArgs(argv: string[]): { command: string; flags: Map<string, string> } {
    const [command, ...rest] = argv;
    const flags = new Map<string, string>();
    for (let i = 0; i < rest.length; i++) {
        const arg = rest[i];
        if (!arg.startsWith("--")) {
            throw new UsageError(`unexpected argument "${arg}"`);
        }
        const name = arg.slice(2);
        const next = rest[i + 1];
        if (next === undefined || next.startsWith("--")) {
            flags.set(name, "true");
        } else {
            flags.set(name, next);
            i++;
        }
    }
    return { command: command ?? "", flags };
}

/** "1/60", "0.0166", "50" → a positive number. */
function parsePositive(text: string, flag: string): number {
    const m = /^(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/.exec(text);
    const value = m ? Number(m[1]) / (m[2] ? Number(m[2]) : 1) : NaN;
    if (!(value > 0) || !Number.isFinite(value)) {
        throw new UsageError(`--${flag} must be a positive number or a fraction like 1/60, got "${text}"`);
    }
    return value;
}

function parseSeed(text: string): number {
    if (!/^\d+$/.test(text) || Number(text) > 0xffffffff) {
        throw new UsageError(`--seed must be an integer 0…4294967295, got "${text}"`);
    }
    return Number(text);
}

/** A recipe name (public/recipes/<name>.json) or a path to a .json file. */
function recipePath(arg: string): string {
    if (arg.endsWith(".json")) {
        return isAbsolute(arg) ? arg : resolve(process.cwd(), arg);
    }
    if (!/^[a-z0-9][a-z0-9_/-]*$/.test(arg)) {
        throw new UsageError(`bad recipe name "${arg}"`);
    }
    return join(ROOT, "public", "recipes", `${arg}.json`);
}

function gitInfo(): Manifest["git"] {
    const git = (...args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    let head: string | null = null;
    let dirty: boolean | null = null;
    try {
        head = git("rev-parse", "HEAD");
    } catch {
        head = null; // no commit yet
    }
    try {
        dirty = git("status", "--porcelain").length > 0;
    } catch {
        dirty = null;
    }
    return { head, dirty };
}

/** A few lines per emitter from the capture's coverage. The full report (spec section 9) comes with M3. */
function summary(manifest: Manifest): string {
    const c = manifest;
    const lines = [
        `recipe ${c.recipe.name} · seed ${c.seed} (Math.random stubbed) · dt ${c.dt_s.toPrecision(4)} s`,
        `steps ${c.steps} · window ${c.capture_window_s[0]}–${c.capture_window_s[1]} s · events ${c.events}` +
            (c.truncated ? " · TRUNCATED at max-sec" : "") +
            (c.particle_stride > 1 ? ` · particles every ${c.particle_stride}th step` : ""),
    ];
    for (const e of c.emitters) {
        const span = e.first_birth_t_s === null ? "no particles" : `first birth ${e.first_birth_t_s} s, last death by ${e.last_death_by_t_s ?? "–"} s`;
        const extra = [
            e.alive_at_end ? `${e.alive_at_end} alive at end` : "",
            e.unobserved ? `${e.unobserved} unobserved` : "",
            e.saturated_steps ? `at maxParticles ${e.max_particles} for ${e.saturated_steps} steps` : "",
        ].filter(Boolean);
        lines.push(`  ${e.id}: births ${e.births} · deaths ${e.deaths} · peak ${e.peak_alive} @ ${e.peak_t_s} s · ${span}${extra.length ? " · " + extra.join(" · ") : ""}`);
    }
    for (const issue of c.adapter_issues) {
        lines.push(`  adapter issue ${issue.emitterId} ${issue.field}: ${issue.severity}, ${issue.note}`);
    }
    const runSpecific = c.limitations.slice(3);
    for (const l of runSpecific) {
        lines.push(`  limitation: ${l}`);
    }
    return lines.join("\n");
}

function capture(flags: Map<string, string>): number {
    const recipeArg = flags.get("recipe");
    if (!recipeArg || recipeArg === "true") {
        throw new UsageError("capture needs --recipe <name|path>");
    }
    const path = recipePath(recipeArg);
    if (!existsSync(path)) {
        throw new UsageError(`no recipe at ${relative(process.cwd(), path)}`);
    }
    const input: unknown = JSON.parse(readFileSync(path, "utf8"));
    const errors = checkRecipe(input);
    if (errors.length) {
        console.error(`${relative(process.cwd(), path)}: invalid recipe, nothing captured`);
        for (const e of errors) {
            console.error(`  ${e.path || "(root)"}: ${e.message}`);
        }
        return 1;
    }
    const recipe = input as ParticleRecipe;
    const seed = flags.has("seed") ? parseSeed(flags.get("seed")!) : recipe.seed;
    const dt = flags.has("dt") ? parsePositive(flags.get("dt")!, "dt") : DEFAULT_DT;
    const maxSec = flags.has("max-sec") ? parsePositive(flags.get("max-sec")!, "max-sec") : defaultMaxSec(recipe);
    const maxSampleBytes = flags.has("max-sample-mb") ? Math.round(parsePositive(flags.get("max-sample-mb")!, "max-sample-mb") * 1e6) : DEFAULT_MAX_SAMPLE_BYTES;
    const code = codeHash();
    const fileStem = path.replace(/^.*[\\/]/, "").replace(/\.json$/, "");
    const id = runId({ recipeName: fileStem, recipe, seed, dt, maxSec, maxSampleBytes }, code);

    const cached = readManifest(id);
    if (!flags.has("force") && cached && runComplete(id)) {
        console.log(`run ${id} (cached; --force to capture again)`);
        console.log(`dir ${relative(process.cwd(), runDir(id))}`);
        console.log(summary(cached));
        console.log(analysisSummary(ensureAnalysis(id)));
        return 0;
    }

    const started = performance.now();
    const result = captureRecipe(recipe, { seed, dt, maxSec, maxSampleBytes });
    const captureMs = Math.round(performance.now() - started);
    const { samples: _samples, events, unity_data: _unity, ...rest } = result;
    const manifest = {
        run_id: id,
        ...rest,
        recipe: { name: recipe.name, path: relative(ROOT, path), schemaVersion: recipe.schemaVersion, sha256: recipeHash(recipe) },
        engine: engineInfo(),
        adapter_sha256: adapterHash(),
        code_hash: code,
        git: gitInfo(),
        capture_ms: captureMs,
        events: events.length,
    };
    const dir = writeRun(manifest, result, recipe);
    const pruned = pruneRuns(id);
    console.log(`run ${id}`);
    console.log(`dir ${relative(process.cwd(), dir)}  (${captureMs} ms${pruned.length ? `, removed ${pruned.length} old run(s)` : ""})`);
    console.log(summary(readManifest(id)!));
    console.log(analysisSummary(ensureAnalysis(id)));
    return 0;
}

/** The stored analysis of a run, recomputed from its files when missing or made by other analyzer code. */
function ensureAnalysis(id: string): Analysis {
    const version = analyzerVersion();
    const stored = readAnalysis(id, version);
    if (stored) {
        return stored;
    }
    const { capture, recipe } = loadRun(id);
    const analysis = analyze(capture, recipe, version, id);
    writeAnalysis(id, analysis);
    return analysis;
}

/** Conformance counts per emitter and one line per finding. The full report (spec section 9) comes with M3. */
function analysisSummary(a: Analysis): string {
    const lines = [`analysis ${a.analyzer_version} · evidence ${a.evidence.length} · findings ${a.findings.length}`];
    for (const e of a.emitters) {
        const c = e.conformance;
        const off = a.evidence.filter((x) => x.emitter_id === e.id && x.verdict && x.verdict !== "match").map((x) => `${x.id} ${x.metric.replace("conformance.", "")} ${x.verdict}`);
        lines.push(`  ${e.id}: conformance ${c.match} match, ${c.mismatch} mismatch, ${c.not_testable} not testable${off.length ? ` (${off.join("; ")})` : ""}`);
    }
    for (const f of a.findings) {
        lines.push(`  ${f.id} ${f.rule} ${f.severity} ${f.emitter_ids.join(",") || "effect"}: ${f.measurement} [${f.evidence_ids.join(", ")}]`);
    }
    return lines.join("\n");
}

function main(argv: string[]): number {
    const { command, flags } = parseArgs(argv);
    switch (command) {
        case "capture":
            return capture(flags);
        case "report":
        case "emitter":
        case "evidence":
        case "events":
        case "compare":
            throw new UsageError(`"${command}" is not implemented yet (spec milestones M3–M4)`);
        default:
            throw new UsageError(command ? `unknown command "${command}"` : "no command");
    }
}

try {
    process.exitCode = main(process.argv.slice(2));
} catch (err) {
    if (err instanceof UsageError) {
        console.error(err.message);
        console.error(USAGE);
        process.exitCode = 2;
    } else {
        throw err;
    }
}
