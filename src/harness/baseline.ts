// Baseline: every case in evals/cases/index.json × N repeats through one variant, with the same settings.
//   npm run baseline -- --id a-20261208 [--variant A] [--repeats 2] [--concurrency 3] [--cases fire-002,fire-003]
// Writes evals/baselines/<id>/: baseline.json (conditions, written first), runs/<case>-r<n>/ (see run.ts),
// summary.json and summary.md (validity, run facts, the cases' hard limits on the inspector capture, findings, static
// warnings W1–W7 from src/recipe-warnings.ts).
// A baseline is never overwritten: an existing <id> is refused. Previews: /?recipe=runs/<id>/<case>-r<n>.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ParticleRecipe } from "../recipe";
import { recipeWarnings } from "../recipe-warnings";
import { ROOT, SCHEMA, SETTINGS, VARIANTS, rel, runGeneration, sha256 } from "./run";

interface CaseEntry {
    id: string;
    split: "dev" | "holdout";
    varies: string;
    checks?: { maxAlive?: number; endSec?: [number, number] };
}

function arg(name: string, fallback?: string): string {
    const i = process.argv.indexOf(`--${name}`);
    const value = i >= 0 ? process.argv[i + 1] : fallback;
    if (value === undefined) throw new Error(`missing --${name}`);
    return value;
}

const fileHash = (path: string) => sha256(readFileSync(join(ROOT, path), "utf8"));
const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN;
};

async function pool<T>(items: T[], limit: number, work: (item: T) => Promise<void>) {
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (next < items.length) await work(items[next++]);
        })
    );
}

