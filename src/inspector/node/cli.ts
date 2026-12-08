// Particle inspector CLI.  npm run inspect -- <command> [options]
// M0: capture only. The other commands of docs/particle-inspector-spec.md section 10 come with M1–M4.
//
//   capture --recipe <name|path> [--seed n] [--dt 1/60] [--max-sec s] [--force]
//
// Exit codes: 0 ok, 1 invalid recipe, 2 bad arguments, 3 unknown run or emitter.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { checkRecipe, type ParticleRecipe } from "../../recipe";
import { captureRecipe, defaultMaxSec, DEFAULT_DT } from "../capture/capture";
import type { CaptureResult } from "../schema";
import { codeHash, readManifest, recipeHash, ROOT, runDir, runId, writeRun, type Manifest } from "./store";

class UsageError extends Error {}

const USAGE = `usage: npm run inspect -- capture --recipe <name|path> [--seed n] [--dt 1/60] [--max-sec s] [--force]`;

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

/** "1/60", "0.0166" → seconds. */
function parseSeconds(text: string, flag: string): number {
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

/** A few lines per emitter. The full report (spec section 9) comes with M3. */
function summary(capture: CaptureResult): string {
    const lines = [
        `recipe ${capture.recipe_name} · seed ${capture.seed} (Math.random stubbed) · dt ${capture.dt_s.toPrecision(4)} s`,
        `steps ${capture.steps} · window 0–${capture.samples.at(-1)?.t_s ?? 0} s${capture.truncated ? " · TRUNCATED at max-sec" : ""}`,
    ];
    capture.emitter_ids.forEach((id, i) => {
        const seen = new Set<number>();
        let first: number | null = null;
        let last: number | null = null;
        let peak = 0;
        let peakT = 0;
        for (const s of capture.samples) {
            const e = s.emitters[i];
            for (const p of e.particles) {
                seen.add(p.id);
            }
            if (e.alive > 0) {
                first ??= s.t_s;
                last = s.t_s;
            }
            if (e.alive > peak) {
                peak = e.alive;
                peakT = s.t_s;
            }
        }
        const span = first === null ? "no particles" : `alive ${first}–${last} s`;
        lines.push(`  ${id}: births ${seen.size} · peak ${peak} @ ${peakT} s · ${span}`);
    });
    for (const issue of capture.adapter_issues) {
        lines.push(`  adapter issue ${issue.emitterId} ${issue.field}: ${issue.severity}, ${issue.note}`);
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
    const dt = flags.has("dt") ? parseSeconds(flags.get("dt")!, "dt") : DEFAULT_DT;
    const maxSec = flags.has("max-sec") ? parseSeconds(flags.get("max-sec")!, "max-sec") : defaultMaxSec(recipe);
    const code = codeHash();
    const fileStem = path.replace(/^.*[\\/]/, "").replace(/\.json$/, "");
    const id = runId({ recipeName: fileStem, recipe, seed, dt, maxSec }, code);

    if (!flags.has("force") && readManifest(id)) {
        console.log(`run ${id} (cached; --force to capture again)`);
        console.log(`dir ${relative(process.cwd(), runDir(id))}`);
        return 0;
    }

    const started = performance.now();
    const result = captureRecipe(recipe, { seed, dt, maxSec });
    const captureMs = Math.round(performance.now() - started);
    const { samples: _samples, ...rest } = result;
    const manifest: Manifest = {
        run_id: id,
        ...rest,
        recipe: { name: recipe.name, path: relative(ROOT, path), schemaVersion: recipe.schemaVersion, sha256: recipeHash(recipe) },
        code_hash: code,
        git: gitInfo(),
        capture_ms: captureMs,
    };
    const dir = writeRun(id, manifest, result);
    console.log(`run ${id}`);
    console.log(`dir ${relative(process.cwd(), dir)}  (${captureMs} ms)`);
    console.log(summary(result));
    return 0;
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
            throw new UsageError(`"${command}" is not implemented yet (spec milestones M1–M4)`);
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
