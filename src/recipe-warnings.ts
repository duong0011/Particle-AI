// Gate 2a: static warnings read from recipe fields alone (docs/testing-and-evaluation.md §3.2). A warning is a reason
// to look, never a reason to reject: the measured checks (inspector findings, case limits) decide. Thresholds marked
// hypothesis are starting values, not calibrated against reviewed defects. Pure; expects a recipe that passes
// checkRecipe().
import type { EmitterRecipe, ParticleRecipe, Range } from "./recipe";
import { evalCurve, evalGradient, luma } from "./inspector/analyzers/math";

export type WarningRule = "W1" | "W2" | "W3" | "W4" | "W5" | "W6" | "W7";

export interface RecipeWarning {
    rule: WarningRule;
    /** Emitters concerned; empty for a recipe-wide warning. */
    emitter_ids: string[];
    /** JSON pointers of the fields the rule read. */
    pointers: string[];
    measurement: string;
    threshold: string;
    /** "R2 proxy" (same ratio as inspector R2), "hypothesis" (uncalibrated), or "case limit". */
    basis: "R2 proxy" | "hypothesis" | "case limit";
}

/** A case's hard limits (evals/cases/index.json → checks). */
export interface CaseLimits {
    maxAlive?: number;
    endSec?: [number, number];
}

/** W1: same ratios as inspector R2 (R2_RATIO): a particle counts when its last drawn frame is still ≥ this × peak,
 * and the emitter is flagged when at least this share of its particles count. */
