// A layer edit (the playground's layer-edit turn): one layer of an assembled effect, changed by a coding agent as the
// user asks (any particle setting, a new texture made with its image tool, a shader written in GLSL), every other
// layer locked by code. The agent gets the layer as files (edit.ts), the rules (edit-contract.md) and the whole
// effect's context (edit-context.ts) with two pictures (the effect, the layer alone), not the knowledge base. Code
// reads the files back, checks them, measures the layer, publishes its pack next to the turn, pictures the result
// (which compiles the shaders) and hands any error back to the agent for another round.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { measureRows, prepareCheck, publishPack, checkWorkspace, writeWorkspace } from "./edit";
import { editContext } from "./edit-context";
import { layerKeys, packLayer, slug, type LayerPack } from "./layers";
import { Library } from "./library";
import { callAgent, modelLabel } from "./model";
import { API, ROOT } from "./paths";
import { shotTime, takeShots } from "./shots";
import { measurePack, measureTuned, readCards } from "./split";
import type { AssembledLayers, LayerCard, LayerMeasure } from "./types";
import type { Schema } from "./layer-doc";
import { SETTINGS } from "../harness/run";

const SCHEMA = "schemas/layerlib-edit.schema.json";
// The loader, not tsx's CLI: the CLI opens an IPC socket, which the agent's sandbox refuses.
const TSX = join(ROOT, "node_modules/tsx/dist/loader.mjs");
const CLI = join(ROOT, "src/layerlib/cli.ts");
/** Rounds the agent gets: the edit, then at most this many to fix what the check or the compiler found. */
const FIX_ROUNDS = 2;

export interface EditReport {
    summary: string;
    changed: string[];
    notes: string;
    /** Every prompt the agent gave its image tool, word for word. */
    imagePrompts: string[];
}

/** A served path (/recipes/…) as a file of this repo's public folder. */
const publicFile = (url: string) => join(ROOT, "public", url.replace(/^\/+/, ""));

export function loadPackFile(url: string): LayerPack {
    return JSON.parse(readFileSync(publicFile(url), "utf8")) as LayerPack;
}

