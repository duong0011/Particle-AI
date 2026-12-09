// Prompt playground: requests to the current model (SETTINGS in run.ts), kept per session so later turns carry
// context. The dev server (playground-plugin.ts) starts one process per turn:
//   npm run playground -- turn --session <id> --turn <n>
// Storage, under evals/playground/<session>/:
//   session.json          id, createdAt
//   turns/<nn>.json       kind, request, context choice, status, the assembled context (files + hashes), result
//   turns/<nn>/           the run: prompt.md (exactly what the model got), events.jsonl, response.txt, manifest.json,
//                         and recipe.json + inspector files (recipe, build, layer) or plan.json (plan)
// A valid recipe is also copied to public/recipes/playground/<session>/t<nn>.json for the preview.
//
// Turn kinds (playground-store.ts) and their prompt, in order:
//   recipe  contract [+ knowledge] [+ conversation: earlier requests and the base recipe] + request → whole recipe
//   plan    contract [+ knowledge] + plan-contract [+ conversation] + request → layer plan (schemas/layer-plan)
//   build   contract [+ knowledge] + layer plan as edited + original request (+ the user's note) → whole recipe;
//           emitter ids that differ from the plan are noted
//   layer   contract [+ knowledge] + layer-contract [+ earlier requests] + current recipe + layer id + request
//           → one emitter; the runner copies every other emitter from the base recipe, so they cannot change
// "Earlier requests" are those of the turn's own chat (src/playground-chat.ts): the effect chat for recipe, plan and
// build; the effect chat plus this layer's own edits for layer (other layers' edits are left out).
// Knowledge = the files of knowledge/manifest.json that are not retired (drafts included: experiments only).
// Layer guide (plan, build, layer; on unless the turn turns it off, and left out when the whole knowledge is in):
// only the entries of knowledge/layer-types.md the step needs, as a "Layer guide" section:
//   plan    layer.common* + the list of layer types (one "Use for" line each), so the model picks a type per layer
//   build   layer.common* + the entry of every type in the plan
//   layer   layer.common* + the entry of the layer's type (the turn's layerType)
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LAYER_TYPES, checkPlan, type LayerPlan, type LayerType } from "../layer-plan";
import { LAYER_GUIDE, entryId, isCommon, readGuide } from "./layer-guide";
import { RECIPE_SCHEMA_VERSION, type ParticleRecipe } from "../recipe";
import { ROOT, SCHEMA, SETTINGS, VARIANTS, assemblePrompt, callModel, parseResponse, rel, runGeneration, sha256, type PromptSection } from "./run";
import { sessionDir, turnFile, turnsDir, type PlaygroundTurn } from "./playground-store";
import { chatHistory } from "../playground-chat";

const KNOWLEDGE_MANIFEST = "knowledge/manifest.json";
const PLAN_CONTRACT = "src/harness/plan-contract.md";
const LAYER_CONTRACT = "src/harness/layer-contract.md";
const PLAN_SCHEMA = "schemas/layer-plan.schema.json";

function arg(args: string[], name: string): string {
    const i = args.indexOf(`--${name}`);
    const value = i >= 0 ? args[i + 1] : undefined;
    if (value === undefined) throw new Error(`missing --${name}`);
    return value;
}

const pad = (n: number) => String(n).padStart(2, "0");
const estTokens = (text: string) => Math.round(text.length / 4);
const json = (value: unknown) => "```json\n" + JSON.stringify(value, null, 2) + "\n```";

function readTurn(session: string, n: number): PlaygroundTurn {
    return JSON.parse(readFileSync(turnFile(ROOT, session, n), "utf8"));
}

