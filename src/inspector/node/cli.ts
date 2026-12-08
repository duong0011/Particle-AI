// Particle inspector CLI.  npm run inspect -- <command> [options]   (docs/particle-inspector-spec.md, section 10)
//
//   capture  --recipe <name|path> [--seed n | --seeds a,b,c] [--dt 1/60] [--max-sec s] [--max-sample-mb n] [--force] [--budget-tokens n]
//   report   --run <id|group> [--format text|md|json] [--budget-tokens n]
//   emitter  --run <id> --id <emitter> [--sections timing,motion,lifecycle,spatial,conformance,config] [--from s --to s]
//   evidence --run <id> --id E07[,E08]
//   events   --run <id> [--emitter id] [--type birth|death|...] [--from s] [--to s] [--limit n] [--cursor n]
//   compare  --baseline <id|group> --candidate <id|group> [--tolerance-file f] [--budget-tokens n] [--all]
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
import { compareSides, DEFAULT_TOLERANCES, renderComparison, type RunData, type Side, type Tolerances } from "../report/compare";
import { renderGroupOverview, type GroupMember } from "../report/group";
import { OVERVIEW_BUDGET, renderMarkdown, renderOverview } from "../report/render";
import type { CaptureEventType } from "../schema";
import { adapterHash, analyzerVersion, codeHash, engineInfo, groupId, loadRun, pruneRuns, readAnalysis, readGroup, readManifest, readRunRecipe, recipeHash, ROOT, runComplete, runDir, runId, writeAnalysis, writeGroup, writeRun, writeRunFile, type Manifest } from "./store";

class UsageError extends Error {}
/** Unknown run, emitter or evidence id: exit code 3. */
class NotFound extends Error {}

const USAGE = `usage: npm run inspect -- <command>
  capture  --recipe <name|path> [--seed n | --seeds a,b,c] [--dt 1/60] [--max-sec s] [--max-sample-mb n] [--force] [--budget-tokens n]
  report   --run <id|group> [--format text|md|json] [--budget-tokens n]
  emitter  --run <id> --id <emitter> [--sections ${SECTIONS.join(",")}] [--from s --to s]
  evidence --run <id> --id E07[,E08]
  events   --run <id> [--emitter id] [--type birth|death|saturation|emitter_start|emitter_end|unobserved] [--from s] [--to s] [--limit n] [--cursor n]
  compare  --baseline <id|group> --candidate <id|group> [--tolerance-file f] [--budget-tokens n] [--all]`;

