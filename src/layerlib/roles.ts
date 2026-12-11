// Roles of library layers, grounded in the knowledge base: what each role is (knowledge/layer-types.md, and the
// sustained-fire entries of knowledge/sustained-fire.md for looping fires), and a rule-based reading of a layer's
// measurements against those entries. The tag step gives the model both; the code's reading is a hint the model must
// confirm or argue against, and the card keeps both so a disagreement stays visible.
// Node built-ins only (the viewer does not import this).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEntries } from "../harness/layer-guide";
import { ROLES, type LayerCard, type Role } from "./types";

export { ROLES, type Role };

/** Knowledge entries that describe each role: layer-types.md first, then the sustained-fire entry for a loop. */
const ENTRIES: Record<Role, string[]> = {
    flash: ["layer.flash"],
    "energy-core": ["layer.energy-core", "fire.flame-core"],
    "gas-puffs": ["layer.gas-puffs"],
    smoke: ["layer.smoke", "fire.sustained-smoke"],
    sparks: ["layer.sparks"],
    embers: ["layer.embers", "fire.sustained-sparks"],
    debris: ["layer.debris"],
    shockwave: ["layer.shockwave"],
    glints: ["layer.glints"],
    glow: ["fire.base-glow"],
    other: [],
};
const FILES = ["knowledge/layer-types.md", "knowledge/sustained-fire.md"];

/** Notes that tie the two knowledge files' words to these roles, where they name things differently. */
const NOTES: Partial<Record<Role, string>> = {
    "energy-core": "The fire body. In a looping fire it is fire.flame-core: a few large quads that hang and cross-fade, not a burst.",
    embers: "fire.sustained-sparks calls these \"sparks\", but at 1–2 m/s, small and rising they are embers in layer-types terms; sparks are fast (≥ 4 m/s) streaks.",
    glow: "No layer-types entry: a soft light that stays under or behind the main mass (fire.base-glow). Not an instant flash.",
    other: "None of the above; say what it is in the description.",
};

