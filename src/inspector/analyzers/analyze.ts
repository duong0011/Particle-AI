// Runs every analyzer over one capture, applies the finding rules (spec 8.1) and assigns stable evidence and finding
// ids (spec 8.2). Pure: the same capture and recipe always give the same analysis.
import type { ParticleRecipe } from "../../recipe";
import { loopHandoff } from "../../recipe-warnings";
import type { CaptureResult } from "../schema";
import { round6 } from "../capture/round";
import { conformance } from "./conformance";
import { buildContext, type EmitterContext } from "./context";
import { effectTiming, lifecycle, motion, R2_RATIO, spatial, timing, type Discontinuity, type LifecycleSummary, JUMP_ACCEL, JUMP_POS } from "./metrics";
import { ANALYSIS_SCHEMA, type Analysis, type EmitterAnalysis, type Evidence, type EvidenceDraft, type Finding, type FindingDraft, type Severity } from "./types";

const SEVERITY_RANK: Record<Severity, number> = { high: 0, medium: 1, info: 2 };

/** One line for a finding's measurement, from an evidence value. */
function brief(value: unknown): string {
    const text = JSON.stringify(value);
    return text.length > 160 ? `${text.slice(0, 157)}...` : text;
}

function query(run: string, emitter: string, sections: string): string {
    return `npm run inspect -- emitter --run ${run} --id ${emitter} --sections ${sections}`;
}