function writeTurn(session: string, turn: PlaygroundTurn) {
    // Keep fields the dev server wrote meanwhile (pid), and a stop the user made while the model ran.
    const current = existsSync(turnFile(ROOT, session, turn.n)) ? readTurn(session, turn.n) : ({} as Partial<PlaygroundTurn>);
    const status = current.status === "stopped" ? "stopped" : turn.status;
    writeFileSync(turnFile(ROOT, session, turn.n), JSON.stringify({ ...current, ...turn, status }, null, 2) + "\n");
}

function earlierTurns(session: string, n: number): PlaygroundTurn[] {
    return readdirSync(turnsDir(ROOT, session))
        .map((f) => /^(\d+)\.json$/.exec(f))
        .filter((m): m is RegExpExecArray => !!m && Number(m[1]) < n)
        .map((m) => readTurn(session, Number(m[1])))
        .sort((a, b) => a.n - b.n);
}

const hasRecipe = (t: PlaygroundTurn) => t.status === "done" && t.kind !== "plan" && !!t.result?.valid;

function recipeOf(session: string, n: number): ParticleRecipe {
    return JSON.parse(readFileSync(join(turnsDir(ROOT, session), pad(n), "recipe.json"), "utf8"));
}

/** The recipe a turn starts from: the one it names, else the latest valid one before it. */
function baseTurnOf(turns: PlaygroundTurn[], wanted: number | undefined): PlaygroundTurn | undefined {
    if (wanted !== undefined) {
        const t = turns.find((x) => x.n === wanted);
        if (!t || !hasRecipe(t)) throw new Error(`turn ${wanted} has no valid recipe to start from`);
        return t;
    }
    return [...turns].reverse().find(hasRecipe);
}

function outcome(t: PlaygroundTurn): string {
    if (t.status !== "done") return `no answer (${t.status})`;
    if (t.kind === "plan") return t.result?.valid ? "layer plan" : "invalid layer plan";
    return t.result?.valid ? "valid recipe" : "invalid recipe, not used";
}

function requestLabel(t: PlaygroundTurn): string {
    const what = t.kind === "build" ? `build the recipe from the plan of request ${t.planTurn}` : t.kind === "layer" ? `change layer "${t.layer}"` : t.kind === "plan" ? "plan the layers" : "";
    return `### Request ${t.n} (${[what, outcome(t)].filter(Boolean).join("; ")})\n\n${t.request.trim() || "(no text)"}\n`;
}

function earlierRequests(turns: PlaygroundTurn[]): string {
    return turns.length ? ["Earlier requests in this conversation, oldest first:", "", ...turns.map(requestLabel)].join("\n") : "";
}

/** Emitter-only answer for layer turns: { emitter } with the recipe schema's emitter definition. */
function emitterSchema(session: string): string {
    const recipeSchema = JSON.parse(readFileSync(join(ROOT, SCHEMA), "utf8"));
    const schema = {
        $schema: recipeSchema.$schema,
        title: `One emitter of ${recipeSchema.title} (generated from ${SCHEMA} by src/harness/playground.ts)`,
        type: "object",
        additionalProperties: false,
        properties: { emitter: recipeSchema.properties.emitters.items },
        required: ["emitter"],
    };
    const path = join(sessionDir(ROOT, session), "emitter.schema.json");
    writeFileSync(path, JSON.stringify(schema, null, 2) + "\n");
    return rel(path);
}

