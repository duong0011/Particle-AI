// Assemble step (the Vibe pipeline, pickLayers): the model reads the request into a blueprint (expect.ts) with the
// knowledge base: the effect's look and the layers it needs, each with the look its layer should have; it takes, for
// every slot, the library layer that matches it best, from any source effect, as it is, with a scale (cards.json); it
// fits them to each other and to the request (tune.ts: lifetime, speed, size, rate, gravity, opacity, tint, colour;
// each layer keeps its look); then the result is measured and pictured, checked against the blueprint, and the model
// names the cause of each fault and fixes it (expect.ts compare). No library effect is a template. Code checks every
// answer, measures every tuned layer again (same headless run as split) and writes the recipe of the new effect:
// pointers to the layers, their placement and tune, never effect data (assembled/<name>.json, listed in
// assembled/index.json). The viewer and the shots query the layers from the Particles Library and compose them
// (layers.ts composeLayers).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VIBE_MODEL, callModel } from "./model";
import { API, ASSEMBLED, ROOT, RUNS, SHOTS } from "./paths";
import { shotTime, takeShots } from "./shots";
import { Library } from "./library";
import { measurePack, measureTuned, readCards } from "./split";
import { loadPackFile } from "./edit-turn";
import { composeLayers, loopingLayers, slug, type LayerEdit } from "./layers";
import { emitMode, relaysCycle, roleKnowledge, type Role } from "./roles";
import { TUNE_LIMITS, checkTune, type Tune } from "./tune";
import { hexToRgb, layerColour, recolourTo, shownColour } from "./colour";
import { visibleMeasure } from "./visible";
import { WHITE_LIMIT, calmStep, pictureWhite, wantsWhite } from "./light";
import { generateLayers, type Generate } from "./missing";
import { blastCentre, byRole, compare, directionFits, directionFlags, flowWords, layoutFlags, longTailFlags, looks, mainFlames, placeLayers, placeWords, makeBlueprint, numbers, resultLines, seededOrder, slotFlags, styleFits, type Blueprint, type CompareAnswer, type CompareLayer, type Measured, type RoleRow } from "./expect";
import { ASSEMBLED_FORMAT, type AssembledLayers, type AssembledRecipe, type LayerCard, type LayerMeasure } from "./types";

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
    const m = visibleMeasure(c.measure, c);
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
    blueprint?: Blueprint;
}

const TUNE_SCHEMA = "schemas/layerlib-tune.schema.json";
/**
 * A tune as the model answers it (tune and compare schemas): the particle-system values, and the colour the layer
 * should show (recolorTo, "" keeps it) with a brightness; code works out the recolour (colour.ts recolourTo).
 * hue / saturation ride along only when code passes a layer's earlier recolour back (keepThroughCompare).
 */
/** A tune's loop as the model answers it (keep when the tune leaves the layer's cycle as it is). */
export const loopAnswer = (t: Tune | undefined): LoopAnswer => (t?.loop === undefined ? "keep" : t.loop ? "loop" : "once");
/** A layer's cycle as the model answers it: keep (as it is), once (one cycle, then it ends), loop (repeats). */
export type LoopAnswer = "keep" | "once" | "loop";
export type TuneAnswer = Required<Omit<Tune, "hue" | "saturation" | "loop">> & { recolorTo: string; loop: LoopAnswer } & Pick<Tune, "hue" | "saturation">;
/** A tune that changes nothing (what compare answers for a layer taken as it is). */
const NEUTRAL_TUNE: TuneAnswer = { lifetime: 1, duration: 1, speed: 1, size: 1, rate: 1, opacity: 1, tint: [1, 1, 1], gravityUp: 0, brightness: 1, recolorTo: "", loop: "keep" };


/** Sizes of a layer, in metres at scale 1: what is drawn (bounds) and one particle. */
function sizes(c: LayerCard) {
    const m = visibleMeasure(c.measure, c);
    const r2 = (v: number) => Math.round(v * 100) / 100;
    return { heightM: r2(m.height), widthM: r2(m.width), particleM: r2(m.meanSize) };
}

/**
 * Pick: the main flame (chosen by the blueprint's look among the library's flames), then for every other slot the
 * library layer that best matches the slot's look, from any source, as it is, with a scale. Colour variants of one
 * look are listed once (recolour covers colour).
 */
