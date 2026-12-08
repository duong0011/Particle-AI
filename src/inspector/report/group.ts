// Overview of a seed group: one recipe captured with several seeds (docs/particle-inspector-spec.md, section 10).
// Counts and timings as min/median/max over the seeds; each finding with the seeds it fired on. Pure.
import type { Finding, Severity } from "../analyzers/types";
import { estTokens, num, sec } from "./format";
import type { Report, ReportEmitter } from "./report";
import { dtText, OVERVIEW_BUDGET } from "./render";

export interface GroupMember {
    seed: number;
    run_id: string;
    report: Report;
}

const inspect = (args: string) => `npm run inspect -- ${args}`;
const RANK: Record<Severity, number> = { high: 0, medium: 1, info: 2 };

/** "a" when every seed agrees, else "min/med/max". */
function mmm(values: Array<number | null | undefined>, f: (x: number) => string, unit = ""): string {
    const xs = values.filter((x): x is number => x !== null && x !== undefined && Number.isFinite(x)).sort((a, b) => a - b);
    const u = unit ? ` ${unit}` : "";
    if (!xs.length) {
        return "–";
    }
    const missing = values.length - xs.length;
    const m = xs.length % 2 ? xs[xs.length >> 1] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2;
    const text = xs[0] === xs[xs.length - 1] ? f(xs[0]) : `${f(xs[0])}/${f(m)}/${f(xs[xs.length - 1])}`;
    return `${text}${u}${missing ? ` (${missing} seed(s) none)` : ""}`;
}

function emitterBlock(id: string, es: ReportEmitter[], detail: boolean): string[] {
    const e = es[0];
    const d = e.declared;
    const declared = [d.burst ? `burst [${d.burst.join(",")}]` : "", d.rate_per_s ? `rate ${num(d.rate_per_s)}/s` : ""].filter(Boolean).join(" + ");
    const head =
        `  - ${id}: ${e.blend} ${e.render_mode} | births ${mmm(es.map((x) => x.timing.births), String)} (recipe ${declared})` +
        ` | first birth ${mmm(es.map((x) => x.timing.first_birth_s), sec, "s")} | last death by ${mmm(es.map((x) => x.timing.last_death_by_s), sec, "s")}` +
        ` | peak alive ${mmm(es.map((x) => x.timing.peak_alive), String)}`;
    const verdicts = new Map<string, number>();
    for (const x of es) {
        for (const o of x.conformance.off) {
            const k = `${o.metric} ${o.verdict.replace("_", " ")}`;
            verdicts.set(k, (verdicts.get(k) ?? 0) + 1);
        }
    }
    const conformance = verdicts.size ? [...verdicts].map(([k, n]) => `${k} on ${n}/${es.length} seeds`).join("; ") : `all match on ${es.length}/${es.length} seeds`;
    if (!detail) {
        return [`${head} | conformance: ${conformance}`];
    }
    return [
        head,
        `    motion: start speed med ${mmm(es.map((x) => x.motion.start_speed?.median), num, "m/s")}; highest point above spawn med ${mmm(es.map((x) => x.motion.rise_m), num, "m")}; at death med ${mmm(es.map((x) => x.motion.speed_at_death?.median), num, "m/s")}; max extent ${mmm(es.map((x) => x.space.max_extent_m), num, "m")}`,
        `    life: lifespan med ${mmm(es.map((x) => x.life.lifespan_s?.median), sec, "s")}; alpha at end of life ${mmm(es.map((x) => x.life.alpha_first_last[1]), num)}; end visible med ${mmm(es.map((x) => x.life.end_visible_ratio?.median), num)} of peak`,
        `    conformance: ${conformance}`,
    ];
}