export async function editLayer(o: {
    session: string;
    /** This turn's number and folder. */
    n: number;
    dir: string;
    /** The effect being changed and its served file (/recipes/playground/<s>/t<nn>.json). */
    base: AssembledLayers;
    baseFile: string;
    /** The effect-level requests so far, oldest first. */
    requests: string[];
    layerKey: string;
    request: string;
    /** Pictures the user attached (playground refs), and the line per picture that says what each is. */
    references?: { pictures: string[]; listing: string };
    /** The dev server's address, for pictures and the shader compile; without it there are none. */
    previewBase?: string;
    /** Where this turn's effect is written (served path), before the pictures are taken. */
    outFile: string;
    /**
     * The AI builds a layer the library lacks (missing.ts): the slot it is for. The request then describes that layer,
     * and this layer is only the frame it starts from (picked for how it emits and moves).
     */
    generatedFor?: string;
    say: (s: string) => void;
}): Promise<{ recipe: AssembledLayers; notes: string[]; ms: number; model: string }> {
    const started = Date.now();
    const keys = layerKeys(o.base.layers);
    const index = keys.indexOf(o.layerKey);
    if (index < 0) throw new Error(`no layer ${o.layerKey} in this effect (layers: ${keys.join(", ")})`);
    const placement = o.base.layers[index];
    const lib = new Library(API);
    const schema = (await lib.schema()) as Schema;

    // The layer as it is now: its pack from an earlier edit, or cut from the library with its tune.
    o.say(`layer ${o.layerKey}: preparing`);
    const basePack = placement.edit ? loadPackFile(placement.edit.pack) : packLayer(await lib.bundle(placement.psId), placement, placement.layerId, schema);
    const packDir = placement.edit ? dirname(publicFile(placement.edit.pack)) : "";
    basePack.measure ??= measurePack(basePack, schema);

    const ws = join(o.dir, "layer");
    await writeWorkspace(ws, basePack, schema, async (url) => {
        if (placement.edit && !url.startsWith("/v1/")) return readFileSync(join(packDir, url));
        const r = await fetch(lib.fileUrl(url));
        if (!r.ok) throw new Error(`texture ${url}: HTTP ${r.status}`);
        return Buffer.from(await r.arrayBuffer());
    });
    prepareCheck(ws, basePack, schema, placement.scale ?? 1);
    const check = `node --import "${TSX}" "${CLI}" edit-check .`;
    writeFileSync(join(ws, "CONTRACT.md"), readFileSync(join(ROOT, "src/layerlib/edit-contract.md"), "utf8").replace("{{CHECK}}", check));
    // Every other layer as drawn: an edited one from its pack, a tuned one measured with its tune (the card holds the
    // library numbers, before the tune).
    const packs = new Map<number, LayerPack>();
    const measures = new Map<number, LayerMeasure>();
    for (const [i, l] of o.base.layers.entries()) {
        if (i === index) continue;
        if (l.edit) packs.set(i, loadPackFile(l.edit.pack));
        else if (l.tune) measures.set(i, measureTuned(await lib.bundle(l.psId), schema, l.objectId, l.tune));
    }
    packs.set(index, basePack);
    writeFileSync(join(ws, "context.md"), editContext({ recipe: o.base, keys, index, cards: readCards(), packs, measures, requests: o.requests }));

    // Pictures of the effect as it is: whole, and this layer alone.
    const pictures: string[] = [];
    const t = shotTime(basePack.measure);
    const shoot = async (file: string, prefix: string) => {
        if (!o.previewBase) return { ok: true, errors: [] as string[], files: [] as string[] };
        const shots = [
            { query: `file=${encodeURIComponent(file)}`, t, file: join(ws, "pictures", `${prefix}effect.png`) },
            { query: `file=${encodeURIComponent(file)}&only=${encodeURIComponent(o.layerKey)}`, t, file: join(ws, "pictures", `${prefix}layer.png`) },
        ];
        const r = await takeShots({ base: o.previewBase, shots, say: () => {} });
        return { ok: r.every((x) => x.ok), errors: r.filter((x) => !x.ok).map((x) => x.note), files: r.filter((x) => x.ok).map((x) => x.file) };
    };
    o.say("capturing the current effect");
    pictures.push(...(await shoot(o.baseFile, "")).files);
    const refs = o.references?.pictures ?? [];

    const prompt = (problems: string[]) =>
        [
            o.generatedFor
                ? [
                      `This effect needs a layer the layer library does not have (slot ${o.generatedFor}). Build it: ${o.request}`,
                      "",
                      "This layer is a stand-in from the library, picked because it emits and moves closest to that layer; none of its look has to stay. Follow the section \"Building a new layer\" of CONTRACT.md.",
                  ].join("\n")
                : `The user asks, for this one layer: "${o.request}"`,
            "",
            "Your workspace is the current folder. Read CONTRACT.md first (the rules and the file formats), then context.md (the whole effect and this layer's place in it).",
            pictures.length ? "Attached: the whole effect now, then this layer alone (same moment, same camera kind)." : "",
            refs.length
                ? [
                      `${pictures.length ? "After those, the" : "Attached: the"} user's references for this request (numbered here from the first reference picture):`,
                      o.references!.listing,
                      [
                          "The reference says WHAT this layer should show, not how to draw it. Take from the part of it the request is about its subject, shape, motion and timing (the rest of the reference is context).",
                          "Then redraw that subject as a particle of this effect, as if the artist of the other layers had drawn it: the effect's style and colours (context.md), the look of the attached effect picture (soft, glowing, painted, …) and this layer's blend.",
                          "Do not copy how the reference is rendered (photo, product shot, flat or 3D render, line art, its lighting, background or colours) unless the user asks for exactly that.",
                          "Say in your summary (in English, like the whole report) what you took from the reference and how you restyled it.",
                      ].join(" "),
                  ].join("\n")
                : "",
            problems.length
                ? `\nYou already worked on this request; your changes are in the files. They have these problems, fix them and keep the rest of your work:\n${problems.map((p) => `- ${p}`).join("\n")}`
                : "",
            "",
            `When you are done, run \`${check}\` until it prints OK, then answer with the JSON report.`,
        ]
            .filter((x) => x !== "")
            .join("\n");

    let report: EditReport | null = null;
    let problems: string[] = [];
    let recipe: AssembledLayers | null = null;
    let measured: LayerMeasure | undefined;
    const outDir = join(ROOT, "public/recipes/playground", o.session, "edits", slug(o.layerKey), `t${String(o.n).padStart(2, "0")}`);
    const packUrl = "/" + join("recipes/playground", o.session, "edits", slug(o.layerKey), `t${String(o.n).padStart(2, "0")}`, "layer-pack.json");
    for (let round = 0; round <= FIX_ROUNDS; round++) {
        o.say(round ? `agent fixing problems (round ${round})` : "agent editing the layer");
        // A layer to build needs a texture drawn: Codex, whose image tool Claude lacks.
        const r = await callAgent({ workspace: ws, prompt: prompt(problems), schema: SCHEMA, images: round ? [] : [...pictures, ...refs], logDir: join(o.dir, round ? `agent-fix${round}` : "agent"), say: o.say, ...(o.generatedFor ? { cli: "codex" as const } : {}) });
        if (r.error) throw new Error(`agent: ${r.error}`);
        const answer = r.value as EditReport;
        const done: EditReport =
            report && round
                ? {
                      summary: answer.summary || report.summary,
                      changed: [...new Set([...report.changed, ...answer.changed])],
                      notes: answer.notes,
                      imagePrompts: [...report.imagePrompts, ...answer.imagePrompts],
                  }
                : answer;
        report = done;
        // A layer to build that comes back as the stand-in is not built (s-20261211-070323-e20f: the agent ran on Claude,
        // had no image tool and changed nothing, yet the layer was marked as built).
        if (o.generatedFor && !done.changed.length) throw new Error(`the agent changed nothing: ${done.notes || done.summary}`);

        o.say("checking files");
        const read = checkWorkspace(ws);
        if (read.errors.length) {
            problems = read.errors;
            o.say(`✗ ${problems.length} problems: ${problems.slice(0, 2).join("; ")}`);
            continue;
        }
        const pack: LayerPack = { ...read.pack, rev: (placement.edit?.rev ?? 0) + 1 };
        try {
            pack.measure = measured = measurePack(pack, schema);
        } catch (e) {
            problems = [`the engine cannot run the layer: ${(e as Error).message}`];
            continue;
        }
        publishPack(outDir, pack, read.files);
        const layers = o.base.layers.map((l, i) =>
            i === index
                ? {
                      ...l,
                      key: keys[index],
                      // tune stays: the pack has it baked in (compose skips it), and taking the edit back restores it.
                      edit: {
                          rev: pack.rev,
                          pack: packUrl,
                          summary: done.summary,
                          history: [...(l.edit?.history ?? []), { request: o.request, summary: done.summary }],
                          ...(o.generatedFor ?? l.edit?.generatedFor ? { generatedFor: o.generatedFor ?? l.edit!.generatedFor } : {}),
                      },
                  }
                : l
        );
        // Every other layer exactly as it was: the lock is code's, not the model's.
        layers.forEach((l, i) => {
            if (i !== index && !isDeepStrictEqual(l, o.base.layers[i])) throw new Error(`layer ${keys[i]} changed: only ${o.layerKey} may`);
        });
        recipe = { ...o.base, layers: layers.map((l) => JSON.parse(JSON.stringify(l))) };
        mkdirSync(dirname(publicFile(o.outFile)), { recursive: true });
        writeFileSync(publicFile(o.outFile), JSON.stringify(recipe, null, 2) + "\n");

        o.say("capturing the result (compiling shaders)");
        const shot = await shoot(o.outFile, "after-");
        if (!shot.ok) {
            problems = shot.errors.map((e) => `in the browser: ${e}`);
            o.say(`✗ page error: ${problems[0].slice(0, 160)}`);
            recipe = null;
            continue;
        }
        problems = [];
        break;
    }
    if (!recipe || !report) throw new Error(`the edit still has problems after ${FIX_ROUNDS} fixes: ${problems.join("; ")}`);
    const changes = measureRows(basePack.measure, measured, placement.scale ?? 1);
    const notes = [
        `Layer ${o.layerKey}: ${report.summary}`,
        report.notes ? `Note: ${report.notes}` : "",
        report.changed.length ? `Files changed: ${report.changed.join(", ")}` : "",
        ...report.imagePrompts.map((p, i) => `Image prompt ${i + 1}: ${p}`),
        changes.length ? `Measurements (as drawn in the effect): ${changes.join("; ")}` : "Motion measurements unchanged.",
        o.previewBase ? "" : "No dev server: no capture, and shaders were not test-compiled in the page.",
    ].filter(Boolean);
    return { recipe, notes, ms: Date.now() - started, model: `${modelLabel(SETTINGS)}, agent` };
}

