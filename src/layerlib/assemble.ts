// Assemble step (the Vibe pipeline, pickLayers): the knowledge base says which layers a good effect for the request
// needs (blueprint, expect.ts); the model takes a reference effect from the library (the expectation) and library
// layers for every slot, as they are, with a scale (cards.json); it tunes only what the request asks to differ from the
// reference (tune.ts: lifetime, speed, size, rate, gravity, opacity, tint; the look stays); then the result is measured
// and pictured beside the reference, and the model names the cause of each difference and fixes it (expect.ts
// compare). Code checks every answer, measures every tuned layer again (same headless run as split) and writes the
// recipe of the new effect: pointers to the layers, their placement and tune, never effect data
// (assembled/<name>.json, listed in assembled/index.json). The viewer and the shots query the layers from the
// Particles Library and compose them (layers.ts composeLayers).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VIBE_MODEL, callModel } from "./model";
import { API, ASSEMBLED, ROOT, RUNS, SHOTS } from "./paths";
import { shotTime, takeShots } from "./shots";
import { Library } from "./library";
import { measurePack, measureTuned, readCards } from "./split";
import { loadPackFile } from "./edit-turn";
import { slug } from "./layers";
import { emitMode, roleKnowledge, type Role } from "./roles";
import { TUNE_LIMITS, checkTune, type Tune } from "./tune";
import { layerColour, recolourTo } from "./colour";
import { byRole, compare, differences, makeBlueprint, numbers, referenceRows, rowText, sources, tableLines, type Blueprint, type CompareAnswer, type CompareLayer, type Measured, type RoleRow } from "./expect";
import type { AssembledRecipe, LayerCard } from "./types";

const SCHEMA = "schemas/layerlib-assembly.schema.json";

/** How layers are chosen and placed (offset and draw order too): the refine step's rules. */
export const RULES = `## How to choose
- One layer is the main mass (standalone "strong", usually role energy-core): it carries the request. Add only the
  support and detail layers the request needs: 2–6 layers in all.
- Keep one style: do not mix realistic with cartoon or toon layers. Layers from the same source effect fit each other
  best; take other layers only when their style and colours match.
- Colour cannot be changed: pick layers whose colors already match the request. If nothing matches, use the closest
  and say so in missing.
- A sustained effect (burning, aura, torch) uses loop layers; a one-shot (hit, explosion) uses non-loop layers.
- Never pick a layer only because its name matches: read role, colors, style and description.

## How to place
- Each layer keeps its position from its source effect. Effects of the library stand on y = 0 at their origin.
- scale (uniform, about the origin) sizes the whole layer: particles, emitter shape and position. Layers from the same
  source should share one scale, so they keep their proportions. Size the main mass to the request (default: a fire
  about 1.5–2 m tall; small torch or candle 0.5–1 m; big bonfire 3–4 m), using its measured boundsM and sizeM.
  A layer from another source gets the scale that makes it fit the main mass (a glow about as wide as the flame's
  base, smoke starting around the flame's top).
- offset (metres, x y z) moves a scaled layer: use it to line up layers from different sources (for example put smoke
  bottom near the scaled flame's top: offset y = flameTop − smokeBottom × scale). Usually [0, 0, 0] for layers of the
  main mass's own source.
- sortingOrder: higher draws in front. Usually smoke −2, glow −1, main mass 0, sparks and embers 1.
`;

/** What the model reads about a layer to pick it: tags first, then the numbers that matter for placing it. */
export function entry(c: LayerCard) {
    const m = c.measure;
    const t = c.tags!;
    return {
        id: c.id,
        source: c.sourceName,
        role: t.role,
        standalone: t.standalone,
        style: t.style,
        element: t.element,
        colors: t.colors,
        shape: t.shape,
        motion: t.motion,
        description: t.description,
        evidence: t.evidence,
        ...(c.roleHint && c.roleHint.role !== t.role ? { codeReads: c.roleHint.role } : {}),
        emitMode: emitMode(c),
        blend: c.blend,
        loop: m.loop,
        lifetimeSec: m.lifetimeSec,
        endSec: m.endSec,
        boundsM: { x: m.bounds.x, y: m.bounds.y },
        sizeM: { width: m.width, height: m.height },
        particles: m.meanAlive || m.maxAlive,
    };
}

/** A conversation's current effect, for a follow-up request ("bigger", "add smoke"). */
export interface Previous {
    requests: string[];
    layers: AssembledRecipe["layers"];
    reference?: string;
    blueprint?: Blueprint;
}

const TUNE_SCHEMA = "schemas/layerlib-tune.schema.json";
/**
 * A tune as the model answers it (tune and compare schemas): the particle-system values, and the colour the layer
 * should show (recolorTo, "" keeps it) with a brightness; code works out the recolour (colour.ts recolourTo).
 * hue / saturation ride along only when code passes a layer's earlier recolour back (keepThroughCompare).
 */