async function main(): Promise<number> {
    const id = arg("id");
    const variant = arg("variant", "A");
    const repeats = Number(arg("repeats", "2"));
    const concurrency = Number(arg("concurrency", "3"));
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(id)) throw new Error("--id must be a slug (a-z, 0-9, _ -)");
    if (!VARIANTS[variant]) throw new Error(`unknown variant ${variant}`);
    if (!(repeats >= 1 && repeats <= 10) || !(concurrency >= 1 && concurrency <= 6)) throw new Error("bad --repeats or --concurrency");

    const index = JSON.parse(readFileSync(join(ROOT, "evals/cases/index.json"), "utf8")) as { cases: CaseEntry[] };
    const wanted = arg("cases", "all");
    const cases = wanted === "all" ? index.cases : index.cases.filter((c) => wanted.split(",").includes(c.id));
    if (!cases.length) throw new Error(`no cases match ${wanted}`);

    const dir = join(ROOT, "evals/baselines", id);
    if (existsSync(dir)) throw new Error(`${rel(dir)} exists: a baseline is never overwritten; pick another --id`);
    mkdirSync(join(dir, "runs"), { recursive: true });

    const git = (args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
    const conditions = {
        id,
        createdAt: new Date().toISOString(),
        variant,
        repeats,
        settings: SETTINGS,
        codexVersion: execFileSync("codex", ["--version"], { encoding: "utf8" }).trim(),
        context: VARIANTS[variant].map((path) => ({ path, sha256: fileHash(path) })),
        schema: { path: SCHEMA, sha256: fileHash(SCHEMA) },
        rubric: { path: "evals/rubric.md", sha256: fileHash("evals/rubric.md") },
        git: { head: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain"]) !== "" },
        cases: cases.map((c) => ({ ...c, path: `evals/cases/${c.id}.md`, sha256: fileHash(`evals/cases/${c.id}.md`) })),
    };
    writeFileSync(join(dir, "baseline.json"), JSON.stringify(conditions, null, 2) + "\n");

    const jobs = cases.flatMap((c) => Array.from({ length: repeats }, (_, k) => ({ c, name: `${c.id}-r${k + 1}` })));
    console.log(`baseline ${id}: ${cases.length} cases × ${repeats} = ${jobs.length} runs, ${concurrency} at a time`);
    const rows: Record<string, unknown>[] = [];
    await pool(jobs, concurrency, async ({ c, name }) => {
        const runDir = join(dir, "runs", name);
        try {
            const { manifest, effect, findings } = await runGeneration({
                casePath: join(ROOT, "evals/cases", `${c.id}.md`),
                variant,
                dir: runDir,
                runId: `${id}/${name}`,
                previewName: `runs/${id}/${name}`,
                label: name,
            });
            const e = effect as { peak_alive: number; last_death_by_s: number } | null;
            const checks: Record<string, boolean | null> = {};
            if (c.checks?.maxAlive !== undefined) checks.maxAlive = e ? e.peak_alive <= c.checks.maxAlive : null;
            if (c.checks?.endSec) checks.endSec = e ? e.last_death_by_s >= c.checks.endSec[0] && e.last_death_by_s <= c.checks.endSec[1] : null;
            const recipe = manifest.result.valid ? (JSON.parse(readFileSync(join(runDir, "recipe.json"), "utf8")) as ParticleRecipe) : null;
            const usage = manifest.result.usage as { output_tokens?: number; input_tokens?: number } | null;
            rows.push({
                run: name,
                case: c.id,
                split: c.split,
                exitCode: manifest.result.exitCode,
                valid: manifest.result.valid,
                errors: manifest.result.errors.length,
                parseError: manifest.result.parseError,
                latencyS: Math.round(manifest.result.latencyMs / 100) / 10,
                inputTokens: usage?.input_tokens ?? null,
                outputTokens: usage?.output_tokens ?? null,
                toolCalls: manifest.result.toolCalls,
                emitters: recipe ? recipe.emitters.length : null,
                peakAlive: e?.peak_alive ?? null,
                endSec: e?.last_death_by_s ?? null,
                checks,
                findings: (findings as { rule: string; emitter_ids: string[] }[]).map((f) => `${f.rule} ${f.emitter_ids.join(",")}`),
                warnings: recipe ? recipeWarnings(recipe, c.checks).map((w) => `${w.rule} ${w.emitter_ids.join(",")}`.trim()) : [],
                preview: manifest.previewName,
            });
        } catch (err) {
            rows.push({ run: name, case: c.id, split: c.split, harnessError: (err as Error).message });
            console.error(`${name}: harness error: ${(err as Error).message}`);
        }
    });
    rows.sort((a, b) => String(a.run).localeCompare(String(b.run)));

    const ok = rows.filter((r) => r.valid === true);
    const checkResults = rows.flatMap((r) => Object.values((r.checks as Record<string, boolean | null>) ?? {}));
    const totals = {
        runs: rows.length,
        valid: ok.length,
        harnessErrors: rows.filter((r) => r.harnessError).length,
        toolCallRuns: rows.filter((r) => (r.toolCalls as number) > 0).length,
        medianLatencyS: median(rows.filter((r) => typeof r.latencyS === "number").map((r) => r.latencyS as number)),
        medianOutputTokens: median(rows.filter((r) => typeof r.outputTokens === "number").map((r) => r.outputTokens as number)),
        checks: { passed: checkResults.filter((x) => x === true).length, failed: checkResults.filter((x) => x === false).length, untested: checkResults.filter((x) => x === null).length },
        runsWithFindings: rows.filter((r) => ((r.findings as unknown[]) ?? []).length > 0).length,
        runsWithWarnings: rows.filter((r) => ((r.warnings as unknown[]) ?? []).length > 0).length,
    };
    writeFileSync(join(dir, "summary.json"), JSON.stringify({ totals, rows }, null, 2) + "\n");

    const cell = (v: unknown) => (v === null || v === undefined ? "–" : String(v));
    const md = [
        `# Baseline ${id}: summary`,
        "",
        `Variant ${variant}, ${SETTINGS.model} (${SETTINGS.reasoningEffort}), ${conditions.codexVersion}, ${cases.length} cases × ${repeats}. Conditions: \`baseline.json\`.`,
        "",
        `Valid ${totals.valid}/${totals.runs} · harness errors ${totals.harnessErrors} · runs with tool calls ${totals.toolCallRuns} · median latency ${totals.medianLatencyS} s · median output tokens ${totals.medianOutputTokens} · case limits passed ${totals.checks.passed}, failed ${totals.checks.failed} · runs with inspector findings ${totals.runsWithFindings} · runs with static warnings ${totals.runsWithWarnings}`,
        "",
        "| run | split | valid | latency s | out tokens | tools | layers | peak alive | end s | limits | findings | warnings |",
        "|---|---|---|---:|---:|---:|---:|---:|---:|---|---|---|",
        ...rows.map((r) =>
            r.harnessError
                ? `| ${r.run} | ${r.split} | harness error: ${r.harnessError} | | | | | | | | | |`
                : `| ${r.run} | ${r.split} | ${r.valid ? "yes" : `no (${r.parseError ?? `${r.errors} errors`})`} | ${cell(r.latencyS)} | ${cell(r.outputTokens)} | ${cell(r.toolCalls)} | ${cell(r.emitters)} | ${cell(r.peakAlive)} | ${cell(r.endSec)} | ${
                      Object.entries(r.checks as Record<string, boolean | null>)
                          .map(([k, v]) => `${k} ${v === null ? "?" : v ? "pass" : "FAIL"}`)
                          .join(", ") || "–"
                  } | ${(r.findings as string[]).join("; ") || "–"} | ${(r.warnings as string[]).join("; ") || "–"} |`
        ),
        "",
    ].join("\n");
    writeFileSync(join(dir, "summary.md"), md);
    console.log(md);
    return 0;
}

main().then(
    (code) => (process.exitCode = code),
    (e) => {
        console.error((e as Error).message);
        process.exitCode = 2;
    }
);
