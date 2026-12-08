// Controlled comparison of two runs or two seed groups (docs/particle-inspector-spec.md, section 12). Pure.
//
// A side is one run or a seed group. Runs are paired by seed; a metric is listed when it changed beyond tolerance on
// at least one pair. The conditions are checked first: when anything but the recipe differs, the output says
// UNCONTROLLED and attributes nothing to the recipe edit.
import type { ParticleRecipe } from "../../recipe";
import type { Analysis, Finding } from "../analyzers/types";
import { estTokens, num, sec } from "./format";
import type { Report, ReportEmitter } from "./report";
import { dtText } from "./render";

export const COMPARE_BUDGET = 1500;

export interface RunData {
    run_id: string;
    seed: number;
    report: Report;
    analysis: Analysis;
    recipe: ParticleRecipe;
}

/** What must be equal for a comparison to be controlled. */
export interface Conditions {
    dt_s: number;
    seeds: number[];
    /** Engine build + source hash. */
    engine: string;
    adapter: string;
    /** Hash over capture code, schema, adapter and engine (manifest code_hash). */
    code: string;
    max_s: number;
    truncated: boolean;
    particle_stride: number;
}

export interface Side {
    /** Run id or group id. */
    id: string;
    runs: RunData[];
    conditions: Conditions;
}

export interface Tolerances {
    /** Times: changed when the difference exceeds this many steps. */
    time_steps: number;
    /** Continuous values: changed when the difference exceeds this fraction of the baseline… */
    relative: number;
    /** …and these absolute floors. */
    speed_mps: number;
    distance_m: number;
    accel_mps2: number;
    curve: number;
    fraction: number;
}

export const DEFAULT_TOLERANCES: Tolerances = { time_steps: 1, relative: 0.05, speed_mps: 0.01, distance_m: 0.01, accel_mps2: 0.05, curve: 0.02, fraction: 0.05 };

type Kind = "count" | "time" | "speed" | "distance" | "accel" | "curve" | "fraction";

interface Metric {
    name: string;
    kind: Kind;
    unit: string;
    get: (e: ReportEmitter) => number | null | undefined;
}

const METRICS: Metric[] = [
    { name: "births", kind: "count", unit: "", get: (e) => e.timing.births },
    { name: "deaths", kind: "count", unit: "", get: (e) => e.timing.deaths },
    { name: "peak alive", kind: "count", unit: "", get: (e) => e.timing.peak_alive },
    { name: "alive at end", kind: "count", unit: "", get: (e) => e.timing.alive_at_end },
    { name: "steps at maxParticles", kind: "count", unit: "", get: (e) => e.timing.saturated_steps },
    { name: "first birth", kind: "time", unit: "s", get: (e) => e.timing.first_birth_s },
    { name: "last birth", kind: "time", unit: "s", get: (e) => e.timing.last_birth_s },
    { name: "last death by", kind: "time", unit: "s", get: (e) => e.timing.last_death_by_s },
    { name: "peak alive at", kind: "time", unit: "s", get: (e) => e.timing.peak_t_s },
    { name: "80% of deaths from", kind: "time", unit: "s", get: (e) => e.life.deaths_80pct_window_s?.[0] },
    { name: "80% of deaths to", kind: "time", unit: "s", get: (e) => e.life.deaths_80pct_window_s?.[1] },
    { name: "lifespan min", kind: "time", unit: "s", get: (e) => e.life.lifespan_s?.min },
    { name: "lifespan med", kind: "time", unit: "s", get: (e) => e.life.lifespan_s?.median },
    { name: "lifespan max", kind: "time", unit: "s", get: (e) => e.life.lifespan_s?.max },
    { name: "start speed med", kind: "speed", unit: "m/s", get: (e) => e.motion.start_speed?.median },
    { name: "start speed p5", kind: "speed", unit: "m/s", get: (e) => e.motion.start_speed?.p5 },
    { name: "start speed p95", kind: "speed", unit: "m/s", get: (e) => e.motion.start_speed?.p95 },
    { name: "upward fraction", kind: "fraction", unit: "", get: (e) => e.motion.upward_fraction },
    { name: "net accel med x", kind: "accel", unit: "m/s²", get: (e) => e.motion.acceleration_median?.[0] },
    { name: "net accel med y", kind: "accel", unit: "m/s²", get: (e) => e.motion.acceleration_median?.[1] },
    { name: "net accel med z", kind: "accel", unit: "m/s²", get: (e) => e.motion.acceleration_median?.[2] },
    { name: "highest point above spawn med", kind: "distance", unit: "m", get: (e) => e.motion.rise_m },
    { name: "apex age med", kind: "time", unit: "s", get: (e) => e.motion.apex_age_s },
    { name: "displacement med", kind: "distance", unit: "m", get: (e) => e.motion.displacement_m },
    { name: "speed at death med", kind: "speed", unit: "m/s", get: (e) => e.motion.speed_at_death?.median },
    { name: "unexplained steps", kind: "count", unit: "", get: (e) => e.motion.discontinuities },
    { name: "alpha at birth", kind: "curve", unit: "", get: (e) => e.life.alpha_first_last[0] },
    { name: "alpha at end of life", kind: "curve", unit: "", get: (e) => e.life.alpha_first_last[1] },
    { name: "size/startSize at birth", kind: "curve", unit: "", get: (e) => e.life.size_first_last[0] },
    { name: "size/startSize at end of life", kind: "curve", unit: "", get: (e) => e.life.size_first_last[1] },
    { name: "visible at birth", kind: "curve", unit: "", get: (e) => e.life.visible_first_last[0] },
    { name: "visible at end of life", kind: "curve", unit: "", get: (e) => e.life.visible_first_last[1] },
    { name: "end visible ratio med", kind: "curve", unit: "", get: (e) => e.life.end_visible_ratio?.median },
    { name: "radial distance med", kind: "distance", unit: "m", get: (e) => e.space.radial_m?.median },
    { name: "radial distance p95", kind: "distance", unit: "m", get: (e) => e.space.radial_m?.p95 },
    { name: "max extent", kind: "distance", unit: "m", get: (e) => e.space.max_extent_m },
    { name: "max extent at", kind: "time", unit: "s", get: (e) => e.space.max_extent_t_s },
];

