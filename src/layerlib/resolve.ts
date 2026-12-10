// Resolve step: the AI settles the role of every layer where the tag model and code's reading of the numbers disagree.
// One call per source effect, with each disputed layer's picture, its measured numbers, both sides' arguments (the tag
// model's evidence, code's reading) and the knowledge entries of both candidate roles side by side; the model compares
// the numbers with each entry point by point and picks the role (either side, or a third). The answer goes on the card
// as review { by: "ai" } and tags.role, for the layer and its copies. A person's review (review.ts) is never touched.
// Runs at the end of the tag step, or alone: npm run layerlib -- resolve [--only id,psId].
import { existsSync } from "node:fs";
import { join } from "node:path";
import { callModel, pool } from "./model";
import { ROOT, RUNS } from "./paths";
import { ROLES, roleKnowledge, sameLayerKey } from "./roles";
import { layerShot } from "./shots";
import { readCards, writeCards } from "./split";
import { cardBrief } from "./tag";
import type { LayerCard, Role } from "./types";

const SCHEMA = "schemas/layerlib-resolve.schema.json";

/** The tag model's own role (before any review). */
const modelRole = (c: LayerCard) => c.review?.modelRole ?? c.tags!.role;

/** Layers the AI should settle: tagged, not copies, not reviewed by a person, and the tag model and code disagree. */
export function disputed(cards: LayerCard[]): LayerCard[] {
    return cards.filter((c) => c.drawable && c.tags && !c.tagsFrom && c.roleHint && c.review?.by !== "person" && modelRole(c) !== c.roleHint.role);
}

function prompt(source: string, list: LayerCard[], pictured: LayerCard[]): string {
    const knowledge = roleKnowledge(ROOT);
    const roles = [...new Set(list.flatMap((c) => [modelRole(c), c.roleHint!.role]))] as Role[];
    const rows = list.map((c) => ({
        ...cardBrief(c),
        candidates: {
            tagModel: { role: modelRole(c), evidence: c.tags!.evidence },
            code: { role: c.roleHint!.role, reading: c.roleHint!.why },
        },
        description: c.tags!.description,
    }));
    return `Two readings of the same particle layers disagree on their role, and you settle each one. The layers come from
the effect "${source}" of a library of effects the team likes; each is one Unity particle system, run alone in the
engine and measured by code. ${pictured.length ? `The attached pictures show each layer alone, in this order: ${pictured.map((c) => c.id).join(", ")} (grey background, camera from the front).` : "No pictures."}

- tagModel read the numbers, the picture and the knowledge, and gave a role with its evidence.
- code read only the numbers, by the knowledge entries' ranges; it cannot see textures or shaders.

For each layer:
1. Take each candidate role's knowledge entries below and compare the layer's measured numbers with them, point by
   point: particle size (in F, the source's flame particle, where the entry speaks in F), speed, lifetime, how many
   alive, emission, blend, opacity. Say which numbers fit which entry and which do not.
2. Look at the picture: what does the layer show (a flame tongue drawn on one quad, a soft halo, streaks, motes,
   smoke)? A texture or shader can make the numbers mislead (one still quad can be a flame if the shader draws one).
3. Decide the role the layer plays in an effect: one of the candidates, or another role if both are wrong. The role
   is used to pick layers for new effects and to tune them by that role's entries, so choose the role whose entries
   a person would use to build or fix this layer.

Answer every layer: id, role, decidedBy (numbers, picture or both: what settled it), reason (Vietnamese, two or three
sentences: the numbers compared with the entries, what the picture shows, why this role and not the other).

## Roles (knowledge base)

The entries say how to build each kind of layer in this project's recipe format; compare the numbers, not the field
names.

${roles.map((r) => `### ${r}\n\n${knowledge.get(r) ?? ""}`).join("\n\n")}

## Layers

${JSON.stringify(rows, null, 1)}
`;
}

/** Settles the disputed roles; writes cards.json. cards: pass them to work on a list being written by the caller. */
export async function resolveRoles(o: { only?: string[]; say: (s: string) => void; cards?: LayerCard[]; runDir?: string }): Promise<LayerCard[]> {
    const cards = o.cards ?? readCards();
    const wanted = (c: LayerCard) => !o.only || o.only.includes(c.id) || o.only.includes(c.psId);
    const todo = disputed(cards).filter(wanted);
    if (!todo.length) {
        o.say("resolve: no layer where the tag model and code disagree");
        return cards;
    }
    const bySource = new Map<string, LayerCard[]>();
    for (const c of todo) bySource.set(c.psId, [...(bySource.get(c.psId) ?? []), c]);
    const runDir = o.runDir ?? join(RUNS, `resolve-${new Date().toISOString().replace(/[:.]/g, "-")}`);
    o.say(`resolve: ${todo.length} disputed layers of ${bySource.size} effects → ${runDir}`);
    const results = await pool([...bySource.entries()], 4, async ([psId, list]) => {
        const pictured = list.filter((c) => existsSync(layerShot(c.id)));
        const r = await callModel({ prompt: prompt(list[0].sourceName, list, pictured), schema: SCHEMA, images: pictured.map((c) => layerShot(c.id)), dir: join(runDir, psId) });
        o.say(`${psId} ${list[0].sourceName}: ${r.error ?? "ok"} (${(r.ms / 1000).toFixed(0)} s)`);
        return { list, r };
    });
    const at = new Date().toISOString();
    for (const { list, r } of results) {
        const answer = (r.value as { layers?: { id: string; role: Role; decidedBy: string; reason: string }[] } | null)?.layers ?? [];
        for (const c of list) {
            const a = answer.find((x) => x.id === c.id);
            if (!a || !ROLES.includes(a.role)) {
                o.say(`! no settled role for ${c.id}`);
                continue;
            }
            const before = modelRole(c);
            // The layer and its copies.
            for (const d of cards.filter((x) => x.tags && sameLayerKey(x) === sameLayerKey(c) && x.review?.by !== "person")) {
                d.review = { role: a.role, by: "ai", status: a.role === before ? "ok" : "fixed", modelRole: before, at, note: `${a.reason} (dựa vào: ${a.decidedBy})` };
                d.tags!.role = a.role;
            }
            o.say(`  ${c.id}: tag ${before} / code ${c.roleHint!.role} → ${a.role} (${a.decidedBy}): ${a.reason}`);
        }
    }
    writeCards(cards);
    return cards;
}
