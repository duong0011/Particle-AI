// Tag step: the model names what each layer is, from the code's measurements (cards.json), a picture of the layer
// alone (shots/layers/<id>.png, npm run layerlib -- shots) and the knowledge base: each role's entries of
// knowledge/layer-types.md and knowledge/sustained-fire.md, and the role code reads from the measurements by those
// entries' numbers (roles.ts roleHint), which the model confirms or argues against with evidence. One call per source
// effect, with its layers side by side, four calls at once. A layer that is the same as one already in the list (an
// effect saved twice) is tagged once and the copy takes its tags. A role a person reviewed (review.ts) is kept: the
// model's new answer goes into review.modelRole. Where the model and code still disagree, the AI settles the role
// (resolve.ts). Tags go back into cards.json; the run is kept in
// runs/tag-<time>/<psId>/.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { callModel, pool } from "./model";
import { ROOT, RUNS } from "./paths";
import { layerShot } from "./shots";
import { ROLES, emitMode, roleHint, roleKnowledge, sameLayerKey } from "./roles";
import { resolveRoles } from "./resolve";
import { readCards, writeCards } from "./split";
import type { LayerCard, LayerTags } from "./types";

const SCHEMA = "schemas/layerlib-tags.schema.json";

/** What the model reads about a layer: everything code knows, without ids it does not need. */
export function cardBrief(c: LayerCard) {
    const m = c.measure;
    return {
        id: c.id,
        source: c.sourceName,
        object: c.objectName,
        path: c.path,
        blend: c.blend,
        render: c.renderMode,
        shader: c.shader,
        material: c.material,
        keywords: c.keywords,
        textures: c.textures,
        sheet: c.sheet,
        emission: c.emission,
        emitMode: emitMode(c),
        shape: c.shape,
        space: c.simulationSpace,
        loop: m.loop,
        prewarm: m.prewarm,
        lifetimeSec: m.lifetimeSec,
        alive: { max: m.maxAlive, mean: m.meanAlive, peakSec: m.peakSec },
        endSec: m.endSec,
        boundsM: m.bounds,
        sizeM: { width: m.width, height: m.height, meanParticle: m.meanSize },
        meanSpeedMps: m.meanSpeed,
        // Where its particles travel (each one's net displacement), not the mean of their headings.
        ...(m.flow ? { flow: m.flow } : { meanDirection: m.meanDirection }),
        particleColour: { rgba: m.meanColor, hue: m.hue, note: "particle colour × material tint; the texture's own colour is not counted" },
        notes: c.notes,
        codeReads: c.roleHint,
        ...(c.review ? { roleSetByPerson: c.review.role } : {}),
    };
}

/** Each role with what the knowledge base says it is and how it is built (Use for, Principle). */
function roleSection(): string {
    const k = roleKnowledge(ROOT);
    return ROLES.map((r) => `### ${r}\n\n${k.get(r)}`).join("\n\n");
}

