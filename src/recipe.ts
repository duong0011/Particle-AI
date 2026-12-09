// Particle recipe v0.2.0: an engine-independent description of a particle effect.
// Conventions: Y-up, metres, seconds, curve time normalised 0–1 over a particle's life, colours as sRGB hex,
// size = particle diameter in metres. Renderers (src/renderers/*) translate this into their own systems.
// 0.2.0 adds looping emitters (loop, prewarm) and an emission offset (shape.offsetM). A 0.1.0 recipe is still valid
// as long as it uses none of them.

export const RECIPE_SCHEMA_VERSION = "0.2.0";
/** Versions checkRecipe() accepts; fields added after a version are unknown fields in it. */
export const RECIPE_SCHEMA_VERSIONS = ["0.1.0", "0.2.0"] as const;

/** [min, max]: a value picked at random between the two for each particle. Equal values: a constant. */
export type Range = [number, number];
/** [time 0–1, value]. */
export type CurveKey = [number, number];
/** [time 0–1, "#RRGGBB"]. */
export type ColorKey = [number, string];

export type ShapeType = "point" | "sphere" | "hemisphere" | "cone";
export type BlendMode = "additive" | "alpha";
export type RenderMode = "billboard" | "stretched";
/** Allowlisted textures; each renderer maps these to its own files. */
export type TextureId = "soft" | "default";

export interface EmitterRecipe {
    /** Stable id (slug), used to point at a layer when editing. */
    id: string;
    /** When the emitter starts, seconds after the effect starts. */
    startSec: number;
    /** How long the emitter emits (rate); defaults to the recipe's durationSec. A looping emitter repeats this cycle. */
    durationSec?: number;
    /** Repeat the emitter's cycle (durationSec) until the effect stops; a burst fires at the start of every cycle. */
    loop?: boolean;
    /** Looping only: start as if the emitter had already run for one particle lifetime (no empty start). */
    prewarm?: boolean;
    /** One burst at startSec. */
    burst?: { count: Range };
    /** Continuous emission while the emitter runs. */
    ratePerSec?: number;
    lifetimeSec: Range;
    speedMps: Range;
    /** Shapes point along +Y (up): cone and hemisphere open upwards. offsetM moves the shape from the effect origin. */
    shape: { type: ShapeType; radius: number; angleDeg?: number; offsetM?: [number, number, number] };
    gravityMps2: [number, number, number];
    /** Speed lost per second, m/s² along the motion (0 = none); speed never goes below 0. */
    drag?: number;
    noise?: { strength: number; frequency: number };
    startSize: Range;
    /** Multiplier of startSize over the particle's life. */
    sizeCurve: CurveKey[];
    /** Start rotation in degrees (billboards). */
    startRotationDeg?: Range;
    /** Spin in degrees per second. */
    angularVelocityDeg?: Range;
    colorGradient: ColorKey[];
    opacityCurve: CurveKey[];
    /** lengthScale (stretched only): streak length as a multiple of the particle's size (Unity Renderer.lengthScale). */
    render: { mode: RenderMode; lengthScale?: number; blend: BlendMode; texture: TextureId; sortOrder?: number };
    maxParticles: number;
}

export interface ParticleRecipe {
    schemaVersion: string;
    name: string;
    seed: number;
    durationSec: number;
    emitters: EmitterRecipe[];
}

export interface RecipeError {
    path: string;
    message: string;
}

const SHAPES: ShapeType[] = ["point", "sphere", "hemisphere", "cone"];
const BLENDS: BlendMode[] = ["additive", "alpha"];
const MODES: RenderMode[] = ["billboard", "stretched"];
const TEXTURES: TextureId[] = ["soft", "default"];
/** Unity gradients hold at most 8 colour keys and 8 alpha keys. */
const MAX_GRADIENT_KEYS = 8;
const MAX_PARTICLES = 20000;
/** Allowed keys per object (G1): the format has no extension fields, so a misspelt optional field is an error. */
const KEYS_0_2_0 = {
    recipe: ["schemaVersion", "name", "seed", "durationSec", "emitters"],
    emitter: [
        "id", "startSec", "durationSec", "loop", "prewarm", "burst", "ratePerSec", "lifetimeSec", "speedMps", "shape", "gravityMps2", "drag", "noise",
        "startSize", "sizeCurve", "startRotationDeg", "angularVelocityDeg", "colorGradient", "opacityCurve", "render", "maxParticles",
    ],
    burst: ["count"],
    shape: ["type", "radius", "angleDeg", "offsetM"],
    noise: ["strength", "frequency"],
    render: ["mode", "lengthScale", "blend", "texture", "sortOrder"],
};
/** 0.1.0: the same without the fields 0.2.0 added. */
const KEYS_0_1_0 = {
    ...KEYS_0_2_0,
    emitter: KEYS_0_2_0.emitter.filter((k) => k !== "loop" && k !== "prewarm"),
    shape: KEYS_0_2_0.shape.filter((k) => k !== "offsetM"),
};

