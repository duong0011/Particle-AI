// report.json: the canonical report of one run (docs/particle-inspector-spec.md, section 9). Built from the run's
// manifest, analysis and recipe; render.ts turns it into the overview text and report.md. Pure.
import type { ParticleRecipe } from "../../recipe";
import type { Analysis, Evidence, Finding, Stats } from "../analyzers/types";
import type { CaptureResult } from "../schema";

export const REPORT_SCHEMA = "ps-inspector-report/1";

type Vec3 = [number, number, number];

/** What the report needs from manifest.json (the Node-only fields stay out, so this module runs anywhere). */
export interface ReportRun extends Omit<CaptureResult, "samples" | "events" | "unity_data"> {
    run_id: string;
    recipe: { name: string; path: string; sha256: string };
    events: number;
}

export interface ReportEmitter {
    id: string;
    blend: "additive" | "alpha";
    render_mode: string;
    declared: {
        start_s: number;
        burst: [number, number] | null;
        rate_per_s: number | null;
        lifetime_s: [number, number];
        speed_mps: [number, number];
        shape: string;
        gravity: Vec3;
        drag: number;
        max_particles: number;
    };
    timing: {
        births: number;
        deaths: number;
        first_birth_s: number | null;
        last_birth_s: number | null;
        last_death_by_s: number | null;
        peak_alive: number;
        peak_t_s: number;
        alive_at_end: number;
        saturated_steps: number;
    };
    motion: {
        start_speed: Stats | null;
        upward_fraction: number | null;
        acceleration_median: Vec3 | null;
        rise_m: number | null;
        apex_age_s: number | null;
        speed_at_death: Stats | null;
        displacement_m: number | null;
        discontinuities: number;
    };
    life: {
        lifespan_s: Stats | null;
        deaths_80pct_window_s: [number, number] | null;
        alpha_first_last: [number | null, number | null];
        size_first_last: [number | null, number | null];
        visible_first_last: [number | null, number | null];
        end_visible_ratio: Stats | null;
    };
    space: { radial_m: Stats | null; max_extent_m: number | null; max_extent_t_s: number | null };
    conformance: {
        match: number;
        mismatch: number;
        not_testable: number;
        /** Conformance evidence ids are consecutive: "E39–E52". */
        evidence: string[];
        /** Checks that are not a match. */
        off: Array<{ id: string; metric: string; verdict: string; why: string }>;
    };
    evidence: { timing: string | null; motion: string | null; lifecycle: string | null; spatial: string | null; gravity: string | null; drag: string | null };
}

export interface Report {
    schema: typeof REPORT_SCHEMA;
    run_id: string;
    analyzer_version: string;
    recipe: { name: string; path: string; sha256: string };
    conditions: {
        seed: number;
        seed_control: string;
        dt_s: number;
        steps: number;
        window_s: [number, number];
        truncated: boolean;
        particle_stride: number;
        space: string;
        colour_space: string;
        time_origin: string;
    };
    limitations: string[];
    adapter_issues: CaptureResult["adapter_issues"];
    effect: {
        births: number;
        deaths: number;
        peak_alive: number | null;
        peak_t_s: number | null;
        last_death_by_s: number | null;
        max_extent_m: number | null;
        max_extent_t_s: number | null;
        timeline: Array<{ emitter: string; first_birth_s: number | null; peak_t_s: number | null; last_death_by_s: number | null }>;
        evidence: { timing: string | null; spatial: string | null };
    };
    emitters: ReportEmitter[];
    findings: Finding[];
    evidence_count: number;
}

type Obj = Record<string, unknown>;

function value(ev: Evidence | undefined): Obj {
    return (ev?.value ?? {}) as Obj;
}

const first = (xs: Array<number | null> | undefined): number | null => xs?.find((x) => x !== null) ?? null;
const last = (xs: Array<number | null> | undefined): number | null => (xs ? [...xs].reverse().find((x) => x !== null) ?? null : null);
const median = (s: unknown): number | null => ((s as Stats | null)?.median ?? null);

