// A layer's ParticleSystem DTO as named JSON and back, so a model can read and edit it (the layer edit, edit.ts).
// The DTO is the Particles Library's pp-luna array (fields by index, GET /v1/luna/schema); the doc names every field the
// schema names, opens MinMaxCurves, MinMaxGradients, Gradients and Bursts into objects, and keeps the rest as values.
// docToDto writes the named fields back over a copy of the original DTO, so anything the doc does not name stays.
// No fs, no DOM: runs in Node and in the page.

const T = "Luna.Unity.DTO.UnityEngine.";
export type Schema = { fields: Record<string, Record<string, number>> };
type Dto = unknown[];

/** Unity's MinMaxCurve modes and MinMaxGradient modes, by their DTO number. */
export const CURVE_MODES = ["constant", "curve", "twoCurves", "twoConstants"] as const;
export const GRADIENT_MODES = ["color", "gradient", "twoColors", "twoGradients", "randomColor"] as const;

/** One key of an AnimationCurve (Luna's Keyframe: 7 numbers). */
export interface DocKey {
    time: number;
    value: number;
    inSlope: number;
    outSlope: number;
    tangentMode: number;
    leftMode: number;
    rightMode: number;
}
export interface DocCurve {
    mode: (typeof CURVE_MODES)[number];
    /** Constant modes: the value (constant) or the range (twoConstants). null in the source means Infinity. */
    constantMin: number | null;
    constantMax: number | null;
    /** Curve modes: the curves (time 0–1 of the particle's life or of the system's duration) × curveMultiplier. */
    curveMultiplier: number | null;
    curveMin: DocKey[] | null;
    curveMax: DocKey[] | null;
}
export interface DocGradient {
    mode: number;
    /** rgba 0–1 and time 0–1. */
    colorKeys: { color: number[]; time: number }[];
    alphaKeys: { alpha: number; time: number }[];
}
export interface DocMinMaxGradient {
    mode: (typeof GRADIENT_MODES)[number];
    colorMin: number[];
    colorMax: number[];
    gradientMin: DocGradient | null;
    gradientMax: DocGradient | null;
}

/** Fields that hold a MinMaxCurve (C) or a MinMaxGradient (G), per module type. Bursts are EmissionModule.bursts. */
const KINDS: Record<string, Record<string, "C" | "G">> = {
    MainModule: Object.fromEntries([
        ...["startDelay", "startLifetime", "startSpeed", "startSizeX", "startSizeY", "startSizeZ", "startRotationX", "startRotationY", "startRotationZ", "gravityModifier"].map((f) => [f, "C"]),
        ["startColor", "G"],
    ]),
    EmissionModule: { rateOverTime: "C", rateOverDistance: "C" },
    ShapeModule: { radiusSpeed: "C", arcSpeed: "C" },
    ColorOverLifetimeModule: { color: "G" },
    ColorBySpeedModule: { color: "G" },
    SizeOverLifetimeModule: { x: "C", y: "C", z: "C" },
    SizeBySpeedModule: { x: "C", y: "C", z: "C" },
    RotationOverLifetimeModule: { x: "C", y: "C", z: "C" },
    RotationBySpeedModule: { x: "C", y: "C", z: "C" },
    VelocityOverLifetimeModule: Object.fromEntries(
        ["x", "y", "z", "radial", "speedModifier", "orbitalX", "orbitalY", "orbitalZ", "orbitalOffsetX", "orbitalOffsetY", "orbitalOffsetZ"].map((f) => [f, "C"])
    ),
    LimitVelocityOverLifetimeModule: { limit: "C", limitX: "C", limitY: "C", limitZ: "C", drag: "C" },
    InheritVelocityModule: { curve: "C" },
    ForceOverLifetimeModule: { x: "C", y: "C", z: "C" },
    NoiseModule: Object.fromEntries(
        ["strengthX", "strengthY", "strengthZ", "scrollSpeed", "remapX", "remapY", "remapZ", "positionAmount", "rotationAmount", "sizeAmount"].map((f) => [f, "C"])
    ),
    TextureSheetAnimationModule: { frameOverTime: "C", startFrame: "C" },
};

