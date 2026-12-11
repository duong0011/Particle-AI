// Missing layers: a slot the library cannot draw (pick step 5, `generate`: petals, leaves, raindrops… or a motion no
// layer has) is built by the AI. The layer pick took for that slot, the one that emits and moves most like it, is the
// frame: the layer-edit agent (edit-turn.ts editLayer) rebuilds it into the layer the slot needs, with a new texture
// (its image tool), a shader and material if the look needs them, and its particle settings, and measures it with
// edit-check. Code checks and measures the pack as for any edit; the layer then carries it as `edit` (generatedFor:
// the slot), so tune leaves it, compare keeps it and the preview draws the pack. Several slots run side by side, each
// in its own workspace (turns/<nn>/missing/<slot>/). A slot whose agent fails keeps its stand-in and says so.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Blueprint } from "./expect";
import { editLayer } from "./edit-turn";
import { layerKeys, slug, type LayerEdit } from "./layers";
import { ROOT } from "./paths";
import type { AssembledLayers, LayerCard } from "./types";

export interface Generate {
    slot: string;
    layerId: string;
    look: string;
    why: string;
}

/** What the agent is asked to build: the slot's look and job in this effect, and what the stand-in is. */
export function generateRequest(g: Generate, bp: Blueprint, frame: LayerCard): string {
    const slot = bp.slots.find((s) => s.role === g.slot);
    const t = frame.tags!;
    return [
        `${g.look}`,
        slot ? `Its job in the effect: ${slot.job}${slot.look && slot.look !== g.look ? ` The blueprint's look for it: ${slot.look}` : ""}` : "",
        `The effect: ${bp.note} (${bp.kind}, ${bp.style}, colours ${bp.colors.join(", ")}, about ${bp.heightM} m tall${bp.look ? `; ${bp.look}` : ""}).`,
        `The stand-in now: ${frame.sourceName}'s ${t.role} layer, ${t.shape}; ${t.motion}`,
        `What the library lacks: ${g.why}`,
    ]
        .filter(Boolean)
        .join("\n");
}

/** A served file under public/ (/recipes/…). */
const write = (url: string, data: unknown) => {
    const file = join(ROOT, "public", url.replace(/^\/+/, ""));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
};

/**
 * Builds every slot of `list` on the effect as it is now (`effect`, its layers placed), side by side. Returns the
 * edits by layerId (to put on those layers), the chat's notes and the problems (a slot left as its stand-in).
 */
export async function generateLayers(o: {
    list: Generate[];
    effect: AssembledLayers;
    blueprint: Blueprint;
    card: (id: string) => LayerCard;
    /** The playground turn: where packs and the effect files are published. */
    session: string;
    n: number;
    /** The turn's folder (turns/<nn>). */
    dir: string;
    previewBase?: string;
    requests: string[];
    say: (s: string) => void;
}): Promise<{ edits: Map<string, LayerEdit>; notes: string[]; problems: string[]; ms: number }> {
    const started = Date.now();
    const keys = layerKeys(o.effect.layers);
    const t = `t${String(o.n).padStart(2, "0")}`;
    // The effect the agents start from, served so the pictures of it can be taken.
    const baseFile = `/recipes/playground/${o.session}/${t}-missing.json`;
    write(baseFile, o.effect);
    const edits = new Map<string, LayerEdit>();
    const notes: string[] = [];
    const problems: string[] = [];
    await Promise.all(
        o.list.map(async (g) => {
            const index = o.effect.layers.findIndex((l) => l.layerId === g.layerId);
            if (index < 0) {
                problems.push(`missing: ${g.slot} not built: its frame ${g.layerId} is no longer in the effect`);
                return;
            }
            const say = (s: string) => o.say(`missing ${g.slot}: ${s}`);
            const request = generateRequest(g, o.blueprint, o.card(g.layerId));
            try {
                const r = await editLayer({
                    session: o.session,
                    n: o.n,
                    dir: join(o.dir, "missing", slug(g.slot)),
                    base: o.effect,
                    baseFile,
                    requests: o.requests,
                    layerKey: keys[index],
                    request,
                    previewBase: o.previewBase,
                    outFile: `/recipes/playground/${o.session}/${t}-missing-${slug(g.slot)}.json`,
                    generatedFor: g.slot,
                    say,
                });
                const edit = r.recipe.layers[index].edit;
                if (!edit) throw new Error("the agent's layer came back without its pack");
                edits.set(g.layerId, edit);
                notes.push(`Built ${g.slot} (the library had none; ${o.card(g.layerId).sourceName}'s ${g.layerId} was the frame):`, ...r.notes.map((x) => `  ${x}`));
            } catch (e) {
                problems.push(`missing: ${g.slot} not built, the stand-in ${g.layerId} stays (${(e as Error).message})`);
            }
        })
    );
    return { edits, notes, problems, ms: Date.now() - started };
}
