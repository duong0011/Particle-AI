// What an effect should be, and how the assembled one measures against it. Parts of the Vibe pipeline (assemble.ts
// pickLayers):
//   blueprint   model: the request + the knowledge base's layer stacks (fire.sustained-stack, fire.layer-stack…) → the
//               effect's kind, style, look and colours, and the layers it needs (slots: role, job, the look its layer
//               should have, required or not).
//   mainFlames  code: the library's flames, one per look (colour variants together), described by tags and measures;
//               the pick chooses the main flame among them by the blueprint's look.
//   compare     code measures the result per role and flags what the blueprint lacks or does not ask for; a picture of
//               the result (layerlib.html still mode, when a dev server is given) goes to the model with the numbers;
//               it names the faults against the blueprint and answers a revised layer list, which code applies and
//               measures again. No library effect is the expectation: the blueprint is.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseEntries } from "../harness/layer-guide";
import { VIBE_MODEL, callModel } from "./model";
import { OUT, ROOT } from "./paths";
import { roleKnowledge, type Role } from "./roles";
import { shotTime, takeShots } from "./shots";
import { visibleMeasure } from "./visible";
import { TUNE_LIMITS, type Tune } from "./tune";
import type { TuneAnswer } from "./assemble";
import { ASSEMBLED_FORMAT, ROLES, type AssembledRecipe, type FlowLabel, type LayerCard, type LayerFlow, type LayerMeasure } from "./types";

const BLUEPRINT_SCHEMA = "schemas/layerlib-blueprint.schema.json";
const COMPARE_SCHEMA = "schemas/layerlib-compare.schema.json";

/** Knowledge entries on what layers an effect is made of. */
const STACK_ENTRIES = ["fire.sustained-vs-explosion", "fire.sustained-stack", "fire.layer-stack", "quality.style-consistency"];
/** Knowledge entries on what counts as a fault when a result is checked against what it should be. */
const COMPARE_ENTRIES = ["compare.random-draws", "compare.judge-distributions", "color.saturated-core"];

export interface Slot {
    role: Role;
    job: string;
    /**
     * What this layer should look like in this effect (shape, motion, size next to the main flame): the pick takes
     * the library layer that matches it best, from any source, and compare checks the result against it. Blueprints
     * saved before it existed lack it.
     */
    look?: string;
    /**
     * Where this layer's particles must travel in this effect (rain: down; flames, smoke: up; a burst: outward): a
     * layer whose measured flow goes another way never fills the slot (directionFits). Blueprints saved before it
     * existed lack it (any).
     */
    direction?: SlotDirection;
    required: boolean;
    why: string;
}

export const SLOT_DIRECTIONS = ["down", "up", "outward", "sideways", "any"] as const;
export type SlotDirection = (typeof SLOT_DIRECTIONS)[number];

/** The flow labels (types.ts LayerFlow) that serve each slot direction. */
const DIRECTION_FLOWS: Record<SlotDirection, readonly FlowLabel[] | null> = {
    down: ["falls"],
    up: ["rises"],
    outward: ["spreads", "mixed"],
    sideways: ["sideways"],
    any: null,
};

/**
 * Whether a layer's measured flow serves the direction a slot wants: rain that rises is not rain, whatever it draws.
 * A slot without a direction (or any) takes every layer. A still layer is let through: its particles stay put and its
 * texture may draw the motion (most flame sprites of the library: 0 m of travel), so it goes no wrong way. So is a
 * layer measured before flow existed, so a library not measured since still assembles.
 */
export function directionFits(want: SlotDirection | undefined, flow: LayerFlow | undefined): boolean {
    const ok = want ? DIRECTION_FLOWS[want] : null;
    return !ok || !flow || flow.label === "still" || ok.includes(flow.label);
}

/** A flow in a few words for a prompt: "falls 1.8 m (coherence 0.92; 95% down)". */
export function flowWords(flow: LayerFlow | undefined): string | undefined {
    if (!flow) return undefined;
    const pc = (v: number) => `${Math.round(v * 100)}%`;
    return `${flow.label} ${flow.travelM} m (coherence ${flow.coherence}; ${pc(flow.down)} down, ${pc(flow.up)} up, ${pc(flow.level)} level)`;
}

/**
 * Layers whose flow goes against their slot's direction (after tune: a negative gravityUp can make rain rise).
 * layers: each layer's slot and its flow as measured at its scale and tune.
 */
export function directionFlags(bp: Blueprint, layers: { layerId: string; slot: string; flow?: LayerFlow }[]): Difference[] {
    const out: Difference[] = [];
    for (const l of layers) {
        const want = bp.slots.find((s) => s.role === l.slot)?.direction;
        if (!directionFits(want, l.flow)) out.push({ role: l.slot, what: `direction: ${l.layerId} ${l.flow!.label} (${flowWords(l.flow)}), the slot wants ${want}` });
    }
    return out;
}