const FLAGS: Record<string, string[]> = {
    capture: ["recipe", "seed", "seeds", "dt", "max-sec", "max-sample-mb", "force", "budget-tokens"],
    compare: ["baseline", "candidate", "tolerance-file", "budget-tokens", "all"],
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

interface CaptureInputs {
    path: string;
    recipe: ParticleRecipe;
    dt: number;
    maxSec: number;
    maxSampleBytes: number;
    force: boolean;
}

/** Captures one seed, or reuses a complete cached run. */
function captureOne(c: CaptureInputs, seed: number, code: string): { id: string; cached: boolean; ms: number } {
    const fileStem = c.path.replace(/^.*[\\/]/, "").replace(/\.json$/, "");
    const id = runId({ recipeName: fileStem, recipe: c.recipe, seed, dt: c.dt, maxSec: c.maxSec, maxSampleBytes: c.maxSampleBytes }, code);
    if (!c.force && readManifest(id) && runComplete(id)) {
        return { id, cached: true, ms: 0 };
    }
    const started = performance.now();
    const result = captureRecipe(c.recipe, { seed, dt: c.dt, maxSec: c.maxSec, maxSampleBytes: c.maxSampleBytes });
    const ms = Math.round(performance.now() - started);
    const { samples: _samples, events, unity_data: _unity, ...rest } = result;
    writeRun(
        {
            run_id: id,
            ...rest,
            recipe: { name: c.recipe.name, path: relative(ROOT, c.path), schemaVersion: c.recipe.schemaVersion, sha256: recipeHash(c.recipe) },
            engine: engineInfo(),
            adapter_sha256: adapterHash(),
            code_hash: code,
            git: gitInfo(),
            capture_ms: ms,
            events: events.length,
        },
        result,
        c.recipe
    );
    return { id, cached: false, ms };
}

/** "1,2,3" → distinct seeds, at most 32. */
function parseSeeds(text: string): number[] {
    const seeds = text.split(",").map((x) => parseSeed(x.trim()));
    if (new Set(seeds).size !== seeds.length || seeds.length < 2 || seeds.length > 32) {
        throw new UsageError(`--seeds needs 2–32 distinct seeds, got "${text}"`);
    }
    return seeds;
}

function capture(flags: Map<string, string>): number {
    const recipeArg = flags.get("recipe");
    if (!recipeArg || recipeArg === "true") {
        throw new UsageError("capture needs --recipe <name|path>");
    }
    if (flags.has("seed") && flags.has("seeds")) {
        throw new UsageError("give --seed or --seeds, not both");
    }
    const budget = budgetFlag(flags);
    const seeds = flags.has("seeds") ? parseSeeds(need(flags, "seeds")) : null;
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
    const inputs: CaptureInputs = {
        path,
        recipe,
        dt: flags.has("dt") ? parsePositive(flags.get("dt")!, "dt") : DEFAULT_DT,
        maxSec: flags.has("max-sec") ? parsePositive(flags.get("max-sec")!, "max-sec") : defaultMaxSec(recipe),
        maxSampleBytes: flags.has("max-sample-mb") ? Math.round(parsePositive(flags.get("max-sample-mb")!, "max-sample-mb") * 1e6) : DEFAULT_MAX_SAMPLE_BYTES,
        force: flags.has("force"),
    };
    const code = codeHash();

    if (!seeds) {
        const seed = flags.has("seed") ? parseSeed(flags.get("seed")!) : recipe.seed;
        const run = captureOne(inputs, seed, code);
        const pruned = run.cached ? [] : pruneRuns(run.id);
        console.log(renderOverview(ensureReport(run.id).report, { budgetTokens: budget, cached: run.cached }));
        console.log(`dir: ${relative(process.cwd(), runDir(run.id))}${run.cached ? "" : ` (captured in ${run.ms} ms${pruned.length ? `, removed ${pruned.length} old run(s)` : ""})`}`);
        return 0;
    }

    const runs = seeds.map((seed) => ({ seed, ...captureOne(inputs, seed, code) }));
    const members = runs.map((r) => r.id);
    const gid = groupId(path.replace(/^.*[\\/]/, "").replace(/\.json$/, ""), members);
    writeGroup({ schema: "ps-inspector-group/1", group_id: gid, recipe_path: relative(ROOT, path), seeds, runs: runs.map((r) => ({ seed: r.seed, run_id: r.id })) });
    const pruned = pruneRuns(members);
    console.log(groupOverview(gid, budget));
    const fresh = runs.filter((r) => !r.cached);
    console.log(`dir: ${relative(process.cwd(), runDir(gid))} · ${fresh.length} captured (${fresh.reduce((a, r) => a + r.ms, 0)} ms), ${runs.length - fresh.length} cached${pruned.length ? `, removed ${pruned.length} old run(s)` : ""}`);
    return 0;
}

/** The group's member reports, or NotFound naming the missing runs. */
function groupMembers(gid: string): GroupMember[] {
    const g = readGroup(gid)!;
    const missing = g.runs.filter((m) => !runComplete(m.run_id));
    if (missing.length) {
        throw new NotFound(`group ${gid}: run(s) ${missing.map((m) => m.run_id).join(", ")} were removed; capture again with --recipe ${g.recipe_path} --seeds ${g.seeds.join(",")}`);
    }
    return g.runs.map((m) => ({ seed: m.seed, run_id: m.run_id, report: ensureReport(m.run_id).report }));
}

function groupOverview(gid: string, budget: number): string {
    return renderGroupOverview(gid, groupMembers(gid), budget);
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

/** A run id from --run (or another flag) that names a complete run folder; a seed group only if `groups`. */
function runFlag(flags: Map<string, string>, groups = false, flag = "run"): string {
    const id = need(flags, flag);
    if (!/^[A-Za-z0-9_-]+$/.test(id)) {
        throw new UsageError(`bad run id "${id}"`);
    }
    const group = readGroup(id);
    if (group) {
        if (!groups) {
            throw new UsageError(`${id} is a seed group; query one of its runs: ${group.runs.map((m) => `seed ${m.seed} ${m.run_id}`).join(", ")}`);
        }
        return id;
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

function report(flags: Map<string, string>): number {
    const id = runFlag(flags, true);
    const format = flags.get("format") ?? "text";
    if (!["text", "md", "json"].includes(format)) {
        throw new UsageError(`--format must be text, md or json, got "${format}"`);
    }
    const budget = budgetFlag(flags);
    if (readGroup(id)) {
        if (format !== "text") {
            throw new UsageError(`a seed group has only the text overview; --format ${format} works on its runs`);
        }
        console.log(groupOverview(id, budget));
        return 0;
    }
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

/** One side of a comparison: a run or a seed group, with the conditions that must match. */
function side(id: string): Side {
    const g = readGroup(id);
    const members = g ? g.runs : [{ seed: readManifest(id)!.seed, run_id: id }];
    if (g) {
        groupMembers(id); // NotFound when a member is gone
    }
    const runs: RunData[] = members.map((m) => {
        const { report: r, analysis } = ensureReport(m.run_id);
        return { run_id: m.run_id, seed: m.seed, report: r, analysis, recipe: readRunRecipe(m.run_id) };
    });
    const ms = members.map((m) => readManifest(m.run_id)!);
    const first = ms[0];
    return {
        id,
        runs,
        conditions: {
            dt_s: first.dt_s,
            seeds: members.map((m) => m.seed).sort((a, b) => a - b),
            engine: `${first.engine.build_sha256}:${first.engine.source_sha256}`,
            adapter: first.adapter_sha256,
            code: first.code_hash,
            max_s: first.max_s,
            truncated: ms.some((m) => m.truncated),
            particle_stride: Math.max(...ms.map((m) => m.particle_stride)),
        },
    };
}

/** --tolerance-file: a JSON object with some of the DEFAULT_TOLERANCES keys, inside the project. */
function tolerances(flags: Map<string, string>): Tolerances {
    if (!flags.has("tolerance-file")) {
        return DEFAULT_TOLERANCES;
    }
    const file = resolve(process.cwd(), need(flags, "tolerance-file"));
    if (relative(ROOT, file).startsWith("..") || !existsSync(file)) {
        throw new UsageError(`--tolerance-file must be an existing file inside the project, got "${flags.get("tolerance-file")}"`);
    }
    let input: unknown;
    try {
        input = JSON.parse(readFileSync(file, "utf8"));
    } catch {
        throw new UsageError(`--tolerance-file is not JSON`);
    }
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw new UsageError("--tolerance-file must hold a JSON object");
    }
    const out: Tolerances = { ...DEFAULT_TOLERANCES };
    for (const [k, v] of Object.entries(input)) {
        if (!(k in DEFAULT_TOLERANCES) || typeof v !== "number" || !(v >= 0)) {
            throw new UsageError(`--tolerance-file: "${k}" must be one of ${Object.keys(DEFAULT_TOLERANCES).join(", ")} with a number ≥ 0`);
        }
        out[k as keyof Tolerances] = v;
    }
    return out;
}

function compare(flags: Map<string, string>): number {
    const baseline = runFlag(flags, true, "baseline");
    const candidate = runFlag(flags, true, "candidate");
    const tol = tolerances(flags);
    const budget = budgetFlag(flags);
    const all = flags.has("all");
    const c = compareSides(side(baseline), side(candidate), tol);
    console.log(renderComparison(c, { budgetTokens: budget, all, allCommand: inspect(`compare --baseline ${baseline} --candidate ${candidate} --all`) }));
    return 0;
}

const inspect = (args: string) => `npm run inspect -- ${args}`;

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
            return compare(flags);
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