export function renderGroupOverview(groupId: string, members: GroupMember[], budgetTokens = OVERVIEW_BUDGET): string {
    const ms = [...members].sort((a, b) => a.seed - b.seed);
    const r0 = ms[0].report;
    const n = ms.length;
    const header = [
        `schema: ps-inspector/2 · seed group · ${r0.analyzer_version}`,
        `group: ${groupId} · recipe ${r0.recipe.name} (${r0.recipe.path}) · seeds ${ms.map((m) => m.seed).join(", ")}`,
        `runs: ${ms.map((m) => `seed ${m.seed} ${m.run_id}`).join(" · ")}`,
        `dt: ${dtText(r0.conditions.dt_s)} · window per run: 0–${mmm(ms.map((m) => m.report.conditions.window_s[1]), sec, "s")}${ms.some((m) => m.report.conditions.truncated) ? " · TRUNCATED on some seeds" : ""}`,
        "values: a/b/c = min/median/max over the seeds; one value when every seed agrees",
        "limits:",
        ...[...new Set(ms.flatMap((m) => m.report.limitations))].map((l) => `  - ${l}`),
        `effect: births ${mmm(ms.map((m) => m.report.effect.births), String)}, peak alive ${mmm(ms.map((m) => m.report.effect.peak_alive), String)}, last death by ${mmm(ms.map((m) => m.report.effect.last_death_by_s), sec, "s")}`,
    ];

    // Findings grouped by rule and emitters, with the seeds they fired on.
    const groups = new Map<string, { f: Finding; seeds: number[]; run: string }>();
    for (const m of ms) {
        for (const f of m.report.findings) {
            const key = `${f.rule} ${f.emitter_ids.join(",")}`;
            const g = groups.get(key);
            if (g) {
                g.seeds.push(m.seed);
            } else {
                groups.set(key, { f, seeds: [m.seed], run: m.run_id });
            }
        }
    }
    const findings = [...groups.values()].sort((a, b) => RANK[a.f.severity] - RANK[b.f.severity] || b.seeds.length - a.seeds.length);
    const findingLine = (g: { f: Finding; seeds: number[]; run: string }) =>
        `  - ${g.f.rule} ${g.f.severity} · ${g.f.emitter_ids.join(",") || "effect"} · fired on ${g.seeds.length}/${n} seeds (${g.seeds.join(", ")}) · e.g. seed ${g.seeds[0]}: ${g.f.measurement} · see: ${inspect(`report --run ${g.run}`)}`;
    const footer = `queries: per seed, ${inspect("<report|emitter|evidence|events> --run <run id> ...")}; ${inspect(`compare --baseline ${groupId} --candidate <other group>`)}`;

    const ids = r0.emitters.map((e) => e.id);
    const per = (id: string) => ms.map((m) => m.report.emitters.find((e) => e.id === id)!);
    const compose = (detail: boolean, shown: number, keepFindings: (s: Severity) => boolean): string[] => {
        const lines = [...header, "emitters:"];
        for (const id of ids.slice(0, shown)) {
            lines.push(...emitterBlock(id, per(id), detail));
        }
        if (shown < ids.length) {
            lines.push(`omitted: ${ids.length - shown} emitters (${ids.slice(shown).join(", ")}; see: ${inspect("report --run <run id>")})`);
        }
        const kept = findings.filter((g) => keepFindings(g.f.severity));
        lines.push(`findings:${findings.length ? "" : " none on any seed"}`, ...kept.map(findingLine));
        if (kept.length < findings.length) {
            lines.push(`omitted: ${findings.length - kept.length} lower-severity findings (see: ${inspect("report --run <run id>")} per seed)`);
        }
        lines.push(footer);
        return lines;
    };
    const fits = (l: string[]) => estTokens(l.join("\n")) + 12 <= budgetTokens;
    const attempts: Array<() => string[]> = [
        () => compose(true, ids.length, () => true),
        () => compose(true, ids.length, (s) => s !== "info"),
        () => compose(false, ids.length, (s) => s !== "info"),
        () => compose(false, ids.length, (s) => s === "high"),
        ...ids.map((_, k) => () => compose(false, ids.length - 1 - k, (s) => s === "high")),
    ];
    let lines = attempts[attempts.length - 1]();
    for (const attempt of attempts) {
        const l = attempt();
        if (fits(l)) {
            lines = l;
            break;
        }
    }
    const text = lines.join("\n");
    const used = estTokens(text) + 12;
    return `${text}\nest. tokens: ${used} of ${budgetTokens}${used > budgetTokens ? " (over: high findings and limitations are never dropped)" : ""}`;
}