/** The modules of Components.ParticleSystem and their DTO types. */
const MODULES: Record<string, string> = {
    main: "MainModule",
    emission: "EmissionModule",
    shape: "ShapeModule",
    velocityOverLifetime: "VelocityOverLifetimeModule",
    limitVelocityOverLifetime: "LimitVelocityOverLifetimeModule",
    inheritVelocity: "InheritVelocityModule",
    forceOverLifetime: "ForceOverLifetimeModule",
    colorOverLifetime: "ColorOverLifetimeModule",
    colorBySpeed: "ColorBySpeedModule",
    sizeOverLifetime: "SizeOverLifetimeModule",
    sizeBySpeed: "SizeBySpeedModule",
    rotationOverLifetime: "RotationOverLifetimeModule",
    rotationBySpeed: "RotationBySpeedModule",
    noise: "NoiseModule",
    textureSheetAnimation: "TextureSheetAnimationModule",
};

/** Fields of a DTO type in index order, each with its width (how many array slots it takes; the last: the rest). */
function layout(schema: Schema, type: string): { name: string; at: number; width: number | null }[] {
    const fields = schema.fields[T + type];
    if (!fields) throw new Error(`pp-luna schema has no ${type}`);
    const list = Object.entries(fields).sort((a, b) => a[1] - b[1]);
    return list.map(([name, at], i) => ({ name, at, width: i + 1 < list.length ? list[i + 1][1] - at : null }));
}