/** The knowledge text for one role: "Use for" and "Principle" of each of its entries (no examples or evidence). */
export function roleKnowledge(root: string): Map<Role, string> {
    const entries = new Map<string, string>();
    for (const f of FILES) for (const [id, e] of parseEntries(readFileSync(join(root, f), "utf8"))) entries.set(id, e.text);
    const keep = (text: string) => {
        // Heading, Use for and Principle; drop Why, Example, Hard limits and the rest.
        const cut = text.search(/\n\*\*(Why|Example|Hard limits|Exceptions|Common failure|Verify|Evidence)\.\*\*/);
        return (cut > 0 ? text.slice(0, cut) : text).replace(/^## /, "#### ").trim();
    };
    const out = new Map<Role, string>();
    for (const role of ROLES) {
        const parts = ENTRIES[role].map((id) => {
            const t = entries.get(id);
            if (!t) throw new Error(`knowledge entry ${id} (role ${role}) not found in ${FILES.join(", ")}`);
            return keep(t);
        });
        out.set(role, [NOTES[role] ?? "", ...parts].filter(Boolean).join("\n\n"));
    }
    return out;
}

/** How a layer emits, from the measured emission: continuous (rate), bursts, or both; and whether it loops. */
export function emitMode(c: LayerCard, loop = c.measure.loop): string {
    const rate = /rate (?!0\/)/.test(c.emission);
    const burst = /burst/.test(c.emission);
    const how = rate && burst ? "rate + burst" : rate ? "rate" : burst ? "burst" : "none";
    return `${how}${loop ? ", loop" : ""}`;
}

/**
 * A loop that holds a constant count by bursts whose particles live exactly one cycle: each quad is born the step the
 * last one dies (Blue Fire's BackgroundFire and Glow: 1 quad per 1 s cycle, life 1 s). Its timing is the loop itself:
 * × rate below 1 skips cycles (count 0.5 → one quad every other cycle, the sprite blinks off), a lifetime under the
 * cycle leaves a gap each cycle and one over it stacks two quads part of each cycle (an additive sprite pulses).
 */
export function relaysCycle(c: Pick<LayerCard, "emission" | "measure">): boolean {
    const m = c.measure;
    const rate = /rate (?!0\/)/.test(c.emission);
    return m.loop && !rate && /burst/.test(c.emission) && m.maxAlive > 0 && m.lifetimeSec[0] === m.lifetimeSec[1] && Math.abs(m.meanAlive - m.maxAlive) < 0.05;
}

/** Saturation of the measured mean colour, and its mean opacity (0–1). */
function look(c: LayerCard) {
    const [r, g, b, a] = c.measure.meanColor;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    return { s: max > 0 ? (max - min) / max : 0, v: max, alpha: a };
}

/**
 * Light-blocking and lasting, and very faint (≤ 0.2) or faint and dull (dark or grey): fire.sustained-smoke (peak opacity 0.06–0.2, dark grey, alpha blend,
 * life 1–1.5 s). A bright alpha flame that fades fast (toon fires) is not smoke.
 */
const smokeLike = (c: LayerCard) => {
    const { s, v, alpha } = look(c);
    const life = c.measure.lifetimeSec[1];
    if (!(c.blend === "alpha" || c.blend === "premultiplied") || life < 0.6) return false;
    return alpha <= 0.2 || (alpha <= 0.5 && (v < 0.6 || s < 0.2));
};

export interface RoleHint {
    role: Role;
    /** Which knowledge numbers the measurements matched. */
    why: string;
}

/**
 * The role the measurements point to, by the knowledge entries' numbers. Sizes are relative to the largest particle
 * of the same source, since effects are made at different scales (sustained-fire sizes are in F, the flame size).
 * A hint, not a verdict: textures and shaders (a shader-drawn flame on one still quad) can make it wrong.
 */
export function roleHint(c: LayerCard, source: LayerCard[]): RoleHint {
    const m = c.measure;
    // F, the flame size of sustained-fire: the largest particle of the source that is neither a still glow quad nor
    // smoke-like (dull and faint, or living ≥ 1.2 s); both are usually wider than the flame.
    const still = (x: LayerCard) => x.measure.meanSpeed <= 1.2 && (x.measure.meanAlive || x.measure.maxAlive) <= 2 && x.measure.lifetimeSec[0] >= 0.5;
    const moving = source.filter((x) => x.drawable && !still(x));
    const flames = moving.filter((x) => !smokeLike(x) && x.measure.lifetimeSec[1] < 1.2);
    const F = Math.max(...(flames.length ? flames : moving).map((x) => x.measure.meanSize), m.meanSize * 1e-3, 1e-6);
    const rel = m.meanSize / F;
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const at = `size ${r2(m.meanSize)} m (${r2(rel)} F, F = the source's flame particle ${r2(F)} m), speed ${r2(m.meanSpeed)} m/s, ${r2(m.meanAlive || m.maxAlive)} alive, life ${m.lifetimeSec.join("–")} s`;
    if (still(c)) {
        return { role: "glow", why: `${at}: one or two nearly still quads renewed each cycle, as fire.base-glow (speed 0, one quad, lifetime 1 s)` };
    }
    if (rel <= 0.15 || m.meanSize <= 0.12) {
        if (c.renderMode === "stretched" || m.meanSpeed >= 4) return { role: "sparks", why: `${at}: small and fast or stretched, as layer.sparks (speed 5–14 m/s, stretched)` };
        if (m.meanSpeed < 0.8) return { role: "glints", why: `${at}: small and nearly still, as layer.glints` };
        return { role: "embers", why: `${at}: small, ${r2(m.meanSpeed)} m/s, as layer.embers (speed 1–4 m/s, 0.03–0.08 m) and fire.sustained-sparks (1–2 m/s)` };
    }
    if (rel <= 0.35 && m.meanSpeed >= 3) return { role: "sparks", why: `${at}: small next to the main mass and fast, closest to layer.sparks (speed 5–14 m/s, life 0.25–0.7 s)` };
    if (smokeLike(c)) {
        const { alpha } = look(c);
        return { role: "smoke", why: `${at}, ${c.blend}, mean opacity ${r2(alpha)}: faint and lasting, as fire.sustained-smoke (2–3.5 F, opacity 0.06–0.2, alpha, life 1–1.5 s)` };
    }
    if ((c.blend === "alpha" || c.blend === "premultiplied") && m.lifetimeSec[1] >= 1 && rel >= 1.5) {
        return { role: "smoke", why: `${at}, ${c.blend}: much wider than the flame and lasting, as fire.sustained-smoke (2–3.5 F, life 1–1.5 s)` };
    }
    return { role: "energy-core", why: `${at}: a large mass that is neither still glow, small particles nor dull long-lived matter, as layer.energy-core / fire.flame-core` };
}

/**
 * Cards that are the same layer (same object, look and measurements: an effect saved twice, or a copy). Tagged once;
 * the others take the first one's tags. Key: everything the tag step reads but the ids.
 */
export function sameLayerKey(c: LayerCard): string {
    const m = c.measure;
    const r = (v: number) => Math.round(v * 100) / 100;
    return JSON.stringify([c.objectName, c.blend, c.renderMode, c.shader, [...c.textures].sort(), c.sheet, c.emission, c.shape, m.lifetimeSec.map(r), r(m.meanSpeed), r(m.meanSize), r(m.meanAlive), m.meanColor.map(r), r(m.width), r(m.height)]);
}
