// Tuning a library layer: a few multipliers (and one offset) on its ParticleSystem DTO, so a layer picked as it is can
// be brought to what the knowledge base says its role needs (slower embers, longer smoke, a denser flame). The layer's
// look (texture, material, shader) is never changed. Applied to a copy of the DTO when layers are composed
// (layers.ts composeLayers); the source bundle is not touched. No fs, no DOM: runs in Node and in the page.
// DTO fields are found by name through the library's schema (GET /v1/luna/schema), as pp-luna-data.js reads them.

/** What can be tuned, and its allowed range. A missing field means "as it is". */
export interface Tune {
    /** × particle lifetime (main.startLifetime). */
    lifetime?: number;
    /** × start speed (main.startSpeed). Velocity and force over lifetime are not scaled. */
    speed?: number;
    /** × start size of each particle (main.startSize X/Y/Z); the emitter's shape and position stay. */
    size?: number;
    /** × emission: rate over time and every burst's count. maxParticles grows with rate × lifetime. */
    rate?: number;
    /** + m/s² upward (main.gravityModifier, constant modes only): positive makes particles rise, negative fall. */
    gravityUp?: number;
    /** × opacity of the start colour. */
    opacity?: number;
    /** × red, green, blue of the start colour (0–1 each): filters the particle colour; the texture's own colour stays. */
    tint?: [number, number, number];
}

export const TUNE_LIMITS: Record<Exclude<keyof Tune, "tint">, [number, number]> & { tint: [number, number] } = {
    lifetime: [0.25, 4],
    speed: [0, 4],
    size: [0.25, 4],
    rate: [0.1, 5],
    gravityUp: [-15, 15],
    opacity: [0, 1.5],
    tint: [0, 1],
};

/** The project's gravity (y, m/s²) that gravityModifier multiplies: preview-settings.js PROJECT_GRAVITY. */
const GRAVITY_Y = -8.16;

const T = "Luna.Unity.DTO.UnityEngine.";
type Schema = { fields: Record<string, Record<string, number>> };
type Dto = unknown[];

/** Problems with a tune: values out of range (not applied), as text. Empty when it can be applied whole. */
export function checkTune(t: Tune): string[] {
    const out: string[] = [];
    for (const [k, v] of Object.entries(t) as [keyof Tune, unknown][]) {
        const [lo, hi] = TUNE_LIMITS[k] ?? [NaN, NaN];
        if (Number.isNaN(lo)) out.push(`${k}: unknown`);
        else if (k === "tint") {
            if (!Array.isArray(v) || v.length !== 3 || v.some((x) => typeof x !== "number" || x < lo || x > hi)) out.push(`tint: three numbers ${lo}–${hi}`);
        } else if (typeof v !== "number" || !(v >= lo && v <= hi)) out.push(`${k}: ${v} outside ${lo}–${hi}`);
    }
    return out;
}

/** Index of a field of a DTO type. */
function at(schema: Schema, type: string, field: string): number {
    const i = schema.fields[T + type]?.[field];
    if (i === undefined) throw new Error(`pp-luna schema has no ${type}.${field}`);
    return i;
}

/** Scales a MinMaxCurve DTO in place: constants and the curve multiplier. */
function scaleCurve(schema: Schema, c: Dto | null | undefined, k: number) {
    if (!Array.isArray(c)) return;
    for (const f of ["constantMin", "constantMax", "curveMultiplier"]) {
        const i = at(schema, "ParticleSystemTypes.MinMaxCurve", f);
        if (typeof c[i] === "number") c[i] = (c[i] as number) * k;
    }
}

/** Multiplies a MinMaxGradient DTO's colours in place: rgb by tint, alpha by opacity (constants and gradient keys). */
function scaleGradient(schema: Schema, g: Dto | null | undefined, tint: number[], opacity: number) {
    if (!Array.isArray(g)) return;
    for (const f of ["colorMin", "colorMax"]) {
        const i = at(schema, "ParticleSystemTypes.MinMaxGradient", f);
        for (let c = 0; c < 4; c++) if (typeof g[i + c] === "number") g[i + c] = (g[i + c] as number) * (c < 3 ? tint[c] : opacity);
    }
    const ck = schema.fields[T + "ParticleSystemTypes.Data.GradientColorKey"];
    const ak = schema.fields[T + "ParticleSystemTypes.Data.GradientAlphaKey"];
    for (const f of ["gradientMin", "gradientMax"]) {
        const grad = g[at(schema, "ParticleSystemTypes.MinMaxGradient", f)];
        if (!Array.isArray(grad)) continue;
        for (const key of (grad[at(schema, "ParticleSystemTypes.Gradient", "colorKeys")] as Dto[] | undefined) ?? []) {
            for (let c = 0; c < 3; c++) key[ck.color + c] = (key[ck.color + c] as number) * tint[c];
        }
        for (const key of (grad[at(schema, "ParticleSystemTypes.Gradient", "alphaKeys")] as Dto[] | undefined) ?? []) {
            key[ak.alpha] = (key[ak.alpha] as number) * opacity;
        }
    }
}

