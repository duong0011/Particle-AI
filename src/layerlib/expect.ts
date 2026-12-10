// What an effect should be, and how far the assembled one is from it. Three parts of the Vibe pipeline (assemble.ts
// pickLayers):
//   blueprint  model: the request + the knowledge base's layer stacks (fire.sustained-stack, fire.layer-stack…) → the
//              layers a good effect of this kind needs (slots: role, job, required or not), its kind, style, colours.
//   sources    code: per source effect of the library, which slots its layers fill. The source the pick step takes
//              as its reference is the expectation: the result should look like it, changed only where the request
//              asks.
//   compare    code measures the result and the reference per role (same numbers, same scale) and flags what differs;
//              pictures of both (layerlib.html still mode, when a dev server is given) go to the model with the table;
//              it names the cause of each difference and answers a revised layer list, which code applies and
//              measures again.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseEntries } from "../harness/layer-guide";
import { VIBE_MODEL, callModel } from "./model";
import { OUT, ROOT } from "./paths";
import { roleKnowledge, type Role } from "./roles";
import { shotTime, takeShots } from "./shots";
import { TUNE_LIMITS, type Tune } from "./tune";
import type { TuneAnswer } from "./assemble";
import { ASSEMBLED_FORMAT, ROLES, type AssembledRecipe, type LayerCard, type LayerMeasure } from "./types";

const BLUEPRINT_SCHEMA = "schemas/layerlib-blueprint.schema.json";
const COMPARE_SCHEMA = "schemas/layerlib-compare.schema.json";

/** Knowledge entries on what layers an effect is made of. */
const STACK_ENTRIES = ["fire.sustained-vs-explosion", "fire.sustained-stack", "fire.layer-stack", "quality.style-consistency"];

export interface Slot {
    role: Role;
    job: string;
    required: boolean;
    why: string;
}

export interface Blueprint {
    kind: "sustained" | "one-shot";
    style: string;
    /**
     * What the main part should look like (silhouette, shape of its tongues, motion, density): the pick chooses its
     * reference by this. Blueprints saved before it existed lack it.
     */
    look?: string;
    colors: string[];
    heightM: number;
    slots: Slot[];
    note: string;
}