function floor(kind: Kind, t: Tolerances): number {
    switch (kind) {
        case "speed":
            return t.speed_mps;
        case "distance":
            return t.distance_m;
        case "accel":
            return t.accel_mps2;
        case "curve":
            return t.curve;
        case "fraction":
            return t.fraction;
        default:
            return 0;
    }
}

function changed(kind: Kind, a: number | null | undefined, b: number | null | undefined, dt: number, t: Tolerances): boolean {
    const na = a === null || a === undefined;
    const nb = b === null || b === undefined;
    if (na || nb) {
        return na !== nb;
    }
    const d = Math.abs(b! - a!);
    if (kind === "count") {
        return d > 0;
    }
    if (kind === "time") {
        return d > t.time_steps * dt + 1e-9;
    }
    // Curves are already relative (0–1): the 7.1 tolerance alone.
    return kind === "curve" || kind === "fraction" ? d > floor(kind, t) : d > Math.max(t.relative * Math.abs(a!), floor(kind, t));
}

function tolText(kind: Kind, dt: number, t: Tolerances): string {
    if (kind === "count") {
        return "any change";
    }
    if (kind === "time") {
        return `> ${t.time_steps} step (${num(t.time_steps * dt)} s)`;
    }
    if (kind === "curve" || kind === "fraction") {
        return `> ${floor(kind, t)}`;
    }
    return `> ${t.relative * 100}% or ${floor(kind, t)}`;
}