/**
 * A copy of a ParticleSystem DTO with the tune applied. Throws on a value out of range (checkTune) or a gravity change
 * on a curve (only constant gravity can be shifted).
 */
export function tuneDto(schema: Schema, dto: Dto, t: Tune): Dto {
    const problems = checkTune(t);
    if (problems.length) throw new Error(`tune: ${problems.join("; ")}`);
    const d = structuredClone(dto);
    const main = d[at(schema, "Components.ParticleSystem", "main")] as Dto;
    const mm = (f: string) => at(schema, "ParticleSystemModules.MainModule", f);
    if (t.lifetime !== undefined) scaleCurve(schema, main[mm("startLifetime")] as Dto, t.lifetime);
    if (t.speed !== undefined) scaleCurve(schema, main[mm("startSpeed")] as Dto, t.speed);
    if (t.size !== undefined) for (const f of ["startSizeX", "startSizeY", "startSizeZ"]) scaleCurve(schema, main[mm(f)] as Dto, t.size);
    if (t.rate !== undefined) {
        const emission = d[at(schema, "Components.ParticleSystem", "emission")] as Dto | null;
        if (Array.isArray(emission)) {
            scaleCurve(schema, emission[at(schema, "ParticleSystemModules.EmissionModule", "rateOverTime")] as Dto, t.rate);
            for (const b of (emission[at(schema, "ParticleSystemModules.EmissionModule", "bursts")] as Dto[] | undefined) ?? []) {
                scaleCurve(schema, b[at(schema, "ParticleSystemTypes.Burst", "count")] as Dto, t.rate);
                for (const f of ["minCount", "maxCount"]) {
                    const i = at(schema, "ParticleSystemTypes.Burst", f);
                    if (typeof b[i] === "number") b[i] = Math.round((b[i] as number) * t.rate);
                }
            }
        }
    }
    // More births or longer lives need room: maxParticles grows with them, or births are dropped silently.
    const grow = Math.max(1, t.rate ?? 1) * Math.max(1, t.lifetime ?? 1);
    if (grow > 1 && typeof main[mm("maxParticles")] === "number") main[mm("maxParticles")] = Math.ceil((main[mm("maxParticles")] as number) * grow);
    if (t.gravityUp) {
        const g = main[mm("gravityModifier")] as Dto | null;
        const mode = Array.isArray(g) ? (g[at(schema, "ParticleSystemTypes.MinMaxCurve", "mode")] as number) | 0 : 0;
        if (Array.isArray(g) && mode !== 0 && mode !== 3) throw new Error("tune: gravityUp on a gravity curve; only constant gravity can be shifted");
        // gravity = modifier × GRAVITY_Y; up by gravityUp: modifier − gravityUp / |GRAVITY_Y|.
        const shift = t.gravityUp / GRAVITY_Y;
        if (Array.isArray(g)) for (const f of ["constantMin", "constantMax"]) {
            const i = at(schema, "ParticleSystemTypes.MinMaxCurve", f);
            g[i] = ((g[i] as number) ?? 0) + shift;
        }
        else throw new Error("tune: the layer has no gravityModifier to shift");
    }
    if (t.tint || t.opacity !== undefined) scaleGradient(schema, main[mm("startColor")] as Dto, t.tint ?? [1, 1, 1], t.opacity ?? 1);
    return d;
}

/** The tune in a few words, for notes ("lifetime ×1.4, speed ×0.6"). */
export function tuneText(t: Tune): string {
    const parts: string[] = [];
    const x = (k: string, v: number | undefined) => v !== undefined && v !== 1 && parts.push(`${k} ×${Math.round(v * 100) / 100}`);
    x("lifetime", t.lifetime);
    x("speed", t.speed);
    x("size", t.size);
    x("rate", t.rate);
    if (t.gravityUp) parts.push(`gravity ${t.gravityUp > 0 ? "+" : ""}${t.gravityUp} m/s² up`);
    x("opacity", t.opacity);
    if (t.tint && t.tint.some((v) => v !== 1)) parts.push(`tint ${t.tint.map((v) => Math.round(v * 100) / 100).join("/")}`);
    return parts.join(", ");
}
