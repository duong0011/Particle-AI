// Visual scores of a baseline: merges the reviewers' review/<batch>/scores.json with summary.json.
//   npm run scores -- --id a-20261208
// Writes evals/baselines/<id>/scores.json and scores.md. The weighted score is recomputed from the rubric weights;
// a reviewer's own figure that disagrees is reported, not used. Dev and holdout are reported apart; problem text
// is listed for dev runs only, so skill and knowledge writers can read scores.md without seeing holdout detail.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./run";

const WEIGHTS = { intent: 25, timing: 20, motion: 20, hierarchy: 15, color: 10, polish: 10 } as const;
type Dim = keyof typeof WEIGHTS;
const DIMS = Object.keys(WEIGHTS) as Dim[];

interface Problem { what: string; pointer: string; support: string }
interface Score { run: string; valid: boolean; scores: Record<Dim, number> | null; weighted: number | null; problems: Problem[] }
interface Row { run: string; case: string; split: "dev" | "holdout"; valid: boolean; peakAlive: number; endSec: number }

function arg(name: string): string {
    const i = process.argv.indexOf(`--${name}`);
    if (i < 0 || !process.argv[i + 1]) throw new Error(`missing --${name}`);
    return process.argv[i + 1];
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : "–");

function main(): number {
    const id = arg("id");
    const dir = join(ROOT, "evals/baselines", id);
    const reviewDir = join(dir, "review");
    if (!existsSync(reviewDir)) throw new Error(`no review folder: ${reviewDir}`);

    const summary = JSON.parse(readFileSync(join(dir, "summary.json"), "utf8")) as { rows: Row[] };
    const reviewed = new Map<string, Score & { batch: string }>();
    for (const batch of readdirSync(reviewDir).sort()) {
        const file = join(reviewDir, batch, "scores.json");
        if (!existsSync(file)) continue;
        for (const s of JSON.parse(readFileSync(file, "utf8")) as Score[]) {
            if (reviewed.has(s.run)) throw new Error(`${s.run} scored twice`);
            reviewed.set(s.run, { ...s, batch });
        }
    }

    const notes: string[] = [];
    const merged = summary.rows.map((row) => {
        const s = reviewed.get(row.run);
        if (!s) {
            notes.push(`${row.run}: not scored`);
            return { ...row, batch: null, scores: null, weighted: null, problems: [] as Problem[] };
        }
        let weighted: number | null = null;
        if (s.scores) {
            weighted = DIMS.reduce((sum, d) => sum + s.scores![d] * WEIGHTS[d], 0) / 100;
            if (s.weighted !== null && Math.abs(s.weighted - weighted) > 0.011)
                notes.push(`${row.run}: reviewer weighted ${s.weighted}, recomputed ${f2(weighted)}`);
        }
        return { ...row, batch: s.batch, scores: s.scores, weighted, problems: s.problems };
    });
    for (const run of reviewed.keys())
        if (!summary.rows.some((r) => r.run === run)) notes.push(`${run}: scored but not in summary.json`);

    const scored = merged.filter((r) => r.weighted !== null);
    const bySplit = (split: string) => scored.filter((r) => r.split === split);
    const groups = { all: scored, dev: bySplit("dev"), holdout: bySplit("holdout") };
    const totals = Object.fromEntries(
        Object.entries(groups).map(([k, rs]) => [
            k,
            {
                runs: rs.length,
                weighted: mean(rs.map((r) => r.weighted!)),
                min: Math.min(...rs.map((r) => r.weighted!)),
                max: Math.max(...rs.map((r) => r.weighted!)),
                dims: Object.fromEntries(DIMS.map((d) => [d, mean(rs.map((r) => r.scores![d]))])),
            },
        ])
    );

    const cases = [...new Set(merged.map((r) => r.case))].map((c) => {
        const rs = merged.filter((r) => r.case === c);
        const ws = rs.map((r) => r.weighted).filter((w): w is number => w !== null);
        return { case: c, split: rs[0].split, runs: rs.map((r) => [r.run, r.weighted] as const), mean: mean(ws), spread: ws.length > 1 ? Math.max(...ws) - Math.min(...ws) : NaN };
    });

    writeFileSync(join(dir, "scores.json"), JSON.stringify({ id, weights: WEIGHTS, totals, cases, runs: merged, notes }, null, 2) + "\n");

    const md: string[] = [];
    md.push(`# Baseline ${id}: visual scores`, "");
    md.push(`Rubric \`evals/rubric.md\` (weights ${DIMS.map((d) => `${d} ${WEIGHTS[d]}`).join(", ")}). Reviewer frames and reports: \`review/<batch>/\`. Scored ${scored.length}/${merged.length}.`, "");
    md.push("| group | runs | weighted mean | min | max | " + DIMS.join(" | ") + " |");
    md.push("|---|---:|---:|---:|---:|" + DIMS.map(() => "---:").join("|") + "|");
    for (const [k, t] of Object.entries(totals))
        md.push(`| ${k} | ${t.runs} | ${f2(t.weighted)} | ${f2(t.min)} | ${f2(t.max)} | ${DIMS.map((d) => f2(t.dims[d])).join(" | ")} |`);
    md.push("", "## Per case", "", "| case | split | runs (weighted) | mean | spread |", "|---|---|---|---:|---:|");
    for (const c of cases) md.push(`| ${c.case} | ${c.split} | ${c.runs.map(([r, w]) => `${r.slice(-2)} ${w === null ? "–" : f2(w)}`).join(", ")} | ${f2(c.mean)} | ${f2(c.spread)} |`);
    md.push("", "## Problems in dev runs", "", "Holdout runs are left out here on purpose: do not read their problems while writing skills or knowledge.", "");
    for (const r of merged.filter((r) => r.split === "dev"))
        for (const p of r.problems) md.push(`- **${r.run}** \`${p.pointer}\` (${p.support}): ${p.what}`);
    if (notes.length) md.push("", "## Notes", "", ...notes.map((n) => `- ${n}`));
    writeFileSync(join(dir, "scores.md"), md.join("\n") + "\n");

    console.log(`scored ${scored.length}/${merged.length} · weighted mean all ${f2(totals.all.weighted)} · dev ${f2(totals.dev.weighted)} · holdout ${f2(totals.holdout.weighted)}${notes.length ? ` · ${notes.length} note(s)` : ""}`);
    return notes.some((n) => n.includes("not scored")) ? 1 : 0;
}

process.exitCode = main();
