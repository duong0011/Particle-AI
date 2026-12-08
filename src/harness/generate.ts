// Generation harness: sends one request to the model through Codex CLI and keeps everything needed to audit and
// replay it: the exact prompt, the model settings, the raw events, the parsed recipe, its validation and an
// inspector capture.
//   npm run generate -- --case evals/cases/fire-001.md [--variant A]
// Output: evals/runs/<run-id>/ (prompt.md, manifest.json, events.jsonl, stderr.log, response.txt, recipe.json,
// inspector.txt) and, for a valid recipe, public/recipes/runs/<run-id>.json for the browser preview.
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { checkRecipe } from "../recipe";

/** Fixed for every variant of an experiment: change only between experiments, and record why. */
const SETTINGS = {
    runtime: "codex-cli",
    model: "gpt-6.2-sol",
    reasoningEffort: "medium",
    sandbox: "read-only",
    timeoutMs: 15 * 60 * 1000,
};
/** Context files per variant. A = baseline: only the output contract, no skill, knowledge or examples. */
const VARIANTS: Record<string, string[]> = {
    A: ["src/harness/contract.md"],
};
const SCHEMA = "schemas/particle-recipe.schema.json";
const ROOT = resolve(import.meta.dirname, "../..");

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const rel = (p: string) => relative(ROOT, p);

function arg(args: string[], name: string, fallback?: string): string {
    const i = args.indexOf(`--${name}`);
    const value = i >= 0 ? args[i + 1] : fallback;
    if (value === undefined) {
        throw new Error(`missing --${name}`);
    }
    return value;
}

/** The structured-output schema makes unused optional fields null; the recipe format leaves them out. */
function dropNulls(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(dropNulls);
    }
    if (value && typeof value === "object") {
        return Object.fromEntries(
            Object.entries(value)
                .filter(([, v]) => v !== null)
                .map(([k, v]) => [k, dropNulls(v)])
        );
    }
    return value;
}

