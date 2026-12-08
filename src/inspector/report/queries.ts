// The focused queries behind `emitter`, `evidence` and `events` (docs/particle-inspector-spec.md, sections 9–10),
// each within its token budget. Pure: the CLI reads the run files and prints what these return.
import type { ParticleRecipe } from "../../recipe";
import type { Analysis, Evidence } from "../analyzers/types";
import { visibleProxy } from "../analyzers/metrics";
import { stats as statsOf } from "../analyzers/math";
import type { CaptureEvent, CaptureEventType, CaptureResult } from "../schema";
import { compact, estTokens, num, sec, vec } from "./format";

export const EMITTER_BUDGET = 800;
export const EVIDENCE_BUDGET = 600;
export const EVENTS_BUDGET = 600;

export const SECTIONS = ["timing", "motion", "lifecycle", "spatial", "conformance", "config"] as const;
export type Section = (typeof SECTIONS)[number];
export const DEFAULT_SECTIONS: Section[] = ["timing", "motion", "lifecycle"];

const inspect = (args: string) => `npm run inspect -- ${args}`;

/** Adds lines while they fit; returns false (and adds nothing more) once the budget is reached. */
class Budget {
    readonly lines: string[] = [];
    private used = 0;
    constructor(private readonly limit: number) {}
    add(line: string): boolean {
        const cost = estTokens(line + "\n");
        if (this.used + cost > this.limit) {
            return false;
        }
        this.lines.push(line);
        this.used += cost;
        return true;
    }
    /** Adds lines even past the budget (the caller already cut them to fit). */
    force(lines: string[]): void {
        this.lines.push(...lines);
        this.used += estTokens(lines.join("\n") + "\n");
    }
    fits(lines: string[]): boolean {
        return this.used + estTokens(lines.join("\n") + "\n") <= this.limit;
    }
    get tokens(): number {
        return this.used;
    }
}

/** Reserve for the omitted/footer lines, so they always fit. */
const FOOTER = 60;

// ------------------------------------------------------------------------------------------------ window

/** Measured directly from the samples between `from` and `to` (inclusive), for one emitter. */
export function windowSummary(capture: CaptureResult, recipe: ParticleRecipe, index: number, from: number, to: number) {
    const blend = recipe.emitters[index].render.blend;
    const id = recipe.emitters[index].id;
    const steps = capture.samples.filter((s) => s.t_s >= from - 1e-9 && s.t_s <= to + 1e-9);
    const alive = steps.map((s) => s.emitters[index].alive);
    const speed: number[] = [];
    const alpha: number[] = [];
    const visible: number[] = [];
    const size: number[] = [];
    const height: number[] = [];
    const radial: number[] = [];
    const ids = new Set<number>();
    const sum = [0, 0, 0];
    let n = 0;
    for (const s of steps) {
        for (const p of s.emitters[index].particles ?? []) {
            ids.add(p.id);
            speed.push(Math.hypot(...p.vel));
            alpha.push(p.rgba[3]);
            visible.push(visibleProxy(p.rgba, blend));
            size.push(p.size[0]);
            height.push(p.pos[1]);
            radial.push(Math.hypot(...p.pos));
            for (let k = 0; k < 3; k++) {
                sum[k] += p.pos[k];
            }
            n++;
        }
    }
    const inWindow = (t: number) => t >= from - 1e-9 && t <= to + 1e-9;
    const births = capture.events.filter((e) => e.type === "birth" && e.emitter === id && inWindow(e.t_s)).length;
    const deaths = capture.events.filter((e) => e.type === "death" && e.emitter === id && inWindow(e.t_range_s[1])).length;
    return {
        window_s: [from, to],
        steps: steps.length,
        recorded_steps: steps.filter((s) => s.emitters[index].particles !== null).length,
        alive: alive.length ? { min: Math.min(...alive), max: Math.max(...alive) } : null,
        births,
        deaths,
        particles_seen: ids.size,
        speed_mps: statsOf(speed),
        alpha: statsOf(alpha),
        visible_proxy: statsOf(visible),
        size_m: statsOf(size),
        height_m: statsOf(height),
        radial_m: statsOf(radial),
        centroid: n ? sum.map((v) => v / n) : null,
    };
}

// ------------------------------------------------------------------------------------------------ emitter

export interface EmitterQuery {
    run: string;
    emitter: string;
    sections: Section[];
    /** Present with --from/--to: windowSummary() of the same emitter. */
    window?: ReturnType<typeof windowSummary>;
    budgetTokens?: number;
}

function oneLine(ev: Evidence): string {
    const text = compact(ev.value, "")
        .map((l) => l.trim())
        .join("; ");
    return text.length > 180 ? `${text.slice(0, 177)}...` : text;
}

