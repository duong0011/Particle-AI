// Layer plan: the step before a recipe in the prompt playground. The model proposes one entry per emitter (its role
// and its visual job, in words and rough numbers); the user edits it in the panel; the recipe is then written to it.
// Shared by the panel (checks an edited plan) and the runner (checks the model's plan). Schema for the model:
// schemas/layer-plan.schema.json.

export type LayerRole = "primary" | "secondary" | "tertiary";
export const LAYER_ROLES: LayerRole[] = ["primary", "secondary", "tertiary"];

/**
 * Kinds of layer. Each (but "other") has an entry layer.<id> in knowledge/layer-types.md that says how to build it;
 * `npm run knowledge -- --check` keeps the two in step. Also the enum in schemas/layer-plan.schema.json.
 */
export const LAYER_TYPES = [
    { id: "flash", label: "flash / glow" },
    { id: "energy-core", label: "khối sáng chính (lửa, năng lượng)" },
    { id: "gas-puffs", label: "khối khí đục (độc, bụi, mây)" },
    { id: "smoke", label: "khói / đuôi" },
    { id: "sparks", label: "tia lửa / vệt nhanh" },
    { id: "embers", label: "tàn lửa / bụi bay chậm" },
    { id: "debris", label: "mảnh vụn / giọt rơi" },
    { id: "shockwave", label: "sóng xung kích (xấp xỉ)" },
    { id: "glints", label: "lấp lánh / sao" },
    { id: "stream", label: "phát liên tục (aura, vòi, vệt)" },
    { id: "other", label: "khác" },
] as const;
export type LayerType = (typeof LAYER_TYPES)[number]["id"];
const TYPE_IDS: string[] = LAYER_TYPES.map((t) => t.id);

export interface PlanLayer {
    id: string;
    /** Which kind of layer (knowledge/layer-types.md). */
    type: LayerType;
    role: LayerRole;
    /** The one visual job of this layer. */
    purpose: string;
    startSec: number;
    lifetimeSec: [number, number];
    blend: "additive" | "alpha";
    /** Burst or rate, and roughly how many particles. */
    emission: string;
    /** Speed, direction, drag, gravity or buoyancy. */
    motion: string;
    /** Size, colour over life, opacity, texture, billboard or stretched. */
    look: string;
}

export interface LayerPlan {
    name: string;
    /** How the effect should read, in one or two sentences. */
    summary: string;
    durationSec: number;
    layers: PlanLayer[];
}

export const MAX_LAYERS = 8;
const SLUG = /^[a-z0-9][a-z0-9_-]*$/;

/** Problems with a plan, as "path: message". Empty when it can be built. */
export function checkPlan(input: unknown): string[] {
    const errors: string[] = [];
    const p = input as Partial<LayerPlan> | null;
    if (!p || typeof p !== "object") return ["(root): not an object"];
    if (typeof p.name !== "string" || !p.name.trim()) errors.push("name: empty");
    if (typeof p.summary !== "string") errors.push("summary: not text");
    if (!(typeof p.durationSec === "number" && p.durationSec > 0 && p.durationSec <= 60)) errors.push("durationSec: must be 0–60 s");
    if (!Array.isArray(p.layers) || !p.layers.length) return [...errors, "layers: at least one layer"];
    if (p.layers.length > MAX_LAYERS) errors.push(`layers: at most ${MAX_LAYERS}`);
    const ids = new Set<string>();
    p.layers.forEach((l, i) => {
        const at = `layers/${i}`;
        if (typeof l?.id !== "string" || !SLUG.test(l.id)) errors.push(`${at}/id: slug a-z, 0-9, _ -`);
        else if (ids.has(l.id)) errors.push(`${at}/id: "${l.id}" used twice`);
        else ids.add(l.id);
        if (!TYPE_IDS.includes(l?.type)) errors.push(`${at}/type: ${TYPE_IDS.join(" | ")}`);
        if (!LAYER_ROLES.includes(l?.role)) errors.push(`${at}/role: ${LAYER_ROLES.join(" | ")}`);
        if (l?.blend !== "additive" && l?.blend !== "alpha") errors.push(`${at}/blend: additive | alpha`);
        if (!(typeof l?.startSec === "number" && l.startSec >= 0 && l.startSec <= 60)) errors.push(`${at}/startSec: 0–60 s`);
        const life = l?.lifetimeSec;
        if (!(Array.isArray(life) && life.length === 2 && life.every((v) => typeof v === "number" && v > 0 && v <= 60) && life[0] <= life[1])) {
            errors.push(`${at}/lifetimeSec: [min, max], 0 < min ≤ max ≤ 60`);
        }
        for (const k of ["purpose", "emission", "motion", "look"] as const) {
            if (typeof l?.[k] !== "string" || !l[k].trim()) errors.push(`${at}/${k}: empty`);
        }
    });
    return errors;
}

/**
 * A guess at the type of an emitter from its fields, for recipes that did not come from a plan. The panel shows it
 * as the default and the user can change it.
 */
export function guessLayerType(e: {
    burst?: { count: [number, number] } | null;
    ratePerSec?: number | null;
    lifetimeSec: [number, number];
    speedMps: [number, number];
    gravityMps2: [number, number, number];
    startSize: [number, number];
    render: { mode: string; blend: string };
}): LayerType {
    const additive = e.render.blend === "additive";
    const maxSpeed = e.speedMps[1];
    const maxSize = e.startSize[1];
    const g = e.gravityMps2[1];
    // One still glow, or a short-lived additive pop.
    if (additive && !e.ratePerSec && ((e.burst?.count[1] ?? 0) <= 2 && maxSpeed <= 0.5 || e.lifetimeSec[1] <= 0.2)) return "flash";
    if (e.render.mode === "stretched" && additive && maxSpeed >= 4) return "sparks";
    if (g <= -4) return "debris";
    if (e.ratePerSec && !e.burst) return "stream";
    if (!additive) return g > 0 && maxSize >= 0.5 ? "smoke" : "gas-puffs";
    if (maxSize <= 0.1) return maxSpeed <= 2 ? "glints" : "embers";
    return "energy-core";
}