/** Knowledge entries by id, cut to what a model needs (no Example, Verify, Evidence). */
function entries(ids: string[]): string {
    const all = new Map<string, string>();
    for (const f of readdirSync(join(ROOT, "knowledge")).filter((x) => x.endsWith(".md") && x !== "README.md"))
        for (const [id, e] of parseEntries(readFileSync(join(ROOT, "knowledge", f), "utf8"))) all.set(id, e.text);
    return ids
        .map((id) => {
            const t = all.get(id);
            if (!t) throw new Error(`knowledge entry ${id} not found`);
            const cut = t.search(/\n\*\*(Example|Verify|Evidence)\.\*\*/);
            return (cut > 0 ? t.slice(0, cut) : t).replace(/^## /, "### ").trim();
        })
        .join("\n\n");
}

function blueprintPrompt(request: string, previous?: { requests: string[]; blueprint?: Blueprint }): string {
    const roles = roleKnowledge(ROOT);
    const useFor = ROLES.map((r) => `- ${r}: ${(roles.get(r) ?? "").split("\n").find((l) => l.trim() && !l.startsWith("#"))?.trim() ?? ""}`).join("\n");
    return `Before any layer is chosen, say what a good particle effect for this request is made of, by the knowledge base
below (this project's rules for good effects).

1. kind: sustained (it keeps going: a fire that burns, a torch, an aura) or one-shot (an explosion, a hit, a burst).
2. style (stylized, cartoon, toon, anime, realistic…; the request's, else "stylized"), colors (the colours the request
   asks for, in English words: blue, cyan, white…; else the natural ones for the effect), heightM (how tall the main
   part should be, in metres: the request's size, else a fire about 1.5–2 m tall; a torch or candle 0.5–1 m; a big
   fire or bonfire 3–4 m).
3. look (English, one or two sentences): what the main part should look like, which is what the library effect is
   chosen by: its silhouette (tall and narrow, broad and low, round, teardrop, a column), the shape of its tongues
   (soft and wispy, sharp spikes, hooked curls, round blobs, hard-edged 2D shapes), how it moves (calm and steady,
   flickering, fast and violent, licking upward) and how dense it is. Take the request's words (and an attached
   reference's shape and motion) first; else the natural look of this kind and style: a candle is a small calm
   teardrop, a torch a narrow steady flame, a campfire a broad base with several tongues, a bonfire a tall wide mass,
   a magic fire smooth curling tongues. Say what tells it apart, not what every fire has.
4. slots: every layer a good effect of this kind needs, in draw order (back to front), from the stack entries: role
   (one of the roles below), job (English, what this layer does in the effect), required (true unless the entries'
   exceptions let it go for this request, or the request asks to leave it out; an optional slot is one that would
   improve it), why (the entry and words of the request it follows). Do not drop a layer only because the request does
   not name it: "a flame" alone still needs what a good fire needs. Add any layer the request names.
5. note (English, one sentence): the effect in a few words and its layers.

## Roles

${useFor}

## Knowledge: what layers an effect is made of

${entries(STACK_ENTRIES)}

${previous ? `## Conversation so far

Earlier requests, oldest first:
${previous.requests.map((r, i) => `${i + 1}. ${r}`).join("\n")}
${previous.blueprint ? `\nThe current effect's blueprint: ${JSON.stringify(previous.blueprint)}\n` : ""}
The request below continues it: unless it asks for a new effect, keep the blueprint and change only what it asks.

` : ""}## Request

${request}
`;
}

/** The model's blueprint, checked: known roles, one slot per role. */
export async function makeBlueprint(o: { request: string; previous?: { requests: string[]; blueprint?: Blueprint }; dir: string }): Promise<{ blueprint: Blueprint; ms: number }> {
    const r = await callModel({ prompt: blueprintPrompt(o.request, o.previous), schema: BLUEPRINT_SCHEMA, dir: join(o.dir, "blueprint"), model: VIBE_MODEL });
    if (r.error) throw new Error(`model (blueprint): ${r.error} (see ${o.dir})`);
    const b = r.value as Blueprint;
    const seen = new Set<string>();
    b.slots = b.slots.filter((s) => ROLES.includes(s.role) && !seen.has(s.role) && seen.add(s.role));
    if (!b.slots.length) throw new Error("model (blueprint): no slot");
    return { blueprint: b, ms: r.ms };
}

/** Colour words in object names: a pack's colour variants name their layers alike but for these. */
const COLOUR_WORDS = /blue|red|purple|green|yellow|orange|pink|cyan|white|violet|magenta|gold|frost/g;

/** Same size, speed or height, within a quarter (or 3 cm, for tiny values). */
const near = (a: number, b: number) => Math.abs(a - b) <= 0.25 * Math.max(a, b) || Math.abs(a - b) < 0.03;

/**
 * Two source effects are one look in different colours (a pack's colour variants, or the same prefab imported twice):
 * as many layers, named alike once colour words are dropped, each pair the same render mode and near in size, speed
 * and height. The shader is not compared: the same prefab often comes with another shader name in another pack.
 */
export function sameLook(a: LayerCard[], b: LayerCard[]): boolean {
    if (a.length !== b.length) return false;
    const key = (c: LayerCard) => `${c.objectName.toLowerCase().replace(COLOUR_WORDS, "")}|${c.renderMode}`;
    const order = (l: LayerCard[]) => [...l].sort((x, y) => key(x).localeCompare(key(y)) || x.measure.meanSize - y.measure.meanSize);
    const [x, y] = [order(a), order(b)];
    return x.every((c, i) => {
        const d = y[i];
        return key(c) === key(d) && near(c.measure.meanSize, d.measure.meanSize) && near(c.measure.meanSpeed, d.measure.meanSpeed) && near(c.measure.height, d.measure.height);
    });
}

/** The source effects of the library, colour variants of one look together (first seen first). */
export function looks(cards: LayerCard[]): LayerCard[][][] {
    const by = new Map<string, LayerCard[]>();
    for (const c of cards) by.set(c.psId, [...(by.get(c.psId) ?? []), c]);
    const groups: LayerCard[][][] = [];
    for (const list of by.values()) {
        const g = groups.find((x) => sameLook(x[0], list));
        if (g) g.push(list);
        else groups.push([list]);
    }
    return groups;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Per look of the library (a source effect and its colour variants): what its main part looks like, from the tags
 * and measures of its tallest energy-core layer (silhouette, shape, motion, proportions), its other layers in a line
 * each, and the required slots it fills. The pick chooses its reference by look; colour and slot count do not decide.
 */
export function sources(cards: LayerCard[], bp: Blueprint) {
    const required = bp.slots.filter((s) => s.required).map((s) => s.role as string);
    return looks(cards).map((variants) => {
        const list = variants[0];
        const roles = [...new Set(list.map((c) => c.tags!.role))];
        const fills = required.filter((r) => roles.includes(r));
        const cores = list.filter((c) => c.tags!.role === "energy-core").sort((a, b) => b.measure.height - a.measure.height);
        const main = cores[0] ?? [...list].sort((a, b) => b.measure.height - a.measure.height)[0];
        const m = main.measure;
        const aspect = m.height / Math.max(m.width, 1e-3);
        const silhouette = aspect >= 1.6 ? "tall and narrow" : aspect >= 1.1 ? "taller than wide" : aspect >= 0.8 ? "about as wide as tall" : "broad and low";
        return {
            psId: list[0].psId,
            name: list[0].sourceName,
            variants: variants.map((v) => ({ psId: v[0].psId, name: v[0].sourceName, colors: [...new Set(v.flatMap((c) => c.tags!.colors))].slice(0, 4) })),
            style: [...new Set(list.map((c) => c.tags!.style))].join(", "),
            loop: list.every((c) => c.measure.loop),
            mainPart: {
                layer: main.id,
                look: main.tags!.description,
                shape: main.tags!.shape,
                motion: main.tags!.motion,
                silhouette: `${silhouette} (${r2(m.height)} m tall, ${r2(m.width)} m wide at scale 1)`,
                particles: `${r2(m.meanAlive)} alive, ${r2(m.meanSize)} m, ${r2(m.meanSpeed)} m/s, life ${r2(m.lifetimeSec[0])}–${r2(m.lifetimeSec[1])} s`,
                ...(cores.length > 1 ? { alsoCore: cores.slice(1).map((c) => `${c.id}: ${c.tags!.shape}`) } : {}),
            },
            otherLayers: list.filter((c) => c !== main && !cores.includes(c)).map((c) => `${c.id} (${c.tags!.role}): ${c.tags!.shape}`),
            fills: `${fills.length}/${required.length} required slots${fills.length < required.length ? `; lacks ${required.filter((r) => !fills.includes(r)).join(", ")}` : ""}`,
            fillCount: fills.length,
        };
    });
}

// ---- numbers -------------------------------------------------------------------------------------------------------

/** The numbers of a layer that its role's knowledge speaks of, once scaled (uniform scale: lengths and speeds × s). */
export function numbers(m: LayerMeasure, s: number) {
    const r2 = (v: number) => Math.round(v * 100) / 100;
    return {
        heightM: r2(m.height * s),
        widthM: r2(m.width * s),
        particleM: r2(m.meanSize * s),
        speedMps: r2(m.meanSpeed * s),
        lifetimeSec: m.lifetimeSec,
        alive: r2(m.meanAlive || m.maxAlive),
        opacity: r2(m.meanColor[3]),
        bottomM: r2(m.bounds.y[0] * s),
        topM: r2(m.bounds.y[1] * s),
    };
}

/** One layer for comparing: its role, measure (tuned if it was) and placement. */
export interface Measured {
    layerId: string;
    role: string;
    measure: LayerMeasure;
    scale: number;
    offset: number[];
}

export interface RoleRow {
    role: string;
    layers: number;
    particleM: number;
    speedMps: number;
    lifetimeSec: [number, number];
    alive: number;
    opacity: number;
    bottomM: number;
    topM: number;
}

/** Per role: how many layers, their biggest particle, mean speed, life range, particles alive, and where they draw. */
export function byRole(list: Measured[]): RoleRow[] {
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const out = new Map<string, Measured[]>();
    for (const l of list) out.set(l.role, [...(out.get(l.role) ?? []), l]);
    return [...out.entries()].map(([role, ls]) => {
        const n = ls.map((l) => ({ ...numbers(l.measure, l.scale), dy: l.offset[1] ?? 0 }));
        const alive = n.reduce((a, x) => a + x.alive, 0);
        const w = (k: "speedMps" | "opacity") => (alive ? n.reduce((a, x) => a + x[k] * x.alive, 0) / alive : n[0][k]);
        return {
            role,
            layers: ls.length,
            particleM: Math.max(...n.map((x) => x.particleM)),
            speedMps: r2(w("speedMps")),
            lifetimeSec: [Math.min(...n.map((x) => x.lifetimeSec[0])), Math.max(...n.map((x) => x.lifetimeSec[1]))],
            alive: r2(alive),
            opacity: r2(w("opacity")),
            bottomM: r2(Math.min(...n.map((x) => x.bottomM + x.dy))),
            topM: r2(Math.max(...n.map((x) => x.topM + x.dy))),
        };
    });
}

export interface Difference {
    role: string;
    what: string;
}

/**
 * Where the result is off the reference by more than half again (or missing, or extra), per role and overall. A role
 * in `wanted` (the blueprint's slots) that the reference lacks is not extra: the request needs it, and the reference
 * says nothing about it.
 */
export function differences(expected: RoleRow[], got: RoleRow[], wanted: string[] = []): Difference[] {
    const out: Difference[] = [];
    const ratio = (a: number, b: number) => (b > 1e-6 ? a / b : a > 1e-6 ? Infinity : 1);
    for (const e of expected) {
        const g = got.find((x) => x.role === e.role);
        if (!g) {
            out.push({ role: e.role, what: `missing: the reference has ${e.layers} ${e.role} layer(s)` });
            continue;
        }
        const checks: [string, number, number, string][] = [
            ["particle size", g.particleM, e.particleM, "m"],
            ["speed", g.speedMps, e.speedMps, "m/s"],
            ["particles alive", g.alive, e.alive, ""],
            ["height", g.topM - g.bottomM, e.topM - e.bottomM, "m"],
            ["lifetime", g.lifetimeSec[1], e.lifetimeSec[1], "s"],
        ];
        for (const [what, a, b, unit] of checks) {
            const r = ratio(a, b);
            if (r > 1.5 || r < 1 / 1.5) out.push({ role: e.role, what: `${what} ${round(a)}${unit} vs reference ${round(b)}${unit} (×${r === Infinity ? "∞" : round(r)})` });
        }
    }
    for (const g of got) if (!expected.some((e) => e.role === g.role) && !wanted.includes(g.role)) out.push({ role: g.role, what: `extra: the reference has no ${g.role} layer` });
    return out;
}

const round = (v: number) => Math.round(v * 100) / 100;

/** A role row in a line. */
export function rowText(r: RoleRow): string {
    return `${r.layers} layer(s), particle ${r.particleM} m, ${r.speedMps} m/s, life ${r.lifetimeSec.join("–")} s, ${r.alive} alive, spans ${r.bottomM}→${r.topM} m`;
}

/** Expected (reference) and got (result) rows side by side, one line per role. */
export function tableLines(expected: RoleRow[], got: RoleRow[]): string[] {
    const roles = [...new Set([...expected.map((r) => r.role), ...got.map((r) => r.role)])];
    return roles.map((role) => {
        const e = expected.find((r) => r.role === role);
        const g = got.find((r) => r.role === role);
        return `${role}: reference ${e ? rowText(e) : "—"} | result ${g ? rowText(g) : "—"}`;
    });
}

// ---- pictures and the compare call -----------------------------------------------------------------------------------

/** Pictures of the reference (as the library plays it) and of the result, at the same moment. */
async function pictures(o: { base: string; psId: string; result: AssembledRecipe; dir: string; t: number; say: (s: string) => void }) {
    // The result as a file the dev server serves (public/layerlib/runs/…), for layerlib.html ?file=.
    const file = join(o.dir, "candidate.json");
    mkdirSync(o.dir, { recursive: true });
    writeFileSync(file, JSON.stringify({ format: ASSEMBLED_FORMAT, ...o.result }, null, 2) + "\n");
    const url = "/" + relative(join(OUT, ".."), file).split("\\").join("/");
    const shots = [
        { query: `ps=${o.psId}`, t: o.t, file: join(o.dir, "expected.png") },
        { query: `file=${encodeURIComponent(url)}`, t: o.t, file: join(o.dir, "got.png") },
    ];
    const r = await takeShots({ base: o.base, shots, size: [560, 560], say: o.say });
    return r.every((x) => x.ok) ? shots.map((s) => s.file) : null;
}

function comparePrompt(o: { request: string; bp: Blueprint; reference: { psId: string; name: string }; layers: CompareLayer[]; table: string[]; diffs: Difference[]; pictured: boolean; library: LayerCard[] }): string {
    const lim = (k: keyof typeof TUNE_LIMITS) => TUNE_LIMITS[k].join("–");
    const lib = o.library.map((c) => ({ id: c.id, source: c.sourceName, role: c.tags!.role, style: c.tags!.style, colorsNow: c.tags!.colors, description: c.tags!.description, loop: c.measure.loop }));
    return `A particle effect was assembled from library layers for a request. Its expectation is a reference effect from
the same library: the result should look like it, changed only where the request asks. Find why the result differs
from the expectation and fix it.

## Request

${o.request}

## Blueprint (what a good effect of this kind needs, from the knowledge base)

${JSON.stringify(o.bp)}

## Reference: ${o.reference.name} (${o.reference.psId})

${o.pictured ? "Picture 1 is the reference as the library plays it; picture 2 is the result, at the same moment. Each camera is fitted to its own particles, so compare look, layers and proportions, not size on screen." : "No pictures this time: compare by the numbers."}

## Numbers, per role (measured by code; result after its scale and tune)

${o.table.join("\n")}

## Differences code flagged (more than ×1.5, missing or extra)

${o.diffs.length ? o.diffs.map((d) => `- ${d.role}: ${d.what}`).join("\n") : "(none)"}

## The result's layers

${JSON.stringify(o.layers, null, 1)}

## Your job

1. diffs: only the faults, the differences from the reference the request did not ask for (from the pictures, the
   numbers and the flags); [] when there are none. Each field is terse English, at most about 12 words, no
   restating of numbers: aspect (what differs: a missing layer, a slower flame, wrong colour…), expected (what the
   reference shows), got (what the result shows), cause (which layer and setting makes it), fix (what to change; ""
   when the available fields cannot fix it). A difference the request asked for ("slower", "bigger", another
   colour) is not a fault: leave it out.
   The reference is the expectation for kind, shape, motion, size and proportions, not for colour. The effect's
   colours are the blueprint's (${o.bp.colors.join(", ") || "as the reference"}): a layer recoloured toward them
   (its tune's hue and saturation) differs from the reference as requested: leave it out. A colour
   that is off the blueprint's colours is a fault: fix it with that layer's recolorTo (below), never by swapping a
   layer that fits in kind, shape and style, and never back toward the reference's colour.
   The reference shows only the roles it has. A role of the blueprint that the reference lacks (${o.bp.slots.map((x) => x.role).filter((r) => !o.table.some((l) => l.startsWith(`${r}: reference `) && !l.startsWith(`${r}: reference —`))).join(", ") || "none here"}) is
   asked for: its layers are not a difference. Judge them only by whether they fit the effect (proportion, colour,
   place), and never drop them to look more like the reference.
${o.layers.some((l) => l.edited) ? `   A layer marked edited (${o.layers.filter((l) => l.edited).map((l) => l.layerId).join(", ")}) was changed by the user on its own: its colour,
   texture, shader, motion and size are what the user asked for. Any difference it makes is not a fault: leave it
   out. Keep it in layers as it is (same layerId); do not swap it, drop it or add another layer of its role to
   make up for it.
` : ""}2. verdict: close when diffs is empty, else off.
3. layers: the revised effect, every layer (keep, drop or add library layers by id; for a layer of the reference,
   prefer taking it as it is): layerId, scale (layers of the reference share one scale), tune (every value; 1,
   0, [1, 1, 1] and "" mean as it is; lifetime ${lim("lifetime")}, speed ${lim("speed")}, size ${lim("size")}, rate
   ${lim("rate")}, gravityUp ${lim("gravityUp")}, opacity ${lim("opacity")}, tint ${lim("tint")} each; recolorTo: the colour the layer should show as #RRGGBB, code turns it there
   from colorNow, the colour it shows in the library, texture included; "" keeps its colour and the recolour it has;
   brightness ${lim("brightness")}), why
   (English, a few words; "" when unchanged). Only change what a diff's fix names.
4. note (English, one short sentence, "" when verdict is close): the main fix.

## Library (to add a layer)

${JSON.stringify(lib)}
`;
}

/** A layer as the compare step sees it. */
export interface CompareLayer {
    layerId: string;
    /** Edited by the user on its own (edit-turn.ts): its look is asked for. */
    edited?: boolean;
    role: string;
    source: string;
    scale: number;
    tune: Tune;
    /** The colour the layer shows in the library, before any recolour (colour.ts; not for an edited layer). */
    colorNow?: string;
    why: string;
}

export interface CompareAnswer {
    verdict: "close" | "off";
    diffs: { aspect: string; expected: string; got: string; cause: string; fix: string }[];
    layers: { layerId: string; scale: number; tune: TuneAnswer; why: string }[];
    note: string;
}

/** Measured rows of the reference at a scale: its drawable, tagged layers as the library plays them. */
export function referenceRows(cards: LayerCard[], psId: string, scale: number): RoleRow[] {
    return byRole(cards.filter((c) => c.psId === psId).map((c) => ({ layerId: c.id, role: c.tags!.role, measure: c.measure, scale, offset: [0, 0, 0] })));
}

/** The compare call: pictures (when a dev server is given), the table and flags → causes and a revised layer list. */
export async function compare(o: {
    request: string;
    bp: Blueprint;
    reference: { psId: string; name: string };
    result: AssembledRecipe;
    layers: CompareLayer[];
    expected: RoleRow[];
    got: RoleRow[];
    cards: LayerCard[];
    base?: string;
    runDir: string;
    dir: string;
    say: (s: string) => void;
}): Promise<{ answer: CompareAnswer; table: string[]; diffs: Difference[]; pictures: string[] | null; ms: number }> {
    const table = tableLines(o.expected, o.got);
    const diffs = differences(o.expected, o.got, o.bp.slots.map((x) => x.role));
    const main = o.cards.find((c) => c.psId === o.reference.psId);
    const t = main ? shotTime(main.measure) : 1.5;
    let pics: string[] | null = null;
    if (o.base) {
        try {
            pics = await pictures({ base: o.base, psId: o.reference.psId, result: o.result, dir: o.runDir, t, say: o.say });
        } catch (e) {
            o.say(`pictures: ${(e as Error).message}`);
        }
    }
    const r = await callModel({
        prompt: comparePrompt({ request: o.request, bp: o.bp, reference: o.reference, layers: o.layers, table, diffs, pictured: !!pics, library: o.cards }),
        schema: COMPARE_SCHEMA,
        images: pics ?? undefined,
        dir: join(o.dir, "compare"),
        model: VIBE_MODEL,
    });
    if (r.error) throw new Error(`model (compare): ${r.error} (see ${o.dir})`);
    return { answer: r.value as CompareAnswer, table, diffs, pictures: pics, ms: r.ms };
}