/** The layer-guide section for a step: always the common entries, then the given types (or the type list). */
function guideSection(types: LayerType[] | "catalogue") {
    const { text, entries } = readGuide(ROOT);
    const picked = [...entries.values()].filter((e) => isCommon(e.id));
    const parts = picked.map((e) => e.text);
    if (types === "catalogue") {
        const lines = LAYER_TYPES.filter((t) => t.id !== "other").map((t) => `- **${t.id}**: ${entries.get(entryId(t.id))?.useFor ?? ""}`);
        parts.push(`## Layer types\n\nPick one per layer as its \`type\`:\n\n${lines.join("\n")}\n- **other**: none of the above.`);
    } else {
        for (const type of [...new Set(types)]) {
            const e = entries.get(entryId(type));
            if (e) {
                picked.push(e);
                parts.push(e.text);
            }
        }
    }
    // Entry headings become ### so they sit under the section's own ## heading.
    const body = parts.join("\n\n").replace(/^## /gm, "### ");
    return {
        section: { title: "Layer guide", body: `How to build each kind of layer in recipe 0.1.0.\n\n${body}` },
        record: { path: LAYER_GUIDE, sha256: sha256(text), entries: [...picked.map((e) => e.id), ...(types === "catalogue" ? ["(layer type list)"] : [])] },
    };
}

async function runPlan(session: string, t: PlaygroundTurn, contextFiles: string[], sections: PromptSection[], dir: string) {
    const context = contextFiles.map((path) => {
        const text = readFileSync(join(ROOT, path), "utf8");
        return { path, sha256: sha256(text), bytes: Buffer.byteLength(text), text };
    });
    const prompt = assemblePrompt(
        context.map((c) => c.text),
        sections,
        t.request
    );
    const label = `${session}-t${pad(t.n)}`;
    const say = (text: string) => console.log(`${label}: ${text}`);
    const call = await callModel({ prompt, dir, schema: PLAN_SCHEMA, say });
    const { value, parseError } = parseResponse(call.response);
    const errors = value === null ? [] : checkPlan(value);
    if (value !== null) writeFileSync(join(dir, "plan.json"), JSON.stringify(value, null, 2) + "\n");
    const valid = value !== null && errors.length === 0;
    const manifest = {
        runId: label,
        createdAt: new Date().toISOString(),
        kind: "plan",
        request: { sha256: sha256(t.request) },
        context: context.map(({ text: _text, ...c }) => c),
        sections: sections.map((x) => ({ title: x.title, sha256: sha256(x.body), bytes: Buffer.byteLength(x.body) })),
        schema: { path: PLAN_SCHEMA, sha256: call.schemaSha256 },
        settings: SETTINGS,
        runtime: { codexVersion: call.codexVersion, argv: call.argv },
        result: { exitCode: call.code, latencyMs: call.ms, usage: call.events.usage, itemTypes: call.events.itemTypes, toolCalls: call.events.toolCalls, parseError, valid, errors },
    };
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    say(`exit ${call.code} · ${(call.ms / 1000).toFixed(1)} s · plan ${valid ? "valid" : parseError ?? `${errors.length} errors`}`);
    return {
        prompt,
        context: manifest.context,
        result: {
            runDir: rel(dir),
            model: `${SETTINGS.model} (${SETTINGS.reasoningEffort})`,
            exitCode: call.code,
            latencyMs: call.ms,
            usage: call.events.usage,
            parseError,
            valid,
            errors,
            previewName: null,
            inspectorRun: null,
            findings: 0,
            plan: (value as LayerPlan | null) ?? undefined,
            notes: [],
        },
    };
}

async function turn(args: string[]): Promise<number> {
    const session = arg(args, "session");
    const n = Number(arg(args, "turn"));
    const t = readTurn(session, n);
    try {
        const kind = t.kind ?? "recipe";
        const contextFiles = [...VARIANTS.A];
        let knowledgeManifestSha256: string | null = null;
        if (t.context.knowledge) {
            const manifestText = readFileSync(join(ROOT, KNOWLEDGE_MANIFEST), "utf8");
            knowledgeManifestSha256 = sha256(manifestText);
            const manifest = JSON.parse(manifestText) as { files: { path: string; status: string }[] };
            contextFiles.push(...manifest.files.filter((f) => f.status !== "retired").map((f) => f.path));
        }
        const turns = earlierTurns(session, n);
        const history = t.context.history ? chatHistory(turns, { kind, layer: t.layer }) : [];
        // The whole knowledge already holds the guide: do not repeat it.
        const useGuide = kind !== "recipe" && t.context.layerGuide !== false && !t.context.knowledge;
        let guide: ReturnType<typeof guideSection>["record"] | null = null;
        let layerTypes: Record<string, LayerType> | undefined;
        const sections: PromptSection[] = [];
        const notes: string[] = [];
        let request = t.request;
        let baseRecipeTurn: number | null = null;
        let toRecipe: ((response: unknown) => unknown) | undefined;
        let schema: string | undefined;

        if (kind === "recipe" || kind === "plan") {
            if (kind === "plan") contextFiles.push(PLAN_CONTRACT);
            const base = t.context.history ? baseTurnOf(turns, t.baseTurn) : undefined;
            const lines = [earlierRequests(history)];
            if (base) {
                baseRecipeTurn = base.n;
                const edited = base.kind === "layer" ? " It includes layers changed one at a time after the requests above." : "";
                lines.push(
                    `### Current recipe (the answer to request ${base.n})\n\n${json(recipeOf(session, base.n))}\n${edited}`,
                    kind === "plan"
                        ? "The request below continues this conversation. Plan the layers of the effect it asks for; when it changes the current recipe, plan the changed effect."
                        : "The request below continues this conversation. Unless it asks for a new effect, change the current recipe as asked, keep everything else, and return the whole updated recipe."
                );
            }
            sections.push({ title: "Conversation so far", body: lines.filter(Boolean).join("\n") });
            if (kind === "plan" && useGuide) {
                const g = guideSection("catalogue");
                sections.unshift(g.section);
                guide = g.record;
            }
        } else if (kind === "build") {
            if (!t.plan) throw new Error("build turn without a plan");
            const errors = checkPlan(t.plan);
            if (errors.length) throw new Error(`plan: ${errors.join("; ")}`);
            const planTurn = turns.find((x) => x.n === t.planTurn);
            layerTypes = Object.fromEntries(t.plan.layers.map((l) => [l.id, l.type ?? "other"]));
            if (useGuide) {
                const g = guideSection(t.plan.layers.map((l) => l.type ?? "other"));
                sections.push(g.section);
                guide = g.record;
            }
            sections.push({ title: "Conversation so far", body: earlierRequests(history) });
            sections.push({
                title: "Layer plan (reviewed by the user)",
                body:
                    `${json(t.plan)}\n\n` +
                    "Write the recipe for this plan: one emitter per layer, in the same order and with the same ids. Follow each " +
                    "layer's role, purpose, startSec, lifetimeSec, blend, emission, motion and look; use the plan's name and durationSec. " +
                    "Build each layer as the layer guide's entry for its type says, within its hard limits.",
            });
            const original = planTurn?.request.trim() ?? "";
            request = [original && `Original request:\n\n${original}`, t.request.trim() && `Note from the user for this build:\n\n${t.request.trim()}`].filter(Boolean).join("\n\n") || "Write the recipe for the layer plan above.";
            const ids = t.plan.layers.map((l) => l.id);
            toRecipe = (recipe) => {
                const got = ((recipe as ParticleRecipe).emitters ?? []).map((e) => e.id);
                if (got.join(",") !== ids.join(",")) notes.push(`emitters [${got.join(", ")}] differ from the plan [${ids.join(", ")}]`);
                return recipe;
            };
        } else {
            if (!t.layer) throw new Error("layer turn without a layer id");
            contextFiles.push(LAYER_CONTRACT);
            const base = baseTurnOf(turns, t.baseTurn);
            if (!base) throw new Error("no valid recipe in this session to change");
            baseRecipeTurn = base.n;
            const recipe = recipeOf(session, base.n);
            const index = recipe.emitters.findIndex((e) => e.id === t.layer);
            if (index < 0) throw new Error(`recipe of turn ${base.n} has no emitter "${t.layer}"`);
            const type: LayerType = t.layerType ?? base.result?.layerTypes?.[t.layer] ?? "other";
            layerTypes = { ...(base.result?.layerTypes ?? {}), [t.layer]: type };
            if (useGuide) {
                const g = guideSection([type]);
                sections.push(g.section);
                guide = g.record;
            }
            sections.push({ title: "Conversation so far", body: earlierRequests(history) });
            sections.push({ title: `Current recipe (the answer to request ${base.n})`, body: json(recipe) });
            const kindLine = type === "other" ? "" : ` It is a ${type} layer: build it as the layer guide's layer.${type} entry says.`;
            sections.push({ title: "Layer to change", body: `Emitter "${t.layer}" (emitters/${index}). Answer with this emitter only.${kindLine}` });
            schema = emitterSchema(session);
            toRecipe = (response) => {
                const emitter = (response as { emitter?: ParticleRecipe["emitters"][number] }).emitter;
                if (!emitter || typeof emitter !== "object") throw new Error("answer has no emitter");
                if (emitter.id !== t.layer) {
                    notes.push(`the model renamed the layer to "${emitter.id}"; kept "${t.layer}"`);
                    emitter.id = t.layer!;
                }
                const emitters = recipe.emitters.map((e, i) => (i === index ? emitter : e));
                // The answer follows the current schema; a 0.1.0 base is a valid 0.2.0 recipe, so it moves up.
                return { ...recipe, schemaVersion: RECIPE_SCHEMA_VERSION, emitters };
            };
        }

        const dir = join(turnsDir(ROOT, session), pad(n));
        const shared = {
            knowledgeManifestSha256,
            guide,
            sections: sections.filter((x) => x.body.trim()).map((x) => x.title),
            historyTurns: history.map((x) => x.n),
            baseRecipeTurn,
        };
        if (kind === "plan") {
            const r = await runPlan(session, t, contextFiles, sections.filter((x) => x.body.trim()), dir);
            writeTurn(session, {
                ...t,
                status: "done",
                finishedAt: new Date().toISOString(),
                assembled: { files: r.context, ...shared, promptSha256: sha256(r.prompt), promptEstTokens: estTokens(r.prompt) },
                result: r.result,
            });
            return r.result.valid ? 0 : 1;
        }

        mkdirSync(join(ROOT, "public/recipes/playground", session), { recursive: true });
        const { manifest, findings } = await runGeneration({
            request,
            variant: `playground-${kind}`,
            contextFiles,
            sections,
            schema,
            toRecipe,
            dir,
            runId: `${session}-t${pad(n)}`,
            previewName: `playground/${session}/t${pad(n)}`,
        });
        const prompt = readFileSync(join(dir, "prompt.md"), "utf8");
        const r = manifest.result;
        writeTurn(session, {
            ...t,
            status: "done",
            finishedAt: new Date().toISOString(),
            assembled: { files: manifest.context, ...shared, promptSha256: sha256(prompt), promptEstTokens: estTokens(prompt) },
            result: {
                runDir: rel(dir),
                model: `${manifest.settings.model} (${manifest.settings.reasoningEffort})`,
                exitCode: r.exitCode,
                latencyMs: r.latencyMs,
                usage: r.usage,
                parseError: r.parseError,
                valid: r.valid,
                errors: r.errors.map((e) => `${e.path || "(root)"}: ${e.message}`),
                previewName: manifest.previewName,
                inspectorRun: manifest.inspectorRun,
                findings: findings.length,
                notes,
                layerTypes,
            },
        });
        return r.valid ? 0 : 1;
    } catch (e) {
        writeTurn(session, { ...t, status: "failed", finishedAt: new Date().toISOString(), error: (e as Error).message });
        throw e;
    }
}

async function main(args: string[]): Promise<number> {
    if (args[0] === "turn") return turn(args.slice(1));
    console.error("usage: npm run playground -- turn --session <id> --turn <n>");
    return 2;
}

main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (e) => {
        console.error((e as Error).message);
        process.exitCode = 2;
    }
);
