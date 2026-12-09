// Per-layer knowledge (knowledge/layer-types.md): one entry per layer type, picked into the playground's context by
// the layers a step works on. Parsing only; Node built-ins: the dev-server plugin imports this too.
//   layer.common(.*)        every step that uses the guide
//   catalogue (Use for)     the plan step, so the model picks a type per layer
//   layer.<type>            build: each type in the plan; layer edit: the type of the layer being changed
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LAYER_TYPES, type LayerType } from "../layer-plan";

export const LAYER_GUIDE = "knowledge/layer-types.md";

export interface GuideEntry {
    id: string;
    kind: string;
    /** The whole entry, from its "## " heading to the next. */
    text: string;
    /** The "**Use for.**" paragraph, one line. */
    useFor: string;
}

/** Entries of a knowledge file, by id. */
export function parseEntries(markdown: string): Map<string, GuideEntry> {
    const entries = new Map<string, GuideEntry>();
    const parts = markdown.split(/^(?=## )/m).filter((p) => p.startsWith("## "));
    for (const part of parts) {
        const m = /^## ([a-z0-9.-]+) · ([a-z]+)/.exec(part);
        if (!m) continue;
        const useFor = /\*\*Use for\.\*\*\s*([\s\S]*?)(?:\n\n|$)/.exec(part)?.[1].replace(/\s+/g, " ").trim() ?? "";
        entries.set(m[1], { id: m[1], kind: m[2], text: part.trim(), useFor });
    }
    return entries;
}

export function readGuide(root: string) {
    const text = readFileSync(join(root, LAYER_GUIDE), "utf8");
    return { text, entries: parseEntries(text) };
}

export const entryId = (type: LayerType) => `layer.${type}`;
/** layer.common and layer.common.*: rules for every layer, always in the guide's context. */
export const isCommon = (id: string) => id === "layer.common" || id.startsWith("layer.common.");

/** Problems between the guide and LAYER_TYPES (src/layer-plan.ts), for `npm run knowledge -- --check`. */
export function checkGuide(entries: Map<string, GuideEntry>): string[] {
    const errors: string[] = [];
    if (!entries.has("layer.common")) errors.push(`${LAYER_GUIDE}: no layer.common entry`);
    for (const t of LAYER_TYPES) {
        if (t.id === "other") continue;
        const e = entries.get(entryId(t.id));
        if (!e) errors.push(`${LAYER_GUIDE}: no entry layer.${t.id} for layer type "${t.id}"`);
        else if (!e.useFor) errors.push(`${LAYER_GUIDE}: layer.${t.id} has no "**Use for.**" paragraph`);
    }
    for (const id of entries.keys()) {
        if (!isCommon(id) && !LAYER_TYPES.some((t) => entryId(t.id) === id)) {
            errors.push(`${LAYER_GUIDE}: entry ${id} is not a layer type in src/layer-plan.ts`);
        }
    }
    return errors;
}