export function pickPrompt(request: string, cards: LayerCard[], bp: Blueprint, previous?: Previous): string {
    const all = mainFlames(cards);
    // One colour variant of each look, from every source: one without a flame (a confetti burst) is a candidate too.
    const shown = new Set(looks(cards).map((v) => v[0][0].psId));
    const wantsFlame = bp.slots.some((s) => s.role === "energy-core");
    // Candidates in a style that clashes with the blueprint's are left out (kept when none fits), and every list is
    // in the request's own order (seededOrder): the model leans to the first of close candidates.
    const fitting = <T extends { style: string }>(l: T[]) => (l.some((x) => styleFits(bp.style, x.style)) ? l.filter((x) => styleFits(bp.style, x.style)) : l);
    // A slot's own role list holds only layers that travel the way the slot wants (directionFits), kept whole when none
    // does; layers of other roles stay (a close role may serve a slot) with their flow, and the pick is checked after.
    const wants = (role: string) => bp.slots.find((s) => s.role === role)?.direction;
    const flowById = new Map(cards.map((c) => [c.id, c.measure.flow]));
    const heading = <T extends { id?: string; layer?: string }>(role: string, l: T[]) => {
        const ok = l.filter((x) => directionFits(wants(role), flowById.get((x.id ?? x.layer)!)));
        return ok.length ? ok : l;
    };
    const flames = seededOrder(heading("energy-core", fitting(all)), request);
    const byRoleAll: Record<string, { id: string; style: string }[]> = {};
    for (const c of cards.filter((x) => shown.has(x.psId))) {
        const t = c.tags!;
        (byRoleAll[t.role] ??= []).push({ id: c.id, source: c.sourceName, style: t.style, shape: t.shape, motion: t.motion, flow: flowWords(c.measure.flow), description: t.description, colorsNow: t.colors, loop: c.measure.loop, ...sizes(c) } as { id: string; style: string });
    }
    const byRoleLib = Object.fromEntries(Object.entries(byRoleAll).map(([role, l]) => [role, seededOrder(heading(role, fitting(l)), `${request}|${role}`)]));
    // Per slot with a direction: the library layers (any role) that travel that way, or none.
    const directed = bp.slots.filter((s) => s.direction && s.direction !== "any");
    const directionLines = directed.map((s) => {
        const ids = Object.values(byRoleLib).flat().filter((x) => { const f = flowById.get(x.id); return f && f.label !== "still" && directionFits(s.direction, f); }).map((x) => x.id);
        return `- ${s.role} wants ${s.direction}: ${ids.length ? ids.join(", ") : "no layer of the library travels that way: pick the closest by everything else and list the slot in generate (its why: the direction)"}`;
    });
    const libCount = Object.values(byRoleLib).reduce((n, l) => n + l.length, 0);
    return `Build a particle effect for the request below by putting library layers together. Each layer is one particle
system cut out of an effect the team likes, used exactly as it is (look, shader, material, particles); here you only
choose layers and give each a scale (uniform: 2 = twice as big, particles and all). A later step may tune them.

The blueprint says what the effect needs (from the request and the knowledge base): its kind, style, look,
colours, height, and its slots: the layers it needs, each with its job and the look it should have. Choose a layer
for each slot by that look, from the whole library: the layers of different source effects are put together into
one effect. Where a layer comes from does not matter, and no source is a template to copy.

Colour does not decide the pick. A later step recolours any layer (hue, saturation and brightness of everything it
draws, texture included) to the blueprint's colours, so a blue fire can be built from orange fire layers; colorsNow
is only what a layer shows before that step. Nor does a source's name: read shape, motion and description.

Direction does decide it. Each layer's flow is measured, not written: where its particles travel (falls, rises,
spreads every way, sideways, still), how far, and how many go each way. A slot with a direction (the blueprint's
direction, and "Direction" below) takes only a layer whose flow goes that way: rain that rises is not rain, however
much its drops look like rain. A still layer goes no way (its texture may draw the motion, as most flame sprites do),
so it may serve a slot whose motion it draws. No step after this one can turn a layer round. Nor
does a shared word: tags are a few words written for each layer on its own, so a candidate is not closer because its
tags happen to use the blueprint's word (curl, hooked, wisps); picture what each one draws and how it moves, and
compare that. The lists are in no particular order, and hold only layers whose style can sit with the blueprint's.

${wantsFlame ? "" : `0. This effect has no flame: the blueprint has no energy-core slot. Skip step 1; the main part is the slot the
   blueprint's look describes, chosen as in step 2.
`}1. Main flame (energy-core). Take the flame ("Main flames" below) that looks most like the blueprint's look and the
   energy-core slot's look: first its silhouette, the shape of its tongues and its motion, then its style, then kind
   (it loops for a sustained effect). The request's character words (elegant, calm, powerful, wild, natural…) weigh
   here as much as the blueprint's wording. Its layer, and its alsoCore layer when the look wants a back and a front
   flame, fill energy-core. Its why names the closest other flame and what in the request, not its colours, puts this
   one ahead.
2. Every other slot: compare that slot's candidates in "Library by role" across all sources and take the one whose
   shape, motion and size best match the slot's look and job, in a style that sits with the main flame. A layer of
   the main flame's own source is one candidate among the others, never the default. A layer of a close role may
   serve a slot when it matches its look better (glints or embers for sparks). Each layer's why says what it adds
   and why this one over the other candidates.
3. Scales. The main flame's layers share one scale, chosen so the flame is about the blueprint's heightM tall
   (heightM, widthM and particleM are each layer's sizes at scale 1). Every other layer gets the scale that fits it
   to the main flame as its slot's look says: its particles next to the flame's (smoke and glow larger, embers and
   sparks small) and its height within the effect.
4. A required slot left empty goes in missing with why.
5. Layers the library lacks (generate). When no candidate draws what a slot's look asks, by its shape (petals,
   leaves, hearts, raindrops, coins…) or its motion (drifting down and swaying, orbiting…), do not settle for a
   stand-in quietly: still pick, in layers, the candidate that emits and moves most like the slot (rate or burst,
   direction, speed, spread, how many alive), and list that slot in generate: slot, layerId (that layer: the frame a
   later step rebuilds), look (English, for the artist who builds it: what one particle draws, how it moves, its
   size next to the others, density, colours), why (what no candidate has). The later step makes a new texture,
   shader and material for it and sets its particle settings. Colour is never a reason (recolour does that), nor a
   look a candidate already has. At most ${MAX_GENERATE}, the slots that matter most to the request first; [] when the library
   has what the effect needs.

Answer: name (short slug, a-z 0-9 -), summary (one sentence, English, what the effect looks like; no sizes),
layers (slot: the slot's role; layerId; scale; why: English, short), missing (English; "" if nothing),
generate (as in step 5; [] if nothing).

## Blueprint

${JSON.stringify(bp, null, 1)}

## Main flames (the library's flames: one per look, with its colour variants)

${JSON.stringify(flames, null, 1)}

## Library by role (${libCount} layers; one colour variant of each look)

${Object.entries(byRoleLib)
    .map(([role, l]) => `### ${role}\n\n${JSON.stringify(l)}`)
    .join("\n\n")}
${directionLines.length ? `
## Direction (layers that travel the way each slot wants, by their measured flow)

${directionLines.join("\n")}
` : ""}
${previous ? `## Conversation so far

Earlier requests, oldest first:
${previous.requests.map((r, i) => `${i + 1}. ${r}`).join("\n")}

The current effect (the answer to the last of them): ${JSON.stringify(previous.layers.map((l) => ({ layerId: l.layerId, scale: l.scale, ...(l.edit ? { editedByUser: l.edit.summary } : {}) })))}

The request below continues this conversation. Unless it asks for a new effect, change the current effect as
asked (add, drop or swap layers, or change their scale), keep everything else, and answer the whole layer list.${previous.layers.some((l) => l.edit) ? `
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
    offsetY?: number;
    tune?: Tune;
}

/**
 * Tune: per picked layer, its numbers once scaled, its slot's job and look (blueprint) and its role's knowledge; the
 * model fits the layers to each other and to the request (scale, a few multipliers, colour). Each layer was picked
 * for its look, so code holds its lifetime, speed, size and rate within ×0.5–2.
 */