function rules(ctx: ReturnType<typeof buildContext>, e: EmitterContext, drafts: EvidenceDraft[], life: LifecycleSummary, jumps: Discontinuity[], run: string): FindingDraft[] {
    const r = e.recipe;
    const out: FindingDraft[] = [];
    const key = (metric: string) => `${e.id}:${metric}`;

    for (const d of drafts) {
        if (d.verdict === "mismatch") {
            out.push({
                rule: "R1",
                emitter_ids: [e.id],
                time_range_s: d.time_range_s,
                severity: "high",
                measurement: `${d.metric.replace("conformance.", "")}: observed ${brief(d.value)}`,
                threshold: d.tolerance ?? null,
                classification: "derived",
                evidence_keys: [d.key],
                recipe_refs: d.declared ? [d.declared.field] : [],
                cause_hypothesis: `toUnityData or the engine does not apply ${d.declared?.field ?? d.metric} as declared (Unity field: ${d.declared?.unity ?? "?"}), or the check's expectation is wrong`,
                next_query: query(run, e.id, "conformance"),
                limitations: d.limitations,
            });
        }
    }

    // A looping burst that hands off to the next cycle's particle ends at full opacity on purpose (loopHandoff).
    if (life.deaths > 0 && life.visible_at_death / life.deaths >= R2_RATIO && !loopHandoff(ctx.recipe, r)) {
        const lifeKey = key("lifecycle");
        const window = drafts.find((d) => d.key === lifeKey)?.time_range_s ?? null;
        out.push({
            rule: "R2",
            emitter_ids: [e.id],
            time_range_s: window,
            severity: "medium",
            measurement: `${life.visible_at_death} of ${life.deaths} particles still at ≥ ${R2_RATIO} of peak visible intensity on their last step (median end ratio ${life.end_ratio?.median})`,
            threshold: `≥ ${R2_RATIO * 100}% of deaths with end ratio ≥ ${R2_RATIO}`,
            classification: "derived",
            evidence_keys: [lifeKey, key("conformance.opacityCurve")],
            recipe_refs: [`${e.pointer}/opacityCurve`, ...(r.render.blend === "additive" ? [`${e.pointer}/colorGradient`] : []), `${e.pointer}/lifetimeSec`],
            cause_hypothesis:
                r.render.blend === "additive"
                    ? "the opacity curve and/or the colour brightness is still high at the end of life, so particles vanish instead of fading"
                    : "the opacity curve is still high at the end of life, so particles vanish instead of fading",
            exception: "an intended pop or hard cut",
            next_query: query(run, e.id, "lifecycle"),
            limitations: ["final on-screen opacity not measured (texture, blending)"],
        });
    }

    const burst = drafts.find((d) => d.key === key("conformance.burst.count"))?.value as { deferred: number | null } | null | undefined;
    for (const s of e.saturation) {
        const rate = (r.ratePerSec ?? 0) > 0;
        const end = r.startSec + (r.durationSec ?? ctx.recipe.durationSec);
        const rateDue = rate && s.t_range_s[0] <= end && s.t_range_s[1] >= r.startSec;
        const deferred = burst?.deferred ?? 0;
        if (!rateDue && !deferred) {
            continue;
        }
        out.push({
            rule: "R3",
            emitter_ids: [e.id],
            time_range_s: s.t_range_s,
            severity: "medium",
            measurement:
                `alive at maxParticles ${s.max_particles} for ${s.steps} steps` +
                (deferred ? `; ${deferred} burst particles spawned late, when room freed up (not dropped)` : "") +
                (rateDue ? "; rate emission was due meanwhile" : ""),
            threshold: "alive ≥ maxParticles while emission was due",
            classification: "observed",
            evidence_keys: [key("conformance.maxParticles"), ...(r.burst ? [key("conformance.burst.count")] : []), key("timing")],
            recipe_refs: [`${e.pointer}/maxParticles`, ...(r.burst ? [`${e.pointer}/burst/count`] : []), ...(rate ? [`${e.pointer}/ratePerSec`] : [])],
            cause_hypothesis: "maxParticles is below what the burst/rate and lifetime need at once",
            exception: "an intentional cap",
            next_query: query(run, e.id, "timing"),
            limitations: [],
        });
    }

    if (jumps.length) {
        const ts = jumps.map((j) => j.t_s);
        out.push({
            rule: "R4",
            emitter_ids: [e.id],
            time_range_s: [Math.min(...ts), Math.max(...ts)],
            severity: "medium",
            measurement: `${jumps.length} step(s) the engine model does not explain (${new Set(jumps.map((j) => j.id)).size} particles), worst ${brief(jumps.reduce((a, b) => (b.size > a.size ? b : a)))}`,
            threshold: `unexplained velocity change > ${JUMP_ACCEL} m/s² or position change > ${JUMP_POS} m`,
            classification: "derived",
            evidence_keys: [key("motion")],
            recipe_refs: [`${e.pointer}/gravityMps2`, `${e.pointer}/drag`, `${e.pointer}/noise`],
            cause_hypothesis: "a force or module outside the recipe acts on these particles",
            exception: "noise at very high strength or frequency",
            next_query: query(run, e.id, "motion"),
            limitations: [],
        });
    }

    if (e.coverage.unobserved > 0) {
        out.push({
            rule: "R5",
            emitter_ids: [e.id],
            time_range_s: null,
            severity: "info",
            measurement: `${e.coverage.unobserved} particle(s) never observed at a step`,
            threshold: "> 0",
            classification: "observed",
            evidence_keys: [key("timing")],
            recipe_refs: [`${e.pointer}/lifetimeSec`],
            cause_hypothesis: "the engine removed particles in the step they were born in, which this engine version is not expected to do",
            next_query: `npm run inspect -- events --run ${run} --emitter ${e.id} --type unobserved`,
            limitations: [],
        });
    }

    if (e.coverage.births === 0) {
        const allowed = !!r.burst && r.burst.count[0] === 0 && !((r.ratePerSec ?? 0) > 0);
        out.push({
            rule: "R6",
            emitter_ids: [e.id],
            time_range_s: null,
            severity: allowed ? "info" : "high",
            measurement: "no particle was born",
            threshold: "births = 0",
            classification: "observed",
            evidence_keys: [key("timing")],
            recipe_refs: [`${e.pointer}/burst`, `${e.pointer}/ratePerSec`, `${e.pointer}/startSec`],
            cause_hypothesis: allowed ? "the burst count range allows 0 and this seed drew 0" : "emission never ran: start time beyond the capture, or emission settings not applied",
            exception: allowed ? "the recipe allows a zero burst" : undefined,
            next_query: query(run, e.id, "timing,config"),
            limitations: [],
        });
    }
    return out;
}