export type TuneAnswer = Required<Omit<Tune, "hue" | "saturation">> & { recolorTo: string } & Pick<Tune, "hue" | "saturation">;
/** A tune that changes nothing (what compare answers for a layer taken as it is). */
const NEUTRAL_TUNE: TuneAnswer = { lifetime: 1, speed: 1, size: 1, rate: 1, opacity: 1, tint: [1, 1, 1], gravityUp: 0, brightness: 1, recolorTo: "" };


/** Sizes of a layer, in metres at scale 1: what is drawn (bounds) and one particle. */
function sizes(c: LayerCard) {
    const m = c.measure;
    const r2 = (v: number) => Math.round(v * 100) / 100;
    return { heightM: r2(m.height), widthM: r2(m.width), particleM: r2(m.meanSize) };
}

/** Pick: the blueprint's slots → the reference effect, then library layers for each slot, as they are, with a scale. */
function pickPrompt(request: string, cards: LayerCard[], bp: Blueprint, previous?: Previous): string {
    const lib = cards.map((c) => {
        const t = c.tags!;
        return { id: c.id, source: `${c.sourceName} (${c.psId})`, role: t.role, style: t.style, shape: t.shape, motion: t.motion, description: t.description, colorsNow: t.colors, loop: c.measure.loop, ...sizes(c) };
    });
    const src = sources(cards, bp).map(({ fillCount: _, ...s }) => s);
    return `Build a particle effect for the request below from a library of layers. Each layer is one particle system cut
out of an effect the team likes. A layer is used exactly as it is (look, shader, material, particles); here you only
choose layers and give each a scale (uniform: 2 = twice as big, particles and all). A later step may tune them.

Colour does not decide the pick. A later step recolours any layer (hue, saturation and brightness of everything it
draws, texture included) to the blueprint's colours, so a blue fire can be built from orange fire layers. Choose by
kind, style, shape and motion; colorsNow is only what a layer shows before that step.

The blueprint says what a good effect for this request is made of (from the knowledge base): its kind, style,
colours, height and its slots, the layers it needs.

1. Reference. Take the look of the library ("Sources" below) whose main part looks most like the blueprint's look
   and the request: first its silhouette, the shape of its tongues and its motion (mainPart), then its style, then
   kind (every layer loops for a sustained effect). It is the expectation: the result should look like it, changed
   only where the request asks (its colours included).
   - Colour does not count: each look lists its colour variants, all the same effect. Answer the psId of the variant
     whose colours are nearest the blueprint's, so the recolour is small.
   - How many slots it fills does not count, except between two looks that match equally well: a slot the reference
     lacks is filled from another source in step 2. Never take a look that matches worse because it fills more.
   - The source's name is no guide to its colour or look; read mainPart.
   referenceWhy says which of the request's look words it matches (silhouette, shape, motion), not which slots.
2. Fill every slot, required first. Take the reference's layers first: every reference layer whose role fills a slot
   (one slot may take two layers of the reference, as a back flame and a front flame both fill energy-core). Only
   when the reference has nothing for a slot, take the best layer of another source with the same style, in any
   colour.
3. Scales. The reference's layers share one scale, chosen so the main part is about the blueprint's heightM tall
   (heightM, widthM and particleM are each layer's sizes at scale 1). A layer from another source gets the scale that
   fits it to the reference's layers.
4. A required slot left empty goes in missing with why.

Answer: name (short slug, a-z 0-9 -), summary (one sentence, English, what the effect looks like; no sizes),
reference (psId), referenceWhy (English, short: why this source), layers (slot: the slot's role; layerId; scale;
why: English, short), missing (English; "" if nothing).

## Blueprint

${JSON.stringify(bp, null, 1)}

## Sources (each look of the library: its colour variants, its main part, its other layers, the required slots it fills)

${JSON.stringify(src, null, 1)}

## Library (${lib.length} layers)

${JSON.stringify(lib)}

${previous ? `## Conversation so far

Earlier requests, oldest first:
${previous.requests.map((r, i) => `${i + 1}. ${r}`).join("\n")}

The current effect (the answer to the last of them)${previous.reference ? `, reference ${previous.reference}` : ""}: ${JSON.stringify(previous.layers.map((l) => ({ layerId: l.layerId, scale: l.scale, ...(l.edit ? { editedByUser: l.edit.summary } : {}) })))}

The request below continues this conversation. Unless it asks for a new effect, keep the reference, change the
current effect as asked (add, drop or swap layers, or change their scale), keep everything else, and answer the whole
layer list.${previous.layers.some((l) => l.edit) ? `
A layer with editedByUser was changed by the user on its own (its look and motion, which the library numbers no
longer describe). Keep it, with the same layerId, unless the request asks to replace or drop that layer; you may
change its scale.` : ""}

` : ""}## Request

${request}
`;
}