const median = (xs: number[]): number | null => {
    if (!xs.length) {
        return null;
    }
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// ------------------------------------------------------------------------------------------------ result

export interface MetricChange {
    emitter: string;
    metric: string;
    unit: string;
    /** Baseline and candidate values per pair (null: absent). */
    base: Array<number | null>;
    cand: Array<number | null>;
    changed_pairs: number;
    tolerance: string;
}

export interface VerdictFlip {
    emitter: string;
    check: string;
    base: string[];
    cand: string[];
    changed_pairs: number;
}

export interface FindingChange {
    key: string;
    rule: string;
    severity: string;
    emitters: string[];
    base_count: number;
    cand_count: number;
    /** A sample measurement from the side where it fired (candidate first). */
    measurement: string;
    /** Run id and finding id where it fired, for a follow-up query. */
    where: string;
}

export interface RecipeChange {
    pointer: string;
    emitter: string | null;
    base: unknown;
    cand: unknown;
}

export interface Comparison {
    baseline: string;
    candidate: string;
    pairs: Array<[string, string]>;
    paired_by: "seed" | "position";
    controlled: boolean;
    differences: string[];
    conditions_text: string;
    recipe_changes: RecipeChange[];
    only_in_baseline: string[];
    only_in_candidate: string[];
    metrics: MetricChange[];
    flips: VerdictFlip[];
    findings: FindingChange[];
    tolerances: Tolerances;
}

// ------------------------------------------------------------------------------------------------ conditions

function conditionDiffs(a: Conditions, b: Conditions): string[] {
    const out: string[] = [];
    if (Math.abs(a.dt_s - b.dt_s) > 1e-12) {
        out.push(`dt ${dtText(a.dt_s)} vs ${dtText(b.dt_s)}`);
    }
    if (a.seeds.join(",") !== b.seeds.join(",")) {
        out.push(`seeds [${a.seeds.join(",")}] vs [${b.seeds.join(",")}]`);
    }
    if (a.engine !== b.engine) {
        out.push("engine build or source");
    }
    if (a.adapter !== b.adapter) {
        out.push("adapter (toUnityData)");
    }
    if (a.engine === b.engine && a.adapter === b.adapter && a.code !== b.code) {
        out.push("inspector capture code");
    }
    if (a.particle_stride !== b.particle_stride) {
        out.push(`particles recorded every ${a.particle_stride} vs ${b.particle_stride} steps`);
    }
    if ((a.truncated || b.truncated) && Math.abs(a.max_s - b.max_s) > 1e-9) {
        out.push(`capture window (max-sec ${num(a.max_s)} vs ${num(b.max_s)} s, truncated)`);
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ recipe diff

function same(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

function diffObject(a: unknown, b: unknown, pointer: string, emitter: string | null, out: RecipeChange[]) {
    const isObj = (x: unknown) => !!x && typeof x === "object" && !Array.isArray(x);
    if (isObj(a) && isObj(b)) {
        const keys = [...new Set([...Object.keys(a as object), ...Object.keys(b as object)])];
        for (const k of keys) {
            diffObject((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${pointer}/${k}`, emitter, out);
        }
    } else if (!same(a, b)) {
        out.push({ pointer, emitter, base: a, cand: b });
    }
}

/** Field changes between two recipes; emitters matched by id (pointers use each side's own index). */
export function recipeDiff(a: ParticleRecipe, b: ParticleRecipe): { changes: RecipeChange[]; onlyA: string[]; onlyB: string[] } {
    const changes: RecipeChange[] = [];
    const { emitters: ea, ...ra } = a;
    const { emitters: eb, ...rb } = b;
    diffObject(ra, rb, "", null, changes);
    const ids = new Set(eb.map((e) => e.id));
    for (const [i, e] of ea.entries()) {
        const j = eb.findIndex((x) => x.id === e.id);
        if (j >= 0) {
            diffObject(e, eb[j], i === j ? `/emitters/${i}` : `/emitters/${i}→${j}`, e.id, changes);
        }
    }
    if (ea.map((e) => e.id).join() !== eb.map((e) => e.id).join() && ea.every((e) => ids.has(e.id)) && ea.length === eb.length) {
        changes.push({ pointer: "/emitters (order)", emitter: null, base: ea.map((e) => e.id), cand: eb.map((e) => e.id) });
    }
    return { changes, onlyA: ea.filter((e) => !ids.has(e.id)).map((e) => e.id), onlyB: eb.filter((e) => !ea.some((x) => x.id === e.id)).map((e) => e.id) };
}

// ------------------------------------------------------------------------------------------------ compare

const RANK: Record<string, number> = { high: 0, medium: 1, info: 2 };

function findingKey(f: Finding): string {
    return `${f.rule} ${f.emitter_ids.join(",") || "effect"}`;
}

export function compareSides(base: Side, cand: Side, tol: Tolerances = DEFAULT_TOLERANCES): Comparison {
    const differences = conditionDiffs(base.conditions, cand.conditions);
    // Pair runs by seed when both sides used the same seeds, else by position (both sorted by seed).
    const bySeed = base.conditions.seeds.join(",") === cand.conditions.seeds.join(",");
    const bs = [...base.runs].sort((x, y) => x.seed - y.seed);
    const cs = [...cand.runs].sort((x, y) => x.seed - y.seed);
    const n = Math.min(bs.length, cs.length);
    if (bs.length !== cs.length) {
        differences.push(`${bs.length} vs ${cs.length} runs (first ${n} paired)`);
    }
    const pairs = Array.from({ length: n }, (_, k) => [bs[k], cs[k]] as const);
    const dt = base.conditions.dt_s;

    const diff = recipeDiff(bs[0].recipe, cs[0].recipe);
    const common = bs[0].report.emitters.map((e) => e.id).filter((id) => cs[0].report.emitters.some((x) => x.id === id));

    const metrics: MetricChange[] = [];
    const flips: VerdictFlip[] = [];
    for (const id of common) {
        const eb = pairs.map(([b]) => b.report.emitters.find((e) => e.id === id)!);
        const ec = pairs.map(([, c]) => c.report.emitters.find((e) => e.id === id)!);
        for (const m of METRICS) {
            const vb = eb.map((e) => m.get(e) ?? null);
            const vc = ec.map((e) => m.get(e) ?? null);
            const k = vb.filter((v, i) => changed(m.kind, v, vc[i], dt, tol)).length;
            if (k) {
                metrics.push({ emitter: id, metric: m.name, unit: m.unit, base: vb, cand: vc, changed_pairs: k, tolerance: tolText(m.kind, dt, tol) });
            }
        }
        const checks = new Set(pairs.flatMap(([b, c]) => [b, c].flatMap((r) => r.analysis.evidence.filter((e) => e.emitter_id === id && e.verdict).map((e) => e.metric))));
        for (const check of [...checks].sort()) {
            const verdict = (r: RunData) => r.analysis.evidence.find((e) => e.emitter_id === id && e.metric === check)?.verdict ?? "absent";
            const vb = pairs.map(([b]) => verdict(b));
            const vc = pairs.map(([, c]) => verdict(c));
            const k = vb.filter((v, i) => v !== vc[i]).length;
            if (k) {
                flips.push({ emitter: id, check: check.replace("conformance.", ""), base: vb, cand: vc, changed_pairs: k });
            }
        }
    }

    const counts = (side: "b" | "c") => {
        const out = new Map<string, { n: number; f: Finding; run: string }>();
        for (const pair of pairs) {
            const r = side === "b" ? pair[0] : pair[1];
            for (const f of r.analysis.findings) {
                const key = findingKey(f);
                const cur = out.get(key);
                out.set(key, { n: (cur?.n ?? 0) + 1, f: cur?.f ?? f, run: cur?.run ?? r.run_id });
            }
        }
        return out;
    };
    const fb = counts("b");
    const fc = counts("c");
    const findings: FindingChange[] = [];
    for (const key of [...new Set([...fb.keys(), ...fc.keys()])].sort()) {
        const b = fb.get(key);
        const c = fc.get(key);
        if ((b?.n ?? 0) === (c?.n ?? 0)) {
            continue;
        }
        const f = (c ?? b)!;
        findings.push({
            key,
            rule: f.f.rule,
            severity: f.f.severity,
            emitters: f.f.emitter_ids,
            base_count: b?.n ?? 0,
            cand_count: c?.n ?? 0,
            measurement: f.f.measurement,
            where: `${f.run} ${f.f.id}`,
        });
    }

    const controlled = differences.length === 0;
    const c = base.conditions;
    return {
        baseline: base.id,
        candidate: cand.id,
        pairs: pairs.map(([b, x]) => [b.run_id, x.run_id]),
        paired_by: bySeed ? "seed" : "position",
        controlled,
        differences,
        conditions_text: `dt ${dtText(c.dt_s)}, seeds [${c.seeds.join(",")}], same engine, adapter and capture code`,
        recipe_changes: diff.changes,
        only_in_baseline: diff.onlyA,
        only_in_candidate: diff.onlyB,
        metrics,
        flips,
        findings: findings.sort((x, y) => RANK[x.severity] - RANK[y.severity] || x.key.localeCompare(y.key)),
        tolerances: tol,
    };
}

// ------------------------------------------------------------------------------------------------ render

function short(v: unknown): string {
    const s = v === undefined ? "(absent)" : JSON.stringify(v);
    return s.length > 90 ? `${s.slice(0, 87)}...` : s;
}

function values(vs: Array<number | null>, unit: string, time: boolean): string {
    const f = (x: number | null) => (x === null ? "–" : time ? sec(x) : num(x));
    const u = unit ? ` ${unit}` : "";
    if (vs.length === 1) {
        return `${f(vs[0])}${u}`;
    }
    const xs = vs.filter((x): x is number => x !== null);
    return `med ${f(median(xs))}${u}`;
}

function verdicts(vs: string[]): string {
    const counts = new Map<string, number>();
    for (const v of vs) {
        counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    return vs.length === 1 ? vs[0] : [...counts].map(([v, k]) => `${v} ×${k}`).join(", ");
}

export interface CompareRenderOptions {
    budgetTokens?: number;
    /** No budget (the --all flag). */
    all?: boolean;
    /** The command that prints everything, for the omitted line. */
    allCommand?: string;
}

export function renderComparison(c: Comparison, options: CompareRenderOptions = {}): string {
    const budget = options.all ? Infinity : (options.budgetTokens ?? COMPARE_BUDGET);
    const n = c.pairs.length;
    const seedsNote = (k: number) => (n > 1 ? ` (on ${k}/${n} seeds)` : "");

    const fixed: string[] = [
        `compare: baseline ${c.baseline} → candidate ${c.candidate}${n > 1 ? ` · ${n} run pairs, paired by ${c.paired_by}` : ""}`,
        c.controlled
            ? `conditions: controlled (${c.conditions_text}); the changes below follow from the recipe diff`
            : `UNCONTROLLED: ${c.differences.join("; ")}. Changes below are not attributed to the recipe edit.`,
    ];
    const recipe = ["recipe diff:"];
    if (!c.recipe_changes.length && !c.only_in_baseline.length && !c.only_in_candidate.length) {
        recipe.push("  none");
    }
    for (const r of c.recipe_changes) {
        recipe.push(`  ${r.pointer}${r.emitter ? ` (${r.emitter})` : ""}: ${short(r.base)} → ${short(r.cand)}`);
    }
    if (c.only_in_baseline.length) {
        recipe.push(`  emitters only in baseline: ${c.only_in_baseline.join(", ")}`);
    }
    if (c.only_in_candidate.length) {
        recipe.push(`  emitters only in candidate: ${c.only_in_candidate.join(", ")}`);
    }

    const findings = ["findings:"];
    if (!c.findings.length) {
        findings.push("  no change");
    }
    for (const f of c.findings) {
        const sign = f.cand_count > f.base_count ? (f.base_count ? "more" : "added") : f.cand_count ? "fewer" : "removed";
        const counts = n > 1 ? ` (fired on ${f.base_count}/${n} → ${f.cand_count}/${n} seeds)` : "";
        findings.push(`  ${sign}: ${f.rule} ${f.severity} ${f.emitters.join(",") || "effect"}${counts} · ${f.measurement} · see ${f.where}`);
    }

    const flips = c.flips.length ? ["conformance changes:", ...c.flips.map((f) => `  ${f.emitter} ${f.check}: ${verdicts(f.base)} → ${verdicts(f.cand)}${seedsNote(f.changed_pairs)}`)] : ["conformance changes: none"];

    const emitterLines: string[] = [];
    const byEmitter = new Map<string, MetricChange[]>();
    for (const m of c.metrics) {
        byEmitter.set(m.emitter, [...(byEmitter.get(m.emitter) ?? []), m]);
    }
    emitterLines.push(`changed metrics:${c.metrics.length ? "" : " none beyond tolerance"}`);
    for (const [id, ms] of byEmitter) {
        emitterLines.push(`  - ${id}:`);
        for (const m of ms) {
            const time = m.unit === "s";
            emitterLines.push(`    ${m.metric}: ${values(m.base, m.unit, time)} → ${values(m.cand, m.unit, time)}${seedsNote(m.changed_pairs)}`);
        }
    }

    // Conditions and the recipe diff are never dropped; then findings, verdicts, metrics while they fit.
    const out = [...fixed, ...recipe];
    const t = c.tolerances;
    const footer = `tolerances: counts any change; times > ${t.time_steps} step; speeds, distances, accelerations > ${t.relative * 100}% or ${t.speed_mps} m/s, ${t.distance_m} m, ${t.accel_mps2} m/s²; curves > ${t.curve}; fractions > ${t.fraction}`;
    let used = estTokens([...out, footer].join("\n")) + 40;
    let omitted = 0;
    for (const line of [...findings, ...flips, ...emitterLines]) {
        const cost = estTokens(line + "\n");
        if (omitted || used + cost > budget) {
            omitted++;
            continue;
        }
        out.push(line);
        used += cost;
    }
    if (omitted) {
        out.push(`omitted: ${omitted} lines (see: ${options.allCommand ?? "compare … --all"})`);
    }
    out.push(footer);
    const text = out.join("\n");
    return `${text}\nest. tokens: ${estTokens(text) + 8} of ${options.all ? "no budget (--all)" : budget}`;
}
