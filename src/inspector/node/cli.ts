// Particle inspector CLI.  npm run inspect -- <command> [options]   (docs/particle-inspector-spec.md, section 10)
//
//   capture  --recipe <name|path> [--seed n] [--dt 1/60] [--max-sec s] [--max-sample-mb n] [--force] [--budget-tokens n]
//   report   --run <id> [--format text|md|json] [--budget-tokens n]
//   emitter  --run <id> --id <emitter> [--sections timing,motion,lifecycle,spatial,conformance,config] [--from s --to s]
//   evidence --run <id> --id E07[,E08]
//   events   --run <id> [--emitter id] [--type birth|death|...] [--from s] [--to s] [--limit n] [--cursor n]
//   compare  (M4)
//
// A run folder .inspector/runs/<run-id>/ holds manifest.json, recipe.json, unity-data.json, samples.ndjson,
// events.ndjson, and the derived analysis.json (recomputed when the analyzer code changes), report.json and report.md.
//
// Exit codes: 0 ok, 1 invalid recipe, 2 bad arguments, 3 unknown run, emitter or evidence id.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { checkRecipe, type ParticleRecipe } from "../../recipe";
import { captureRecipe, defaultMaxSec, DEFAULT_DT, DEFAULT_MAX_SAMPLE_BYTES } from "../capture/capture";
import { analyze } from "../analyzers/analyze";
import type { Analysis } from "../analyzers/types";
import { renderEmitter, renderEvents, renderEvidence, SECTIONS, DEFAULT_SECTIONS, windowSummary, type Section } from "../report/queries";
import { buildReport, type Report } from "../report/report";
import { OVERVIEW_BUDGET, renderMarkdown, renderOverview } from "../report/render";
import type { CaptureEventType } from "../schema";
import { adapterHash, analyzerVersion, codeHash, engineInfo, loadRun, pruneRuns, readAnalysis, readManifest, readRunRecipe, recipeHash, ROOT, runComplete, runDir, runId, writeAnalysis, writeRun, writeRunFile, type Manifest } from "./store";

class UsageError extends Error {}
/** Unknown run, emitter or evidence id: exit code 3. */
class NotFound extends Error {}

const USAGE = `usage: npm run inspect -- <command>
  capture  --recipe <name|path> [--seed n] [--dt 1/60] [--max-sec s] [--max-sample-mb n] [--force] [--budget-tokens n]
  report   --run <id> [--format text|md|json] [--budget-tokens n]
  emitter  --run <id> --id <emitter> [--sections ${SECTIONS.join(",")}] [--from s --to s]
  evidence --run <id> --id E07[,E08]
  events   --run <id> [--emitter id] [--type birth|death|saturation|emitter_start|emitter_end|unobserved] [--from s] [--to s] [--limit n] [--cursor n]`;

const FLAGS: Record<string, string[]> = {
    capture: ["recipe", "seed", "dt", "max-sec", "max-sample-mb", "force", "budget-tokens"],
    report: ["run", "format", "budget-tokens"],
    emitter: ["run", "id", "sections", "from", "to"],
    evidence: ["run", "id"],
    events: ["run", "emitter", "type", "from", "to", "limit", "cursor"],
};
const EVENT_TYPES: CaptureEventType[] = ["birth", "death", "saturation", "emitter_start", "emitter_end", "unobserved"];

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

/** A flag that must have a value. */
function need(flags: Map<string, string>, name: string): string {
    const v = flags.get(name);
    if (v === undefined || v === "true") {
        throw new UsageError(`--${name} needs a value`);
    }
    return v;
}

/** "0", "0.5" → a number ≥ 0. */
function parseTime(text: string, flag: string): number {
    if (!/^\d+(\.\d+)?$/.test(text)) {
        throw new UsageError(`--${flag} must be a time in seconds ≥ 0, got "${text}"`);
    }
    return Number(text);
}