export const W1_END_RATIO = 0.25;
/** The engine steps 1/60 s only (babylon-unity adapter). */
export const STEP_SEC = 1 / 60;
/** W2 (hypothesis): brightest linear channel × opacity at its peak. */
export const W2_MIN_LIGHT = 0.1;
/** W3/W4 (hypothesis): smallest burst that reads as a ring or a synchronized cut. */
export const W3_MIN_BURST = 8;
/** W3/W4 (hypothesis): relative spread below which a range acts as a constant. */
export const W3_MIN_SPREAD = 0.05;
/** W3 (hypothesis): spawn radius below which the spawn reads as a point, metres. */
export const W3_MAX_RADIUS = 0.05;
/** W5 (hypothesis): start-time spread under two steps at 1/60 s, and lifetime spread. */
export const W5_START_SPREAD = 0.034;
export const W5_LIFE_SPREAD = 0.2;
/** Large-quad count (info): diameter above which a particle counts as a large quad, metres. */
export const LARGE_QUAD_M = 0.8;

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** (max − min) / max(|min|, |max|); 0 when both are 0. */
export function relSpread([a, b]: Range): number {
    const m = Math.max(Math.abs(a), Math.abs(b));
    return m === 0 ? 0 : (b - a) / m;
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** Key times of the size, opacity and colour curves, sorted and unique. */
function keyTimes(e: EmitterRecipe): number[] {
    return [...new Set([...e.sizeCurve, ...e.opacityCurve, ...e.colorGradient].map((k) => k[0]))].sort((a, b) => a - b);
}

/** Inspector R2's visible proxy from the curves: luma × opacity (additive) or opacity (alpha). */
function visible(e: EmitterRecipe, t: number): number {
    const a = evalCurve(e.opacityCurve, t);
    return e.render.blend === "additive" ? luma(evalGradient(e.colorGradient, t)) * a : a;
}

/**
 * A looping burst whose shortest lifetime covers its cycle: the next particle is born in the step the last one dies,
 * so a particle ending at full opacity is a hand-off, not a pop (a steady glow). W1 and inspector R2 skip it.
 */
export function loopHandoff(r: ParticleRecipe, e: EmitterRecipe): boolean {
    return e.loop === true && !!e.burst && !e.ratePerSec && e.lifetimeSec[0] >= (e.durationSec ?? r.durationSec) - STEP_SEC;
}

/** Seconds the emitter emits for: its own durationSec, else the recipe's. */
const emitDuration = (r: ParticleRecipe, e: EmitterRecipe) => e.durationSec ?? r.durationSec;
const rate = (e: EmitterRecipe) => e.ratePerSec ?? 0;

/**
 * Normalized age at which a particle born at `birth` with lifetime `life` is last drawn: the last 1/60 s step before
 * its death. The engine ages particles from their exact birth time, also between steps (measured: a burst at
 * 0.009 s, lifetime 0.09 s is last drawn at age 0.826, as this gives).
 */
export function lastDrawnAge(birth: number, life: number): number {
    const step = Math.ceil((birth + life) / STEP_SEC - 1e-9) - 1;
    return Math.max(0, (step * STEP_SEC - birth) / life);
}

/**
 * W1's estimate of inspector R2: the share of particles still ≥ W1_END_RATIO × peak on the last frame they are
 * drawn, so a fade shorter than a step or two counts as a pop. Lifetime is uniform over lifetimeSec (32 values).
 * Burst particles are all born at startSec, so their last frame follows from the lifetime alone; rate particles are
 * born at any phase of a step (32 phases). The two are weighted by their expected counts.
 * Like R2, size is not part of the proxy: a particle that shrinks to a sliver at full opacity still counts, and
 * only a size of exactly 0 on that frame excludes it.
 */
export function endPopShare(r: ParticleRecipe, e: EmitterRecipe): { share: number; peak: number } {
    const peak = Math.max(...keyTimes(e).map((t) => visible(e, t)));
    if (peak <= 0) return { share: 0, peak };
    const pops = (age: number) => visible(e, age) >= W1_END_RATIO * peak && evalCurve(e.sizeCurve, age) > 0;
    const n = 32;
    const lives = Array.from({ length: n }, (_, i) => e.lifetimeSec[0] + ((i + 0.5) / n) * (e.lifetimeSec[1] - e.lifetimeSec[0]));
    const burstShare = lives.filter((life) => pops(lastDrawnAge(e.startSec, life))).length / n;
    let rateHits = 0;
    for (const life of lives) {
        for (let j = 0; j < n; j++) {
            if (pops(lastDrawnAge(e.startSec + ((j + 0.5) / n) * STEP_SEC, life))) rateHits++;
        }
    }
    const burstCount = e.burst ? (e.burst.count[0] + e.burst.count[1]) / 2 : 0;
    const rateCount = rate(e) * emitDuration(r, e);
    const total = burstCount + rateCount;
    const share = total > 0 ? (burstCount * burstShare + rateCount * (rateHits / (n * n))) / total : 0;
    return { share, peak };
}

/** When the emitter's last particle is born: startSec for a burst, the end of emission for a rate. */
export function lastSpawnSec(r: ParticleRecipe, e: EmitterRecipe): number {
    return rate(e) > 0 ? e.startSec + emitDuration(r, e) : e.startSec;
}

/** Upper bound on the emitter's particles alive at once: burst max + rate × lifetime, capped at maxParticles. */
export function maxAliveBound(r: ParticleRecipe, e: EmitterRecipe): number {
    const fromRate = Math.ceil(rate(e) * Math.min(emitDuration(r, e), e.lifetimeSec[1]));
    return Math.min(e.maxParticles, (e.burst?.count[1] ?? 0) + fromRate);
}

/** Latest possible death from the fields: max over emitters of last spawn + longest lifetime. */
export function endEstimateSec(r: ParticleRecipe): number {
    return Math.max(...r.emitters.map((e) => lastSpawnSec(r, e) + e.lifetimeSec[1]));
}

/**
 * Large-quad count (info, not a warning): Σ maxAliveBound over emitters whose largest diameter
 * (startSize max × sizeCurve max) exceeds LARGE_QUAD_M. An upper bound: it adds layers whose alive windows overlap
 * only in part. No threshold: the project has no GPU timing to tie one to.
 */
export function largeQuads(r: ParticleRecipe): { total: number; emitters: { id: string; count: number; diameter_m: number }[] } {
    const emitters = r.emitters
        .map((e, i) => ({ e, i, diameter_m: r3(e.startSize[1] * Math.max(...e.sizeCurve.map((k) => k[1]))) }))
        .filter((x) => x.diameter_m > LARGE_QUAD_M)
        .map(({ e, diameter_m }) => ({ id: e.id, count: maxAliveBound(r, e), diameter_m }));
    return { total: emitters.reduce((a, x) => a + x.count, 0), emitters };
}

/**
 * Static warnings W1–W7. W6 and W7 need the case's limits and are skipped without them.
 * @returns warnings in rule order, then emitter order
 */
export function recipeWarnings(r: ParticleRecipe, limits: CaseLimits = {}): RecipeWarning[] {
    const out: RecipeWarning[] = [];
    r.emitters.forEach((e, i) => {
        const p = `/emitters/${i}`;
        const ts = keyTimes(e);
        const count = e.burst?.count[1] ?? 0;

        const pop = endPopShare(r, e);
        if (pop.share >= W1_END_RATIO && !loopHandoff(r, e)) {
            out.push({
                rule: "W1",
                emitter_ids: [e.id],
                pointers: [`${p}/opacityCurve`, ...(e.render.blend === "additive" ? [`${p}/colorGradient`] : []), `${p}/sizeCurve`, `${p}/lifetimeSec`],
                measurement: `est. ${Math.round(pop.share * 100)}% of particles still ≥ ${W1_END_RATIO} × peak (${r3(pop.peak)}) on their last drawn frame; visible at t = 1: ${r3(visible(e, 1))}`,
                threshold: `≥ ${W1_END_RATIO * 100}% of particles (inspector R2's rule, on the last 1/60 s step drawn)`,
                basis: "R2 proxy",
            });
        }

        if (e.render.blend === "additive") {
            const light = Math.max(...ts.map((t) => Math.max(...evalGradient(e.colorGradient, t).map(toLinear)) * evalCurve(e.opacityCurve, t)));
            if (light < W2_MIN_LIGHT) {
                out.push({
                    rule: "W2",
                    emitter_ids: [e.id],
                    pointers: [`${p}/colorGradient`, `${p}/opacityCurve`, `${p}/render/blend`],
                    measurement: `peak of brightest linear channel × opacity ${r3(light)}`,
                    threshold: `< ${W2_MIN_LIGHT}`,
                    basis: "hypothesis",
                });
            }
        }

        const speedSpread = relSpread(e.speedMps);
        if (count >= W3_MIN_BURST && e.speedMps[1] > 0 && speedSpread < W3_MIN_SPREAD && e.shape.radius < W3_MAX_RADIUS && !((e.noise?.strength ?? 0) > 0)) {
            out.push({
                rule: "W3",
                emitter_ids: [e.id],
                pointers: [`${p}/burst/count`, `${p}/speedMps`, `${p}/shape/radius`, `${p}/noise`],
                measurement: `burst up to ${count}, speed spread ${r3(speedSpread)}, spawn radius ${e.shape.radius} m, no noise`,
                threshold: `burst ≥ ${W3_MIN_BURST}, speed spread < ${W3_MIN_SPREAD}, radius < ${W3_MAX_RADIUS} m, noise off`,
                basis: "hypothesis",
            });
        }

        const lifeSpread = relSpread(e.lifetimeSec);
        if (count >= W3_MIN_BURST && lifeSpread < W3_MIN_SPREAD && !(rate(e) > 0)) {
            out.push({
                rule: "W4",
                emitter_ids: [e.id],
                pointers: [`${p}/lifetimeSec`, `${p}/burst/count`],
                measurement: `burst up to ${count}, lifetime spread ${r3(lifeSpread)}, no rate emission`,
                threshold: `burst ≥ ${W3_MIN_BURST}, lifetime spread < ${W3_MIN_SPREAD}`,
                basis: "hypothesis",
            });
        }
    });

    if (r.emitters.length >= 3) {
        const starts = r.emitters.map((e) => e.startSec);
        const lives = r.emitters.map((e) => e.lifetimeSec[1]);
        const startSpread = Math.max(...starts) - Math.min(...starts);
        const lifeSpread = relSpread([Math.min(...lives), Math.max(...lives)]);
        if (startSpread < W5_START_SPREAD && lifeSpread < W5_LIFE_SPREAD) {
            out.push({
                rule: "W5",
                emitter_ids: r.emitters.map((e) => e.id),
                pointers: r.emitters.flatMap((_, i) => [`/emitters/${i}/startSec`, `/emitters/${i}/lifetimeSec`]),
                measurement: `${r.emitters.length} layers, start spread ${r3(startSpread)} s, longest-lifetime spread ${r3(lifeSpread)}`,
                threshold: `start spread < ${W5_START_SPREAD} s and lifetime spread < ${W5_LIFE_SPREAD}`,
                basis: "hypothesis",
            });
        }
    }

    if (limits.endSec) {
        const [lo, hi] = limits.endSec;
        const est = endEstimateSec(r);
        if (est < lo || est > hi) {
            out.push({
                rule: "W6",
                emitter_ids: [],
                pointers: ["/durationSec", ...r.emitters.flatMap((_, i) => [`/emitters/${i}/startSec`, `/emitters/${i}/lifetimeSec`])],
                measurement: `latest possible death ${r3(est)} s (last spawn + longest lifetime)`,
                threshold: `outside the case's endSec [${lo}, ${hi}]; the measured last death decides`,
                basis: "case limit",
            });
        }
    }

    if (limits.maxAlive !== undefined) {
        const caps = r.emitters.reduce((a, e) => a + e.maxParticles, 0);
        if (caps > limits.maxAlive) {
            out.push({
                rule: "W7",
                emitter_ids: [],
                pointers: r.emitters.map((_, i) => `/emitters/${i}/maxParticles`),
                measurement: `Σ maxParticles ${caps}`,
                threshold: `> the case's maxAlive ${limits.maxAlive}; the caps do not hold the limit, the measured peak decides`,
                basis: "case limit",
            });
        }
    }

    const order: WarningRule[] = ["W1", "W2", "W3", "W4", "W5", "W6", "W7"];
    return out.sort((a, b) => order.indexOf(a.rule) - order.indexOf(b.rule));
}

/** One line per warning, for terminal output. */
export function warningLine(w: RecipeWarning): string {
    const who = w.emitter_ids.length ? `${w.emitter_ids.join(", ")}: ` : "";
    return `${w.rule} ${who}${w.measurement} (${w.threshold}; ${w.basis}) [${w.pointers.join(", ")}]`;
}
