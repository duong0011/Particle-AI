// The overview text (printed by `capture` and `report`, within a token budget) and report.md, both from report.json.
// docs/particle-inspector-spec.md, section 9. Pure.
import type { Evidence, Finding, Severity } from "../analyzers/types";
import { estTokens, idRange, num, range, sec, vec } from "./format";
import type { Report, ReportEmitter } from "./report";

export const OVERVIEW_BUDGET = 1500;

const inspect = (args: string) => `npm run inspect -- ${args}`;

/** "1/60 s" when dt is the inverse of a whole number, else seconds. */
export function dtText(dt: number): string {
    const inv = 1 / dt;
    return Math.abs(inv - Math.round(inv)) < 1e-6 ? `1/${Math.round(inv)} s` : `${num(dt)} s`;
}

const pct = (x: number | null) => (x === null ? "–" : `${Math.round(x * 100)}%`);

function emission(e: ReportEmitter): string {
    const d = e.declared;
    const parts = [d.burst ? `burst [${d.burst.join(",")}]` : "", d.rate_per_s ? `rate ${num(d.rate_per_s)}/s` : ""].filter(Boolean);
    return `births ${e.timing.births} (recipe ${parts.join(" + ")})`;
}

function alive(e: ReportEmitter): string {
    const t = e.timing;
    if (t.first_birth_s === null) {
        return "never alive";
    }
    const extra = [
        t.alive_at_end ? `${t.alive_at_end} alive at end` : "",
        t.saturated_steps ? `at maxParticles ${e.declared.max_particles} for ${t.saturated_steps} steps` : "",
    ].filter(Boolean);
    return `alive ${sec(t.first_birth_s)}–${sec(t.last_death_by_s ?? null)} s, peak ${t.peak_alive} @ ${sec(t.peak_t_s)} s${extra.length ? ", " + extra.join(", ") : ""}`;
}

function conformanceText(e: ReportEmitter): string {
    const c = e.conformance;
    const total = c.match + c.mismatch + c.not_testable;
    const off = c.off.map((o) => `${o.id} ${o.metric} ${o.verdict.replace("_", " ")}: ${o.why}`);
    return `${c.match}/${total} match [${idRange(c.evidence)}]${off.length ? "; " + off.join("; ") : ""}`;
}

function evidenceText(e: ReportEmitter): string {
    return (["timing", "motion", "lifecycle", "spatial"] as const)
        .filter((k) => e.evidence[k])
        .map((k) => `${k} ${e.evidence[k]}`)
        .join(" · ");
}

/** The lines describing one emitter; `space` is the first thing dropped under budget pressure. */
function emitterLines(e: ReportEmitter): { head: string; motion: string; life: string; space: string; conformance: string; evidence: string } {
    const m = e.motion;
    const l = e.life;
    const motion =
        e.timing.births === 0
            ? "no particles"
            : [
                  `start ${range(m.start_speed, "m/s")}, ${pct(m.upward_fraction)} upward`,
                  // With drag the net acceleration mixes speeds and directions, so it is not shown here (motion section).
                  e.declared.drag
                      ? `forces: gravity ${vec(e.declared.gravity)} + drag ${num(e.declared.drag)} m/s² against the velocity, both applied as declared (per-step checks ${e.evidence.gravity ?? "–"}, ${e.evidence.drag ?? "–"})`
                      : `accel med ${vec(m.acceleration_median)} (declared gravity ${vec(e.declared.gravity)}, checked ${e.evidence.gravity ?? "–"})`,
                  `highest point above spawn med ${num(m.rise_m)} m${m.apex_age_s !== null ? ` (rising ones peak at age ${sec(m.apex_age_s)} s)` : ""}`,
                  `at death ${range(m.speed_at_death, "m/s")}`,
                  m.discontinuities ? `${m.discontinuities} unexplained steps` : "",
              ]
                  .filter(Boolean)
                  .join("; ");
    const life =
        e.timing.births === 0
            ? "–"
            : [
                  `lifespan ${range(l.lifespan_s, "s")}`,
                  l.deaths_80pct_window_s ? `80% of deaths ${sec(l.deaths_80pct_window_s[0])}–${sec(l.deaths_80pct_window_s[1])} s` : "",
                  `by age: alpha ${num(l.alpha_first_last[0])}→${num(l.alpha_first_last[1])}, size/startSize ${num(l.size_first_last[0])}→${num(l.size_first_last[1])}, visible (${e.blend === "additive" ? "luma × alpha" : "alpha"}) ${num(l.visible_first_last[0])}→${num(l.visible_first_last[1])}`,
                  l.end_visible_ratio ? `end visible med ${num(l.end_visible_ratio.median)} of peak` : "",
              ]
                  .filter(Boolean)
                  .join("; ");
    const s = e.space;
    const space = s.radial_m ? `radial med ${num(s.radial_m.median)} m, p95 ${num(s.radial_m.p95)} m; max extent ${num(s.max_extent_m)} m @ ${sec(s.max_extent_t_s)} s` : "–";
    return {
        head: `${e.id}: ${e.blend} ${e.render_mode} | ${emission(e)} | ${alive(e)}`,
        motion,
        life,
        space,
        conformance: conformanceText(e),
        evidence: evidenceText(e),
    };
}

