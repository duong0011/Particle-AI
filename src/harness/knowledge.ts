// Knowledge manifest: which knowledge files may go into a model's context, with their version, status and hash.
//   npm run knowledge            rebuild knowledge/manifest.json from the files' front matter
//   npm run knowledge -- --check fail if the manifest is out of date or a file breaks the rules below
// Rules: every listed file has front matter (id, version, status, tags); ids are unique; every entry heading
// "## <id> · <kind>" uses a known kind; files under knowledge/analysis/ are evidence, never context.
// Status draft | approved | retired. Production context may use approved files only; experiments may use drafts and
// must record the manifest hash (run manifests record each context file's hash).
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { checkRecipe, RECIPE_SCHEMA_VERSION } from "../recipe";
import { checkGuide, parseEntries, LAYER_GUIDE } from "./layer-guide";
import { ROOT, sha256 } from "./run";

const DIR = join(ROOT, "knowledge");
const MANIFEST = join(DIR, "manifest.json");
const KINDS = ["engine", "tested", "hypothesis", "style"] as const;
const STATUSES = ["draft", "approved", "retired"] as const;

interface Entry { id: string; kind: string }
interface FileInfo {
    path: string;
    id: string;
    version: string;
    status: (typeof STATUSES)[number];
    tags: string[];
    sha256: string;
    estTokens: number;
    entries: Entry[];
}

function frontMatter(text: string, path: string): Record<string, string> {
    const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
    if (!m) throw new Error(`${path}: no front matter`);
    return Object.fromEntries(
        m[1].split("\n").map((line) => {
            const i = line.indexOf(":");
            if (i < 0) throw new Error(`${path}: bad front matter line "${line}"`);
            return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
        })
    );
}

function read(file: string): FileInfo {
    const path = `knowledge/${file}`;
    const text = readFileSync(join(DIR, file), "utf8");
    const fm = frontMatter(text, path);
    for (const k of ["id", "version", "status", "tags"]) if (!fm[k]) throw new Error(`${path}: front matter needs ${k}`);
    if (!STATUSES.includes(fm.status as never)) throw new Error(`${path}: status "${fm.status}" (allowed ${STATUSES.join(", ")})`);
    if (!/^\d+\.\d+\.\d+$/.test(fm.version)) throw new Error(`${path}: version "${fm.version}" is not MAJOR.MINOR.PATCH`);
    const entries: Entry[] = [];
    for (const m of text.matchAll(/^## ([a-z0-9.-]+) · ([a-z]+)/gm)) {
        if (!KINDS.includes(m[2] as never)) throw new Error(`${path}: entry ${m[1]} has kind "${m[2]}" (allowed ${KINDS.join(", ")})`);
        entries.push({ id: m[1], kind: m[2] });
    }
    return {
        path,
        id: fm.id,
        version: fm.version,
        status: fm.status as FileInfo["status"],
        tags: fm.tags.replace(/^\[|\]$/g, "").split(",").map((t) => t.trim()).filter(Boolean),
        sha256: sha256(text),
        // Rough budget figure (about 4 characters per token for English Markdown), not a tokenizer count.
        estTokens: Math.round(text.length / 4),
        entries,
    };
}

function build() {
    const files = readdirSync(DIR).filter((f) => f.endsWith(".md") && f !== "README.md").sort().map(read);
    const ids = new Set<string>();
    for (const f of files) {
        for (const id of [f.id, ...f.entries.map((e) => e.id)]) {
            if (ids.has(id)) throw new Error(`duplicate id ${id}`);
            ids.add(id);
        }
    }
    const kinds = Object.fromEntries(KINDS.map((k) => [k, files.flatMap((f) => f.entries).filter((e) => e.kind === k).length]));
    return {
        schema: "knowledge-manifest/1",
        note: "Files allowed in model context. Production uses status approved only; experiments record this file's hash. knowledge/analysis/ is evidence, never context.",
        totals: { files: files.length, entries: ids.size - files.length, estTokens: files.reduce((a, f) => a + f.estTokens, 0), kinds },
        files,
    };
}

/**
 * Example emitters in knowledge files (```json blocks with an id and a render) must be valid recipe 0.1.0, and the
 * layer guide must have an entry for every layer type of the plan.
 */
function checkContent(): string[] {
    const errors: string[] = [];
    for (const file of readdirSync(DIR).filter((f) => f.endsWith(".md"))) {
        const text = readFileSync(join(DIR, file), "utf8");
        for (const m of text.matchAll(/```json\n([\s\S]*?)```/g)) {
            let value: Record<string, unknown>;
            try {
                value = JSON.parse(m[1]);
            } catch (e) {
                errors.push(`knowledge/${file}: example is not JSON: ${(e as Error).message}`);
                continue;
            }
            if (!value || typeof value !== "object" || !("render" in value) || !("id" in value)) continue;
            const recipe = { schemaVersion: RECIPE_SCHEMA_VERSION, name: "example", seed: 1, durationSec: 2, emitters: [value] };
            for (const e of checkRecipe(recipe)) errors.push(`knowledge/${file}: example "${value.id}": ${e.path.replace(/^emitters\/0\/?/, "")}: ${e.message}`);
        }
    }
    errors.push(...checkGuide(parseEntries(readFileSync(join(ROOT, LAYER_GUIDE), "utf8"))));
    return errors;
}

function main(): number {
    const content = checkContent();
    if (content.length) {
        content.forEach((e) => console.error(e));
        return 1;
    }
    const manifest = build();
    const text = JSON.stringify(manifest, null, 2) + "\n";
    if (process.argv.includes("--check")) {
        const current = existsSync(MANIFEST) ? readFileSync(MANIFEST, "utf8") : "";
        if (current !== text) {
            console.error("knowledge/manifest.json is out of date: run npm run knowledge");
            return 1;
        }
        console.log(`manifest ok · ${manifest.totals.files} files · ${manifest.totals.entries} entries · ~${manifest.totals.estTokens} tokens`);
        return 0;
    }
    writeFileSync(MANIFEST, text);
    const t = manifest.totals;
    console.log(`wrote knowledge/manifest.json · ${t.files} files · ${t.entries} entries (${Object.entries(t.kinds).map(([k, n]) => `${k} ${n}`).join(", ")}) · ~${t.estTokens} tokens`);
    return 0;
}

process.exitCode = main();
