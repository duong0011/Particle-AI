// One generation request (see run.ts), saved under evals/runs/<case>-<variant>-<utc stamp>/.
//   npm run generate -- --case evals/cases/fire-001.md [--variant A]
// For a valid recipe the preview is http://localhost:5173/?recipe=runs/<run-id>.
import { basename, join, resolve } from "node:path";
import { ROOT, rel, runGeneration } from "./run";

function arg(args: string[], name: string, fallback?: string): string {
    const i = args.indexOf(`--${name}`);
    const value = i >= 0 ? args[i + 1] : fallback;
    if (value === undefined) {
        throw new Error(`missing --${name}`);
    }
    return value;
}

async function main(args: string[]): Promise<number> {
    const casePath = resolve(arg(args, "case"));
    const variant = arg(args, "variant", "A");
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
    // Lower case: the run id is also the preview's recipe name (src/main.ts accepts a-z, 0-9, _ / -).
    const runId = `${basename(casePath, ".md")}-${variant}-${stamp}`.toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(runId)) {
        console.error(`case file name must be a slug (a-z, 0-9, _ -): ${basename(casePath)}`);
        return 2;
    }
    const dir = join(ROOT, "evals/runs", runId);
    const { manifest } = await runGeneration({ casePath, variant, dir, runId, previewName: `runs/${runId}` });
    console.log(`saved: ${rel(dir)}`);
    return manifest.result.exitCode === 0 && manifest.result.valid ? 0 : 1;
}

main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (e) => {
        console.error((e as Error).message);
        process.exitCode = 2;
    }
);