function emitterBlock(e: ReportEmitter, withSpace: boolean): string[] {
    const x = emitterLines(e);
    return [
        `  - ${x.head}`,
        `    motion: ${x.motion}`,
        `    life: ${x.life}`,
        ...(withSpace ? [`    space: ${x.space}`] : []),
        `    conformance: ${x.conformance}`,
        `    evidence: ${x.evidence}`,
    ];
}

function emitterLine(e: ReportEmitter, run: string): string {
    const c = e.conformance;
    const t = e.timing;
    const off = c.off.map((o) => `${o.id} ${o.metric} ${o.verdict.replace("_", " ")}`);
    return (
        `  - ${e.id}: ${e.blend} | births ${t.births} | ${t.first_birth_s === null ? "never alive" : `${sec(t.first_birth_s)}–${sec(t.last_death_by_s)} s`}` +
        ` | conformance ${c.match}/${c.match + c.mismatch + c.not_testable} [${idRange(c.evidence)}]${off.length ? " (" + off.join("; ") + ")" : ""}` +
        ` | details: ${inspect(`emitter --run ${run} --id ${e.id}`)}`
    );
}

export function findingLine(f: Finding): string {
    const where = f.emitter_ids.length ? f.emitter_ids.join(",") : "effect";
    const when = f.time_range_s ? ` · ${sec(f.time_range_s[0])}–${sec(f.time_range_s[1])} s` : "";
    return `  - ${f.id} ${f.rule} ${f.severity} · ${where}${when} · ${f.measurement} · evidence ${f.evidence_ids.join(",") || "–"} · next: ${f.next_query}`;
}

export interface OverviewOptions {
    budgetTokens?: number;
    /** Shown next to the run id when the run came from the cache. */
    cached?: boolean;
}

/** The effect timeline; `short` (many emitters, budget pressure) keeps only the span and the first and last emitter. */
function timeline(r: Report, short: boolean): string {
    const f = r.effect;
    const t = f.timeline;
    const tail = `effect peak ${sec(f.peak_t_s)} s; all dead by ${sec(f.last_death_by_s)} s`;
    if (short && t.length > 6) {
        const born = t.filter((x) => x.first_birth_s !== null);
        const a = born[0];
        const b = born[born.length - 1];
        return `timeline: ${t.length} emitters, first births ${a ? `${sec(a.first_birth_s)} s (${a.emitter}) to ${sec(b.first_birth_s)} s (${b.emitter})` : "none"}; ${tail}`;
    }
    return `timeline (first birth, s): ${t.map((x) => `${x.emitter} ${sec(x.first_birth_s)}`).join(" → ")}; ${tail}`;
}

/** Up to 6 names, then a count. */
function names(ids: string[]): string {
    return ids.length > 6 ? `${ids.slice(0, 6).join(", ")} and ${ids.length - 6} more` : ids.join(", ");
}