export interface Blueprint {
    kind: "sustained" | "one-shot";
    style: string;
    /**
     * What the main part should look like (silhouette, shape of its tongues, motion, density): the pick chooses the
     * main flame by this, and compare checks the result against it. Blueprints saved before it existed lack it.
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
3. look (English, one or two sentences): what the main part should look like, which is what the main flame layer is
   chosen by: its silhouette (tall and narrow, broad and low, round, teardrop, a column), the shape of its tongues
   (soft and wispy, sharp spikes, hooked curls, round blobs, hard-edged 2D shapes), how it moves (calm and steady,
   flickering, fast and violent, licking upward) and how dense it is. Take the request's words (and an attached
   reference's shape and motion) first; else the natural look of this kind and style: a candle is a small calm
   teardrop, a torch a narrow steady flame, a campfire a broad base with several tongues, a bonfire a tall wide mass.
   Say what tells it apart, not what every fire has: words most fire requests share (rise, flicker, curl, stretch,
   strong silhouette, magical) do not; its character words do (elegant, calm, powerful, energetic, natural, wild,
   violent…), so turn those into shape and motion (an elegant fire: few smooth tongues, slow sway; a powerful one:
   a dense, uneven mass whose height jumps). Colour is not part of the look: two requests that differ only in colour
   get the same look, and two that differ in character must not.
4. slots: every layer a good effect of this kind needs, in draw order (back to front), from the stack entries: role
   (one of the roles below), job (English, what this layer does in the effect), look (English, one sentence: what
   this layer should look like in this effect: its shape, how it moves, its size next to the main flame, how dense
   or faint; from the request's words and the effect's character, else from the knowledge entries for its role; this
   is what its library layer is chosen by), direction (where its particles travel in this effect: down for rain,
   snow, falling leaves or petals, debris that lands; up for flames, smoke, rising embers and sparks; outward for a
   burst, a shockwave, sparks flying out of a hit, a splash or anything thrown up that falls back; sideways for wind-blown streaks; any when it does not matter (a
   glow, a flash, a halo); a layer that travels another way is never picked for it), required (true unless the entries'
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
 * A list in an order fixed by a seed (the request): the pick's candidates are listed so, since the model leans to the
 * first of close candidates, and the library's own order (cards.json) would hand the same source every tie. The same
 * request gets the same order; another request another.
 */
export function seededOrder<T>(list: T[], seed: string): T[] {
    let h = 0x811c9dc5;
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193);
    const rand = () => {
        h = (h + 0x6d2b79f5) | 0;
        let t = Math.imul(h ^ (h >>> 15), 1 | h);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/**
 * Whether a layer's style sits with the effect's (quality.style-consistency): realistic does not mix with the drawn
 * styles (stylized, cartoon, toon, anime); the drawn styles sit together, and a style neither names (semi-realistic,
 * other) fits any.
 */
export function styleFits(effect: string, layer: string): boolean {
    const real = (s: string) => /\brealistic\b/i.test(s) && !/semi|stylized/i.test(s);
    const drawn = (s: string) => /stylized|cartoon|toon|anime/i.test(s) && !real(s);
    return !((real(effect) && drawn(layer)) || (drawn(effect) && real(layer)));
}

/**
 * The library's main flames, one per look (a source effect and its colour variants): its tallest energy-core layer,
 * described by its tags and measures (silhouette, shape, motion, proportions), and its other flame layers. The pick
 * chooses the main flame among them by the blueprint's look; colour does not decide.
 */
export function mainFlames(cards: LayerCard[]) {
    return looks(cards).flatMap((variants) => {
        const list = variants[0];
        // What the layer draws (visible.ts), as the pick's "Library by role" lists it: its quads' bounds overstate a
        // flame sprite that fills only part of its quad.
        const shown = (c: LayerCard) => visibleMeasure(c.measure, c);
        const cores = list.filter((c) => c.tags!.role === "energy-core").sort((a, b) => shown(b).height - shown(a).height);
        if (!cores.length) return [];
        const main = cores[0];
        const m = shown(main);
        const aspect = m.height / Math.max(m.width, 1e-3);
        const silhouette = aspect >= 1.6 ? "tall and narrow" : aspect >= 1.1 ? "taller than wide" : aspect >= 0.8 ? "about as wide as tall" : "broad and low";
        return [
            {
                layer: main.id,
                psId: list[0].psId,
                source: list[0].sourceName,
                variants: variants.map((v) => ({ psId: v[0].psId, name: v[0].sourceName, colors: [...new Set(v.flatMap((c) => c.tags!.colors))].slice(0, 4) })),
                style: main.tags!.style,
                loop: m.loop,
                look: main.tags!.description,
                shape: main.tags!.shape,
                motion: main.tags!.motion,
                flow: flowWords(main.measure.flow),
                silhouette: `${silhouette} (${r2(m.height)} m tall, ${r2(m.width)} m wide at scale 1)`,
                particles: `${r2(m.meanAlive)} alive, ${r2(m.meanSize)} m, ${r2(m.meanSpeed)} m/s, life ${r2(m.lifetimeSec[0])}–${r2(m.lifetimeSec[1])} s`,
                ...(cores.length > 1 ? { alsoCore: cores.slice(1).map((c) => `${c.id}: ${c.tags!.shape}`) } : {}),
            },
        ];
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
        /** The cycle: how long it emits (a loop: its period). */
        durationSec: m.durationSec,
        /** When its last particle dies (s); null while it loops. */
        endSec: m.endSec,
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
    /** The widest of its layers (m). */
    widthM: number;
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
            widthM: Math.max(...n.map((x) => x.widthM)),
        };
    });
}

export interface Difference {
    role: string;
    what: string;
}

/**
 * What the result lacks or has beyond the blueprint: a required slot no layer serves (by its slot or its role), and
 * a layer whose role is no slot of the blueprint and that serves none.
 */
export function slotFlags(bp: Blueprint, layers: { role: string; slot: string }[]): Difference[] {
    const out: Difference[] = [];
    const wanted = bp.slots.map((s) => s.role as string);
    for (const s of bp.slots.filter((x) => x.required))
        if (!layers.some((l) => l.slot === s.role || l.role === s.role)) out.push({ role: s.role, what: `missing: the blueprint needs ${s.role} (${s.job})` });
    for (const l of layers) if (!wanted.includes(l.role) && !wanted.includes(l.slot)) out.push({ role: l.role, what: `extra: no slot of the blueprint asks for ${l.role}` });
    return out;
}

const round = (v: number) => Math.round(v * 100) / 100;

/**
 * Where the layers sit next to the main flame (energy-core: F its particle size, W its width, H its height from its
 * foot): what reads as one effect or as parts stacked apart. The limits are hypotheses, set on three assembled fires a
 * reviewer (Codex, from pictures) judged on 2026-12-10, with the knowledge's proportions (fire.sustained-stack: smoke
 * 2–3.5 F, glow about 1.1 F at the base, sparks rising around and above the flame):
 *   smoke   wider than 1.6 W, or reaching above 2.2 H: it swamps the flame (a torch's smoke 2.2 W, 2.6 H); starting
 *           above 0.95 H: a cloud floating over the flame with a gap (the same torch's smoke once moved up 0.52 m)
 *   glow    narrower than 0.5 W or wider than 1.6 W; its middle below 0.12 H: a light patch under the flame's foot
 *   embers, sparks   starting more than 0.1 H below the foot (falling out of the fire); topping out under 0.65 H
 *           (a chain in the lower part instead of rising along and above the flame)
 *   any other role   particles over 4 F
 * A blast drawn all round its source (blastCentre) is judged on its centre instead (BLAST).
 */
export function layoutFlags(got: RoleRow[], kind?: Blueprint["kind"]): Difference[] {
    const core = got.find((r) => r.role === "energy-core");
    if (!core) return [];
    const [F, W, B, H] = [core.particleM, core.widthM, core.bottomM, core.topM - core.bottomM];
    if (!(F > 0 && W > 0 && H > 0)) return [];
    const C = blastCentre(B, core.topM, kind);
    if (C != null) return blastFlags(got, core, C);
    const out: Difference[] = [];
    const at = (y: number) => round((y - B) / H);
    const L = LAYOUT;
    for (const r of got.filter((x) => x !== core)) {
        const w = round(r.widthM / W), mid = at((r.bottomM + r.topM) / 2), top = at(r.topM), bottom = at(r.bottomM);
        if (r.role === "smoke") {
            if (w > L.smoke.width[1]) out.push({ role: r.role, what: `too wide: ${w} W (flame width); keep smoke within about ${L.smoke.widthTarget} W (scale or size down)` });
            if (top > L.smoke.top) out.push({ role: r.role, what: `too tall: reaches ${top} H above the flame's foot; keep it under about ${L.smoke.top} H (scale down, or lifetime/speed down)` });
            if (bottom > L.smoke.bottom[1]) out.push({ role: r.role, what: `floats apart: starts at ${bottom} H, above the flame's top; lower it (offsetY) so it starts in the flame's upper part, about ${L.smoke.bottomTarget} H` });
            if (bottom < L.smoke.bottom[0]) out.push({ role: r.role, what: `starts too low: at ${bottom} H it covers the flame's body; raise it (offsetY) so it starts in the flame's upper part, about ${L.smoke.bottomTarget} H` });
        } else if (r.role === "glow") {
            if (w < L.glow.width[0]) out.push({ role: r.role, what: `too small: ${w} W; a base glow is about as wide as the flame (scale up)` });
            if (w > L.glow.width[1]) out.push({ role: r.role, what: `too wide: ${w} W; a base glow is about as wide as the flame (scale down)` });
            if (mid < L.glow.mid[0]) out.push({ role: r.role, what: `sits under the flame: its middle at ${mid} H; raise it (offsetY) so its middle is at about ${L.glow.midTarget} H, over the flame's foot` });
            if (mid > L.glow.mid[1]) out.push({ role: r.role, what: `sits high: its middle at ${mid} H, over the flame's body; lower it (offsetY) so its middle is at about ${L.glow.midTarget} H, over the flame's foot` });
        } else if (r.role === "embers" || r.role === "sparks") {
            if (bottom < L.embers.bottom[0]) out.push({ role: r.role, what: `starts below the flame's foot (${bottom} H); raise it (offsetY) so it starts at the foot` });
            if (bottom > L.embers.bottom[1]) out.push({ role: r.role, what: `starts high (${bottom} H), apart from the flame; lower it (offsetY) so it starts at the foot` });
            if (top < L.embers.top) out.push({ role: r.role, what: `stays low: tops out at ${top} H; it should rise past the flame's tip (speed, lifetime or gravityUp up)` });
        } else sizeFlag(r, F, W, out);
    }
    return out;
}

/** Flash and shockwave by their width next to the flame; any other role by its particles next to the flame's (F). */
function sizeFlag(r: RoleRow, F: number, W: number, out: Difference[]) {
    const L = LAYOUT, w = round(r.widthM / W);
    if (r.role === "flash") {
        // By what it shows next to the flame, not its quad next to one flame particle (F): a flash is one big quad.
        if (w < L.flash.width[0]) out.push({ role: r.role, what: `too small: ${w} W; a flash covers the area the blast is about to fill, about ${L.flash.widthTarget} W (scale or size up)` });
        if (w > L.flash.width[1]) out.push({ role: r.role, what: `too wide: ${w} W; a flash is about as wide as the flame, ${L.flash.widthTarget} W (scale or size down)` });
    } else if (r.role === "shockwave") {
        if (w < L.shockwave.width[0]) out.push({ role: r.role, what: `too small: ${w} W, inside the flame; a shockwave marks the radius the blast reaches, at least as wide as the flame (scale or size up)` });
        if (w > L.shockwave.width[1]) out.push({ role: r.role, what: `too wide: ${w} W; keep a shockwave within about ${L.shockwave.width[1]} W (scale or size down)` });
    } else if (r.particleM > 4 * F) out.push({ role: r.role, what: `particles ${round(r.particleM / F)} F: far larger than the flame` });
}

/**
 * Where the main flame's source sits in what it draws, in H from its bottom edge, when it is a one-shot blast drawn
 * all round it (0.3–0.75 H: an explosion, a nova, a magic burst); null for a flame standing on its source (a fire or a
 * torch draws up from it, about 0 H) and for any sustained effect. The flame's own layers stay at offset 0, so its
 * source is at y 0. In the library (2026-12-11) the explosion cores sit at 0.34–0.51 H; standing fires at −0.21–0.27 H,
 * and a few sustained ones (a fire trail, a flamethrower) at 0.31–0.41 H, which kind keeps out.
 * s-20261211-041933-5d1c (2026-12-11): a blast spanning −1.42→1.57 m had its "foot" at the ball's bottom edge; code
 * moved rising sparks 1.9 m down to that edge, and flags made the compare model pull the blast's own centred glow down.
 */
export function blastCentre(bottomM: number, topM: number, kind: Blueprint["kind"] | undefined): number | null {
    const H = topM - bottomM;
    if (kind !== "one-shot" || !(H > 0)) return null;
    const c = -bottomM / H;
    return c >= BLAST.centre[0] && c <= BLAST.centre[1] ? round(c) : null;
}

/**
 * A blast's layers sit on its centre C (H from its bottom edge), not on that edge. Hypotheses, from the one blast
 * above and the knowledge (layer.sparks: bursts outward from the centre; layer.embers and layer.smoke: start at or
 * inside the main mass, then rise; fire.base-glow is a standing fire's):
 *   glow     its middle within 0.15 H of C (a light round the centre), placed on C
 *   smoke    starting 0.25 H under to 0.3 H over C (inside the mass, then up), placed from C
 *   embers, sparks   a layer drawn all round its own source (that source at 0.25–0.75 of its span) has that source
 *            within 0.15 H of C, placed on C; one that rises from its source starts 0.25 H under to 0.15 H over C,
 *            placed from C. Flags, per role: starting over C + 0.15 H (apart from the blast) or under −0.4 H (falling
 *            out under the ball), topping out under C + 0.25 H (not reaching above the centre)
 */
export const BLAST = {
    centre: [0.3, 0.75],
    glow: { mid: 0.15 },
    smoke: { bottom: [-0.25, 0.3] },
    embers: { bottom: [-0.25, 0.15], source: 0.15, under: -0.4, top: 0.25 },
} as const;

function blastFlags(got: RoleRow[], core: RoleRow, C: number): Difference[] {
    const [F, W, B, H] = [core.particleM, core.widthM, core.bottomM, core.topM - core.bottomM];
    const out: Difference[] = [];
    const at = (y: number) => round((y - B) / H);
    const L = LAYOUT, K = BLAST;
    const c = `the blast's centre (${C} H, where its flame is born)`;
    for (const r of got.filter((x) => x !== core)) {
        const w = round(r.widthM / W), mid = at((r.bottomM + r.topM) / 2), top = at(r.topM), bottom = at(r.bottomM);
        if (r.role === "smoke") {
            if (w > L.smoke.width[1]) out.push({ role: r.role, what: `too wide: ${w} W (blast width); keep smoke within about ${L.smoke.widthTarget} W (scale or size down)` });
            if (top > L.smoke.top) out.push({ role: r.role, what: `too tall: reaches ${top} H above the blast's bottom edge; keep it under about ${L.smoke.top} H (scale down, or lifetime/speed down)` });
            if (bottom > C + K.smoke.bottom[1]) out.push({ role: r.role, what: `floats apart: starts at ${bottom} H, high over ${c}; lower it (offsetY) so it starts at the centre` });
            if (bottom < C + K.smoke.bottom[0]) out.push({ role: r.role, what: `starts too low: at ${bottom} H, under ${c}; raise it (offsetY) so it starts at the centre` });
        } else if (r.role === "glow") {
            if (w < L.glow.width[0]) out.push({ role: r.role, what: `too small: ${w} W; a glow is about as wide as the blast (scale up)` });
            if (w > L.glow.width[1]) out.push({ role: r.role, what: `too wide: ${w} W; a glow is about as wide as the blast (scale down)` });
            if (Math.abs(mid - C) > K.glow.mid) out.push({ role: r.role, what: `off-centre: its middle at ${mid} H; move it (offsetY) so its middle is on ${c}` });
        } else if (r.role === "embers" || r.role === "sparks") {
            if (bottom > C + K.embers.bottom[1]) out.push({ role: r.role, what: `starts high (${bottom} H), apart from the blast; lower it (offsetY) so it starts at ${c}` });
            if (bottom < K.embers.under) out.push({ role: r.role, what: `falls out under the blast (${bottom} H); raise it (offsetY) so it starts at ${c}` });
            if (top < C + K.embers.top) out.push({ role: r.role, what: `stays low: tops out at ${top} H; it should rise above ${c} (speed, lifetime or gravityUp up)` });
        } else sizeFlag(r, F, W, out);
    }
    return out;
}

/**
 * How long a one-shot's tail may run (knowledge timing.duration-by-use, fire.smoke-handoff): smoke and embers outlive
 * the fire by 0.5–1.5 s, and even a large or smoky explosion is over by about 4 s. "tail" is past the main flame's
 * last particle; "end" is the effect's own length, below which nothing is flagged.
 */
export const ONE_SHOT_TAIL = { tail: 1.5, end: 2.5, longest: 4 } as const;

/**
 * Layers of a one-shot still going long after its blast: a source made to burn for seconds, played one cycle in a
 * short burst, leaves a second fire after the first one ends (e167 on Claude, 2026-12-11: gas-puffs peaking at 2.9 s
 * and ending at 5.7 s, a blast whose flame ended at 1 s). A flag for the model, which decides: duration or lifetime
 * down, or another layer. Looping layers have no end (endSec null) and are flagged apart (endless).
 */
export function longTailFlags(list: Measured[]): Difference[] {
    const ends = list.filter((x) => x.role === "energy-core").map((x) => x.measure.endSec);
    if (!ends.length || ends.some((e) => e == null)) return [];
    const flameEnd = Math.max(...(ends as number[]));
    const T = ONE_SHOT_TAIL;
    const out: Difference[] = [];
    for (const x of list) {
        const end = x.measure.endSec;
        if (x.role === "energy-core" || end == null || end <= T.end) continue;
        if (end <= flameEnd + T.tail && end <= T.longest) continue;
        out.push({
            role: x.role,
            what: `${x.layerId} lasts until ${round(end)} s (it emits for ${round(x.measure.durationSec)} s), ${round(end - flameEnd)} s after the main flame ends at ${round(flameEnd)} s: a one-shot's tail outlives the fire by 0.5–1.5 s and is over by about ${T.longest} s (duration down, or lifetime down)`,
        });
    }
    return out;
}

/**
 * Where code puts the layers around the main flame (F, W, H as in layoutFlags; spans as the layers show, visible.ts).
 * Bands are where a layer may sit; outside one, placeLayers moves or scales it to the target. Set on 16 fires a Codex
 * picture review scored (2026-12-10): glows under or over the foot, smoke covering the body or floating apart, embers
 * below the foot were its layout faults. Hypotheses, not laws: a request may ask for something else.
 */
export const LAYOUT = {
    smoke: { width: [0, 1.6], widthTarget: 1.3, top: 2.2, heightTarget: 1.5, bottom: [0.45, 0.9], bottomTarget: 0.7 },
    glow: { width: [0.5, 1.6], widthTarget: 1, mid: [0.1, 0.5], midTarget: 0.25 },
    embers: { bottom: [-0.1, 0.4], bottomTarget: 0.05, top: 1 },
    /** knowledge layer.flash, fire.flash-size: 0.8–1.2 × 2R, as wide as the mass it announces. */
    flash: { width: [0.6, 1.5], widthTarget: 1 },
    /** knowledge layer.shockwave: it reaches about R, the edge of the blast: no narrower than the flame. */
    shockwave: { width: [0.9, 2.5] },
} as const;

/** A move or scale placeLayers makes, and why. */
export interface Placing {
    layerId: string;
    scale: number;
    offsetY: number;
    why: string;
}

/**
 * Code places glow, smoke, embers and sparks on the main flame by its numbers (LAYOUT; a blast's on its centre, BLAST), instead of asking a model for
 * an offsetY: on 16 fires the compare model left 9 of them with layout flags after two rounds. Each layer is judged
 * alone (its own spans, scale about its source's origin, then offset); a layer inside its bands is left as it is.
 * Layers in keep (the main flame's source, edited layers) are not moved. Smoke and glow are only scaled to their
 * width/height bands; embers and sparks only moved (how high they rise is speed and lifetime: left to the model).
 */
export function placeLayers(list: Measured[], keep: Set<string> = new Set(), kind?: Blueprint["kind"]): Placing[] {
    const core = byRole(list).find((r) => r.role === "energy-core");
    if (!core) return [];
    const [W, B, H] = [core.widthM, core.bottomM, core.topM - core.bottomM];
    if (!(W > 0 && H > 0)) return [];
    // A blast drawn all round its source: bands and targets on its centre C (BLAST), not on its bottom edge.
    const C = blastCentre(B, core.topM, kind);
    const band = (rel: readonly [number, number]) => [C! + rel[0], C! + rel[1]] as const;
    const smokeBand = C == null ? LAYOUT.smoke.bottom : band(BLAST.smoke.bottom), smokeAt = C ?? LAYOUT.smoke.bottomTarget;
    const glowBand = C == null ? LAYOUT.glow.mid : band([-BLAST.glow.mid, BLAST.glow.mid]), glowAt = C ?? LAYOUT.glow.midTarget;
    const emberBand = C == null ? LAYOUT.embers.bottom : band(BLAST.embers.bottom), emberAt = C ?? LAYOUT.embers.bottomTarget;
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    const out: Placing[] = [];
    for (const l of list) {
        if (keep.has(l.layerId) || !["smoke", "glow", "embers", "sparks"].includes(l.role)) continue;
        const b = l.measure.bounds, w0 = l.measure.width, h0 = b.y[1] - b.y[0];
        if (!(w0 > 0 && h0 > 0)) continue;
        let s = l.scale, dy = l.offset[1] ?? 0;
        const span = () => [(b.y[0] * s + dy - B) / H, (b.y[1] * s + dy - B) / H];
        const notes: string[] = [];
        if (l.role === "smoke") {
            // Placed from 0.7 H, smoke taller than 1.5 H reaches past 2.2 H: scale it down to 1.5 H (and to 1.3 W).
            const w = (w0 * s) / W, h = (h0 * s) / H;
            const kW = w > LAYOUT.smoke.width[1] ? LAYOUT.smoke.widthTarget / w : 1;
            const kH = h > LAYOUT.smoke.top - smokeAt ? LAYOUT.smoke.heightTarget / h : 1;
            const k = Math.min(kW, kH);
            if (k < 1) {
                notes.push(`${kW <= kH ? `width ${round(w)} W` : `height ${round(h)} H`} → ×${round(k)} scale`);
                s *= k;
            }
            const [bottom] = span();
            if (bottom < smokeBand[0] || bottom > smokeBand[1] || notes.length) {
                const to = B + smokeAt * H - b.y[0] * s;
                if (Math.abs(to - dy) > 1e-3) notes.push(`starts ${round(bottom)} H → ${smokeAt} H`);
                dy = to;
            }
        } else if (l.role === "glow") {
            const w = (w0 * s) / W;
            if (w < LAYOUT.glow.width[0] || w > LAYOUT.glow.width[1]) {
                const k = (LAYOUT.glow.widthTarget * W) / (w0 * s);
                notes.push(`width ${round(w)} W → ${LAYOUT.glow.widthTarget} W (×${round(k)} scale)`);
                s *= k;
            }
            const [lo, hi] = span();
            const mid = (lo + hi) / 2;
            if (mid < glowBand[0] || mid > glowBand[1] || notes.length) {
                const to = B + glowAt * H - ((b.y[0] + b.y[1]) / 2) * s;
                if (Math.abs(to - dy) > 1e-3) notes.push(`middle ${round(mid)} H → ${glowAt} H`);
                dy = to;
            }
        } else if (C != null && -b.y[0] / h0 >= BLAST.centre[0] && -b.y[0] / h0 <= BLAST.centre[1]) {
            // Drawn all round its own source (sparks bursting outward): that source on the blast's centre.
            const at = (dy - B) / H;
            if (Math.abs(at - C) > BLAST.embers.source) {
                dy = B + C * H;
                notes.push(`its source ${round(at)} H → ${C} H (the blast's centre)`);
            }
        } else {
            const [bottom] = span();
            if (bottom < emberBand[0] || bottom > emberBand[1]) {
                dy = B + emberAt * H - b.y[0] * s;
                notes.push(`starts ${round(bottom)} H → ${emberAt} H${C != null ? " (the blast's centre)" : ""}`);
            }
        }
        if (notes.length) out.push({ layerId: l.layerId, scale: r3(s), offsetY: r3(dy), why: `${l.role}: ${notes.join(", ")}` });
    }
    return out;
}

/**
 * How the prompts say where the layers go, by the main flame's shape (blastCentre): on a standing flame's foot, or on
 * a blast's centre. where: what the model aims for; code: where placeLayers puts what is still off.
 */
export function placeWords(C: number | null): { where: string; code: string; spans: string } {
    if (C == null)
        return {
            where: "a glow centred over the flame's foot, not under it; embers and sparks starting at the foot and rising along and above the flame; smoke from the flame's upper part",
            code: `glow's middle at ${LAYOUT.glow.midTarget} H and about ${LAYOUT.glow.widthTarget} W wide; smoke from ${LAYOUT.smoke.bottomTarget} H, at most ${LAYOUT.smoke.widthTarget} W wide and ${LAYOUT.smoke.heightTarget} H tall; embers and sparks from the foot`,
            spans: "spans counted from its foot, 0 H, to its top, 1 H",
        };
    return {
        where: `the main flame is a blast drawn all round its source, its centre at y 0 m (${C} H up from its bottom edge), not a flame standing on a foot, so its bottom edge is no foot: a glow centred on the centre; sparks that burst all round with their source on the centre; sparks and embers that rise starting at the centre and rising above it; smoke from the centre up`,
        code: `glow's middle on the centre and about ${LAYOUT.glow.widthTarget} W wide; smoke from the centre, at most ${LAYOUT.smoke.widthTarget} W wide and ${LAYOUT.smoke.heightTarget} H tall; embers and sparks from the centre`,
        spans: `spans counted from its bottom edge, 0 H, to its top, 1 H; it is a blast drawn all round its source, the centre, at ${C} H`,
    };
}

/** A role row in a line. */
export function rowText(r: RoleRow): string {
    return `${r.layers} layer(s), particle ${r.particleM} m, ${r.speedMps} m/s, life ${r.lifetimeSec.join("–")} s, ${r.alive} alive, spans ${r.bottomM}→${r.topM} m`;
}

/**
 * The result per role, one line each, and next to the main flame: particle size in F, width in W, where it spans in H
 * from the flame's foot (see layoutFlags).
 */
export function resultLines(got: RoleRow[]): string[] {
    const core = got.find((r) => r.role === "energy-core");
    const H = core ? core.topM - core.bottomM : 0;
    return got.map((r) => {
        if (!core || !(core.particleM > 0 && core.widthM > 0 && H > 0)) return `${r.role}: ${rowText(r)}`;
        const at = (y: number) => round((y - core.bottomM) / H);
        return `${r.role}: ${rowText(r)}, width ${r.widthM} m; particle ${round(r.particleM / core.particleM)} F, width ${round(r.widthM / core.widthM)} W, spans ${at(r.bottomM)}→${at(r.topM)} H`;
    });
}

// ---- pictures and the compare call -----------------------------------------------------------------------------------

/** A picture of the result (layerlib.html still mode) at a moment. */
async function picture(o: { base: string; result: AssembledRecipe; dir: string; t: number; say: (s: string) => void }) {
    // The result as a file the dev server serves (public/layerlib/runs/…), for layerlib.html ?file=.
    const file = join(o.dir, "candidate.json");
    mkdirSync(o.dir, { recursive: true });
    writeFileSync(file, JSON.stringify({ format: ASSEMBLED_FORMAT, ...o.result }, null, 2) + "\n");
    const url = "/" + relative(join(OUT, ".."), file).split("\\").join("/");
    const shots = [{ query: `file=${encodeURIComponent(url)}`, t: o.t, file: join(o.dir, "got.png") }];
    const r = await takeShots({ base: o.base, shots, size: [560, 560], say: o.say });
    return r.every((x) => x.ok) ? shots.map((s) => s.file) : null;
}

function comparePrompt(o: { request: string; bp: Blueprint; layers: CompareLayer[]; table: string[]; flags: Difference[]; pictured: boolean; library: LayerCard[]; centre: number | null }): string {
    const place = placeWords(o.centre);
    const lim = (k: keyof typeof TUNE_LIMITS) => TUNE_LIMITS[k].join("–");
    const lib = o.library.map((c) => ({ id: c.id, source: c.sourceName, role: c.tags!.role, style: c.tags!.style, shape: c.tags!.shape, colorsNow: c.tags!.colors, description: c.tags!.description, loop: c.measure.loop }));
    return `A particle effect was assembled from library layers of several source effects for a request. The blueprint
below is what it should be (from the request and the knowledge base): the effect's look, and per slot the job and
look of its layer. Check the result against the blueprint and fix what is off.

## Request

${o.request}

## Blueprint

${JSON.stringify(o.bp, null, 1)}

## The result

${o.pictured ? "The picture is the result as it plays, at a moment when it is in full swing." : "No picture this time: judge by the numbers."}

Numbers per role (measured by code, after scale, offset and tune; next to the main flame: F its particle size, W its
width, H its height, ${place.spans}):

${o.table.join("\n")}

Code's flags (a required slot no layer serves, a layer no slot asks for, a layer that sits apart from the flame or
swamps it):

${o.flags.length ? o.flags.map((d) => `- ${d.role}: ${d.what}`).join("\n") : "(none)"}

Its layers:

${JSON.stringify(o.layers, null, 1)}

## What counts as a fault (knowledge base)

${entries(COMPARE_ENTRIES)}

## Your job

1. diffs: only the faults, where the result is off the blueprint (from the picture, the numbers and the flags); []
   when there are none. The picture is one random moment: where single particles sit in it, and the order of the
   layers, are never faults. Look at: the effect's look (silhouette, shape, motion), each slot's layer against that slot's
   look and job, proportions between layers (the knowledge's: smoke 2–3.5 F, glow about 1.1 F, embers small…),
   where each layer draws, colours against the blueprint's (${o.bp.colors.join(", ") || "natural ones"}), and
   whether the layers sit together as one effect in one style. Each field is terse English, at most about 12 words,
   no restating of numbers: aspect (what is off), expected (what the blueprint asks), got (what the result shows),
   cause (which layer and setting makes it), fix (what to change; "" when the available fields cannot fix it).
   Every flag of code is a fault: put it in diffs and fix it with the change it names, unless the request asks for
   exactly that. The layers come from different source effects on purpose: that is not a fault. A colour that is off is fixed
   with that layer's recolorTo, never by swapping a layer that fits in shape and style.
${o.layers.some((l) => l.edited) ? `   A layer marked edited (${o.layers.filter((l) => l.edited).map((l) => l.layerId).join(", ")}) was changed by the user on its own: its colour,
   texture, shader, motion and size are what the user asked for. Any difference it makes is not a fault: leave it
   out. Keep it in layers as it is (same layerId); do not swap it, drop it or add another layer of its role to
   make up for it.
` : ""}2. verdict: close when diffs is empty, else off.
3. layers: the revised effect, every layer (keep, drop or add library layers by id; swap a layer only for one that
   matches its slot's look better): layerId, scale (the main flame's source's layers share one scale), offsetY
   (metres, moves the scaled layer up (+) or down (−) to sit with the flame: ${place.where}; the layer's current
   offsetY to keep it; the flame's own layers
   0; code then places glow, smoke, embers and sparks that are still off by the numbers), tune (layers of one source and one role share lifetime, speed, size, rate, gravityUp and recolour: code
   copies the main flame layer's, or the group's first, onto the rest, except a relay's lifetime and rate: a layer
   that renews one quad each cycle keeps them at 1, or it blinks; every
   value; 1, 0, [1, 1, 1] and "" mean as it is; lifetime ${lim("lifetime")}, duration ${lim("duration")} (× the cycle: how
   long a rate layer emits; not held to ×0.5–2), speed ${lim("speed")}, size ${lim("size")}, rate
   ${lim("rate")}, gravityUp ${lim("gravityUp")}, opacity ${lim("opacity")}, tint ${lim("tint")} each, held within ×0.5–2 by code;
   loop: keep (the cycle it has now: emitMode), once (one cycle, then it ends) or loop (repeats); the preview replays
   an effect only once every layer has ended;
   recolorTo: the colour the layer should show as #RRGGBB (code turns it there from colorNow, the colour it shows in
   the library, texture included); colorShown is the colour it shows in the result now, after its recolour; "" keeps
   that colour: answer "" for every layer whose colour is not a fault, never colorNow back; a recolorTo sets the
   lightness too, so give it as light or dark as the layer should look; brightness ${lim("brightness")}, × on top of it), why
   (English, a few words; "" when unchanged). Only change what a diff's fix names.
4. note (English, one short sentence, "" when verdict is close): the main fix.

## Library (to add or swap a layer)

${JSON.stringify(lib)}
`;
}

/** A layer as the compare step sees it. */
export interface CompareLayer {
    layerId: string;
    /** Edited by the user on its own (edit-turn.ts): its look is asked for. */
    edited?: boolean;
    /** The blueprint slot it was picked for. */
    slot: string;
    role: string;
    source: string;
    scale: number;
    /** Vertical move of the scaled layer (m). */
    offsetY: number;
    tune: Tune;
    /** How it emits and whether it loops now, its tune's loop included (roles.ts emitMode; not for an edited layer). */
    emitMode?: string;
    /** The colour the layer shows in the library, before any recolour (colour.ts; not for an edited layer). */
    colorNow?: string;
    /** The colour it shows in the result, after its recolour (colour.ts shownColour; not for an edited layer). */
    colorShown?: string;
    why: string;
}

export interface CompareAnswer {
    verdict: "close" | "off";
    diffs: { aspect: string; expected: string; got: string; cause: string; fix: string }[];
    layers: { layerId: string; scale: number; offsetY: number; tune: TuneAnswer; why: string }[];
    note: string;
}

/** The compare call: a picture (when a dev server is given), the numbers and code's flags → faults and a revised layer list. */
export async function compare(o: {
    request: string;
    bp: Blueprint;
    result: AssembledRecipe;
    layers: CompareLayer[];
    got: RoleRow[];
    /** Flags code found beyond slots and layout (a one-shot that never ends: assemble.ts endlessLayers). */
    extraFlags?: Difference[];
    cards: LayerCard[];
    base?: string;
    runDir: string;
    dir: string;
    say: (s: string) => void;
}): Promise<{ answer: CompareAnswer; table: string[]; flags: Difference[]; pictures: string[] | null; ms: number }> {
    const table = resultLines(o.got);
    const core = o.got.find((r) => r.role === "energy-core");
    const flags = [...slotFlags(o.bp, o.layers), ...layoutFlags(o.got, o.bp.kind), ...(o.extraFlags ?? [])];
    const main = o.cards.find((c) => c.id === (o.layers.find((l) => l.slot === "energy-core") ?? o.layers[0]).layerId);
    const t = main ? shotTime(main.measure) : 1.5;
    let pics: string[] | null = null;
    if (o.base) {
        try {
            pics = await picture({ base: o.base, result: o.result, dir: o.runDir, t, say: o.say });
        } catch (e) {
            o.say(`pictures: ${(e as Error).message}`);
        }
    }
    const r = await callModel({
        prompt: comparePrompt({ request: o.request, bp: o.bp, layers: o.layers, table, flags, pictured: !!pics, library: o.cards, centre: core ? blastCentre(core.bottomM, core.topM, o.bp.kind) : null }),
        schema: COMPARE_SCHEMA,
        images: pics ?? undefined,
        dir: join(o.dir, "compare"),
        model: VIBE_MODEL,
    });
    if (r.error) throw new Error(`model (compare): ${r.error} (see ${o.dir})`);
    return { answer: r.value as CompareAnswer, table, flags, pictures: pics, ms: r.ms };
}