function tunePrompt(request: string, picked: Picked[], cards: LayerCard[], bp: Blueprint, atScale: Map<string, LayerMeasure> = new Map()): string {
    const knowledge = roleKnowledge(ROOT);
    const roles = [...new Set(picked.map((l) => cards.find((c) => c.id === l.layerId)!.tags!.role as Role))];
    const rows = picked.map((l) => {
        const c = cards.find((x) => x.id === l.layerId)!;
        const slot = bp.slots.find((s) => s.role === l.need);
        return {
            layerId: l.layerId,
            need: l.need,
            ...(slot ? { slotJob: slot.job, slotLook: slot.look ?? "" } : {}),
            role: c.tags!.role,
            source: c.sourceName,
            emitMode: relaysCycle(c) ? `${emitMode(c, l.tune?.loop)}, relay: one quad born as the last dies, each cycle` : emitMode(c, l.tune?.loop),
            blend: c.blend,
            colors: c.tags!.colors,
            colorNow: layerColour(c.id)?.hex ?? "unknown",
            scale: l.scale,
            offsetY: l.offsetY ?? 0,
            tune: l.tune ?? {},
            scaled: numbers(visibleMeasure(atScale.get(l.layerId) ?? c.measure, c), l.scale),
        };
    });
    const colors = bp.colors;
    const lim = (k: keyof typeof TUNE_LIMITS) => TUNE_LIMITS[k].join("–");
    // Where the layers go: on a standing flame's foot or on a blast's centre (expect.ts blastCentre).
    const flame = rows.filter((r) => r.role === "energy-core");
    const place = placeWords(
        flame.length ? blastCentre(Math.min(...flame.map((r) => r.scaled.bottomM + r.offsetY)), Math.max(...flame.map((r) => r.scaled.topM + r.offsetY)), bp.kind) : null
    );
    return `A particle effect was put together from library layers of several source effects for this request:

${request}

Each layer is a Unity particle system used with its own texture, material and shader, picked for its slot because
its shape and motion match the slot's look. Now make them one effect. Below: the blueprint (what the effect should
be), and each layer's slot (its job and look), its measured numbers once scaled (metres, m/s, seconds; alive =
particles alive at once; opacity = mean particle opacity; bottomM/topM = where it draws) and the tune it already
has (from an earlier turn).

## Blueprint

kind ${bp.kind}, style ${bp.style}, look: ${bp.look ?? "(not given)"}; about ${bp.heightM} m tall.

## Layers

${JSON.stringify(rows, null, 1)}

## What the knowledge base says each role does

F is the flame's size: the particle size of the main flame (role energy-core) once scaled. The entries are written
for building layers from scratch in this project's recipe format: use them for proportions between layers (smoke
2–3.5 F, glow about 1.1 F, embers small…), never to rebuild a layer's own motion: its own numbers are why it was
picked.

${roles.map((r) => `### ${r}\n\n${knowledge.get(r) ?? ""}`).join("\n\n")}

## Your job

1. Scales. The main flame's layers (need energy-core) keep one shared scale, with the flame about ${bp.heightM} m tall.
   Fit every other layer to the flame by its scale: its size next to the flame as its slot's look and the
   knowledge's proportions say (smoke no wider than about 1.2 times the flame, glow about as wide as the flame).
   Then its place, offsetY (metres, moves the scaled layer up + or down −; bottomM/topM above show where it draws
   now, before the move, and change with its scale, which works about its source at y 0): ${place.where}. The
   flame's own layers stay at 0. A layer already in place keeps its offsetY. After this step code places glow,
   smoke, embers and sparks by the flame's numbers when they are off (${place.code}), so spend your answer on size,
   motion and colour.
   Layers of one source that play one role (a flame's tongues and the sprite behind them) were made together: tune
   them as one. Code gives every such layer the lifetime, speed, size, rate, gravityUp and recolour of the main flame
   layer, or of the group's first layer; opacity, brightness and tint stay each layer's own. A layer whose emitMode
   says relay keeps its lifetime and rate as they are (code holds them at 1): it renews one quad each cycle, and any
   other value makes it blink off or pulse; tune its size, opacity, brightness and colour.
2. Tune only what the request or a slot's look asks that the layer does not already do ("thicker smoke", "slower
   embers"…), or what keeps a layer from sitting with the others. A layer that already does its slot's job stays as
   it is: every value 1, gravityUp 0, tint [1, 1, 1], loop keep. Tune multiplies the layer's own values:
   - lifetime ${lim("lifetime")} (× particle life; alive grows with it)
   - duration ${lim("duration")} (× the layer's cycle, durationSec: how long a rate layer keeps emitting, and a loop's
     period; endSec is when its last particle dies, null while it loops). Not held to 0.5–2: a source made to burn for
     5 s may need ×0.2 to sit in a short blast.
   - speed ${lim("speed")} (× start speed; travel ≈ speed × life)
   - size ${lim("size")} (× particle size; the emitter's area stays: use scale for the whole layer)
   - rate ${lim("rate")} (× particles emitted per second and per burst: density)
   - gravityUp ${lim("gravityUp")} m/s² (added upward pull: + rises, − falls)
   - opacity ${lim("opacity")} (× particle opacity)
   - tint [r, g, b] each ${lim("tint")} (× particle colour: it filters; it cannot turn an orange texture blue)
   - loop: keep, once or loop (the layer's cycle; emitMode says whether it loops now). once plays one cycle and ends
     (a burst fires once; a rate layer emits for its duration, then its particles live out); loop repeats the cycle;
     keep leaves it as it is. How the effect plays out over time is yours to decide from the blueprint's kind and the
     request. The preview replays an effect only once every layer has ended, so one looping layer in an effect that
     should end keeps it from ever replaying: its burst is seen once, on load.
   Steps stay between 0.5 and 2 (code holds them there): a layer was picked for its look, and scale is what fits it.
3. Recolour. Layers were picked for kind, shape and style, not colour. The effect's colours: ${colors.join(", ") || "the natural ones for the effect"}.
   colorNow is the colour each layer shows now (measured from its picture: texture, material and particle colour
   together). For every layer whose colorNow is not what its part of the effect should show (a flame body in the
   effect's main colour, a glow a lighter or softer shade of it, smoke grey or a dark shade, sparks and embers the
   hot or bright end), give recolorTo: the colour it should show, as #RRGGBB, light or dark as it should look. Code
   turns the layer to it (a hue shift, saturation and lightness on what its shader draws, so an orange texture turns
   blue and a dark glow turns pale pink; a grey layer is tinted). "" keeps the colour it has now (and a recolour it
   already has). brightness ${lim("brightness")} is × on top of that: 1 shows the recolorTo colour as given (or the
   layer as it is), above 1 brighter, below dimmer.

Answer every layer (same layerIds, same order) with scale, offsetY, tune (every value: recolorTo, brightness and the
nine above) and why: in English, what you changed and which words of the request, slot look or knowledge entry it
follows ("" if nothing changed). note: in English, one or two sentences on what changed in the whole effect ("" if
nothing).
`;
}

/** A recolorTo that names the layer's own library colour while the layer already carries a recolour (see cleanTune). */
export function echoesLibraryColour(recolorTo: string, own: string | undefined, kept?: Tune): boolean {
    return !!own && recolorTo.trim().toLowerCase() === own.toLowerCase() && !!kept && (kept.hue !== undefined || kept.saturation !== undefined || kept.tint !== undefined);
}

/**
 * The tune as the model answered it, without the values that mean "as it is", and checked. recolorTo becomes the
 * recolour code works out from the colour the layer shows (colour.ts); "" keeps the recolour the layer had (`kept`).
 */
export function cleanTune(t: TuneAnswer, layerId: string, kept?: Tune, neutralKeeps = false): { tune?: Tune; problems: string[]; notes: string[] } {
    const out: Tune = {};
    const notes: string[] = [];
    // neutralKeeps (compare): 1, 0 and [1, 1, 1] mean "as it is now", so the value the layer already has stays. Without
    // it, compare's untouched layers lost their tune: s-20261211-065303-be1a's snowflakes went from ×2 life, ×0.5 speed,
    // ×1.3 size and a pink tint back to the library's white flakes.
    const keep = <K extends keyof Tune>(k: K) => {
        if (neutralKeeps && kept?.[k] !== undefined) out[k] = kept[k];
    };
    for (const k of ["lifetime", "duration", "speed", "size", "rate", "opacity", "brightness"] as const) {
        if (t[k] !== undefined && Math.abs(t[k] - 1) > 1e-3) out[k] = t[k];
        else keep(k);
    }
    if (Math.abs(t.gravityUp) > 1e-3) out.gravityUp = t.gravityUp;
    else keep("gravityUp");
    if (t.tint.some((v) => Math.abs(v - 1) > 1e-3)) out.tint = t.tint as [number, number, number];
    else if (!t.recolorTo.trim()) keep("tint");
    // keep (or an answer without loop) keeps the cycle the layer has now, an earlier answer's included.
    const loop = t.loop === "once" ? false : t.loop === "loop" ? true : kept?.loop;
    if (loop !== undefined) out.loop = loop;
    // A recolorTo that is the layer's own library colour, on a layer already recoloured, is the model copying colorNow
    // back: it means "as it is", not "undo the recolour" (compare did that to a purple fire's flame, turning it blue).
    const echo = echoesLibraryColour(t.recolorTo, layerColour(layerId)?.hex, kept);
    if (echo) notes.push(`${layerId}: recolorTo ${t.recolorTo} is the layer's own colour; keeping the recoloured one`);
    // A recolorTo that is no colour ("#", "pink") keeps the colour the layer has, as "" does: dropping its recolour
    // would turn it back to its library colour (a torch's grey smoke went blue).
    const bad = !!t.recolorTo.trim() && !hexToRgb(t.recolorTo);
    if (bad) notes.push(`${layerId}: recolorTo "${t.recolorTo}" is not a #RRGGBB colour; keeping the current colour`);
    if (t.recolorTo.trim() && !echo && !bad) {
        const r = recolourTo(layerColour(layerId), t.recolorTo);
        notes.push(...r.problems.map((p) => `${layerId}: ${p}`));
        // recolorTo brings its own lightness (colour.ts): the model's brightness is a change on top of that colour.
        const { brightness: lift, ...colour } = r.tune;
        Object.assign(out, colour);
        const b = (lift ?? 1) * (Math.abs(t.brightness - 1) > 1e-3 ? t.brightness : 1);
        const [lo, hi] = TUNE_LIMITS.brightness;
        if (Math.abs(b - 1) > 1e-3) out.brightness = Math.round(Math.min(hi, Math.max(lo, b)) * 100) / 100;
        else delete out.brightness;
    } else {
        const was = { hue: t.hue ?? kept?.hue, saturation: t.saturation ?? kept?.saturation };
        if (was.hue) out.hue = was.hue;
        if (was.saturation !== undefined && was.saturation !== 1) out.saturation = was.saturation;
    }
    const problems = checkTune(out);
    return problems.length ? { problems, notes } : { tune: Object.keys(out).length ? out : undefined, problems, notes };
}

/** A picked layer keeps its look: lifetime, speed, size and rate stay within ×0.5–2 (scale is what fits it). */
export const LOOK_STEP: [number, number] = [0.5, 2];

/** Holds a layer's tune within LOOK_STEP; says what it changed. */
export function holdLook(tune: Tune | undefined): { tune?: Tune; held: string[] } {
    if (!tune) return { held: [] };
    const out = { ...tune };
    const held: string[] = [];
    for (const k of ["lifetime", "speed", "size", "rate"] as const) {
        const v = out[k];
        if (v === undefined) continue;
        const c = Math.min(LOOK_STEP[1], Math.max(LOOK_STEP[0], v));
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
    /** The main flame's source: its layers share one scale. Not an expectation: the blueprint is. */
    mainFlame: { psId: string; name: string };
    verdict: "close" | "off";
    /** Share of lit pixels near white (light.ts) before and after calming the core, and the steps it took. */
    white?: { before: number; after: number | null; steps: number };
    /** How many compare calls it took (COMPARE_ROUNDS at most); verdict and pictures are the last one's. */
    rounds: number;
    before: string[];
    flags: string[];
    diffs: CompareAnswer["diffs"];
    note: string;
    after: string[];
    flagsAfter: string[];
    pictures: string[] | null;
}

type PickAnswer = { name: string; summary: string; layers: { slot: string; layerId: string; scale: number; offset?: number[]; why: string; tune?: Tune }[]; missing: string; generate?: Generate[] };
/** Slots rebuilt per turn: each is a coding agent's 2–6 minutes (missing.ts runs them side by side). */
export const MAX_GENERATE = 2;

/** The pick's generate list as code takes it: frames it picked, at most MAX_GENERATE, one per layer. */
export function takeGenerate(list: Generate[] | undefined, picked: { layerId: string }[]): { generate: Generate[]; problems: string[] } {
    const problems: string[] = [];
    const generate: Generate[] = [];
    for (const g of list ?? []) {
        if (!picked.some((l) => l.layerId === g.layerId)) problems.push(`pick: generate ${g.slot} names ${g.layerId}, not a picked layer`);
        else if (generate.some((x) => x.layerId === g.layerId)) problems.push(`pick: generate names ${g.layerId} twice`);
        else if (generate.length >= MAX_GENERATE) problems.push(`pick: generate ${g.slot} left out (at most ${MAX_GENERATE} per turn)`);
        else generate.push(g);
    }
    return { generate, problems };
}

/** What layers of one source and one role share: how they move, live, size, rise and their recolour. */
export const SHARED_TUNE: (keyof Tune)[] = ["lifetime", "duration", "speed", "size", "rate", "gravityUp", "hue", "saturation"];

/**
 * Layers of one source that play one role (Blue Fire's rising tongues and the large flame sprite behind them) were
 * made to go together: tuned apart, their timing and colour drift (tongues sped up and thinned out over an untouched
 * sprite read as two things). Each such group takes the shared values (SHARED_TUNE) of its lead: the main flame layer
 * if it is in the group, else the group's first layer that is not a relay. Opacity, brightness and tint stay each
 * layer's own; so do lifetime and rate of a relay (RELAY_HELD: tongues thinned to ×0.5 rate and ×1.8 life made Blue
 * Fire's BackgroundFire blink off 0.2 s every 2 s). An edited layer is left as it is. Returns a note per layer changed.
 */
export function shareSourceTune(layers: { layerId: string; tune?: Tune; edit?: unknown }[], of: (id: string) => { psId: string; role: string; relay?: boolean }, mainId?: string): string[] {
    const notes: string[] = [];
    const groups = new Map<string, typeof layers>();
    for (const l of layers) {
        if (l.edit) continue;
        const { psId, role } = of(l.layerId);
        const k = `${psId}/${role}`;
        groups.set(k, [...(groups.get(k) ?? []), l]);
    }
    for (const g of groups.values()) {
        if (g.length < 2) continue;
        const lead = g.find((l) => l.layerId === mainId) ?? g.find((l) => !of(l.layerId).relay) ?? g[0];
        for (const l of g) {
            if (l === lead) continue;
            const was = l.tune ?? {};
            const next: Tune = { ...was };
            const relay = of(l.layerId).relay;
            for (const k of SHARED_TUNE) {
                if (relay && RELAY_HELD.includes(k)) continue;
                const v = lead.tune?.[k];
                if (v === undefined) delete next[k];
                else (next as Record<string, unknown>)[k] = v;
            }
            const changed = SHARED_TUNE.filter((k) => JSON.stringify(was[k]) !== JSON.stringify(next[k]));
            if (!changed.length) continue;
            l.tune = Object.keys(next).length ? next : undefined;
            notes.push(`${l.layerId} follows ${lead.layerId} (same source, same role): ${changed.join(", ")}`);
        }
    }
    return notes;
}

/** What a relay (roles.ts relaysCycle: one quad born as the last dies, each cycle) keeps as it is: its loop's timing. */
export const RELAY_HELD: (keyof Tune)[] = ["lifetime", "rate", "duration"];

/**
 * A relay keeps its lifetime and rate at ×1 whoever set them (the model's tune or its group's lead): any other value
 * breaks the hand-over, and the layer blinks or pulses where its source holds steady. An edited layer is left as it
 * is. Returns a note per layer changed.
 */
export function holdRelay(layers: { layerId: string; tune?: Tune; edit?: unknown }[], relay: (id: string) => boolean): string[] {
    const notes: string[] = [];
    for (const l of layers) {
        if (l.edit || !l.tune || !relay(l.layerId)) continue;
        const dropped = RELAY_HELD.filter((k) => l.tune![k] !== undefined && l.tune![k] !== 1).map((k) => `${k} ×${l.tune![k]}`);
        const next: Tune = { ...l.tune };
        for (const k of RELAY_HELD) delete next[k];
        l.tune = Object.keys(next).length ? next : undefined;
        if (dropped.length) notes.push(`${l.layerId} relays one quad per cycle, keeping the loop's rhythm: dropped ${dropped.join(", ")}`);
    }
    return notes;
}

/**
 * Loops a tune broke: a looping layer that never empties in its source but has seconds with nothing alive once tuned
 * (measured from 1 s on, split.ts emptySec). sourceEmpty is the source's, measured again when its card predates it.
 */
export function loopGaps(rows: { layerId: string; loop: boolean; sourceEmpty: number; tunedEmpty: number | undefined }[]): string[] {
    return rows
        .filter((r) => r.loop && r.sourceEmpty === 0 && (r.tunedEmpty ?? 0) > 0)
        .map((r) => `${r.layerId}: loop has a gap after tune (${r.tunedEmpty} s with no particle in the 3 s measured), the layer will blink`);
}

/** Compare calls at most: one, and a second while code still flags the result. */
const COMPARE_ROUNDS = 2;

/** A layer's vertical move as tune and compare answer it (m), within reason. */
const MAX_OFFSET_Y = 10;

/**
 * The Vibe pipeline, four model calls in a row; no library effect is a template:
 *   blueprint (expect.ts)  the request + the knowledge's layer stacks → the effect's look and the slots it needs, each
 *                          with its job and the look its layer should have
 *   pick                   the main flame by the blueprint's look, then for every other slot the library layer that
 *                          matches its look best, from any source, with a scale; code keeps the main flame's source's
 *                          layers on one scale
 *   tune                   fits the layers to each other and to the request: scale, a few multipliers (code holds each
 *                          layer within ×0.5–2, it was picked for its look) and colour
 *   compare (expect.ts)    the result measured per role and pictured (with a dev server), checked against the
 *                          blueprint; the model names the cause of each fault and revises the layers; code applies it
 *                          and measures again
 * Code measures every tuned layer again, so what changed is told in numbers.
 */
export async function pickLayers(o: {
    request: string;
    previous?: Previous;
    dir: string;
    lib?: Library;
    base?: string;
    /**
     * The playground turn, where the missing step (missing.ts) publishes the layers it builds. Without it a slot the
     * library lacks keeps its stand-in (refine and the CLI assemble).
     */
    turn?: { session: string; n: number };
    say?: (s: string) => void;
}) {
    const say = o.say ?? (() => {});
    const cards = readCards().filter((c) => c.drawable && c.tags);
    if (!cards.length) throw new Error("no tagged layers: run split, shots and tag first");
    const lib = o.lib ?? new Library(API);
    const problems: string[] = [];
    let ms = 0;
    const card = (id: string) => cards.find((c) => c.id === id)!;

    say("reading the request …");
    const bp = await makeBlueprint({ request: o.request, previous: o.previous && { requests: o.previous.requests, blueprint: o.previous.blueprint }, dir: o.dir });
    ms += bp.ms;
    const blueprint = bp.blueprint;
    // A one-shot must end: a layer that still loops (most embers and smoke of the library come from burning fires) keeps
    // it from ever finishing. The model decides per layer (tune loop); code flags what still loops (endlessLayers).
    const oneShot = blueprint.kind === "one-shot";

    say("picking layers …");
    const pick = await callModel({ prompt: pickPrompt(o.request, cards, blueprint, o.previous), schema: SCHEMA, dir: join(o.dir, "pick"), model: VIBE_MODEL });
    ms += pick.ms;
    if (pick.error) throw new Error(`model (pick): ${pick.error} (see ${o.dir})`);
    const answer = pick.value as PickAnswer;
    answer.layers = answer.layers.filter((l) => {
        const ok = cards.some((c) => c.id === l.layerId) && l.scale > 0 && l.scale <= 20;
        if (!ok) problems.push(`pick: ${l.layerId} ×${l.scale} is not usable`);
        return ok;
    });
    if (!answer.layers.length) throw new Error(`model (pick): no usable layer (see ${o.dir})`);
    // Slots the library cannot draw: built after the first compare (missing.ts), on the stand-ins picked for them.
    const gen = takeGenerate(answer.generate, answer.layers);
    problems.push(...gen.problems);
    if (gen.generate.length && !o.turn) problems.push(`pick: no layer for ${gen.generate.map((g) => g.slot).join(", ")} in the library; the stand-in stays (the missing step runs in the playground only)`);
    const toBuild = o.turn ? gen.generate : [];
    /** Layers the missing step built, by layerId: their packs replace the stand-ins from then on. */
    const built = new Map<string, LayerEdit>();
    const missingNotes: string[] = [];
    for (const s of blueprint.slots.filter((x) => x.required))
        if (!answer.layers.some((l) => l.slot === s.role || card(l.layerId).tags!.role === s.role)) problems.push(`pick left slot ${s.role} empty (${s.job})`);
    for (const l of answer.layers)
        if (!styleFits(blueprint.style, card(l.layerId).tags!.style)) problems.push(`pick: ${l.layerId} style ${card(l.layerId).tags!.style}, off the blueprint's style ${blueprint.style}`);
    // A layer that travels against its slot's direction: the missing step rebuilds it (it can turn the shape, set
    // gravity and velocity), when generate has room; else it stays, flagged, and compare sees the flag.
    for (const l of answer.layers) {
        const want = blueprint.slots.find((s) => s.role === l.slot)?.direction;
        const flow = card(l.layerId).measure.flow;
        if (directionFits(want, flow)) continue;
        const line = `${l.layerId} ${flowWords(flow)}, slot ${l.slot} wants ${want}`;
        if (gen.generate.some((g) => g.layerId === l.layerId)) problems.push(`pick: ${line} (it is rebuilt: generate)`);
        else if (gen.generate.length < MAX_GENERATE) {
            const s = blueprint.slots.find((x) => x.role === l.slot)!;
            gen.generate.push({ slot: l.slot, layerId: l.layerId, look: `${s.look ?? s.job}; its particles travel ${want} (this stand-in's ${flow!.label})`, why: `no library layer for ${l.slot} travels ${want}` });
            problems.push(`pick: ${line}; added to generate`);
        } else problems.push(`pick: ${line}; generate is full, it stays`);
    }
    // The main flame: the first layer picked for energy-core (else the first layer). Layers cut from its source keep
    // the proportions they were made with: one scale, the main flame's.
    const mainOf = () => answer.layers.find((l) => l.slot === "energy-core") ?? answer.layers.find((l) => card(l.layerId).tags!.role === "energy-core") ?? answer.layers[0];
    const mainPs = card(mainOf().layerId).psId;
    const mainFlame = { psId: mainPs, name: card(mainOf().layerId).sourceName };
    const unify = (step: string) => {
        const scale = mainOf().scale;
        const off = answer.layers.filter((l) => card(l.layerId).psId === mainPs && Math.abs(l.scale - scale) > 1e-3);
        for (const l of off) l.scale = scale;
        if (off.length) problems.push(`${step}: layers from the main flame's source share scale ×${scale} (fixed ${off.length} layers)`);
        problems.push(...shareSourceTune(answer.layers, (id) => ({ psId: card(id).psId, role: card(id).tags!.role, relay: relaysCycle(card(id)) }), mainOf().layerId).map((n) => `${step}: ${n}`));
        problems.push(...holdRelay(answer.layers, (id) => relaysCycle(card(id))).map((n) => `${step}: ${n}`));
    };
    unify("pick");
    // A follow-up keeps the tune and place of a layer it keeps.
    for (const l of answer.layers) {
        const was = o.previous?.layers.find((p) => p.layerId === l.layerId);
        l.tune = was?.tune;
        if (was?.offset?.some((v) => v)) l.offset = was.offset;
    }

    say("assembling and tuning …");
    const picked: Picked[] = answer.layers.map((l) => ({ need: l.slot, layerId: l.layerId, scale: l.scale, offsetY: l.offset?.[1], tune: l.tune }));
    // Each layer's numbers at its scale and tune, run (measureTuned): × scale would leave out that gravity does not scale.
    const schema = await lib.schema();
    const atScale = new Map<string, LayerMeasure>();
    for (const l of picked) {
        const c = cards.find((x) => x.id === l.layerId)!;
        if (Math.abs(l.scale - 1) > 1e-3 || l.tune) atScale.set(l.layerId, measureTuned(await lib.bundle(c.psId), schema, c.objectId, l.tune ?? {}, l.scale));
    }
    const t = await callModel({ prompt: tunePrompt(o.request, picked, cards, blueprint, atScale), schema: TUNE_SCHEMA, dir: join(o.dir, "tune"), model: VIBE_MODEL });
    ms += t.ms;
    if (t.error) throw new Error(`model (tune): ${t.error} (see ${o.dir})`);
    const tv = t.value as { layers: { layerId: string; scale: number; offsetY: number; tune: TuneAnswer; why: string }[]; note: string };
    const applyTunes = (rows: { layerId: string; scale: number; offsetY?: number; tune: TuneAnswer; why: string }[], step: string) => {
        for (const l of answer.layers) {
            const r = rows.find((x) => x.layerId === l.layerId);
            if (!r) continue;
            if (r.scale > 0 && r.scale <= 20) l.scale = r.scale;
            else problems.push(`${step}: ${l.layerId} scale ${r.scale} outside 0–20, keeping ×${l.scale}`);
            if (r.offsetY !== undefined) {
                if (Math.abs(r.offsetY) <= MAX_OFFSET_Y) l.offset = Math.abs(r.offsetY) > 1e-3 ? [0, Math.round(r.offsetY * 1000) / 1000, 0] : undefined;
                else problems.push(`${step}: ${l.layerId} offsetY ${r.offsetY} outside ±${MAX_OFFSET_Y} m, keeping its place`);
            }
            const c = cleanTune(r.tune, l.layerId, l.tune, step !== "tune");
            for (const n of c.notes) problems.push(`${step}: ${n}`);
            if (c.problems.length) {
                problems.push(`${step}: ${l.layerId} tune not used (${c.problems.join("; ")})`);
                continue;
            }
            const h = holdLook(c.tune);
            if (h.held.length) problems.push(`${step}: ${l.layerId} keeps the layer's shape, within ×0.5–2: ${h.held.join(", ")}`);
            l.tune = h.tune;
            if (r.why.trim()) l.why = `${l.why} · ${r.why.trim()}`;
        }
        unify(step);
    };
    applyTunes(tv.layers, "tune");
    const tuneNote = tv.note;

    // Measure: every tuned layer again (the numbers come from the engine, not from the multipliers).
    const measureAll = async (layers: AssembledRecipe["layers"]) => {
        const out: Measured[] = [];
        const tuned: TunedLayer[] = [];
        const gaps: Parameters<typeof loopGaps>[0] = [];
        for (const l of layers) {
            const c = cards.find((x) => x.id === l.layerId)!;
            if (l.edit) {
                const pack = loadPackFile(l.edit.pack);
                out.push({ layerId: l.layerId, role: c.tags!.role, measure: pack.measure ?? measurePack(pack, schema), scale: l.scale ?? 1, offset: l.offset ?? [0, 0, 0] });
                continue;
            }
            // Run at its scale (measureTuned): gravity does not grow with a layer, so its numbers × scale would not be
            // what the preview shows.
            const sc = l.scale ?? 1, scaled = Math.abs(sc - 1) > 1e-3;
            const m = l.tune || scaled ? measureTuned(await lib.bundle(c.psId), schema, c.objectId, l.tune ?? {}, sc) : c.measure;
            if (l.tune) tuned.push({ layerId: l.layerId, tune: l.tune, before: numbers(scaled ? measureTuned(await lib.bundle(c.psId), schema, c.objectId, {}, sc) : c.measure, sc), after: numbers(m, sc) });
            if (l.tune && c.measure.loop && m.loop && m.emptySec) {
                const sourceEmpty = c.measure.emptySec ?? measureTuned(await lib.bundle(c.psId), schema, c.objectId, {}).emptySec ?? 0;
                gaps.push({ layerId: l.layerId, loop: true, sourceEmpty, tunedEmpty: m.emptySec });
            }
            // Spans as the layer shows (card.visible, visible.ts), not as its quads reach: layout is judged by them.
            out.push({ layerId: l.layerId, role: c.tags!.role, measure: visibleMeasure(m, c), scale: l.scale ?? 1, offset: l.offset ?? [0, 0, 0] });
        }
        // A one-shot that still loops never ends: a flag for compare, which decides (a layer's tune loop, or a swap).
        const endless = oneShot ? await endlessLayers(lib, layers, schema) : [];
        return { measured: out, tuned, gaps, endless };
    };
    // A layer the user edited (edit-turn.ts) stays edited when a follow-up keeps it: its pack, not the library layer.
    const withEdits = (layers: AssembledRecipe["layers"]) => {
        const used = new Set<number>();
        return layers.map((l) => {
            const b = built.get(l.layerId);
            if (b) return { ...l, edit: b };
            const i = o.previous?.layers.findIndex((p, k) => !used.has(k) && p.layerId === l.layerId && p.edit) ?? -1;
            if (i < 0) return l;
            used.add(i);
            const p = o.previous!.layers[i];
            // Its tune stays the one before the edit (a pack takes no tune; Undo goes back to it).
            return { ...l, key: p.key ?? p.layerId, edit: p.edit, tune: p.tune };
        });
    };
    let placed = toLayers(answer.layers.map((l) => ({ ...l, why: l.why })), cards);
    placed.layers = withEdits(placed.layers);
    let m = await measureAll(placed.layers);
    // Code puts glow, smoke, embers and sparks on the flame by the numbers (expect.ts placeLayers): their scale and
    // offsetY change, their measures do not (a scale is applied to the numbers, not run again).
    const autoPlace = (step: string) => {
        const keep = new Set(placed.layers.filter((l) => l.edit || card(l.layerId).psId === mainPs).map((l) => l.layerId));
        const moves = placeLayers(m.measured, keep, blueprint.kind);
        for (const mv of moves) {
            for (const l of answer.layers.filter((x) => x.layerId === mv.layerId)) {
                l.scale = mv.scale;
                l.offset = Math.abs(mv.offsetY) > 1e-3 ? [0, mv.offsetY, 0] : undefined;
            }
            for (const x of m.measured.filter((x) => x.layerId === mv.layerId)) {
                x.scale = mv.scale;
                x.offset = [0, mv.offsetY, 0];
            }
            problems.push(`${step}: code moved ${mv.layerId}: ${mv.why}`);
        }
        if (moves.length) {
            placed = toLayers(answer.layers, cards);
            placed.layers = withEdits(placed.layers);
        }
    };
    autoPlace("place layers");

    say("checking against the blueprint …");
    const rowsOf = (list: AssembledRecipe["layers"]): CompareLayer[] =>
        list.map((l) => {
            const c = card(l.layerId);
            // An edited layer differs from its library numbers on purpose: the user asked for it (not a fault).
            const why = l.edit?.generatedFor
                ? `${l.why} · built for slot ${l.edit.generatedFor} because the library had no such layer (its look is new; the library numbers no longer describe it, not a fault): ${l.edit.summary}`
                : l.edit
                  ? `${l.why} · edited by the user on its own (asked for, not a fault): ${l.edit.summary}`
                  : l.why;
            const slot = answer.layers.find((a) => a.layerId === l.layerId)?.slot ?? c.tags!.role;
            const emits = l.edit ? {} : { emitMode: emitMode(c, l.tune?.loop) };
            const colours = l.edit ? {} : { colorNow: layerColour(l.layerId)?.hex ?? "unknown", colorShown: shownColour(layerColour(l.layerId), l.tune) ?? "unknown" };
            return { layerId: l.layerId, ...(l.edit ? { edited: true } : {}), slot, role: c.tags!.role, source: `${c.sourceName} (${c.psId})`, scale: l.scale ?? 1, offsetY: l.offset?.[1] ?? 0, tune: l.edit ? {} : l.tune ?? {}, ...emits, ...colours, why };
        });
    const runDir = join(RUNS, `vibe-${new Date().toISOString().replace(/[:.]/g, "-")}-${Math.random().toString(36).slice(2, 6)}`);
    const endlessFlags = (ids: string[]) =>
        ids.map((id) => ({
            role: card(id).tags!.role,
            what: `${id} loops in a one-shot (${emitMode(card(id), placed.layers.find((l) => l.layerId === id)?.tune?.loop)}): the effect never ends, so the preview shows its burst once, on load, and never replays it`,
        }));
    // Timing flags of a one-shot: a layer that never ends (loop), or one that goes on long after the blast.
    // A layer whose flow, at its scale and tune, goes against its slot's direction (a negative gravityUp can make rain rise).
    const slotOf = (id: string) => answer.layers.find((a) => a.layerId === id)?.slot ?? card(id).tags!.role;
    const flowFlags = () => directionFlags(blueprint, m.measured.map((x) => ({ layerId: x.layerId, slot: slotOf(x.layerId), flow: x.measure.flow })));
    const timingFlags = () => [...endlessFlags(m.endless), ...(oneShot ? longTailFlags(m.measured) : []), ...flowFlags()];
    const flagsOf = (got: RoleRow[]) => [...slotFlags(blueprint, answer.layers.map((l) => ({ role: card(l.layerId).tags!.role, slot: l.slot }))), ...layoutFlags(got, blueprint.kind), ...timingFlags()];
    // Compare, then again while code still flags the result (a layer that swamps the flame or sits apart), up to
    // COMPARE_ROUNDS: a model that looks at the picture may call it close when the numbers say otherwise.
    const rounds: Awaited<ReturnType<typeof compare>>[] = [];
    for (let round = 1; round <= COMPARE_ROUNDS; round++) {
        const cmp = await compare({
            request: o.request,
            bp: blueprint,
            result: { name: answer.name, request: o.request, summary: answer.summary, layers: placed.layers },
            layers: rowsOf(placed.layers),
            got: byRole(m.measured),
            extraFlags: timingFlags(),
            cards,
            base: o.base,
            runDir: round === 1 ? runDir : join(runDir, `round-${round}`),
            dir: round === 1 ? o.dir : join(o.dir, `round-${round}`),
            say,
        });
        rounds.push(cmp);
        ms += cmp.ms;
        const step = round === 1 ? "compare" : `compare ${round}`;
        if (cmp.answer.layers.length && (cmp.answer.verdict === "off" || cmp.flags.length)) {
            // The revised list: layers it keeps keep their slot; new ones take their role as slot.
            const revised = cmp.answer.layers.filter((l) => {
                const ok = cards.some((c) => c.id === l.layerId);
                if (!ok) problems.push(`${step}: no layer ${l.layerId}`);
                return ok;
            });
            problems.push(...keepThroughCompare(placed.layers, revised, blueprint.slots, (id) => card(id).tags!.role));
            if (revised.length) {
                answer.layers = revised.map((r) => {
                    const was = answer.layers.find((l) => l.layerId === r.layerId);
                    // Its tune and place go along: a recolorTo of "" keeps the recolour the tune step gave it.
                    return { slot: was?.slot ?? card(r.layerId).tags!.role, layerId: r.layerId, scale: was?.scale ?? r.scale, offset: was?.offset, tune: was?.tune, why: was?.why ?? `added by compare: ${r.why}` };
                });
                applyTunes(revised.map((r) => ({ ...r, why: r.why ? `${step}: ${r.why}` : "" })), step);
                placed = toLayers(answer.layers, cards);
                placed.layers = withEdits(placed.layers);
                m = await measureAll(placed.layers);
                autoPlace(`place layers after ${step}`);
            }
        }
        // The missing step, once, on the effect as the first compare left it: the agents see it placed and pictured.
        let builtNow = false;
        if (round === 1 && toBuild.length) {
            say(`building ${toBuild.length} layer(s) the library lacks: ${toBuild.map((g) => g.slot).join(", ")} …`);
            const effect: AssembledLayers = { format: ASSEMBLED_FORMAT, name: answer.name, request: o.request, summary: answer.summary, layers: placed.layers, missing: answer.missing, problems: [], blueprint };
            const r = await generateLayers({ list: toBuild, effect, blueprint, card, session: o.turn!.session, n: o.turn!.n, dir: o.dir, previewBase: o.base, requests: [...(o.previous?.requests ?? []), o.request], say });
            ms += r.ms;
            problems.push(...r.problems);
            missingNotes.push(...r.notes);
            for (const [id, e] of r.edits) built.set(id, e);
            if (r.edits.size) {
                builtNow = true;
                placed.layers = withEdits(placed.layers);
                m = await measureAll(placed.layers);
            }
        }
        // A layer just built is checked with the others once more, whatever the flags say.
        if (!flagsOf(byRole(m.measured)).length && !builtNow) break;
        if (round < COMPARE_ROUNDS) say(builtNow ? "checking the effect with the new layers (round 2) …" : `layout still off, checking again (round ${round + 1}) …`);
    }
    // A blown-out core (light.ts): pictured, and calmed in steps while its white share is over the limit, unless the
    // request asks for white.
    let white: CompareResult["white"];
    if (o.base && !wantsWhite(o.request, blueprint.colors ?? [])) {
        const flame = mainOf();
        const flameHex = shownColour(layerColour(flame.layerId), flame.tune) ?? null;
        const shoot = (k: number) => pictureWhite({ base: o.base!, result: { name: answer.name, request: o.request, summary: answer.summary, layers: placed.layers }, dir: join(runDir, `light-${k}`), times: [1.5, 2.3], say });
        let p = await shoot(0);
        const before = p?.share;
        let step = 0;
        while (p && p.share > WHITE_LIMIT && step < 3) {
            step++;
            if (step === 1) say(`white core ${Math.round(p.share * 100)}% of the bright area, calming it …`);
            const lit = placed.layers.filter((l) => !l.edit).map((l) => ({ layerId: l.layerId, role: card(l.layerId).tags!.role, blend: card(l.layerId).blend, tune: l.tune }));
            const { tunes, notes } = calmStep(lit, step, flameHex);
            for (const l of answer.layers) {
                const t = tunes.get(l.layerId);
                if (t) l.tune = t;
            }
            placed = toLayers(answer.layers, cards);
            placed.layers = withEdits(placed.layers);
            problems.push(`white core ${Math.round(p.share * 100)}% (step ${step}): ${notes.join("; ")}`);
            p = await shoot(step);
        }
        if (before !== undefined) white = { before: Math.round(before * 1000) / 1000, after: p ? Math.round(p.share * 1000) / 1000 : null, steps: step };
    }
    const got = byRole(m.measured);
    const last = rounds[rounds.length - 1];
    const compared: CompareResult = {
        mainFlame,
        verdict: last.answer.verdict,
        rounds: rounds.length,
        before: rounds[0].table,
        flags: rounds[0].flags.map((d) => `${d.role}: ${d.what}`),
        diffs: rounds.flatMap((r) => r.answer.diffs),
        note: rounds.map((r) => r.answer.note).filter(Boolean).join(" "),
        after: resultLines(got),
        flagsAfter: flagsOf(got).map((d) => `${d.role}: ${d.what}`),
        pictures: last.pictures,
        white,
    };
    // Once a layer is built, what pick and the first compare said of its stand-in (no petal in the library, the
    // confetti's shape) is no longer so: the chat lists the faults of the rounds after the build, and missing names
    // only the slots left as stand-ins.
    const notBuilt = toBuild.filter((g) => !built.has(g.layerId));
    const final = {
        name: answer.name,
        summary: answer.summary,
        missing: built.size ? notBuilt.map((g) => `${g.slot}: ${g.why}`).join(" ") : answer.missing,
    };
    const openDiffs = (built.size ? rounds.slice(1) : rounds).flatMap((r) => r.answer.diffs);
    // The effect as the preview plays it: a one-shot must end, or it is replayed never (play.ts syncRestart).
    const endless = (oneShot ? await endlessLayers(lib, placed.layers, schema) : []).map((id) => `one-shot: ${id} still loops, so the effect never ends and the preview plays it only once, on open`);
    const long = (oneShot ? longTailFlags(m.measured) : []).map((d) => `one-shot runs long: ${d.what}`);
    return { answer: final, ms, blueprint, compared, tuneNote, tuned: m.tuned, layers: placed.layers, missingNotes, openDiffs, problems: [...problems, ...loopGaps(m.gaps), ...endless, ...long, ...placed.problems] };
}

/**
 * What compare may not take away, put back into its revised list (in place): a layer the user edited (only the user's
 * request, through pick, can drop it) and the layers of a blueprint slot it would leave empty. Returns the chat's
 * notes for what was put back.
 */
export function keepThroughCompare(
    before: AssembledRecipe["layers"],
    revised: { layerId: string; scale: number; offsetY: number; tune: TuneAnswer; why: string }[],
    slots: { role: string; job: string }[],
    roleOf: (layerId: string) => string
): string[] {
    const notes: string[] = [];
    const back = (l: AssembledRecipe["layers"][number]) => revised.push({ layerId: l.layerId, scale: l.scale ?? 1, offsetY: l.offset?.[1] ?? 0, tune: { ...NEUTRAL_TUNE, ...l.tune, loop: loopAnswer(l.tune) }, why: "" });
    for (const l of before.filter((x) => x.edit)) {
        if (revised.some((r) => r.layerId === l.layerId)) continue;
        // A swap: the layers compare brought in for this role in its place go, so the role is not drawn twice.
        const role = roleOf(l.layerId);
        const swapped = revised.filter((r) => roleOf(r.layerId) === role && !before.some((b) => b.layerId === r.layerId));
        for (const r of swapped) revised.splice(revised.indexOf(r), 1);
        back(l);
        notes.push(`compare wanted to ${swapped.length ? `replace edited layer ${l.layerId} with ${swapped.map((r) => r.layerId).join(", ")}` : `drop edited layer ${l.layerId}`}; kept it (only your request can drop or replace an edited layer)`);
    }
    for (const slot of slots) {
        if (revised.some((r) => roleOf(r.layerId) === slot.role)) continue;
        const was = before.filter((l) => roleOf(l.layerId) === slot.role);
        was.forEach(back);
        if (was.length) notes.push(`compare wanted to drop slot ${slot.role} (${slot.job}); kept ${was.map((l) => l.layerId).join(", ")}: the blueprint needs this layer`);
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
        ...r.openDiffs.filter((d) => !d.fix).map((d) => `${d.aspect}: ${d.cause}`),
        ...(r.answer.missing ? [`Not available: ${r.answer.missing}`] : []),
    ];
    return [
        r.answer.summary,
        ...r.missingNotes,
        ...(left.length ? ["Could still be adjusted:", ...left.map((x) => `· ${x}`)] : ["Done."]),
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

/**
 * The layers (layerIds) that still loop once composed, as the preview plays them (layers.ts loopingLayers): in a
 * one-shot effect each one keeps the effect from finishing, so its burst is seen once on load and never replayed.
 */
export async function endlessLayers(lib: Library, layers: AssembledRecipe["layers"], schema: unknown): Promise<string[]> {
    const parts = await Promise.all(layers.map(async (placement) => (placement.edit ? { placement, pack: loadPackFile(placement.edit.pack) } : { placement, src: await lib.bundle(placement.psId) })));
    return loopingLayers(composeLayers("one-shot check", parts, schema), schema).map((path) => layers[Number(/^L(\d+)-/.exec(path)?.[1] ?? NaN)]?.layerId ?? path);
}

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
        const s = l.scale ?? 1, o = l.offset ?? [0, 0, 0], b = visibleMeasure(c.measure, c).bounds;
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