/**
 * Analyzes one capture.
 * @param analyzerVersion hash of the analyzer code (stored with the result)
 * @param runId used in the suggested next queries
 */
export function analyze(capture: CaptureResult, recipe: ParticleRecipe, analyzerVersion: string, runId = "<run>"): Analysis {
    const ctx = buildContext(capture, recipe);
    const drafts: EvidenceDraft[] = [];
    const findings: FindingDraft[] = [];
    const timings = [];
    for (const e of ctx.emitters) {
        const conf = conformance(e, ctx.dt, capture.adapter_issues, recipe.durationSec);
        const t = timing(e);
        const m = motion(e, ctx.dt);
        const l = lifecycle(e);
        timings.push(t.summary);
        const mine = [...conf, t.evidence, m.evidence, l.evidence];
        drafts.push(...mine);
        findings.push(...rules(ctx, e, mine, l.summary, m.jumps, runId));
    }
    drafts.push(effectTiming(ctx, timings), ...spatial(ctx));
    if (capture.truncated) {
        findings.push({
            rule: "R7",
            emitter_ids: capture.emitters.filter((c) => c.alive_at_end > 0).map((c) => c.id),
            time_range_s: [capture.capture_window_s[1], capture.capture_window_s[1]],
            severity: "info",
            measurement: `capture stopped at ${round6(capture.max_s)} s with ${capture.emitters.reduce((a, c) => a + c.alive_at_end, 0)} particles alive`,
            threshold: "effect still running at max-sec",
            classification: "observed",
            evidence_keys: ["effect:timing"],
            recipe_refs: ["/durationSec"],
            cause_hypothesis: "max-sec is shorter than the effect",
            next_query: `npm run inspect -- capture --recipe <recipe> --max-sec <longer>`,
            limitations: ["deaths after the capture window are not recorded"],
        });
    }

    // Evidence ids: effect first, then emitters in recipe order, then metric name.
    const order = new Map<string | null, number>([[null, -1], ...ctx.emitters.map((e, i) => [e.id, i] as [string, number])]);
    drafts.sort((a, b) => order.get(a.emitter_id)! - order.get(b.emitter_id)! || a.metric.localeCompare(b.metric));
    const width = Math.max(2, String(drafts.length).length);
    const evidence: Evidence[] = drafts.map((d, n) => ({ id: `E${String(n + 1).padStart(width, "0")}`, ...d }));
    const idOf = new Map(evidence.map((e) => [e.key, e.id]));

    findings.sort(
        (a, b) =>
            SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
            (order.get(a.emitter_ids[0] ?? null) ?? -1) - (order.get(b.emitter_ids[0] ?? null) ?? -1) ||
            a.rule.localeCompare(b.rule) ||
            a.measurement.localeCompare(b.measurement)
    );
    const fWidth = Math.max(2, String(findings.length).length);
    const final: Finding[] = findings.map(({ evidence_keys, ...f }, n) => ({
        id: `A${String(n + 1).padStart(fWidth, "0")}`,
        ...f,
        evidence_ids: evidence_keys.map((k) => idOf.get(k)).filter((x): x is string => !!x),
    }));

    const emitters: EmitterAnalysis[] = ctx.emitters.map((e) => {
        const mine = evidence.filter((x) => x.emitter_id === e.id);
        const verdicts = mine.filter((x) => x.verdict);
        return {
            id: e.id,
            blend: e.recipe.render.blend,
            conformance: {
                match: verdicts.filter((x) => x.verdict === "match").length,
                mismatch: verdicts.filter((x) => x.verdict === "mismatch").length,
                not_testable: verdicts.filter((x) => x.verdict === "not_testable").length,
            },
            evidence: Object.fromEntries(mine.map((x) => [x.metric, x.id])),
        };
    });

    return {
        schema: ANALYSIS_SCHEMA,
        analyzer_version: analyzerVersion,
        recipe_name: recipe.name,
        seed: capture.seed,
        dt_s: capture.dt_s,
        effect_evidence: Object.fromEntries(evidence.filter((x) => x.emitter_id === null).map((x) => [x.metric, x.id])),
        emitters,
        evidence,
        findings: final,
    };
}