export function renderEmitter(analysis: Analysis, recipe: ParticleRecipe, q: EmitterQuery): string {
    const index = analysis.emitters.findIndex((e) => e.id === q.emitter);
    const a = analysis.emitters[index];
    const r = recipe.emitters[index];
    const budget = new Budget((q.budgetTokens ?? EMITTER_BUDGET) - FOOTER);
    const byId = new Map(analysis.evidence.map((e) => [e.id, e]));
    budget.add(`emitter: ${a.id} (recipe /emitters/${index}) · run ${q.run} · ${a.blend} ${r.render.mode}`);
    budget.add(`values: 3 significant digits; exact values with ${inspect(`evidence --run ${q.run} --id <E..>`)}`);

    const omitted: string[] = [];
    const truncated: string[] = [];
    const blocks: Array<{ name: string; lines: string[]; evidence: string | null }> = [];
    if (q.window) {
        blocks.push({ name: `window ${sec(q.window.window_s[0])}–${sec(q.window.window_s[1])} s (measured from samples; sections below cover the whole run)`, lines: compact(q.window), evidence: null });
    }
    for (const s of q.sections) {
        if (s === "config") {
            blocks.push({ name: "config (recipe, as declared)", lines: compact(r), evidence: null });
        } else if (s === "conformance") {
            const lines = analysis.evidence
                .filter((e) => e.emitter_id === a.id && e.metric.startsWith("conformance."))
                .map((e) => `  ${e.id} ${e.metric.replace("conformance.", "")} ${e.verdict}${e.verdict === "match" ? "" : ` (${e.limitations[0] ?? e.tolerance ?? ""})`}: ${oneLine(e)}`);
            blocks.push({ name: "conformance", lines, evidence: null });
        } else {
            const id = a.evidence[s === "lifecycle" ? "lifecycle" : s];
            const ev = id ? byId.get(id) : undefined;
            blocks.push({ name: `${s}${id ? ` (${id})` : ""}`, lines: ev ? [`  method: ${ev.method}`, ...compact(ev.value)] : ["  –"], evidence: id ?? null });
        }
    }
    for (const b of blocks) {
        if (omitted.length) {
            omitted.push(b.name.split(" ")[0]);
            continue;
        }
        if (!budget.add(`${b.name}:`)) {
            omitted.push(b.name.split(" ")[0]);
            continue;
        }
        for (const line of b.lines) {
            if (!budget.add(line)) {
                truncated.push(`${b.name.split(" ")[0]} cut after ${b.lines.indexOf(line)} of ${b.lines.length} lines${b.evidence ? ` (all of it: ${inspect(`evidence --run ${q.run} --id ${b.evidence}`)})` : ""}`);
                omitted.push(""); // stop adding sections
                break;
            }
        }
    }
    const out = [...budget.lines];
    for (const t of truncated) {
        out.push(`truncated: ${t}`);
    }
    const names = omitted.filter(Boolean);
    if (names.length) {
        out.push(`omitted: sections ${names.join(", ")} (ask: ${inspect(`emitter --run ${q.run} --id ${a.id} --sections ${names.join(",")}`)})`);
    }
    const others = SECTIONS.filter((s) => !q.sections.includes(s));
    if (others.length) {
        out.push(`other sections: ${others.join(", ")}`);
    }
    const text = out.join("\n");
    return `${text}\nest. tokens: ${estTokens(text) + 8} of ${q.budgetTokens ?? EMITTER_BUDGET}`;
}

// ------------------------------------------------------------------------------------------------ evidence

export function renderEvidence(analysis: Analysis, ids: string[], run: string, budgetTokens = EVIDENCE_BUDGET): string {
    const budget = new Budget(budgetTokens - FOOTER);
    const omitted: string[] = [];
    for (const id of ids) {
        const e = analysis.evidence.find((x) => x.id === id)!;
        if (omitted.length) {
            omitted.push(id);
            continue;
        }
        const d = e.declared;
        const head = [
            `${e.id} ${e.key} · ${e.classification}${e.time_range_s ? ` · ${sec(e.time_range_s[0])}–${sec(e.time_range_s[1])} s` : ""}`,
            `  method: ${e.method}`,
            ...(d ? [`  declared: ${d.field} = ${JSON.stringify(d.value)}${d.unity ? ` (Unity ${d.unity})` : ""}`] : []),
            ...(e.verdict ? [`  verdict: ${e.verdict}${e.tolerance ? ` · tolerance: ${e.tolerance}` : ""}`] : e.tolerance ? [`  tolerance: ${e.tolerance}`] : []),
            ...(e.locator ? [`  locator: .inspector/runs/${run}/${e.locator}`] : []),
            ...e.limitations.map((l) => `  limitation: ${l}`),
        ];
        let valueLine = `  value: ${JSON.stringify(e.value)}`;
        if (!budget.fits([...head, valueLine])) {
            if (!budget.fits([...head, "  value: …"]) && budget.tokens > 0) {
                omitted.push(id);
                continue;
            }
            const room = Math.max(0, (budgetTokens - FOOTER - budget.tokens - estTokens(head.join("\n"))) * 4 - 140);
            valueLine = `  value: ${valueLine.slice(9, 9 + room)}… (cut; full value in .inspector/runs/${run}/analysis.json, evidence ${id})`;
        }
        budget.force([...head, valueLine]);
    }
    const out = [...budget.lines];
    if (omitted.length) {
        const list = omitted.length > 6 ? `${omitted.length} items: ${omitted.slice(0, 5).join(", ")} … ${omitted[omitted.length - 1]}` : omitted.join(", ");
        out.push(`omitted: ${list} (ask for fewer at a time: ${inspect(`evidence --run ${run} --id ${omitted[0]}`)})`);
    }
    const text = out.join("\n");
    return `${text}\nest. tokens: ${estTokens(text) + 8} of ${budgetTokens}`;
}