export function buildReport(run: ReportRun, analysis: Analysis, recipe: ParticleRecipe): Report {
    const byId = new Map(analysis.evidence.map((e) => [e.id, e]));
    const ev = (id: string | undefined) => (id ? byId.get(id) : undefined);

    const emitters = analysis.emitters.map((a, i): ReportEmitter => {
        const r = recipe.emitters[i];
        const cov = run.emitters[i];
        const mine = analysis.evidence.filter((x) => x.emitter_id === a.id);
        const conf = mine.filter((x) => x.metric.startsWith("conformance."));
        const motion = value(ev(a.evidence.motion));
        const life = value(ev(a.evidence.lifecycle));
        const space = value(ev(a.evidence.spatial));
        const byAge = (life.by_age ?? {}) as Record<string, Array<number | null>>;
        const extent = space.max_extent as { radius_m: number; t_s: number } | undefined;
        const dir = motion.start_direction as { upward_fraction: number } | null | undefined;
        return {
            id: a.id,
            blend: a.blend,
            render_mode: r.render.mode,
            declared: {
                start_s: r.startSec,
                burst: r.burst ? r.burst.count : null,
                rate_per_s: r.ratePerSec ?? null,
                lifetime_s: r.lifetimeSec,
                speed_mps: r.speedMps,
                shape: r.shape.type + (r.shape.type === "cone" ? ` ${r.shape.angleDeg ?? 0}°` : "") + (r.shape.radius ? ` r ${r.shape.radius} m` : ""),
                gravity: r.gravityMps2,
                drag: r.drag ?? 0,
                max_particles: r.maxParticles,
            },
            timing: {
                births: cov.births,
                deaths: cov.deaths,
                first_birth_s: cov.first_birth_t_s,
                last_birth_s: (value(ev(a.evidence.timing)).last_birth_s as number | null | undefined) ?? null,
                last_death_by_s: cov.last_death_by_t_s,
                peak_alive: cov.peak_alive,
                peak_t_s: cov.peak_t_s,
                alive_at_end: cov.alive_at_end,
                saturated_steps: cov.saturated_steps,
            },
            motion: {
                start_speed: (motion.start_speed as Stats | null) ?? null,
                upward_fraction: dir?.upward_fraction ?? null,
                acceleration_median: (motion.total_acceleration_median as Vec3 | null) ?? null,
                rise_m: median(motion.rise_m),
                apex_age_s: median(motion.apex_age_s),
                speed_at_death: (motion.speed_at_death as Stats | null) ?? null,
                displacement_m: median(motion.displacement_m),
                discontinuities: ((motion.discontinuities as { count: number } | undefined)?.count ?? 0),
            },
            life: {
                lifespan_s: (life.lifespan_s as Stats | null) ?? null,
                deaths_80pct_window_s: ((life.deaths_80pct_window as { window_s: [number, number] } | null)?.window_s ?? null),
                alpha_first_last: [first(byAge.alpha), last(byAge.alpha)],
                size_first_last: [first(byAge.size_ratio), last(byAge.size_ratio)],
                visible_first_last: [first(byAge.visible_proxy), last(byAge.visible_proxy)],
                end_visible_ratio: (life.end_visible_ratio as Stats | null) ?? null,
            },
            space: { radial_m: (space.radial_m as Stats | null) ?? null, max_extent_m: extent?.radius_m ?? null, max_extent_t_s: extent?.t_s ?? null },
            conformance: {
                ...a.conformance,
                evidence: conf.map((x) => x.id),
                off: conf
                    .filter((x) => x.verdict !== "match")
                    .map((x) => ({ id: x.id, metric: x.metric.replace("conformance.", ""), verdict: x.verdict!, why: x.limitations[0] ?? x.tolerance ?? "" })),
            },
            evidence: {
                timing: a.evidence.timing ?? null,
                motion: a.evidence.motion ?? null,
                lifecycle: a.evidence.lifecycle ?? null,
                spatial: a.evidence.spatial ?? null,
                gravity: a.evidence["conformance.gravityMps2"] ?? null,
                drag: a.evidence["conformance.drag"] ?? null,
            },
        };
    });

    const timing = value(ev(analysis.effect_evidence.timing));
    const spatial = value(ev(analysis.effect_evidence.spatial));
    const extent = spatial.max_extent as { radius_m: number; t_s: number } | undefined;
    const timeline = ((timing.timeline ?? []) as Array<{ emitter: string; first_birth_s: number | null; peak_t_s: number | null; last_death_by_s: number | null }>).map((t) => ({
        emitter: t.emitter,
        first_birth_s: t.first_birth_s,
        peak_t_s: t.peak_t_s,
        last_death_by_s: t.last_death_by_s,
    }));
    return {
        schema: REPORT_SCHEMA,
        run_id: run.run_id,
        analyzer_version: analysis.analyzer_version,
        recipe: run.recipe,
        conditions: {
            seed: run.seed,
            seed_control: run.seed_control,
            dt_s: run.dt_s,
            steps: run.steps,
            window_s: run.capture_window_s,
            truncated: run.truncated,
            particle_stride: run.particle_stride,
            space: run.space,
            colour_space: run.colour_space,
            time_origin: run.time_origin,
        },
        limitations: run.limitations,
        adapter_issues: run.adapter_issues,
        effect: {
            births: run.emitters.reduce((a, e) => a + e.births, 0),
            deaths: run.emitters.reduce((a, e) => a + e.deaths, 0),
            peak_alive: (timing.peak_alive as number | undefined) ?? null,
            peak_t_s: (timing.peak_t_s as number | undefined) ?? null,
            last_death_by_s: (timing.last_death_by_s as number | null | undefined) ?? null,
            max_extent_m: extent?.radius_m ?? null,
            max_extent_t_s: extent?.t_s ?? null,
            timeline,
            evidence: { timing: analysis.effect_evidence.timing ?? null, spatial: analysis.effect_evidence.spatial ?? null },
        },
        emitters,
        findings: analysis.findings,
        evidence_count: analysis.evidence.length,
    };
}