function runCodex(argv: string[], prompt: string, cwd: string): Promise<{ code: number | null; stdout: string; stderr: string; ms: number }> {
    return new Promise((done, failed) => {
        const started = Date.now();
        const child = spawn("codex", argv, { cwd, stdio: ["pipe", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        const timer = setTimeout(() => child.kill("SIGTERM"), SETTINGS.timeoutMs);
        child.stdout.on("data", (d) => (stdout += d));
        child.stderr.on("data", (d) => (stderr += d));
        child.on("error", failed);
        child.on("close", (code) => {
            clearTimeout(timer);
            done({ code, stdout, stderr, ms: Date.now() - started });
        });
        child.stdin.end(prompt);
    });
}

/** Usage and tool activity from `codex exec --json` events (one JSON object per line). */
function summarizeEvents(jsonl: string) {
    let usage: unknown = null;
    const itemTypes: Record<string, number> = {};
    for (const line of jsonl.split("\n")) {
        if (!line.trim()) continue;
        let event: { type?: string; usage?: unknown; item?: { type?: string } };
        try {
            event = JSON.parse(line);
        } catch {
            continue;
        }
        if (event.type === "turn.completed" && event.usage) usage = event.usage;
        if (event.type === "item.completed" && event.item?.type) {
            itemTypes[event.item.type] = (itemTypes[event.item.type] ?? 0) + 1;
        }
    }
    const toolCalls = Object.entries(itemTypes)
        .filter(([type]) => !["agent_message", "reasoning"].includes(type))
        .reduce((n, [, count]) => n + count, 0);
    return { usage, itemTypes, toolCalls };
}

async function main(args: string[]): Promise<number> {
    const casePath = resolve(arg(args, "case"));
    const variant = arg(args, "variant", "A");
    const contextFiles = VARIANTS[variant];
    if (!contextFiles) {
        console.error(`unknown variant "${variant}" (have: ${Object.keys(VARIANTS).join(", ")})`);
        return 2;
    }
    const caseText = readFileSync(casePath, "utf8");
    const context = contextFiles.map((path) => {
        const text = readFileSync(join(ROOT, path), "utf8");
        return { path, sha256: sha256(text), bytes: Buffer.byteLength(text), text };
    });
    const prompt = `${context.map((c) => c.text.trim()).join("\n\n")}\n\n## Request\n\n${caseText.trim()}\n`;

    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
    // Lower case: the run id is also the preview's recipe name (src/main.ts accepts a-z, 0-9, _ / -).
    const runId = `${basename(casePath, ".md")}-${variant}-${stamp}`.toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(runId)) {
        console.error(`case file name must be a slug (a-z, 0-9, _ -): ${basename(casePath)}`);
        return 2;
    }
    const dir = join(ROOT, "evals/runs", runId);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "prompt.md"), prompt);

    // An empty working folder, and no user config (MCP servers, plugins, hooks): the model gets only the prompt.
    const workdir = mkdtempSync(join(tmpdir(), "particle-ai-gen-"));
    const responseFile = join(dir, "response.txt");
    const argv = [
        "exec",
        "-m", SETTINGS.model,
        "-c", `model_reasoning_effort="${SETTINGS.reasoningEffort}"`,
        "-s", SETTINGS.sandbox,
        "--ignore-user-config",
        "--ignore-rules",
        "--ephemeral",
        "--skip-git-repo-check",
        "-C", workdir,
        "--output-schema", join(ROOT, SCHEMA),
        "-o", responseFile,
        "--json",
        "-",
    ];
    const codexVersion = execFileSync("codex", ["--version"], { encoding: "utf8" }).trim();
    console.log(`run ${runId}: ${SETTINGS.model} (${SETTINGS.reasoningEffort}) via ${codexVersion} ...`);
    const result = await runCodex(argv, prompt, workdir);
    rmSync(workdir, { recursive: true, force: true });
    writeFileSync(join(dir, "events.jsonl"), result.stdout);
    writeFileSync(join(dir, "stderr.log"), result.stderr);
    const events = summarizeEvents(result.stdout);

    let response = "";
    try {
        response = readFileSync(responseFile, "utf8");
    } catch {
        // no final message: reported below
    }
    let recipe: unknown = null;
    let parseError: string | null = null;
    try {
        recipe = dropNulls(JSON.parse(response));
        writeFileSync(join(dir, "recipe.json"), JSON.stringify(recipe, null, 2) + "\n");
    } catch (e) {
        parseError = response ? `not JSON: ${(e as Error).message}` : "no final message";
    }
    const errors = recipe === null ? [] : checkRecipe(recipe);
    const valid = recipe !== null && errors.length === 0;

    let inspectorRun: string | null = null;
    let previewUrl: string | null = null;
    if (valid) {
        const previewFile = join(ROOT, "public/recipes/runs", `${runId}.json`);
        mkdirSync(join(ROOT, "public/recipes/runs"), { recursive: true });
        copyFileSync(join(dir, "recipe.json"), previewFile);
        previewUrl = `http://localhost:5173/?recipe=runs/${runId}`;
        const overview = execFileSync("npm", ["run", "-s", "inspect", "--", "capture", "--recipe", join(dir, "recipe.json")], {
            cwd: ROOT,
            encoding: "utf8",
        });
        writeFileSync(join(dir, "inspector.txt"), overview);
        inspectorRun = /^run: (\S+)/m.exec(overview)?.[1] ?? null;
    }

    const manifest = {
        runId,
        createdAt: new Date().toISOString(),
        case: { path: rel(casePath), sha256: sha256(caseText) },
        variant,
        context: context.map(({ text: _text, ...c }) => c),
        schema: { path: SCHEMA, sha256: sha256(readFileSync(join(ROOT, SCHEMA), "utf8")) },
        settings: SETTINGS,
        runtime: { codexVersion, argv: argv.map((a) => (a === workdir ? "<empty temp dir>" : a.startsWith(ROOT) ? rel(a) : a)) },
        result: {
            exitCode: result.code,
            latencyMs: result.ms,
            usage: events.usage,
            itemTypes: events.itemTypes,
            toolCalls: events.toolCalls,
            parseError,
            valid,
            errors,
        },
        inspectorRun,
        previewUrl,
    };
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

    console.log(`exit ${result.code} · ${(result.ms / 1000).toFixed(1)} s · usage ${JSON.stringify(events.usage)} · tool calls ${events.toolCalls}`);
    console.log(parseError ? `response: ${parseError}` : valid ? "recipe: valid" : `recipe: ${errors.length} errors`);
    errors.slice(0, 10).forEach((e) => console.log(`  ${e.path}: ${e.message}`));
    if (inspectorRun) console.log(`inspector: ${inspectorRun}`);
    if (previewUrl) console.log(`preview: ${previewUrl}`);
    console.log(`saved: ${rel(dir)}`);
    return result.code === 0 && valid ? 0 : 1;
}

main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (e) => {
        console.error((e as Error).message);
        process.exitCode = 2;
    }
);