// ------------------------------------------------------------------------------------------------ events

export interface EventFilter {
    emitter?: string;
    type?: CaptureEventType;
    from?: number;
    to?: number;
}

/** [start, end] time of an event (unobserved events have none: they match any window). */
function eventTime(e: CaptureEvent): [number, number] | null {
    switch (e.type) {
        case "birth":
        case "emitter_start":
            return [e.t_s, e.t_s];
        case "death":
        case "emitter_end":
        case "saturation":
            return e.t_range_s;
        case "unobserved":
            return null;
    }
}

export function eventLine(e: CaptureEvent): string {
    switch (e.type) {
        case "birth":
            return `t ${sec(e.t_s)} · birth ${e.emitter}#${e.id} · step ${e.step} · pos ${vec(e.first.pos)} · vel ${vec(e.first.vel)} · lifetime ${num(e.first.lifetime_s)} s · size ${num(e.first.size[0])} · alpha ${num(e.first.rgba[3])}`;
        case "death":
            return (
                `t ${sec(e.t_range_s[0])}–${sec(e.t_range_s[1])} · death ${e.emitter}#${e.id} · ${e.reason}${e.t_expected_s !== null ? ` (expected ${sec(e.t_expected_s)})` : ""}` +
                ` · last age ${num(e.last.age_s)} of ${num(e.last.lifetime_s)} s · pos ${vec(e.last.pos)} · speed ${num(Math.hypot(...e.last.vel))} · alpha ${num(e.last.rgba[3])}`
            );
        case "emitter_start":
            return `t ${sec(e.t_s)} · emitter_start ${e.emitter} · step ${e.step}`;
        case "emitter_end":
            return `t ${sec(e.t_range_s[0])}–${sec(e.t_range_s[1])} · emitter_end ${e.emitter} (stops emitting) · step ${e.step}`;
        case "saturation":
            return `t ${sec(e.t_range_s[0])}–${sec(e.t_range_s[1])} · saturation ${e.emitter} · alive = maxParticles ${e.max_particles} for ${e.steps} steps`;
        case "unobserved":
            return `unobserved ${e.emitter}#${e.ids[0]}–${e.ids[1]} · spawned and removed between steps ${e.step_range[0]} and ${e.step_range[1]}`;
    }
}

export interface EventsPage {
    text: string;
    total: number;
    next: number | null;
}

export function renderEvents(events: CaptureEvent[], f: EventFilter, run: string, limit = 20, cursor = 0, budgetTokens = EVENTS_BUDGET): EventsPage {
    const matched = events.filter((e) => {
        if (f.emitter && e.emitter !== f.emitter) {
            return false;
        }
        if (f.type && e.type !== f.type) {
            return false;
        }
        const t = eventTime(e);
        return !t || ((f.from === undefined || t[1] >= f.from - 1e-9) && (f.to === undefined || t[0] <= f.to + 1e-9));
    });
    const filter = [f.emitter ? `--emitter ${f.emitter}` : "", f.type ? `--type ${f.type}` : "", f.from !== undefined ? `--from ${f.from}` : "", f.to !== undefined ? `--to ${f.to}` : ""].filter(Boolean).join(" ");
    const budget = new Budget(budgetTokens - FOOTER);
    budget.add(`events: run ${run}${filter ? ` · ${filter}` : ""} · ${matched.length} match`);
    let k = cursor;
    while (k < matched.length && k < cursor + limit && budget.add(eventLine(matched[k]))) {
        k++;
    }
    const out = [...budget.lines];
    const next = k < matched.length ? k : null;
    out.push(`showing ${matched.length ? `${Math.min(cursor + 1, matched.length)}–${k}` : "0"} of ${matched.length}`);
    if (next !== null) {
        out.push(`next: ${inspect(`events --run ${run}${filter ? ` ${filter}` : ""} --limit ${limit} --cursor ${next}`)}`);
    }
    const text = out.join("\n");
    return { text: `${text}\nest. tokens: ${estTokens(text) + 8} of ${budgetTokens}`, total: matched.length, next };
}