/**
 * Minimal structural and semantic check. A recipe with errors must not be rendered.
 * @returns the errors; empty when the recipe is usable
 */
export function checkRecipe(input: unknown): RecipeError[] {
    const errors: RecipeError[] = [];
    const fail = (path: string, message: string) => errors.push({ path, message });
    const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
    const num = (v: unknown, path: string, min = -Infinity, max = Infinity): boolean => {
        if (typeof v !== "number" || !Number.isFinite(v)) {
            fail(path, "must be a finite number");
            return false;
        }
        if (v < min || v > max) {
            fail(path, `must be in [${min}, ${max}]`);
            return false;
        }
        return true;
    };
    const range = (v: unknown, path: string, min = -Infinity, max = Infinity) => {
        if (!Array.isArray(v) || v.length !== 2) {
            return fail(path, "must be [min, max]");
        }
        if (num(v[0], `${path}[0]`, min, max) && num(v[1], `${path}[1]`, min, max) && v[0] > v[1]) {
            fail(path, "min must be <= max");
        }
    };
    const keys = (v: unknown, path: string, value: (x: unknown, p: string) => void, maxKeys = Infinity) => {
        if (!Array.isArray(v) || v.length === 0) {
            return fail(path, "must be a non-empty list of [time, value]");
        }
        if (v.length > maxKeys) {
            fail(path, `at most ${maxKeys} keys`);
        }
        let last = -Infinity;
        v.forEach((k, i) => {
            if (!Array.isArray(k) || k.length !== 2) {
                return fail(`${path}[${i}]`, "must be [time, value]");
            }
            if (num(k[0], `${path}[${i}][0]`, 0, 1)) {
                if (k[0] <= last) {
                    fail(`${path}[${i}][0]`, "key times must increase");
                }
                last = k[0];
            }
            value(k[1], `${path}[${i}][1]`);
        });
        const first = v[0], end = v[v.length - 1];
        if (v.length >= 2 && Array.isArray(first) && Array.isArray(end)) {
            if (first[0] !== 0) {
                fail(`${path}[0][0]`, "a curve with two or more keys starts at time 0");
            }
            if (end[0] !== 1) {
                fail(`${path}[${v.length - 1}][0]`, "a curve with two or more keys ends at time 1");
            }
        }
    };
    const known = (v: Record<string, unknown>, path: string, allowed: string[]) => {
        for (const k of Object.keys(v)) {
            if (!allowed.includes(k)) {
                fail(path ? `${path}.${k}` : k, "unknown field");
            }
        }
    };
    const oneOf = <T extends string>(v: unknown, path: string, allowed: T[]) => {
        if (!allowed.includes(v as T)) {
            fail(path, `must be one of ${allowed.join(", ")}`);
        }
    };

    if (!isObj(input)) {
        return [{ path: "", message: "recipe must be an object" }];
    }
    if (!(RECIPE_SCHEMA_VERSIONS as readonly unknown[]).includes(input.schemaVersion)) {
        fail("schemaVersion", `must be one of ${RECIPE_SCHEMA_VERSIONS.map((v) => `"${v}"`).join(", ")}`);
    }
    const KEYS = input.schemaVersion === "0.1.0" ? KEYS_0_1_0 : KEYS_0_2_0;
    known(input, "", KEYS.recipe);
    if (typeof input.name !== "string" || !input.name) {
        fail("name", "must be a non-empty string");
    }
    num(input.seed, "seed", 0, 2 ** 31 - 1);
    num(input.durationSec, "durationSec", 0.01, 60);
    if (!Array.isArray(input.emitters) || input.emitters.length === 0) {
        fail("emitters", "must be a non-empty list");
        return errors;
    }
    const ids = new Set<string>();
    input.emitters.forEach((e: unknown, i: number) => {
        const p = `emitters[${i}]`;
        if (!isObj(e)) {
            return fail(p, "must be an object");
        }
        known(e, p, KEYS.emitter);
        if (typeof e.id !== "string" || !/^[a-z0-9][a-z0-9_-]*$/.test(e.id)) {
            fail(`${p}.id`, "must be a slug (a-z, 0-9, _ -)");
        } else if (ids.has(e.id)) {
            fail(`${p}.id`, `duplicate id "${e.id}"`);
        } else {
            ids.add(e.id);
        }
        num(e.startSec, `${p}.startSec`, 0, 60);
        if (e.durationSec !== undefined) {
            num(e.durationSec, `${p}.durationSec`, 0.01, 60);
        }
        if (e.loop !== undefined && typeof e.loop !== "boolean") {
            fail(`${p}.loop`, "must be true or false");
        }
        if (e.prewarm !== undefined) {
            if (typeof e.prewarm !== "boolean") {
                fail(`${p}.prewarm`, "must be true or false");
            } else if (e.prewarm && e.loop !== true) {
                fail(`${p}.prewarm`, "only a looping emitter can prewarm"); // G6
            }
        }
        if (e.burst === undefined && e.ratePerSec === undefined) {
            fail(p, "needs burst or ratePerSec");
        }
        if (e.burst !== undefined) {
            if (!isObj(e.burst)) {
                fail(`${p}.burst`, "must be { count: [min, max] }");
            } else {
                known(e.burst, `${p}.burst`, KEYS.burst);
                range(e.burst.count, `${p}.burst.count`, 0, MAX_PARTICLES);
            }
        }
        if (e.ratePerSec !== undefined) {
            num(e.ratePerSec, `${p}.ratePerSec`, 0, 10000);
        }
        range(e.lifetimeSec, `${p}.lifetimeSec`, 0.001, 60);
        range(e.speedMps, `${p}.speedMps`, -1000, 1000);
        if (!isObj(e.shape)) {
            fail(`${p}.shape`, "must be an object");
        } else {
            known(e.shape, `${p}.shape`, KEYS.shape);
            oneOf(e.shape.type, `${p}.shape.type`, SHAPES);
            num(e.shape.radius, `${p}.shape.radius`, 0, 1000);
            if (e.shape.type === "cone" && e.shape.angleDeg === undefined) {
                fail(`${p}.shape.angleDeg`, "a cone needs angleDeg"); // G2: no hidden engine default
            } else if (e.shape.type !== "cone" && e.shape.angleDeg !== undefined) {
                fail(`${p}.shape.angleDeg`, "only a cone has angleDeg"); // G3
            } else if (e.shape.angleDeg !== undefined) {
                num(e.shape.angleDeg, `${p}.shape.angleDeg`, 0, 90);
            }
            if (e.shape.offsetM !== undefined) {
                if (!Array.isArray(e.shape.offsetM) || e.shape.offsetM.length !== 3) {
                    fail(`${p}.shape.offsetM`, "must be [x, y, z]");
                } else {
                    e.shape.offsetM.forEach((v: unknown, k: number) => num(v, `${p}.shape.offsetM[${k}]`, -1000, 1000));
                }
            }
        }
        if (!Array.isArray(e.gravityMps2) || e.gravityMps2.length !== 3) {
            fail(`${p}.gravityMps2`, "must be [x, y, z]");
        } else {
            e.gravityMps2.forEach((g: unknown, k: number) => num(g, `${p}.gravityMps2[${k}]`, -1000, 1000));
        }
        if (e.drag !== undefined) {
            num(e.drag, `${p}.drag`, 0, 100);
        }
        if (e.noise !== undefined) {
            if (!isObj(e.noise)) {
                fail(`${p}.noise`, "must be { strength, frequency }");
            } else {
                known(e.noise, `${p}.noise`, KEYS.noise);
                num(e.noise.strength, `${p}.noise.strength`, 0, 100);
                num(e.noise.frequency, `${p}.noise.frequency`, 0, 100);
            }
        }
        range(e.startSize, `${p}.startSize`, 0, 1000);
        keys(e.sizeCurve, `${p}.sizeCurve`, (v, q) => num(v, q, 0, 100));
        if (e.startRotationDeg !== undefined) {
            range(e.startRotationDeg, `${p}.startRotationDeg`, -3600, 3600);
        }
        if (e.angularVelocityDeg !== undefined) {
            range(e.angularVelocityDeg, `${p}.angularVelocityDeg`, -36000, 36000);
        }
        keys(
            e.colorGradient,
            `${p}.colorGradient`,
            (v, q) => {
                if (typeof v !== "string" || !/^#[0-9a-fA-F]{6}$/.test(v)) {
                    fail(q, 'must be "#RRGGBB"');
                }
            },
            MAX_GRADIENT_KEYS
        );
        keys(e.opacityCurve, `${p}.opacityCurve`, (v, q) => num(v, q, 0, 1), MAX_GRADIENT_KEYS);
        if (!isObj(e.render)) {
            fail(`${p}.render`, "must be an object");
        } else {
            known(e.render, `${p}.render`, KEYS.render);
            oneOf(e.render.mode, `${p}.render.mode`, MODES);
            oneOf(e.render.blend, `${p}.render.blend`, BLENDS);
            oneOf(e.render.texture, `${p}.render.texture`, TEXTURES);
            if (e.render.mode === "stretched" && e.render.lengthScale === undefined) {
                fail(`${p}.render.lengthScale`, "stretched needs lengthScale > 0 (a multiple of the particle size)"); // G4
            } else if (e.render.lengthScale !== undefined) {
                const length = e.render.lengthScale;
                if (num(length, `${p}.render.lengthScale`, 0, 100) && e.render.mode === "stretched" && (length as number) <= 0) {
                    fail(`${p}.render.lengthScale`, "stretched needs lengthScale > 0"); // G4
                }
            }
            if (e.render.sortOrder !== undefined) {
                num(e.render.sortOrder, `${p}.render.sortOrder`, -32768, 32767);
            }
        }
        num(e.maxParticles, `${p}.maxParticles`, 1, MAX_PARTICLES);
    });
    return errors;
}
