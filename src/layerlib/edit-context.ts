// The context a layer edit gets instead of the knowledge base (edit-turn.ts): what the whole effect is (its requests,
// blueprint, every layer with its role and numbers as drawn, placed and scaled) and where the edited layer sits in it.
// Code writes it from the assembled effect, the cards and the packs of layers edited before; the model does not read
// knowledge/ for an edit.
import type { LayerPack, Placement } from "./layers";
import type { AssembledLayers, LayerCard, LayerMeasure } from "./types";

const r2 = (v: number) => Math.round(v * 100) / 100;

function drawn(m: LayerMeasure | undefined, scale: number, offset: number[]) {
    if (!m) return "not measured";
    const y = m.bounds.y.map((v) => r2(v * scale + offset[1]));
    const x = m.bounds.x.map((v) => r2(v * scale + offset[0]));
    return [
        `particle size ${r2(m.meanSize * scale)} m`,
        `speed ${r2(m.meanSpeed * scale)} m/s`,
        `life ${m.lifetimeSec.map(r2).join("–")} s`,
        `alive ${m.maxAlive} max (${r2(m.meanAlive)} mean)`,
        `spans x ${x.join("…")} m, y ${y.join("…")} m`,
        `colour ${m.hue} (${m.meanColor.map(r2).join(", ")})`,
        m.loop ? "loops" : `one-shot, peak at ${r2(m.peakSec)} s`,
    ].join(", ");
}

export interface EditContextInput {
    recipe: AssembledLayers;
    keys: string[];
    index: number;
    cards: LayerCard[];
    /** Packs of the layers edited before (by index), for their numbers. */
    packs: Map<number, LayerPack>;
    /** Tuned layers measured with their tune (index → measure). */
    measures?: Map<number, LayerMeasure>;
    /** The effect-level requests of the conversation, oldest first. */
    requests: string[];
}

export function editContext(o: EditContextInput): string {
    const { recipe, keys, index, cards } = o;
    const card = (l: Placement) => cards.find((c) => c.psId === l.psId && c.objectId === l.objectId);
    const measureOf = (l: Placement, i: number) => o.packs.get(i)?.measure ?? o.measures?.get(i) ?? card(l)?.measure;
    const bp = recipe.blueprint;
    const me = recipe.layers[index];
    const c = card(me);
    const role = c?.tags?.role ?? "other";
    const slot = bp?.slots.find((s) => s.role === role);
    const lines: string[] = [];
    lines.push("# The effect", "");
    lines.push(`Requests (oldest first): ${o.requests.map((r) => `"${r}"`).join(" → ") || `"${recipe.request}"`}`);
    if (recipe.summary) lines.push(`What it is: ${recipe.summary}`);
    if (bp) {
        lines.push(`Kind: ${bp.kind}; style: ${bp.style}; colours: ${bp.colors.join(", ")}; about ${bp.heightM} m tall.`);
        lines.push("Its parts (blueprint slots): " + bp.slots.map((s) => `${s.role}${s.required ? "" : " (optional)"}: ${s.job}`).join("; "));
    }
    lines.push(
        "",
        `Draw order: higher sortingOrder draws in front. The effect stands on y = 0; the camera looks from −z.`,
        "",
        `# This layer: ${keys[index]}`,
        "",
        `Role: ${role}${slot ? ` — its job in the effect: ${slot.job}` : ""}.`,
        `Picked because: ${me.why}`,
        `From: ${c ? `${c.sourceName} / ${c.objectName} (${c.blend}, ${c.shader}, textures ${c.textures.join(", ") || "none"})` : me.psId}.`,
        c?.tags?.description ? `Looks like: ${c.tags.description}` : "",
        `Placed: scale ${me.scale ?? 1}, offset ${JSON.stringify(me.offset ?? [0, 0, 0])} m, sortingOrder ${me.sortingOrder ?? 0}. Scale and offset stay as they are; layer.json is in the layer's own units.`,
        `As drawn now: ${drawn(measureOf(me, index), me.scale ?? 1, me.offset ?? [0, 0, 0])}.`,
        me.tune && (me.tune.hue || me.tune.saturation !== undefined || me.tune.brightness !== undefined) && !me.edit
            ? `Recoloured for this effect: hue ${me.tune.hue ?? 0}°, saturation ×${me.tune.saturation ?? 1}, brightness ×${me.tune.brightness ?? 1}, applied at the end of each fragment.glsl (the "layerlib recolour" main). The pictures show it. Keep it unless the request is about colour; to change colour, edit those values or replace the recolour.`
            : "",
        me.edit ? `Edited before (${me.edit.rev} time${me.edit.rev > 1 ? "s" : ""}): ${me.edit.history.map((h) => `"${h.request}" → ${h.summary}`).join(" | ")}` : "",
        "",
        "# The other layers (locked: you cannot change them; fit this layer to them)",
        ""
    );
    recipe.layers.forEach((l, i) => {
        if (i === index) return;
        const k = card(l);
        lines.push(
            `- ${keys[i]}: role ${k?.tags?.role ?? "?"}${l.edit ? ` (edited: ${l.edit.summary})` : ""}; ${k ? `${k.blend}, colours ${k.tags?.colors.join("/") ?? k.measure.hue}` : ""}; sortingOrder ${l.sortingOrder ?? 0}; ${drawn(measureOf(l, i), l.scale ?? 1, l.offset ?? [0, 0, 0])}.`
        );
    });
    return lines.filter((x, i, a) => x !== "" || a[i - 1] !== "").join("\n") + "\n";
}