function header(r: Report, cached: boolean, shortTimeline: boolean): string[] {
    const c = r.conditions;
    const lines = [
        `schema: ps-inspector/2 · ${r.schema} · ${r.analyzer_version}`,
        `run: ${r.run_id}${cached ? " (cached; --force to capture again)" : ""} · recipe ${r.recipe.name} (${r.recipe.path})`,
        `seed: ${c.seed} (Math.random stubbed) · dt: ${dtText(c.dt_s)} · window: ${sec(c.window_s[0])}–${sec(c.window_s[1])} s · steps: ${c.steps}` +
            (c.truncated ? " · TRUNCATED at max-sec" : "") +
            (c.particle_stride > 1 ? ` · particles recorded every ${c.particle_stride}th step` : ""),
        `space: ${c.space}; ${c.colour_space}`,
        "limits:",
        ...r.limitations.map((l) => `  - ${l}`),
    ];
    for (const i of r.adapter_issues) {
        lines.push(`adapter issue: ${i.emitterId} ${i.field} (${i.severity}): ${i.note}`);
    }
    const f = r.effect;
    const ev = [f.evidence.timing, f.evidence.spatial].filter(Boolean).join(", ");
    lines.push(
        `effect: births ${f.births}, deaths ${f.deaths}, peak alive ${f.peak_alive ?? "–"} @ ${sec(f.peak_t_s)} s, last death by ${sec(f.last_death_by_s)} s, max extent ${num(f.max_extent_m)} m @ ${sec(f.max_extent_t_s)} s [${ev}]`,
        timeline(r, shortTimeline)
    );
    return lines;
}

/**
 * The overview, within a token budget. Under pressure, in order: info findings, emitter space lines, medium findings,
 * emitter detail (one line each), then whole emitters are omitted, each step saying what went and how to get it.
 * High findings and limitations are never dropped.
 */
export function renderOverview(r: Report, options: OverviewOptions = {}): string {
    const budget = options.budgetTokens ?? OVERVIEW_BUDGET;
    const run = r.run_id;
    const byRank: Record<Severity, Finding[]> = { high: [], medium: [], info: [] };
    for (const f of r.findings) {
        byRank[f.severity].push(f);
    }
    const queries = (short: boolean) =>
        `queries: ${inspect(`<command> --run ${run} ...`)}, commands: emitter --id <emitter>${short ? "" : " [--sections timing,motion,lifecycle,spatial,conformance,config]"} · evidence --id E01 · events --emitter <emitter> --type death`;

    const compose = (level: number, all: ReportEmitter[], shown: number): string[] => {
        const lines = header(r, !!options.cached, level >= 4);
        const omitted: string[] = [];
        const ems = all.slice(0, shown);
        lines.push("emitters:");
        for (const e of ems) {
            lines.push(...(level >= 4 ? [emitterLine(e, run)] : emitterBlock(e, level < 2)));
        }
        if (shown < all.length) {
            const rest = all.slice(shown).map((e) => e.id);
            omitted.push(`${rest.length} emitters: ${names(rest)} (see: ${inspect(`emitter --run ${run} --id <emitter>`)}; all: ${inspect(`report --run ${run} --format md`)})`);
        }
        if (level >= 2 && level < 4) {
            omitted.push(`space lines of every emitter (see: ${inspect(`emitter --run ${run} --id <emitter> --sections spatial`)})`);
        }
        const findings = [...byRank.high, ...(level < 3 ? byRank.medium : []), ...(level < 1 ? byRank.info : [])];
        const dropped = [level >= 3 ? `${byRank.medium.length} medium` : "", level >= 1 ? `${byRank.info.length} info` : ""].filter((s) => s && !s.startsWith("0 "));
        lines.push(`findings:${findings.length ? "" : dropped.length ? "" : " none"}`);
        lines.push(...findings.map(findingLine));
        if (dropped.length) {
            omitted.push(`${dropped.join(" and ")} findings (see: ${inspect(`report --run ${run} --format md`)})`);
        }
        for (const o of omitted) {
            lines.push(`omitted: ${o}`);
        }
        lines.push(queries(level >= 4));
        return lines;
    };

    // Emitters with a high finding are listed first once emitters start being omitted.
    const highIds = new Set(byRank.high.flatMap((f) => f.emitter_ids));
    const ordered = [...r.emitters].sort((a, b) => Number(highIds.has(b.id)) - Number(highIds.has(a.id)));
    const fits = (lines: string[]) => estTokens(lines.join("\n")) + 12 <= budget;

    let lines: string[] | null = null;
    for (let level = 0; level <= 4 && !lines; level++) {
        const l = compose(level, r.emitters, r.emitters.length);
        if (fits(l)) {
            lines = l;
        }
    }
    if (!lines) {
        for (let shown = ordered.length - 1; shown >= 0 && !lines; shown--) {
            const l = compose(4, ordered, shown);
            if (fits(l) || shown === 0) {
                lines = l;
            }
        }
    }
    const text = lines!.join("\n");
    const used = estTokens(text) + 12;
    return `${text}\nest. tokens: ${used} of ${budget}${used > budget ? " (over: high findings and limitations are never dropped)" : ""}`;
}