function parseCount(text: string, flag: string, min: number): number {
    if (!/^\d+$/.test(text) || Number(text) < min) {
        throw new UsageError(`--${flag} must be an integer ≥ ${min}, got "${text}"`);
    }
    return Number(text);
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

function capture(flags: Map<string, string>): number {
    const recipeArg = flags.get("recipe");
    if (!recipeArg || recipeArg === "true") {
        throw new UsageError("capture needs --recipe <name|path>");
    }
    budgetFlag(flags);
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
        console.log(overview(id, flags, true));
        console.log(`dir: ${relative(process.cwd(), runDir(id))}`);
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
    console.log(overview(id, flags, false));
    console.log(`dir: ${relative(process.cwd(), dir)} (captured in ${captureMs} ms${pruned.length ? `, removed ${pruned.length} old run(s)` : ""})`);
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

function budgetFlag(flags: Map<string, string>): number {
    return flags.has("budget-tokens") ? parseCount(need(flags, "budget-tokens"), "budget-tokens", 100) : OVERVIEW_BUDGET;
}

/** A run id from --run that names a complete run folder. */
function runFlag(flags: Map<string, string>): string {
    const id = need(flags, "run");
    if (!/^[A-Za-z0-9_-]+$/.test(id)) {
        throw new UsageError(`bad run id "${id}"`);
    }
    if (!runComplete(id)) {
        throw new NotFound(`no complete run "${id}" in ${relative(process.cwd(), runDir(id).replace(/[\\/][^\\/]*$/, ""))}`);
    }
    return id;
}

/** report.json for a run (analysis made or reused first); report.json and report.md are rewritten every time. */
function ensureReport(id: string): { report: Report; analysis: Analysis } {
    const analysis = ensureAnalysis(id);
    const manifest = readManifest(id)!;
    const report = buildReport(manifest, analysis, readRunRecipe(id));
    writeRunFile(id, "report.json", JSON.stringify(report, null, 2) + "\n");
    writeRunFile(id, "report.md", renderMarkdown(report, analysis.evidence) + "\n");
    return { report, analysis };
}

function overview(id: string, flags: Map<string, string>, cached: boolean): string {
    return renderOverview(ensureReport(id).report, { budgetTokens: budgetFlag(flags), cached });
}

function report(flags: Map<string, string>): number {
    const id = runFlag(flags);
    const format = flags.get("format") ?? "text";
    if (!["text", "md", "json"].includes(format)) {
        throw new UsageError(`--format must be text, md or json, got "${format}"`);
    }
    const budget = budgetFlag(flags);
    const { report: r, analysis } = ensureReport(id);
    console.log(format === "json" ? JSON.stringify(r, null, 2) : format === "md" ? renderMarkdown(r, analysis.evidence) : renderOverview(r, { budgetTokens: budget }));
    return 0;
}

function emitter(flags: Map<string, string>): number {
    const id = runFlag(flags);
    const name = need(flags, "id");
    const sections = flags.has("sections") ? need(flags, "sections").split(",") : DEFAULT_SECTIONS;
    for (const s of sections) {
        if (!(SECTIONS as readonly string[]).includes(s)) {
            throw new UsageError(`unknown section "${s}" (sections: ${SECTIONS.join(", ")})`);
        }
    }
    const hasWindow = flags.has("from") || flags.has("to");
    const from = flags.has("from") ? parseTime(need(flags, "from"), "from") : 0;
    const to = flags.has("to") ? parseTime(need(flags, "to"), "to") : Infinity;
    if (from > to) {
        throw new UsageError("--from must not be after --to");
    }
    const analysis = ensureAnalysis(id);
    const index = analysis.emitters.findIndex((e) => e.id === name);
    if (index < 0) {
        throw new NotFound(`run ${id} has no emitter "${name}" (emitters: ${analysis.emitters.map((e) => e.id).join(", ")})`);
    }
    const recipe = readRunRecipe(id);
    const window = hasWindow ? (() => {
        const { capture } = loadRun(id);
        return windowSummary(capture, recipe, index, from, Math.min(to, capture.capture_window_s[1]));
    })() : undefined;
    console.log(renderEmitter(analysis, recipe, { run: id, emitter: name, sections: sections as Section[], window }));
    return 0;
}

function evidence(flags: Map<string, string>): number {
    const id = runFlag(flags);
    const ids = need(flags, "id").split(",").map((x) => x.trim().toUpperCase());
    const analysis = ensureAnalysis(id);
    const missing = ids.filter((x) => !analysis.evidence.some((e) => e.id === x));
    if (missing.length) {
        throw new NotFound(`run ${id} has no evidence ${missing.join(", ")} (E01–E${String(analysis.evidence.length).padStart(2, "0")})`);
    }
    console.log(renderEvidence(analysis, ids, id));
    return 0;
}

function events(flags: Map<string, string>): number {
    const id = runFlag(flags);
    const type = flags.get("type");
    if (type !== undefined && !EVENT_TYPES.includes(type as CaptureEventType)) {
        throw new UsageError(`--type must be one of ${EVENT_TYPES.join(", ")}, got "${type}"`);
    }
    const manifest = readManifest(id)!;
    const emitterId = flags.get("emitter");
    if (emitterId !== undefined && !manifest.emitters.some((e) => e.id === emitterId)) {
        throw new NotFound(`run ${id} has no emitter "${emitterId}" (emitters: ${manifest.emitters.map((e) => e.id).join(", ")})`);
    }
    const limit = flags.has("limit") ? parseCount(need(flags, "limit"), "limit", 1) : 20;
    const cursor = flags.has("cursor") ? parseCount(need(flags, "cursor"), "cursor", 0) : 0;
    const filter = {
        emitter: emitterId,
        type: type as CaptureEventType | undefined,
        from: flags.has("from") ? parseTime(need(flags, "from"), "from") : undefined,
        to: flags.has("to") ? parseTime(need(flags, "to"), "to") : undefined,
    };
    const lines = readFileSync(join(runDir(id), "events.ndjson"), "utf8").split("\n").filter((l) => l.length);
    console.log(renderEvents(lines.map((l) => JSON.parse(l)), filter, id, limit, cursor).text);
    return 0;
}

function main(argv: string[]): number {
    const { command, flags } = parseArgs(argv);
    const allowed = FLAGS[command];
    if (allowed) {
        for (const f of flags.keys()) {
            if (!allowed.includes(f)) {
                throw new UsageError(`${command} has no --${f}`);
            }
        }
    }
    switch (command) {
        case "capture":
            return capture(flags);
        case "report":
            return report(flags);
        case "emitter":
            return emitter(flags);
        case "evidence":
            return evidence(flags);
        case "events":
            return events(flags);
        case "compare":
            throw new UsageError(`"compare" is not implemented yet (spec milestone M4)`);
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
    } else if (err instanceof NotFound) {
        console.error(err.message);
        process.exitCode = 3;
    } else {
        throw err;
    }
}