function prompt(source: string, cards: LayerCard[], pictured: LayerCard[]): string {
    return `You tag the layers of a particle effect so that layers can later be picked from many effects and put together
into new effects. Each layer is one Unity ParticleSystem cut out of the effect "${source}" from a library of effects
the team likes. Code ran each layer alone in the engine and measured it (below). ${pictured.length ? `The attached pictures show each layer alone, in this order: ${pictured.map((c) => c.id).join(", ")}. Grey background #474747, camera from the front, looking down 15°, framed to the layer's measured bounds.` : "No pictures."}

For each layer give:
- role: what job it does in the effect, one of the roles of "Roles (knowledge base)" below. Decide by the knowledge:
  compare the layer's measured numbers (size, speed, lifetime, alive count, blend, emission, opacity) with each role's
  Use for and Principle numbers. Continuous emission is not a role: in a looping fire every layer is emitted
  continuously (emitMode says how it emits); name what the layer does (flame body, glow, smoke, embers…).
- evidence: which measured numbers match which entry's numbers (for example "speed 1.6 m/s, 0.06 m, life 1–1.6 s:
  fire.sustained-sparks 1–2 m/s, 0.05–0.09 m, 1–1.6 s → embers"). codeReads is the role code reads from the numbers
  alone; it cannot see the texture or the shader. If your role differs from it, say here what overrides it (the
  picture shows a flame drawn by the shader on one quad, the texture is a streak…). roleSetByPerson, when given, is
  a role a person reviewed: give your own reading anyway, and when it differs say why in evidence; the person's role
  is kept.
- element: what it is made of or evokes (fire, ice, magic, smoke, electric, water, poison…), one or more.
- style: realistic, stylized, cartoon, toon, anime or other, from the picture and the textures.
- colors: the colours it shows on screen, as plain names, main first (look at the picture: the texture colours count).
- shape: its silhouette in a few words (tall flickering tongue, round soft blob, thin streaks, rising column…). Later
  a layer is picked among many of the same role by shape and motion alone (colour is changed afterwards), so say
  what sets this one apart from others of its role, not what they all have: words like soft, glowing, bright or
  flame-like fit every flame and tell nothing. For a flame body say the form of its tongues (sharp pointed spikes,
  hooked curls, smooth rounded lobes, wispy ragged licks, one hard-edged 2D cutout, a single teardrop), how many
  (one, a few, many), its outline (clean, broken into gaps, ragged, detached tips) and its proportions.
- motion: how it moves in a few words, with numbers from the measurements (rises 1–2 m/s, still, spins…). For a
  flame body also its tempo and character (calm slow sway, steady licking, quick flicker, turbulent surging, a
  forward jet) and how its silhouette changes over time (height jumps, tips break off, sways side to side, holds).
- keywords: 3–8 short search words someone might type to find this layer.
- description: one sentence in English saying what the layer looks like and what it adds to an effect: its shape and
  motion first, its colours after.
- standalone: strong (it can carry an effect as its main mass), support (it backs up a main mass) or detail (small accent).

Judge from the knowledge, the measurements and the picture together; when they disagree, say so in evidence. Do not
invent what none of them shows. Answer every layer id listed below, in the same order.

## Roles (knowledge base)

The entries say how to build each kind of layer in this project's recipe format (fields such as ratePerSec,
lifetimeSec, speedMps, startSize, F = the flame's size); the library layers are Unity particle systems, so compare the
numbers, not the field names.

${roleSection()}

## Layers (measured by code)

${JSON.stringify(cards.map(cardBrief), null, 1)}
`;
}

export async function tagLayers(o: { only?: string[]; say: (s: string) => void }) {
    const cards = readCards();
    const drawable = cards.filter((c) => c.drawable);
    for (const c of drawable) c.roleHint = roleHint(c, cards.filter((x) => x.psId === c.psId));
    // The same layer twice (an effect saved twice): the first is tagged, the others copy it.
    const first = new Map<string, LayerCard>();
    for (const c of drawable) if (!first.has(sameLayerKey(c))) first.set(sameLayerKey(c), c);
    const wanted = (c: LayerCard) => !o.only || o.only.includes(c.id) || o.only.includes(c.psId);
    const todo = drawable.filter((c) => first.get(sameLayerKey(c)) === c && (wanted(c) || drawable.some((d) => wanted(d) && sameLayerKey(d) === sameLayerKey(c))));
    const bySource = new Map<string, LayerCard[]>();
    for (const c of todo) bySource.set(c.psId, [...(bySource.get(c.psId) ?? []), c]);
    const runDir = join(RUNS, `tag-${new Date().toISOString().replace(/[:.]/g, "-")}`);
    o.say(`${todo.length} layers of ${bySource.size} effects (${drawable.length - first.size} copies take their original's tags) → ${runDir}`);
    const results = await pool([...bySource.entries()], 4, async ([psId, list]) => {
        const pictured = list.filter((c) => existsSync(layerShot(c.id)));
        const r = await callModel({ prompt: prompt(list[0].sourceName, list, pictured), schema: SCHEMA, images: pictured.map((c) => layerShot(c.id)), dir: join(runDir, psId) });
        o.say(`${psId} ${list[0].sourceName}: ${r.error ?? "ok"} (${(r.ms / 1000).toFixed(0)} s)`);
        return { psId, list, r };
    });
    let tagged = 0;
    for (const { list, r } of results) {
        const answer = (r.value as { layers?: (LayerTags & { id: string })[] } | null)?.layers ?? [];
        for (const c of list) {
            const t = answer.find((a) => a.id === c.id);
            if (!t) {
                o.say(`! no tags for ${c.id}`);
                continue;
            }
            const { id: _id, ...tags } = t;
            // A role the AI settled is settled again below (resolve.ts); a person's review wins, and the model's new
            // answer is kept beside it.
            if (c.review?.by === "ai") delete c.review;
            if (c.review) {
                if (tags.role !== c.review.role) o.say(`  ${c.id}: model says ${tags.role}, kept the reviewed ${c.review.role}`);
                c.review = { ...c.review, modelRole: tags.role, status: tags.role === c.review.role ? "ok" : "fixed" };
                tags.role = c.review.role;
            }
            c.tags = tags;
            delete c.tagsFrom;
            tagged++;
            if (tags.role !== c.roleHint?.role) o.say(`  ${c.id}: ${tags.role} (code reads ${c.roleHint?.role}): ${tags.evidence}`);
        }
    }
    for (const c of drawable) {
        const src = first.get(sameLayerKey(c))!;
        if (src !== c && src.tags) {
            c.tags = structuredClone(src.tags);
            c.tagsFrom = src.id;
            if (src.review) c.review = structuredClone(src.review);
            else delete c.review;
        }
    }
    writeCards(cards);
    o.say(`${tagged} layers tagged`);
    // Where the tag model and code's reading disagree, the AI settles the role (resolve.ts).
    await resolveRoles({ only: o.only, say: o.say, cards, runDir: join(runDir, "resolve") });
}