/** report.md: everything, no budget. */
export function renderMarkdown(r: Report, evidence: Evidence[]): string {
    const c = r.conditions;
    const out: string[] = [
        `# Particle inspector report: ${r.recipe.name}`,
        "",
        `Run \`${r.run_id}\` · recipe \`${r.recipe.path}\` · ${r.analyzer_version} · ${r.evidence_count} evidence items, ${r.findings.length} findings.`,
        "",
        "## Conditions",
        "",
        `- Seed ${c.seed}: ${c.seed_control}`,
        `- dt ${dtText(c.dt_s)}, ${c.steps} steps, window ${sec(c.window_s[0])}–${sec(c.window_s[1])} s${c.truncated ? ", **truncated at max-sec**" : ""}${c.particle_stride > 1 ? `, particles every ${c.particle_stride}th step` : ""}`,
        `- Time: ${c.time_origin}`,
        `- Space: ${c.space}`,
        `- Colour: ${c.colour_space}`,
        "",
        "## Limitations",
        "",
        ...r.limitations.map((l) => `- ${l}`),
        ...r.adapter_issues.map((i) => `- Adapter issue, ${i.emitterId} \`${i.field}\` (${i.severity}): ${i.note}`),
        "",
        "## Effect",
        "",
        `Births ${r.effect.births}, deaths ${r.effect.deaths}, peak alive ${r.effect.peak_alive ?? "–"} at ${sec(r.effect.peak_t_s)} s, last death by ${sec(r.effect.last_death_by_s)} s, max extent ${num(r.effect.max_extent_m)} m at ${sec(r.effect.max_extent_t_s)} s (evidence ${[r.effect.evidence.timing, r.effect.evidence.spatial].filter(Boolean).join(", ")}).`,
        "",
        "| Emitter | First birth (s) | Peak (s) | Last death by (s) |",
        "|---|---|---|---|",
        ...r.effect.timeline.map((t) => `| ${t.emitter} | ${sec(t.first_birth_s)} | ${sec(t.peak_t_s)} | ${sec(t.last_death_by_s)} |`),
        "",
        "## Findings",
        "",
    ];
    if (!r.findings.length) {
        out.push("None.", "");
    }
    for (const f of r.findings) {
        out.push(
            `### ${f.id} ${f.rule} (${f.severity}): ${f.emitter_ids.join(", ") || "effect"}`,
            "",
            `- Measurement: ${f.measurement}`,
            `- Threshold: ${f.threshold ?? "–"}`,
            `- Time: ${f.time_range_s ? `${sec(f.time_range_s[0])}–${sec(f.time_range_s[1])} s` : "–"}`,
            `- Classification: ${f.classification}`,
            `- Evidence: ${f.evidence_ids.join(", ") || "–"}`,
            `- Recipe: ${f.recipe_refs.map((x) => `\`${x}\``).join(", ") || "–"}`,
            ...(f.cause_hypothesis ? [`- Hypothesis: ${f.cause_hypothesis}`] : []),
            ...(f.exception ? [`- May be intended: ${f.exception}`] : []),
            ...f.limitations.map((l) => `- Limitation: ${l}`),
            `- Next: \`${f.next_query}\``,
            ""
        );
    }
    out.push("## Emitters", "");
    const byId = new Map(evidence.map((e) => [e.id, e]));
    for (const e of r.emitters) {
        const x = emitterLines(e);
        out.push(
            `### ${e.id}`,
            "",
            `- ${x.head.slice(e.id.length + 2)}`,
            `- Motion: ${x.motion}`,
            `- Life: ${x.life}`,
            `- Space: ${x.space}`,
            `- Evidence: ${x.evidence}`,
            "",
            "| Check | Verdict | Evidence | Note |",
            "|---|---|---|---|",
            ...e.conformance.evidence.map((id) => {
                const ev = byId.get(id)!;
                const note = ev.verdict === "match" ? "" : (ev.limitations[0] ?? "");
                return `| ${ev.metric.replace("conformance.", "")} | ${ev.verdict} | ${id} | ${note.replace(/\|/g, "\\|")} |`;
            }),
            ""
        );
    }
    return out.join("\n");
}