const num = (v: unknown, where: string): number => {
    if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${where}: expected a number, got ${JSON.stringify(v)}`);
    return v;
};
const numOrNull = (v: unknown, where: string): number | null => (v === null ? null : num(v, where));

// --- curves -------------------------------------------------------------------------------------------------------

function keysToDoc(flat: unknown): DocKey[] | null {
    if (!Array.isArray(flat)) return null;
    const out: DocKey[] = [];
    for (let i = 0; i + 6 < flat.length; i += 7) {
        const [time, value, inSlope, outSlope, tangentMode, leftMode, rightMode] = flat.slice(i, i + 7) as number[];
        out.push({ time, value, inSlope, outSlope, tangentMode, leftMode, rightMode });
    }
    return out;
}

function keysFromDoc(keys: unknown, where: string): number[] | null {
    if (keys === null || keys === undefined) return null;
    if (!Array.isArray(keys)) throw new Error(`${where}: expected a list of keys or null`);
    return keys.flatMap((k, i) => {
        const w = `${where}[${i}]`;
        const o = k as Partial<DocKey>;
        return [num(o.time, `${w}.time`), num(o.value, `${w}.value`), num(o.inSlope ?? 0, `${w}.inSlope`), num(o.outSlope ?? 0, `${w}.outSlope`), num(o.tangentMode ?? 0, `${w}.tangentMode`), num(o.leftMode ?? 0, `${w}.leftMode`), num(o.rightMode ?? 0, `${w}.rightMode`)];
    });
}

function curveToDoc(schema: Schema, d: unknown): DocCurve | null {
    if (!Array.isArray(d)) return null;
    const f = schema.fields[T + "ParticleSystemTypes.MinMaxCurve"];
    return {
        mode: CURVE_MODES[(d[f.mode] as number) | 0] ?? "constant",
        constantMin: d[f.constantMin] as number | null,
        constantMax: d[f.constantMax] as number | null,
        curveMultiplier: d[f.curveMultiplier] as number | null,
        curveMin: keysToDoc(d[f.curveMin]),
        curveMax: keysToDoc(d[f.curveMax]),
    };
}

function curveFromDoc(schema: Schema, doc: unknown, original: unknown, where: string): Dto | null {
    if (doc === null) return null;
    const c = doc as Partial<DocCurve>;
    const mode = CURVE_MODES.indexOf(c.mode as DocCurve["mode"]);
    if (mode < 0) throw new Error(`${where}.mode: one of ${CURVE_MODES.join(", ")}`);
    const f = schema.fields[T + "ParticleSystemTypes.MinMaxCurve"];
    const out = Array.isArray(original) ? structuredClone(original) : new Array(Math.max(...Object.values(f)) + 1).fill(null);
    out[f.mode] = mode;
    out[f.constantMin] = numOrNull(c.constantMin ?? 0, `${where}.constantMin`);
    out[f.constantMax] = numOrNull(c.constantMax ?? 0, `${where}.constantMax`);
    out[f.curveMultiplier] = numOrNull(c.curveMultiplier ?? 1, `${where}.curveMultiplier`);
    out[f.curveMin] = keysFromDoc(c.curveMin, `${where}.curveMin`);
    out[f.curveMax] = keysFromDoc(c.curveMax, `${where}.curveMax`);
    if ((mode === 1 || mode === 2) && !out[f.curveMax]) throw new Error(`${where}: mode ${c.mode} needs curveMax keys`);
    if (mode === 2 && !out[f.curveMin]) throw new Error(`${where}: mode twoCurves needs curveMin keys`);
    return out;
}

// --- gradients ----------------------------------------------------------------------------------------------------

function gradientToDoc(schema: Schema, g: unknown): DocGradient | null {
    if (!Array.isArray(g)) return null;
    const f = schema.fields[T + "ParticleSystemTypes.Gradient"];
    const ck = schema.fields[T + "ParticleSystemTypes.Data.GradientColorKey"];
    const ak = schema.fields[T + "ParticleSystemTypes.Data.GradientAlphaKey"];
    return {
        mode: (g[f.mode] as number) | 0,
        colorKeys: ((g[f.colorKeys] as Dto[] | null) ?? []).map((k) => ({ color: (k as number[]).slice(ck.color, ck.color + 4), time: (k as number[])[ck.time] })),
        alphaKeys: ((g[f.alphaKeys] as Dto[] | null) ?? []).map((k) => ({ alpha: (k as number[])[ak.alpha], time: (k as number[])[ak.time] })),
    };
}

function gradientFromDoc(schema: Schema, doc: unknown, original: unknown, where: string): Dto | null {
    if (doc === null || doc === undefined) return null;
    const g = doc as Partial<DocGradient>;
    const f = schema.fields[T + "ParticleSystemTypes.Gradient"];
    const ck = schema.fields[T + "ParticleSystemTypes.Data.GradientColorKey"];
    const ak = schema.fields[T + "ParticleSystemTypes.Data.GradientAlphaKey"];
    if (!Array.isArray(g.colorKeys) || !Array.isArray(g.alphaKeys)) throw new Error(`${where}: colorKeys and alphaKeys are lists`);
    if (g.colorKeys.length > 8 || g.alphaKeys.length > 8) throw new Error(`${where}: at most 8 colour keys and 8 alpha keys (Unity's limit)`);
    const out = Array.isArray(original) ? structuredClone(original) : [0, [], []];
    out[f.mode] = num(g.mode ?? 0, `${where}.mode`);
    out[f.colorKeys] = g.colorKeys.map((k, i) => {
        const c = k.color;
        if (!Array.isArray(c) || (c.length !== 3 && c.length !== 4)) throw new Error(`${where}.colorKeys[${i}].color: [r, g, b] or [r, g, b, a], 0–1`);
        const key: number[] = [];
        const rgba = [...c, c.length === 3 ? 1 : c[3]].slice(0, 4).map((v, j) => num(v, `${where}.colorKeys[${i}].color[${j}]`));
        rgba.forEach((v, j) => (key[ck.color + j] = v));
        key[ck.time] = num(k.time, `${where}.colorKeys[${i}].time`);
        return key;
    });
    out[f.alphaKeys] = g.alphaKeys.map((k, i) => {
        const key: number[] = [];
        key[ak.alpha] = num(k.alpha, `${where}.alphaKeys[${i}].alpha`);
        key[ak.time] = num(k.time, `${where}.alphaKeys[${i}].time`);
        return key;
    });
    return out;
}

function minMaxGradientToDoc(schema: Schema, d: unknown): DocMinMaxGradient | null {
    if (!Array.isArray(d)) return null;
    const f = schema.fields[T + "ParticleSystemTypes.MinMaxGradient"];
    return {
        mode: GRADIENT_MODES[(d[f.mode] as number) | 0] ?? "color",
        colorMin: d.slice(f.colorMin, f.colorMin + 4) as number[],
        colorMax: d.slice(f.colorMax, f.colorMax + 4) as number[],
        gradientMin: gradientToDoc(schema, d[f.gradientMin]),
        gradientMax: gradientToDoc(schema, d[f.gradientMax]),
    };
}

function minMaxGradientFromDoc(schema: Schema, doc: unknown, original: unknown, where: string): Dto | null {
    if (doc === null) return null;
    const g = doc as Partial<DocMinMaxGradient>;
    const mode = GRADIENT_MODES.indexOf(g.mode as DocMinMaxGradient["mode"]);
    if (mode < 0) throw new Error(`${where}.mode: one of ${GRADIENT_MODES.join(", ")}`);
    const f = schema.fields[T + "ParticleSystemTypes.MinMaxGradient"];
    const o = Array.isArray(original) ? original : null;
    const out = o ? structuredClone(o) : new Array(f.colorMax + 4).fill(0);
    out[f.mode] = mode;
    for (const k of ["colorMin", "colorMax"] as const) {
        const c = g[k] ?? [1, 1, 1, 1];
        if (!Array.isArray(c) || c.length !== 4) throw new Error(`${where}.${k}: [r, g, b, a], 0–1`);
        c.forEach((v, j) => (out[f[k] + j] = num(v, `${where}.${k}[${j}]`)));
    }
    out[f.gradientMin] = gradientFromDoc(schema, g.gradientMin, o?.[f.gradientMin], `${where}.gradientMin`);
    out[f.gradientMax] = gradientFromDoc(schema, g.gradientMax, o?.[f.gradientMax], `${where}.gradientMax`);
    if ((mode === 1 || mode === 3 || mode === 4) && !out[f.gradientMax]) throw new Error(`${where}: mode ${g.mode} needs gradientMax`);
    if (mode === 3 && !out[f.gradientMin]) throw new Error(`${where}: mode twoGradients needs gradientMin`);
    return out;
}

// --- modules ------------------------------------------------------------------------------------------------------

function burstsToDoc(schema: Schema, list: unknown) {
    if (!Array.isArray(list)) return list;
    return list.map((b) => {
        const out: Record<string, unknown> = {};
        for (const { name, at } of layout(schema, "ParticleSystemTypes.Burst")) out[name] = name === "count" ? curveToDoc(schema, (b as Dto)[at]) : (b as Dto)[at];
        return out;
    });
}

function burstsFromDoc(schema: Schema, doc: unknown, original: unknown, where: string): unknown {
    if (doc === null) return null;
    if (!Array.isArray(doc)) throw new Error(`${where}: a list of bursts`);
    const orig = Array.isArray(original) ? (original as Dto[]) : [];
    return doc.map((b, i) => {
        const w = `${where}[${i}]`;
        const src = (b ?? {}) as Record<string, unknown>;
        const out = orig[i] ? structuredClone(orig[i]) : [];
        for (const { name, at } of layout(schema, "ParticleSystemTypes.Burst")) {
            if (!(name in src)) {
                if (!orig[i]) throw new Error(`${w}.${name}: missing in a new burst`);
                continue;
            }
            out[at] = name === "count" ? curveFromDoc(schema, src[name], orig[i]?.[at], `${w}.count`) : num(src[name], `${w}.${name}`);
        }
        return out;
    });
}

function moduleToDoc(schema: Schema, type: string, d: unknown): Record<string, unknown> | null {
    if (!Array.isArray(d)) return null;
    const kinds = KINDS[type] ?? {};
    const out: Record<string, unknown> = {};
    for (const { name, at, width } of layout(schema, "ParticleSystemModules." + type)) {
        const kind = kinds[name];
        if (kind === "C") out[name] = curveToDoc(schema, d[at]);
        else if (kind === "G") out[name] = minMaxGradientToDoc(schema, d[at]);
        else if (type === "EmissionModule" && name === "bursts") out[name] = burstsToDoc(schema, d[at]);
        else out[name] = width !== null && width > 1 ? d.slice(at, at + width) : d[at];
    }
    return out;
}

function sameShape(a: unknown, b: unknown): boolean {
    if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length;
    if (a === null || b === null) return true;
    return typeof a === typeof b;
}

function moduleFromDoc(schema: Schema, type: string, doc: unknown, original: unknown, where: string): Dto | null {
    if (doc === null) return null;
    if (typeof doc !== "object" || Array.isArray(doc)) throw new Error(`${where}: an object of fields`);
    if (!Array.isArray(original)) throw new Error(`${where}: the source layer has no ${type}; a module cannot be added`);
    const src = doc as Record<string, unknown>;
    const kinds = KINDS[type] ?? {};
    const fields = layout(schema, "ParticleSystemModules." + type);
    const known = new Set(fields.map((f) => f.name));
    for (const k of Object.keys(src)) if (!known.has(k)) throw new Error(`${where}.${k}: no such field (fields: ${[...known].join(", ")})`);
    const out = structuredClone(original);
    for (const { name, at, width } of fields) {
        if (!(name in src)) continue;
        const v = src[name];
        const w = `${where}.${name}`;
        const kind = kinds[name];
        if (kind === "C") out[at] = curveFromDoc(schema, v, original[at], w);
        else if (kind === "G") out[at] = minMaxGradientFromDoc(schema, v, original[at], w);
        else if (type === "EmissionModule" && name === "bursts") out[at] = burstsFromDoc(schema, v, original[at], w);
        else if (width !== null && width > 1) {
            if (!Array.isArray(v) || v.length !== width) throw new Error(`${w}: a list of ${width} values`);
            v.forEach((x, j) => (out[at + j] = x));
        } else {
            if (!sameShape(v, original[at])) throw new Error(`${w}: expected ${Array.isArray(original[at]) ? `a list of ${(original[at] as Dto).length}` : typeof original[at]}, got ${JSON.stringify(v)}`);
            out[at] = typeof original[at] === "boolean" && typeof v === "number" ? !!v : v;
        }
    }
    return out;
}

/** The named doc of a ParticleSystem DTO: { main: {...}, emission: {...}, ..., useAutoRandomSeed, randomSeed }. */
export function dtoToDoc(schema: Schema, dto: Dto): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const { name, at } of layout(schema, "Components.ParticleSystem")) {
        const type = MODULES[name];
        out[name] = type ? moduleToDoc(schema, type, dto[at]) : dto[at];
    }
    return out;
}

/**
 * A ParticleSystem DTO from its named doc, written over a copy of the original DTO. Throws with the field's path on an
 * unknown field, a wrong type, or a module the source does not have (null modules stay null: off and absent).
 */
export function docToDto(schema: Schema, doc: Record<string, unknown>, original: Dto): Dto {
    if (!doc || typeof doc !== "object") throw new Error("layer.json: an object");
    const fields = layout(schema, "Components.ParticleSystem");
    const known = new Set(fields.map((f) => f.name));
    for (const k of Object.keys(doc)) if (!known.has(k)) throw new Error(`particleSystem.${k}: no such module (modules: ${[...known].join(", ")})`);
    const out = structuredClone(original);
    for (const { name, at } of fields) {
        if (!(name in doc)) continue;
        const type = MODULES[name];
        out[at] = type ? moduleFromDoc(schema, type, doc[name], original[at], `particleSystem.${name}`) : doc[name];
    }
    return out;
}
