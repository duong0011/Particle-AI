// Gate 1 and Gate 2a for one or more recipes, without the engine (docs/testing-and-evaluation.md §2–3):
//   npm run lint -- <name|path.json> [...] [--case fire-002]
// A name is public/recipes/<name>.json. --case reads that case's limits (evals/cases/index.json → checks) for W6
// and W7. Prints checkRecipe errors, static warnings W1–W7 and the large-quad count (info). Warnings never fail:
// exit 1 only when a recipe is invalid or unreadable, 2 on bad arguments.
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { checkRecipe, type ParticleRecipe } from "../recipe";
import { endEstimateSec, largeQuads, recipeWarnings, warningLine, type CaseLimits } from "../recipe-warnings";
import { ROOT } from "./run";

function recipePath(arg: string): string {
    if (arg.endsWith(".json")) return isAbsolute(arg) ? arg : resolve(process.cwd(), arg);
    if (!/^[a-z0-9][a-z0-9_/-]*$/.test(arg)) throw new Error(`bad recipe name "${arg}"`);
    return join(ROOT, "public", "recipes", `${arg}.json`);
}

function caseLimits(id: string): CaseLimits {
    const index = JSON.parse(readFileSync(join(ROOT, "evals/cases/index.json"), "utf8")) as { cases: { id: string; checks?: CaseLimits }[] };
    const c = index.cases.find((x) => x.id === id);
    if (!c) throw new Error(`unknown case "${id}"`);
    return c.checks ?? {};
}

function main(): number {
    const args = process.argv.slice(2);
    const at = args.indexOf("--case");
    const caseId = at >= 0 ? args[at + 1] : undefined;
    if (at >= 0 && !caseId) throw new Error("--case needs a case id");
    const names = at >= 0 ? args.filter((_, i) => i !== at && i !== at + 1) : args;
    if (!names.length || names.some((n) => n.startsWith("--"))) {
        console.error("usage: npm run lint -- <name|path.json> [...] [--case <case id>]");
        return 2;
    }
    const limits = caseId ? caseLimits(caseId) : {};
    let failed = false;
    for (const name of names) {
        const path = recipePath(name);
        const shown = relative(ROOT, path);
        if (!existsSync(path)) {
            console.log(`${shown}: not found`);
            failed = true;
            continue;
        }
        let input: unknown;
        try {
            input = JSON.parse(readFileSync(path, "utf8"));
        } catch (e) {
            console.log(`${shown}: not JSON: ${(e as Error).message}`);
            failed = true;
            continue;
        }
        const errors = checkRecipe(input);
        if (errors.length) {
            failed = true;
            console.log(`${shown}: INVALID (${errors.length} error${errors.length > 1 ? "s" : ""})`);
            for (const e of errors) console.log(`  ${e.path || "(root)"}: ${e.message}`);
            continue;
        }
        const recipe = input as ParticleRecipe;
        const warnings = recipeWarnings(recipe, limits);
        const lq = largeQuads(recipe);
        console.log(`${shown}: valid · ${warnings.length} warning${warnings.length === 1 ? "" : "s"}${caseId ? ` · case ${caseId} ${JSON.stringify(limits)}` : " · no case limits (W6, W7 skipped)"}`);
        for (const w of warnings) console.log(`  ${warningLine(w)}`);
        console.log(`  info: latest possible death ${Math.round(endEstimateSec(recipe) * 1000) / 1000} s · large quads ≤ ${lq.total}${lq.emitters.length ? ` (${lq.emitters.map((x) => `${x.id} ${x.count} @ ${x.diameter_m} m`).join(", ")})` : ""}`);
    }
    return failed ? 1 : 0;
}

try {
    process.exitCode = main();
} catch (e) {
    console.error((e as Error).message);
    process.exitCode = 2;
}
