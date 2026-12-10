// Refine step: a self-correcting loop over an assembled effect. Each round the model looks at the effect's pictures
// (two moments), the recipe with where each layer ends up in metres, and the tagged library; it scores the effect
// against the request, names what is wrong and answers a revised set of layers (it may swap, add or drop layers, and
// change scale, offset and draw order). Code checks the answer, saves it as a new recipe (<base>-r<n>, with parent,
// round and changes) and takes its pictures; the next round reviews those. It stops when the model says the effect is
// done, the score reaches the target, or the rounds run out. Every reviewed recipe keeps its review (score, problems).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { assembledShots, entry, placedBounds, readRecipe, RULES, saveRecipe, shootAssembled, toLayers, type ModelAnswer, type SavedRecipe } from "./assemble";
import { callModel } from "./model";
import { RUNS } from "./paths";
import { readCards } from "./split";
import type { LayerCard } from "./types";

const SCHEMA = "schemas/layerlib-refine.schema.json";

interface Review extends ModelAnswer {
    score: number;
    problems: string[];
    done: boolean;
    changes: string;
}

function prompt(recipe: SavedRecipe, cards: LayerCard[], shots: { t: number; file: string }[], history: string[]): string {
    const placed = placedBounds(recipe.layers, cards);
    return `You improve a particle effect that was built by picking layers from a library and placing them. Each layer is
one Unity ParticleSystem cut out of an effect the team likes; its look (texture, material, shader, colour) is fixed. You
can only choose layers, scale them, move them and set their draw order. Code then composes the effect.

## Request
${recipe.request}

## The effect now (round ${recipe.round ?? 0})
${JSON.stringify(recipe.layers.map((l) => ({ layerId: l.layerId, scale: l.scale, offset: l.offset, sortingOrder: l.sortingOrder, why: l.why })), null, 1)}

Where each layer draws once placed (measured bounds, p5–p95 of particle positions incl. their size, metres; y up, the
effect stands on y = 0):
${JSON.stringify(placed, null, 1)}
${history.length ? `\nEarlier rounds (do not undo a change that helped):\n${history.map((h) => `- ${h}`).join("\n")}\n` : ""}
## The pictures
The attached images are the effect at ${shots.map((s) => `t = ${s.t} s`).join(" and ")} after it starts, in that order.
Grey background, camera in front looking 15° down, framed automatically to the effect's bounds: the framing hides
absolute size, so judge size from the metres above and proportions from the pictures.

## Review
Score 1–10 how well the effect answers the request and how good it looks (10: a VFX artist would ship it; 7: right
thing, minor flaws; 4: recognisable but clearly wrong in proportion, colour or content; 1: not what was asked or
broken). problems: each concrete flaw you see, with where in the picture (Vietnamese, short). done: true only if no
change of layers or placement would clearly improve it (then answer the current layers unchanged).

## Revise
If not done, answer the whole revised layer list (not only the changes). Fix the biggest problems first; change
little at a time when the effect is close. You may swap a layer for a better one from the library, add a missing
element, drop a layer that hurts, or change scale, offset and sortingOrder. changes: in Vietnamese, what you changed
and why ("" if done).

${RULES}
## Answer
score, problems, done, changes; then the revised effect: name (keep the current name's stem), summary (one sentence,
Vietnamese), layers (layerId, scale, offset [x, y, z], sortingOrder, why), missing (what the request asks for that the
library cannot give, Vietnamese, "" if nothing).

## Library (${cards.length} layers)

${JSON.stringify(cards.map(entry), null, 1)}
`;
}

export async function refine(o: { name: string; rounds?: number; target?: number; base?: string; say: (s: string) => void }): Promise<string> {
    const cards = readCards().filter((c) => c.drawable && c.tags);
    const rounds = o.rounds ?? 3;
    const target = o.target ?? 8;
    const stem = o.name.replace(/-r\d+$/, "");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const runRoot = join(RUNS, `refine-${stem}-${stamp}-${Math.random().toString(36).slice(2, 6)}`);
    const history: string[] = [];
    let current = readRecipe(o.name);
    const first = (current.round ?? 0) + 1;
    for (let round = first; ; round++) {
        const shots = assembledShots(current.name);
        if (!shots.every((s) => existsSync(s.file))) await shootAssembled({ name: current.name, base: o.base, say: o.say });
        const dir = join(runRoot, `round-${round}`);
        o.say(`${current.name}: review …`);
        const r = await callModel({ prompt: prompt(current, cards, shots, history), schema: SCHEMA, images: shots.map((s) => s.file), dir });
        if (r.error) throw new Error(`model: ${r.error} (see ${dir})`);
        const answer = r.value as Review;
        current.review = { score: answer.score, problems: answer.problems, done: answer.done, run: dir };
        saveRecipe(current);
        o.say(`  score ${answer.score}/10${answer.done ? " (done)" : ""}`);
        for (const p of answer.problems) o.say(`  - ${p}`);
        const last = round >= first + rounds;
        if (answer.done || answer.score >= target || last) {
            o.say(answer.done || answer.score >= target ? `stop: ${current.name} reached ${answer.score}/10` : `stop: ${rounds} rounds used; best kept as is`);
            return current.name;
        }
        const { layers, problems } = toLayers(answer.layers, cards);
        const next: SavedRecipe = {
            name: `${stem}-r${round}`,
            request: current.request,
            summary: answer.summary,
            layers,
            missing: answer.missing,
            problems,
            run: dir,
            createdAt: new Date().toISOString(),
            parent: current.name,
            round,
            changes: answer.changes,
        };
        saveRecipe(next);
        history.push(`round ${round} (score ${answer.score}): ${answer.changes}`);
        o.say(`→ ${next.name}: ${answer.changes}`);
        for (const l of layers) o.say(`  ${l.layerId} ×${l.scale} offset ${(l.offset ?? []).join(",")} order ${l.sortingOrder}`);
        if (problems.length) o.say(`  ! ${problems.join("; ")}`);
        await shootAssembled({ name: next.name, base: o.base, say: o.say });
        current = next;
    }
}