/** Takes a layer's edit back: the library layer (with its tune) returns. */
export function revertLayer(base: AssembledLayers, layerKey: string): AssembledLayers {
    const keys = layerKeys(base.layers);
    const index = keys.indexOf(layerKey);
    if (index < 0) throw new Error(`no layer ${layerKey} in this effect`);
    if (!base.layers[index].edit) throw new Error(`layer ${layerKey} has no edit to take back`);
    return {
        ...base,
        layers: base.layers.map((l, i) => {
            if (i !== index) return l;
            const { edit: _e, ...rest } = l;
            return rest;
        }),
    };
}

/** Draw order a layer of this role usually takes (assemble.ts RULES): smoke behind, sparks in front. */
const ROLE_ORDER: Record<string, number> = { smoke: -2, glow: -1, sparks: 1, embers: 1, glints: 1 };

/**
 * Adds a library layer to an effect, after its other layers (their keys stay). Placed at its source position: scale as
 * given, else the scale of a layer from the same source (they keep their proportions), else the effect's median scale;
 * draw order by its role.
 */
export function addLayer(base: AssembledLayers, card: LayerCard, scale?: number): { recipe: AssembledLayers; key: string } {
    if (!card.drawable || !card.tags) throw new Error(`layer ${card.id} is not drawable or not tagged yet`);
    if (scale !== undefined && !(scale > 0 && scale <= 20)) throw new Error(`scale ${scale} out of 0–20`);
    const scales = base.layers.map((l) => l.scale ?? 1).sort((a, b) => a - b);
    const sameSource = base.layers.find((l) => l.psId === card.psId);
    const s = scale ?? sameSource?.scale ?? scales[Math.floor(scales.length / 2)] ?? 1;
    const order = ROLE_ORDER[card.tags.role];
    const layer: AssembledLayers["layers"][number] = {
        psId: card.psId,
        objectId: card.objectId,
        layerId: card.id,
        scale: Math.round(s * 1000) / 1000,
        offset: [0, 0, 0],
        ...(order !== undefined ? { sortingOrder: order } : {}),
        why: "Added by the user from the library.",
    };
    const layers = [...base.layers, layer];
    return { recipe: { ...base, layers }, key: layerKeys(layers).at(-1)! };
}

/**
 * Takes a layer out of an effect. The layers left keep their keys: one whose key would shift (a repeated layer, a#2
 * becoming a) gets its key written down, so its chat and edits still follow it.
 */
export function removeLayer(base: AssembledLayers, layerKey: string): AssembledLayers {
    const keys = layerKeys(base.layers);
    const index = keys.indexOf(layerKey);
    if (index < 0) throw new Error(`no layer ${layerKey} in this effect`);
    if (base.layers.length < 2) throw new Error("an effect keeps at least one layer");
    const layers = base.layers.flatMap((l, i) => (i === index ? [] : [keys[i] === l.layerId ? l : { ...l, key: keys[i] }]));
    return { ...base, layers };
}