/** A picked layer on its way through tune: its scale and the tune it starts from (a follow-up keeps it). */
interface Picked {
    need: string;
    layerId: string;
    scale: number;
    tune?: Tune;
}

/**
 * Tune: per picked layer, its numbers once scaled, the reference's numbers per role (the expectation) and its role's
 * knowledge; the model changes only what the request asks to differ from the reference, or fits a layer from another
 * source to the reference's layers.
 */
function tunePrompt(request: string, picked: Picked[], cards: LayerCard[], reference: { psId: string; name: string }, expected: RoleRow[], colors: string[]): string {
    const knowledge = roleKnowledge(ROOT);
    const roles = [...new Set(picked.map((l) => cards.find((c) => c.id === l.layerId)!.tags!.role as Role))];
    const rows = picked.map((l) => {
        const c = cards.find((x) => x.id === l.layerId)!;
        return {
            layerId: l.layerId,
            fromReference: c.psId === reference.psId,
            need: l.need,
            role: c.tags!.role,
            source: c.sourceName,
            emitMode: emitMode(c),
            blend: c.blend,
            colors: c.tags!.colors,
            colorNow: layerColour(c.id)?.hex ?? "unknown",
            scale: l.scale,
            tune: l.tune ?? {},
            scaled: numbers(c.measure, l.scale),
        };
    });
    const lim = (k: keyof typeof TUNE_LIMITS) => TUNE_LIMITS[k].join("–");
    return `A particle effect was put together from library layers for this request:

${request}

Its expectation is the reference effect ${reference.name} (${reference.psId}), an effect the team likes: the result
should look like it, changed only where the request asks. Each layer is a Unity particle system used with its own
texture, material and shader. Below: each layer's measured numbers once scaled (metres, m/s, seconds; alive =
particles alive at once; opacity = mean particle opacity; bottomM/topM = where it draws), "tune" it already has (from
an earlier turn), and the reference's numbers per role at the same scale.

## Layers

${JSON.stringify(rows, null, 1)}

## Reference, per role

${expected.map((r) => `- ${r.role}: ${rowText(r)}`).join("\n")}

## What the knowledge base says each role does

F is the flame's size: the particle size of the main flame (role energy-core) once scaled. The entries are written
for building layers from scratch in this project's recipe format: use them for proportions between layers (smoke
2–3.5 F, glow about 1.1 F, embers small…) and to fit a layer from another source; never to push a reference layer's
speed, lifetime or rate toward their numbers: the reference's own numbers are what makes it look right.

${roles.map((r) => `### ${r}\n\n${knowledge.get(r) ?? ""}`).join("\n\n")}

## Your job

1. Scales. Keep the reference's layers on one shared scale, with the main part about as tall as the request asks.
   Fit a layer from another source to them (its size next to the reference's layers of the same role, or as the
   knowledge's proportions say).
2. Tune only what the request asks to differ from the reference ("thicker smoke", "slower embers", "taller
   flame"…), and a layer from another source that does not fit. A reference layer the request says nothing about stays
   as it is: every value 1, gravityUp 0, tint [1, 1, 1]. Tune multiplies the layer's own values:
   - lifetime ${lim("lifetime")} (× particle life; alive grows with it)
   - speed ${lim("speed")} (× start speed; travel ≈ speed × life)
   - size ${lim("size")} (× particle size; the emitter's area stays: use scale for the whole layer)
   - rate ${lim("rate")} (× particles emitted per second and per burst: density)
   - gravityUp ${lim("gravityUp")} m/s² (added upward pull: + rises, − falls)
   - opacity ${lim("opacity")} (× particle opacity)
   - tint [r, g, b] each ${lim("tint")} (× particle colour: it filters; it cannot turn an orange texture blue)
   Steps stay between 0.5 and 2 on a reference layer (code holds them there).
3. Recolour. Layers were picked for kind, shape and style, not colour. The effect's colours: ${colors.join(", ") || "as the reference"}.
   colorNow is the colour each layer shows now (measured from its picture: texture, material and particle colour
   together). For every layer whose colorNow is not what its part of the effect should show (a flame body in the
   effect's main colour, a glow a lighter or softer shade of it, smoke grey or a dark shade, sparks and embers the
   hot or bright end), give recolorTo: the colour it should show, as #RRGGBB. Code turns the layer to it (a hue shift
   and saturation on what its shader draws, so an orange texture turns blue; a grey layer is tinted). "" keeps the
   colour it has now (and a recolour it already has). Only colour: say how bright with brightness
   ${lim("brightness")} (× brightness of what it draws; 1 as it is).

Answer every layer (same layerIds, same order) with scale, tune (every value: recolorTo, brightness and the seven above) and why: in English, what you
changed and which words of the request or which knowledge entry it follows ("" if nothing changed). note: in
English, one or two sentences on what changed in the whole effect ("" if nothing).
`;
}

/**
 * The tune as the model answered it, without the values that mean "as it is", and checked. recolorTo becomes the
 * recolour code works out from the colour the layer shows (colour.ts); "" keeps the recolour the layer had (`kept`).
 */
export function cleanTune(t: TuneAnswer, layerId: string, kept?: Tune): { tune?: Tune; problems: string[]; notes: string[] } {
    const out: Tune = {};
    const notes: string[] = [];
    for (const k of ["lifetime", "speed", "size", "rate", "opacity", "brightness"] as const) if (t[k] !== undefined && Math.abs(t[k] - 1) > 1e-3) out[k] = t[k];
    if (Math.abs(t.gravityUp) > 1e-3) out.gravityUp = t.gravityUp;
    if (t.tint.some((v) => Math.abs(v - 1) > 1e-3)) out.tint = t.tint as [number, number, number];
    if (t.recolorTo.trim()) {
        const r = recolourTo(layerColour(layerId), t.recolorTo);
        notes.push(...r.problems.map((p) => `${layerId}: ${p}`));
        Object.assign(out, r.tune);
    } else {
        const was = { hue: t.hue ?? kept?.hue, saturation: t.saturation ?? kept?.saturation };
        if (was.hue) out.hue = was.hue;
        if (was.saturation !== undefined && was.saturation !== 1) out.saturation = was.saturation;
    }
    const problems = checkTune(out);
    return problems.length ? { problems, notes } : { tune: Object.keys(out).length ? out : undefined, problems, notes };
}

/** A reference layer keeps its look: lifetime, speed, size and rate stay within ×0.5–2. */
export const REFERENCE_STEP: [number, number] = [0.5, 2];

/** Holds a reference layer's tune within REFERENCE_STEP; says what it changed. */
export function holdReference(tune: Tune | undefined): { tune?: Tune; held: string[] } {
    if (!tune) return { held: [] };
    const out = { ...tune };
    const held: string[] = [];
    for (const k of ["lifetime", "speed", "size", "rate"] as const) {
        const v = out[k];
        if (v === undefined) continue;
        const c = Math.min(REFERENCE_STEP[1], Math.max(REFERENCE_STEP[0], v));
        if (c !== v) {
            held.push(`${k} ×${v}→×${c}`);
            out[k] = c;
        }
    }
    return { tune: out, held };
}

/** What a tuned layer measures before and after its tune, once scaled. */
export interface TunedLayer {
    layerId: string;
    tune: Tune;
    before: ReturnType<typeof numbers>;
    after: ReturnType<typeof numbers>;
}

/** The compare step as saved: the table and flags before the fix, the model's causes, the table after. */
export interface CompareResult {
    reference: { psId: string; name: string; why: string };
    verdict: "close" | "off";
    before: string[];
    flags: string[];
    diffs: CompareAnswer["diffs"];
    note: string;
    after: string[];
    flagsAfter: string[];
    pictures: string[] | null;
}

type PickAnswer = { name: string; summary: string; reference: string; referenceWhy: string; layers: { slot: string; layerId: string; scale: number; why: string; tune?: Tune }[]; missing: string };

/**
 * The Vibe pipeline, five model calls in a row:
 *   blueprint (expect.ts)  the request + the knowledge's layer stacks → the slots a good effect needs
 *   pick                   the reference effect, then library layers for every slot, with a scale; code adds a
 *                          required slot the reference has and the pick left out, and puts the reference's layers on
 *                          one scale
 *   tune                   changes only what the request asks to differ from the reference (code holds reference
 *                          layers within ×0.5–2)
 *   compare (expect.ts)    result and reference measured per role (and pictured, with a dev server), the model names
 *                          the cause of each difference and revises the layers; code applies it and measures again
 * Code measures every tuned layer again, so what changed is told in numbers.
 */
export async function pickLayers(o: { request: string; previous?: Previous; dir: string; lib?: Library; base?: string; say?: (s: string) => void }) {
    const say = o.say ?? (() => {});
    const cards = readCards().filter((c) => c.drawable && c.tags);
    if (!cards.length) throw new Error("no tagged layers: run split, shots and tag first");
    const lib = o.lib ?? new Library(API);
    const problems: string[] = [];
    let ms = 0;

    say("khung …");
    const bp = await makeBlueprint({ request: o.request, previous: o.previous && { requests: o.previous.requests, blueprint: o.previous.blueprint }, dir: o.dir });
    ms += bp.ms;
    const blueprint = bp.blueprint;

    say("chọn lớp …");
    const pick = await callModel({ prompt: pickPrompt(o.request, cards, blueprint, o.previous), schema: SCHEMA, dir: join(o.dir, "pick"), model: VIBE_MODEL });
    ms += pick.ms;
    if (pick.error) throw new Error(`model (pick): ${pick.error} (see ${o.dir})`);
    const answer = pick.value as PickAnswer;
    answer.layers = answer.layers.filter((l) => {
        const ok = cards.some((c) => c.id === l.layerId) && l.scale > 0 && l.scale <= 20;
        if (!ok) problems.push(`pick: ${l.layerId} ×${l.scale} không dùng được`);
        return ok;
    });
    // The reference: the model's (any colour variant of a look), else the look that fills the most required slots.
    const src = sources(cards, blueprint);
    let refId = answer.reference;
    if (!src.some((s) => s.variants.some((v) => v.psId === refId))) {
        const most = src.reduce((a, b) => (b.fillCount > a.fillCount ? b : a));
        problems.push(`pick: mẫu ${refId} không có trong thư viện, lấy ${most.name}`);
        refId = most.psId;
    }
    const refCards = cards.filter((c) => c.psId === refId);
    const reference = { psId: refId, name: refCards[0].sourceName, why: answer.referenceWhy };
    const isRef = (id: string) => refCards.some((c) => c.id === id);
    // The reference's layers share one scale: its main layer's (energy-core, else the first picked).
    const refPicked = answer.layers.filter((l) => isRef(l.layerId));
    const mainRef = refPicked.find((l) => cards.find((c) => c.id === l.layerId)!.tags!.role === "energy-core") ?? refPicked[0];
    const refScale = mainRef?.scale ?? 1;
    // A required slot the pick left empty, that the reference has: code adds the reference's layers for it.
    for (const s of blueprint.slots.filter((x) => x.required)) {
        if (answer.layers.some((l) => cards.find((c) => c.id === l.layerId)!.tags!.role === s.role)) continue;
        const add = refCards.filter((c) => c.tags!.role === s.role);
        for (const c of add) answer.layers.push({ slot: s.role, layerId: c.id, scale: refScale, why: `added by code: the blueprint needs ${s.role} (${s.job}) and the reference has this layer` });
        if (add.length) problems.push(`pick bỏ trống ô ${s.role}; code thêm ${add.map((c) => c.objectName).join(", ")} từ mẫu`);
    }
    const unify = (layers: { layerId: string; scale: number }[], scale: number, step: string) => {
        const off = layers.filter((l) => isRef(l.layerId) && Math.abs(l.scale - scale) > 1e-3);
        for (const l of off) l.scale = scale;
        if (off.length) problems.push(`${step}: lớp của mẫu dùng chung scale ×${scale} (đã sửa ${off.length} lớp)`);
    };
    unify(answer.layers, refScale, "pick");
    // A follow-up keeps the tune of a layer it keeps.
    for (const l of answer.layers) l.tune = o.previous?.layers.find((p) => p.layerId === l.layerId)?.tune;

    say("chỉnh …");
    const expectedAt = (scale: number) => referenceRows(cards, refId, scale);
    const picked: Picked[] = answer.layers.map((l) => ({ need: l.slot, layerId: l.layerId, scale: l.scale, tune: l.tune }));
    const t = await callModel({ prompt: tunePrompt(o.request, picked, cards, reference, expectedAt(refScale), blueprint.colors), schema: TUNE_SCHEMA, dir: join(o.dir, "tune"), model: VIBE_MODEL });
    ms += t.ms;
    if (t.error) throw new Error(`model (tune): ${t.error} (see ${o.dir})`);
    const tv = t.value as { layers: { layerId: string; scale: number; tune: TuneAnswer; why: string }[]; note: string };
    const applyTunes = (rows: { layerId: string; scale: number; tune: TuneAnswer; why: string }[], step: string) => {
        for (const l of answer.layers) {
            const r = rows.find((x) => x.layerId === l.layerId);
            if (!r) continue;
            if (r.scale > 0 && r.scale <= 20) l.scale = r.scale;
            else problems.push(`${step}: ${l.layerId} scale ${r.scale} ngoài 0–20, giữ ×${l.scale}`);
            const c = cleanTune(r.tune, l.layerId, l.tune);
            for (const n of c.notes) problems.push(`${step}: ${n}`);
            if (c.problems.length) {
                problems.push(`${step}: ${l.layerId} tune không dùng (${c.problems.join("; ")})`);
                continue;
            }
            const h = isRef(l.layerId) ? holdReference(c.tune) : { tune: c.tune, held: [] };
            if (h.held.length) problems.push(`${step}: ${l.layerId} là lớp của mẫu, giữ trong ×0.5–2: ${h.held.join(", ")}`);
            l.tune = h.tune;
            if (r.why.trim()) l.why = `${l.why} · ${r.why.trim()}`;
        }
        const main = answer.layers.find((l) => l.layerId === mainRef?.layerId) ?? answer.layers.find((l) => isRef(l.layerId));
        if (main) unify(answer.layers, main.scale, step);
    };
    applyTunes(tv.layers, "tune");
    const tuneNote = tv.note;

    // Measure: every tuned layer again (the numbers come from the engine, not from the multipliers).
    const schema = await lib.schema();
    const measureAll = async (layers: AssembledRecipe["layers"]) => {
        const out: Measured[] = [];
        const tuned: TunedLayer[] = [];
        for (const l of layers) {
            const c = cards.find((x) => x.id === l.layerId)!;
            if (l.edit) {
                const pack = loadPackFile(l.edit.pack);
                out.push({ layerId: l.layerId, role: c.tags!.role, measure: pack.measure ?? measurePack(pack, schema), scale: l.scale ?? 1, offset: l.offset ?? [0, 0, 0] });
                continue;
            }
            const m = l.tune ? measureTuned(await lib.bundle(c.psId), schema, c.objectId, l.tune) : c.measure;
            if (l.tune) tuned.push({ layerId: l.layerId, tune: l.tune, before: numbers(c.measure, l.scale ?? 1), after: numbers(m, l.scale ?? 1) });
            out.push({ layerId: l.layerId, role: c.tags!.role, measure: m, scale: l.scale ?? 1, offset: l.offset ?? [0, 0, 0] });
        }
        return { measured: out, tuned };
    };
    // A layer the user edited (edit-turn.ts) stays edited when a follow-up keeps it: its pack, not the library layer.
    const withEdits = (layers: AssembledRecipe["layers"]) => {
        const used = new Set<number>();
        return layers.map((l) => {
            const i = o.previous?.layers.findIndex((p, k) => !used.has(k) && p.layerId === l.layerId && p.edit) ?? -1;
            if (i < 0) return l;
            used.add(i);
            const p = o.previous!.layers[i];
            // Its tune stays the one before the edit (a pack takes no tune; Hoàn tác goes back to it).
            return { ...l, key: p.key ?? p.layerId, edit: p.edit, tune: p.tune };
        });
    };
    let placed = toLayers(answer.layers.map((l) => ({ ...l, why: l.why })), cards);
    placed.layers = withEdits(placed.layers);
    let m = await measureAll(placed.layers);
    const scaleOfRef = () => placed.layers.find((l) => isRef(l.layerId))?.scale ?? 1;

    say("so với mẫu …");
    const rowsOf = (list: AssembledRecipe["layers"]): CompareLayer[] =>
        list.map((l) => {
            const c = cards.find((x) => x.id === l.layerId)!;
            // An edited layer differs from its library numbers on purpose: the user asked for it (not a fault).
            const why = l.edit ? `${l.why} · edited by the user on its own (asked for, not a fault): ${l.edit.summary}` : l.why;
            return { layerId: l.layerId, ...(l.edit ? { edited: true } : {}), role: c.tags!.role, source: `${c.sourceName} (${c.psId})`, scale: l.scale ?? 1, tune: l.edit ? {} : l.tune ?? {}, ...(l.edit ? {} : { colorNow: layerColour(l.layerId)?.hex ?? "unknown" }), why };
        });
    const runDir = join(RUNS, `vibe-${new Date().toISOString().replace(/[:.]/g, "-")}-${Math.random().toString(36).slice(2, 6)}`);
    const cmp = await compare({
        request: o.request,
        bp: blueprint,
        reference,
        result: { name: answer.name, request: o.request, summary: answer.summary, layers: placed.layers },
        layers: rowsOf(placed.layers),
        expected: expectedAt(scaleOfRef()),
        got: byRole(m.measured),
        cards,
        base: o.base,
        runDir,
        dir: o.dir,
        say,
    });
    ms += cmp.ms;
    if (cmp.answer.verdict === "off" && cmp.answer.layers.length) {
        // The revised list: layers it keeps keep their slot; new ones take their role as slot.
        const revised = cmp.answer.layers.filter((l) => {
            const ok = cards.some((c) => c.id === l.layerId);
            if (!ok) problems.push(`compare: không có lớp ${l.layerId}`);
            return ok;
        });
        problems.push(...keepThroughCompare(placed.layers, revised, blueprint.slots, (id) => cards.find((c) => c.id === id)!.tags!.role));
        if (revised.length) {
            answer.layers = revised.map((r) => {
                const was = answer.layers.find((l) => l.layerId === r.layerId);
                // Its tune goes along: a recolorTo of "" keeps the recolour the tune step gave it.
                return { slot: was?.slot ?? cards.find((c) => c.id === r.layerId)!.tags!.role, layerId: r.layerId, scale: was?.scale ?? r.scale, tune: was?.tune, why: was?.why ?? `added by compare: ${r.why}` };
            });
            applyTunes(revised.map((r) => ({ ...r, why: r.why ? `compare: ${r.why}` : "" })), "compare");
            placed = toLayers(answer.layers, cards);
            placed.layers = withEdits(placed.layers);
            m = await measureAll(placed.layers);
        }
    }
    const got = byRole(m.measured);
    const expected = expectedAt(scaleOfRef());
    const compared: CompareResult = {
        reference,
        verdict: cmp.answer.verdict,
        before: cmp.table,
        flags: cmp.diffs.map((d) => `${d.role}: ${d.what}`),
        diffs: cmp.answer.diffs,
        note: cmp.answer.note,
        after: tableLines(expected, got),
        flagsAfter: differences(expected, got, blueprint.slots.map((x) => x.role)).map((d) => `${d.role}: ${d.what}`),
        pictures: cmp.pictures,
    };
    const final = { name: answer.name, summary: answer.summary, missing: answer.missing };
    return { answer: final, ms, blueprint, compared, tuneNote, tuned: m.tuned, layers: placed.layers, problems: [...problems, ...placed.problems] };
}

/**
 * What compare may not take away, put back into its revised list (in place): a layer the user edited (only the user's
 * request, through pick, can drop it) and the layers of a blueprint slot it would leave empty (the reference lacking
 * that role is no reason). Returns the chat's notes for what was put back.
 */
export function keepThroughCompare(
    before: AssembledRecipe["layers"],
    revised: { layerId: string; scale: number; tune: TuneAnswer; why: string }[],
    slots: { role: string; job: string }[],
    roleOf: (layerId: string) => string
): string[] {
    const notes: string[] = [];
    const back = (l: AssembledRecipe["layers"][number]) => revised.push({ layerId: l.layerId, scale: l.scale ?? 1, tune: { ...NEUTRAL_TUNE, ...l.tune }, why: "" });
    for (const l of before.filter((x) => x.edit)) {
        if (revised.some((r) => r.layerId === l.layerId)) continue;
        // A swap: the layers compare brought in for this role in its place go, so the role is not drawn twice.
        const role = roleOf(l.layerId);
        const swapped = revised.filter((r) => roleOf(r.layerId) === role && !before.some((b) => b.layerId === r.layerId));
        for (const r of swapped) revised.splice(revised.indexOf(r), 1);
        back(l);
        notes.push(`compare muốn ${swapped.length ? `thay lớp đã sửa ${l.layerId} bằng ${swapped.map((r) => r.layerId).join(", ")}` : `bỏ lớp đã sửa ${l.layerId}`}; giữ lại (chỉ yêu cầu của bạn mới bỏ hay thay được lớp đã sửa)`);
    }
    for (const slot of slots) {
        if (revised.some((r) => roleOf(r.layerId) === slot.role)) continue;
        const was = before.filter((l) => roleOf(l.layerId) === slot.role);
        was.forEach(back);
        if (was.length) notes.push(`compare muốn bỏ ô ${slot.role} (${slot.job}); giữ lại ${was.map((l) => l.layerId).join(", ")}: khung cần lớp này, mẫu không có không phải lý do bỏ`);
    }
    return notes;
}

/**
 * The Vibe chat's lines for a result: one sentence, then what is still left to change (or "Xong."). The full
 * comparison, tunes and measures stay in the saved recipe (`compared`, `tuned`), not in the chat.
 */
export function vibeNotes(r: Awaited<ReturnType<typeof pickLayers>>): string[] {
    const c = r.compared;
    const left = [
        ...c.flagsAfter,
        ...c.diffs.filter((d) => !d.fix).map((d) => `${d.aspect}: ${d.cause}`),
        ...(r.answer.missing ? [`Chưa có: ${r.answer.missing}`] : []),
    ];
    return [
        r.answer.summary,
        ...(left.length ? ["Có thể chỉnh:", ...left.map((x) => `· ${x}`)] : ["Xong."]),
        ...r.problems.map((x) => `! ${x}`),
    ];
}

/** The model's answer for a set of layers (assembly and refine schemas). */
export interface ModelAnswer {
    name: string;
    summary: string;
    layers: { layerId: string; scale: number; offset?: number[]; sortingOrder?: number; tune?: Tune; why: string }[];
    missing: string;
}

/** A recipe as saved: the placements and how it came about. */
export type SavedRecipe = AssembledRecipe & {
    missing: string;
    problems: string[];
    run: string;
    createdAt: string;
    /** Refine: the recipe this one revises, its round, and what changed from it. */
    parent?: string;
    round?: number;
    changes?: string;
    /** Refine: the model's review of this recipe's pictures (score 1–10). */
    review?: { score: number; problems: string[]; done: boolean; run: string };
};

/** The answer's layers as placements; unknown layers and odd scales are reported, not used. */
export function toLayers(answer: ModelAnswer["layers"], cards: LayerCard[]) {
    const problems: string[] = [];
    const layers: AssembledRecipe["layers"] = [];
    for (const l of answer) {
        const c = cards.find((x) => x.id === l.layerId);
        if (!c) {
            problems.push(`unknown or undrawable layer ${l.layerId}`);
            continue;
        }
        if (!(l.scale > 0 && l.scale <= 20)) {
            problems.push(`${l.layerId}: scale ${l.scale} out of 0–20, not used`);
            continue;
        }
        const o = l.offset ?? [0, 0, 0];
        layers.push({ psId: c.psId, objectId: c.objectId, layerId: c.id, scale: l.scale, offset: [o[0] ?? 0, o[1] ?? 0, o[2] ?? 0], ...(l.sortingOrder !== undefined ? { sortingOrder: l.sortingOrder } : {}), ...(l.tune ? { tune: l.tune } : {}), why: l.why });
    }
    if (!layers.length) throw new Error(`no usable layer: ${problems.join("; ")}`);
    return { layers, problems };
}

export function readRecipe(name: string): SavedRecipe {
    return JSON.parse(readFileSync(join(ASSEMBLED, `${name}.json`), "utf8")) as SavedRecipe;
}

/** Writes assembled/<name>.json and rebuilds index.json from every recipe there (newest first). */
export function saveRecipe(recipe: SavedRecipe) {
    mkdirSync(ASSEMBLED, { recursive: true });
    writeFileSync(join(ASSEMBLED, `${recipe.name}.json`), JSON.stringify(recipe, null, 2) + "\n");
    const all = readdirSync(ASSEMBLED)
        .filter((f) => f.endsWith(".json") && f !== "index.json")
        .map((f) => JSON.parse(readFileSync(join(ASSEMBLED, f), "utf8")) as SavedRecipe)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    writeFileSync(join(ASSEMBLED, "index.json"), JSON.stringify(all.map((r) => ({ name: r.name, request: r.request, round: r.round ?? 0, score: r.review?.score ?? null })), null, 2) + "\n");
}

export async function assemble(o: { request: string; say: (s: string) => void; base?: string }): Promise<string> {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const runDir = join(RUNS, `assemble-${stamp}-${Math.random().toString(36).slice(2, 6)}`);
    o.say("model …");
    const r = await pickLayers({ request: o.request, dir: runDir, base: o.base ?? "http://localhost:5173", say: o.say });
    const { answer, layers, problems } = r;
    for (const line of vibeNotes(r)) o.say(`  ${line}`);
    let name = slug(answer.name);
    for (let n = 2; existsSync(join(ASSEMBLED, `${name}.json`)); n++) name = `${slug(answer.name)}-${n}`;
    saveRecipe({ name, request: o.request, summary: answer.summary, layers, missing: answer.missing, problems, run: runDir, createdAt: new Date().toISOString() });
    o.say(`${name}: ${answer.summary}`);
    for (const l of layers) o.say(`  ${l.layerId} ×${l.scale} offset ${(l.offset ?? []).join(",")} order ${l.sortingOrder}: ${l.why}`);
    if (answer.missing) o.say(`  missing: ${answer.missing}`);
    if (problems.length) o.say(`  ! ${problems.join("; ")}`);
    await shootAssembled({ name, base: o.base, say: o.say });
    return name;
}

/** Where each placed layer draws (its measured bounds, scaled and moved), and the whole effect's box, in metres. */
export function placedBounds(layers: AssembledRecipe["layers"], cards: LayerCard[]) {
    const r2 = (v: number) => Math.round(v * 100) / 100;
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const each = layers.map((l) => {
        const c = cards.find((x) => x.id === l.layerId);
        if (!c) return { layerId: l.layerId, x: [0, 0], y: [0, 0] };
        const s = l.scale ?? 1, o = l.offset ?? [0, 0, 0], b = c.measure.bounds;
        const box = [b.x, b.y, b.z].map(([a, z], i) => [a * s + o[i], z * s + o[i]]);
        lo = lo.map((v, i) => Math.min(v, box[i][0]));
        hi = hi.map((v, i) => Math.max(v, box[i][1]));
        return { layerId: l.layerId, x: box[0].map(r2), y: box[1].map(r2), widthM: r2(box[0][1] - box[0][0]), heightM: r2(box[1][1] - box[1][0]) };
    });
    return { layers: each, effect: { x: [r2(lo[0]), r2(hi[0])], y: [r2(lo[1]), r2(hi[1])], widthM: r2(hi[0] - lo[0]), heightM: r2(hi[1] - lo[1]) } };
}

/** Shot files of an assembled effect (as shootAssembled writes them). */
export function assembledShots(name: string): { t: number; file: string }[] {
    const recipe = readRecipe(name);
    const main = readCards().find((c) => c.id === recipe.layers[0]?.layerId);
    const t0 = main ? shotTime(main.measure) : 1.5;
    return [t0, t0 + 0.8].map((t) => ({ t: Math.round(t * 100) / 100, file: join(SHOTS, "assembled", `${name}-t${t.toFixed(2)}.png`) }));
}

/** Pictures of an assembled effect: once filled out (loops) or at its main layer's peak, and 0.8 s later. */
export async function shootAssembled(o: { name: string; base?: string; say: (s: string) => void }) {
    await takeShots({
        base: o.base ?? "http://localhost:5173",
        say: o.say,
        size: [720, 720],
        shots: assembledShots(o.name).map(({ t, file }) => ({ query: `assembled=${o.name}`, t, file })),
    });
}
