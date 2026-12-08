// 7.2–7.5: timing, motion, lifecycle and spatial metrics, per emitter and for the effect. Pure.
import { round6 } from "../capture/round";
import { birthFrameDt, birthPosition, noiseVel, startVelocity, stepPairs, undrag, type Context, type EmitterContext } from "./context";
import { add, angleDeg, bins, byAge, evalCurve, len, luma, medianVec, roundVec, scale, stats, sub, type Vec3 } from "./math";
import type { EvidenceDraft } from "./types";

const BIN_S = 0.05;
/** Velocity jumps the engine model does not explain, above this, are motion discontinuities (rounding is ~1e-3). */
export const JUMP_ACCEL = 0.5;
export const JUMP_POS = 1e-3;

function draft(e: EmitterContext | null, metric: string, value: unknown, method: string, extra: Partial<EvidenceDraft> = {}): EvidenceDraft {
    return {
        key: `${e ? e.id : "effect"}:${metric}`,
        emitter_id: e ? e.id : null,
        metric,
        classification: "derived",
        time_range_s: null,
        method,
        value,
        limitations: [],
        ...extra,
    };
}

// ------------------------------------------------------------------------------------------------ 7.2 timing

export interface TimingSummary {
    first_birth_s: number | null;
    last_birth_s: number | null;
    last_death_by_s: number | null;
    births: number;
    deaths: number;
    peak_alive: number;
    peak_t_s: number;
}

export function timing(e: EmitterContext): { evidence: EvidenceDraft; summary: TimingSummary } {
    const births = e.births.map((b) => b.t_s);
    const cov = e.coverage;
    const summary: TimingSummary = {
        first_birth_s: births.length ? Math.min(...births) : null,
        last_birth_s: births.length ? Math.max(...births) : null,
        last_death_by_s: cov.last_death_by_t_s,
        births: cov.births,
        deaths: cov.deaths,
        peak_alive: cov.peak_alive,
        peak_t_s: cov.peak_t_s,
    };
    // Alive envelope as change points: first birth, plateau (≥ 95% of peak for ≥ 3 steps), peak, half-peak after it, end.
    const envelope: Array<{ t_s: number; alive: number; at: string }> = [];
    const a = e.alive;
    const firstAlive = a.find((s) => s.alive > 0);
    if (firstAlive) {
        envelope.push({ t_s: firstAlive.t, alive: firstAlive.alive, at: "first alive" });
        const peak = cov.peak_alive;
        const near = a.filter((s) => s.alive >= 0.95 * peak);
        if (near.length >= 3 && near[near.length - 1].step - near[0].step + 1 === near.length && peak > 1) {
            envelope.push({ t_s: near[0].t, alive: near[0].alive, at: "plateau start" });
            envelope.push({ t_s: near[near.length - 1].t, alive: near[near.length - 1].alive, at: "plateau end" });
        } else {
            envelope.push({ t_s: cov.peak_t_s, alive: peak, at: "peak" });
        }
        const half = a.find((s) => s.t > cov.peak_t_s && s.alive <= 0.5 * peak);
        if (half) {
            envelope.push({ t_s: half.t, alive: half.alive, at: "half of peak" });
        }
        const lastAlive = [...a].reverse().find((s) => s.alive > 0)!;
        envelope.push({ t_s: lastAlive.t, alive: lastAlive.alive, at: "last alive" });
    }
    const evidence = draft(
        e,
        "timing",
        { ...summary, envelope, births_per_50ms: bins(births, BIN_S) },
        "birth and death events (exact per step); alive counts at every step compressed to change points",
        {
            classification: "observed",
            time_range_s: summary.first_birth_s === null ? null : [summary.first_birth_s, summary.last_death_by_s ?? a[a.length - 1].t],
            locator: `events.ndjson?emitter=${e.id}`,
        }
    );
    return { evidence, summary };
}

export function effectTiming(ctx: Context, per: TimingSummary[]): EvidenceDraft {
    const started = ctx.emitters.map((e, i) => ({ id: e.id, ...per[i] })).filter((x) => x.first_birth_s !== null);
    const t0 = started.length ? Math.min(...started.map((x) => x.first_birth_s!)) : null;
    const timeline = [...started]
        .sort((x, y) => x.first_birth_s! - y.first_birth_s! || ctx.emitters.findIndex((e) => e.id === x.id) - ctx.emitters.findIndex((e) => e.id === y.id))
        .map((x) => ({ emitter: x.id, first_birth_s: x.first_birth_s, delay_s: round6(x.first_birth_s! - t0!), peak_t_s: x.peak_t_s, last_death_by_s: x.last_death_by_s }));
    let peak = 0;
    let peakT = 0;
    for (const s of ctx.capture.samples) {
        const n = s.emitters.reduce((acc, e) => acc + e.alive, 0);
        if (n > peak) {
            peak = n;
            peakT = s.t_s;
        }
    }
    const ends = per.map((p) => p.last_death_by_s).filter((x): x is number => x !== null);
    return draft(
        null,
        "timing",
        { timeline, peak_alive: peak, peak_t_s: peakT, last_death_by_s: ends.length ? Math.max(...ends) : null, truncated: ctx.capture.truncated },
        "emitter first births in time order; total alive count at every step",
        { classification: "observed", time_range_s: [0, ctx.capture.capture_window_s[1]], locator: "events.ndjson" }
    );
}

// ------------------------------------------------------------------------------------------------ 7.3 motion

export interface Discontinuity {
    id: number;
    step: number;
    t_s: number;
    kind: "velocity" | "position";
    size: number;
}

export function motion(e: EmitterContext, dt: number): { evidence: EvidenceDraft; jumps: Discontinuity[] } {
    const r = e.recipe;
    const startSpeed: number[] = [];
    const dirs: Vec3[] = [];
    let upward = 0;
    const rise: number[] = [];
    const apexAge: number[] = [];
    const maxSpeed: number[] = [];
    const endSpeed: number[] = [];
    const displacement: number[] = [];
    const path: number[] = [];
    const horizontalEnd: number[] = [];
    const speedByAge: Array<{ x: number; v: number }> = [];
    const jumps: Discontinuity[] = [];

    for (const t of e.tracks) {
        if (!t.points.length) {
            continue;
        }
        const first = t.points[0];
        const born = first.step === t.birth.step;
        const pos0 = born ? birthPosition(first.p) : first.p.pos;
        if (born) {
            const v0 = startVelocity(first.p, e.gravity, e.drag, birthFrameDt(first.t, r.startSec, dt));
            if (v0) {
                const s = len(v0);
                startSpeed.push(s);
                if (s > 1e-9) {
                    dirs.push(scale(v0, 1 / s));
                }
                if (v0[1] > 0) {
                    upward++;
                }
            }
        }
        let top = -Infinity;
        let topAge = 0;
        let pl = 0;
        let prev = pos0;
        for (const { p } of t.points) {
            if (p.pos[1] > top) {
                top = p.pos[1];
                topAge = p.age_s;
            }
            pl += len(sub(p.pos, prev));
            prev = p.pos;
            speedByAge.push({ x: p.age_s / p.lifetime_s, v: len(p.vel) });
        }
        rise.push(Math.max(0, top - pos0[1])); // the spawn point is on the path: never below 0
        if (top > pos0[1] + 1e-6) {
            apexAge.push(topAge);
        }
        maxSpeed.push(Math.max(...t.points.map((q) => len(q.p.vel))));
        const last = t.points[t.points.length - 1].p;
        endSpeed.push(len(last.vel));
        displacement.push(len(sub(last.pos, pos0)));
        path.push(pl);
        horizontalEnd.push(Math.hypot(last.pos[0], last.pos[2]));

        // Engine model per step (see conformance.ts): anything it does not explain is a discontinuity candidate.
        for (const { a, b, dt: h } of stepPairs(t)) {
            const u = add(add(a.p.base_vel, scale(e.gravity, h)), noiseVel(b.p));
            const speed = len(u);
            const predicted = speed > 0 ? scale(u, Math.max(speed - e.drag * h, 0) / speed) : u;
            const dv = len(sub(b.p.vel, predicted)) / h;
            if (dv > JUMP_ACCEL) {
                jumps.push({ id: t.id, step: b.step, t_s: b.t, kind: "velocity", size: round6(dv) });
            }
            const dp = len(sub(sub(b.p.pos, a.p.pos), scale(b.p.vel, h)));
            if (dp > JUMP_POS) {
                jumps.push({ id: t.id, step: b.step, t_s: b.t, kind: "position", size: round6(dp) });
            }
        }
    }
    const mean = dirs.length ? dirs.reduce((acc, d) => add(acc, d), [0, 0, 0] as Vec3) : null;
    const meanDir = mean && len(mean) > 1e-9 ? scale(mean, 1 / len(mean)) : null;
    const spread = meanDir ? stats(dirs.map((d) => angleDeg(d, meanDir) ?? 0)) : null;
    const accel: Vec3[] = [];
    for (const t of e.tracks) {
        for (const { a, b, dt: h } of stepPairs(t)) {
            const u = undrag(b.p.vel, e.drag, h);
            if (u) {
                accel.push(scale(sub(b.p.vel, a.p.vel), 1 / h));
            }
        }
    }
    const value = {
        start_speed: stats(startSpeed),
        start_direction: meanDir
            ? { mean: roundVec(meanDir), spread_deg: spread, upward_fraction: round6(upward / Math.max(1, startSpeed.length)), meaning: "spread = angle of each start direction from the mean" }
            : null,
        speed_max: stats(maxSpeed),
        speed_at_death: stats(endSpeed),
        speed_by_age: byAge(speedByAge).map((v) => (v === null ? null : round6(v))),
        rise_m: stats(rise),
        apex_age_s: stats(apexAge),
        displacement_m: stats(displacement),
        path_length_m: stats(path),
        horizontal_distance_at_death_m: stats(horizontalEnd),
        total_acceleration_median: accel.length ? roundVec(medianVec(accel)!) : null,
        discontinuities: { count: jumps.length, worst: jumps.length ? jumps.reduce((x, y) => (y.size > x.size ? y : x)) : null },
    };
    return {
        evidence: draft(
            e,
            "motion",
            value,
            "per particle from its samples; start values as in conformance.speedMps; speed_by_age = median |vel| in 10 bins of age/lifetime; acceleration = change of recorded vel per step (includes noise); discontinuities = steps the engine model (gravity, drag, this step's noise) does not explain",
            {
                time_range_s: e.coverage.first_birth_t_s === null ? null : [e.coverage.first_birth_t_s, e.coverage.last_death_by_t_s ?? e.alive[e.alive.length - 1].t],
                locator: `samples.ndjson?emitter=${e.id}`,
                tolerance: `discontinuity: unexplained velocity change > ${JUMP_ACCEL} m/s² or position change > ${JUMP_POS} m`,
            }
        ),
        jumps,
    };
}

// ------------------------------------------------------------------------------------------------ 7.4 lifecycle

/** Visible-intensity proxy: additive layers add colour × alpha, so a dark colour is invisible at any alpha. */
export function visibleProxy(rgba: readonly number[], blend: "additive" | "alpha"): number {
    return blend === "additive" ? luma(rgba) * rgba[3] : rgba[3];
}

export interface LifecycleSummary {
    deaths: number;
    /** Deaths whose last sample still had ≥ threshold × the emitter's peak visible proxy. */
    visible_at_death: number;
    end_ratio: ReturnType<typeof stats>;
    concentrated: { window_s: [number, number]; fraction: number } | null;
}

export const R2_RATIO = 0.25;

export function lifecycle(e: EmitterContext): { evidence: EvidenceDraft; summary: LifecycleSummary } {
    const blend = e.recipe.render.blend;
    let peakProxy = 0;
    const size: Array<{ x: number; v: number }> = [];
    const alpha: Array<{ x: number; v: number }> = [];
    const light: Array<{ x: number; v: number }> = [];
    const proxy: Array<{ x: number; v: number }> = [];
    for (const t of e.tracks) {
        if (!t.points.length) {
            continue;
        }
        const f = t.points[0].p;
        const c0 = evalCurve(e.recipe.sizeCurve, f.age_s / f.lifetime_s);
        const start = Math.abs(c0) > 1e-6 ? f.size[0] / c0 : null;
        for (const { p } of t.points) {
            const x = p.age_s / p.lifetime_s;
            const v = visibleProxy(p.rgba, blend);
            peakProxy = Math.max(peakProxy, v);
            if (start) {
                size.push({ x, v: p.size[0] / start });
            }
            alpha.push({ x, v: p.rgba[3] });
            light.push({ x, v: luma(p.rgba) });
            proxy.push({ x, v });
        }
    }
    const ratios: number[] = [];
    let visible = 0;
    for (const d of e.deaths) {
        const r = peakProxy > 0 ? visibleProxy(d.last.rgba, blend) / peakProxy : 0;
        ratios.push(r);
        if (r >= R2_RATIO) {
            visible++;
        }
    }
    const deathTimes = e.deaths.map((d) => d.t_expected_s ?? d.t_range_s[1]).sort((a, b) => a - b);
    let concentrated: LifecycleSummary["concentrated"] = null;
    if (deathTimes.length >= 5) {
        const m = Math.ceil(0.8 * deathTimes.length);
        let best: [number, number] = [deathTimes[0], deathTimes[m - 1]];
        for (let i = 0; i + m - 1 < deathTimes.length; i++) {
            if (deathTimes[i + m - 1] - deathTimes[i] < best[1] - best[0]) {
                best = [deathTimes[i], deathTimes[i + m - 1]];
            }
        }
        concentrated = { window_s: [round6(best[0]), round6(best[1])], fraction: round6(m / deathTimes.length) };
    }
    const lifespans = e.deaths.filter((d) => d.reason === "lifetime").map((d) => d.last.lifetime_s);
    const curve = (pts: Array<{ x: number; v: number }>) => byAge(pts).map((v) => (v === null ? null : round6(v)));
    const summary: LifecycleSummary = { deaths: e.deaths.length, visible_at_death: visible, end_ratio: stats(ratios), concentrated };
    return {
        evidence: draft(
            e,
            "lifecycle",
            {
                blend,
                lifespan_s: stats(lifespans),
                deaths_not_by_lifetime: e.deaths.length - lifespans.length,
                by_age: { bins: 10, size_ratio: curve(size), alpha: curve(alpha), luma: curve(light), visible_proxy: curve(proxy) },
                deaths_per_50ms: bins(deathTimes, BIN_S),
                deaths_80pct_window: concentrated,
                peak_visible_proxy: round6(peakProxy),
                end_visible_ratio: summary.end_ratio,
                visible_at_death: visible,
                visible_at_death_threshold: R2_RATIO,
            },
            `curves: medians in 10 bins of age/lifetime; visible proxy = ${blend === "additive" ? "luma(rgb) × alpha (additive)" : "alpha (alpha-blended)"}; end ratio = proxy at each particle's last sample / emitter's peak proxy`,
            {
                time_range_s: deathTimes.length ? [deathTimes[0], deathTimes[deathTimes.length - 1]] : null,
                locator: `events.ndjson?emitter=${e.id}&type=death`,
                limitations: ["simulation colour and alpha, not final pixels: texture and blending are not measured", "luma of sRGB values is an approximate brightness"],
            }
        ),
        summary,
    };
}

// ------------------------------------------------------------------------------------------------ 7.5 spatial

interface SpatialAcc {
    xs: number[][];
    radial: number[];
    extent: Map<number, { t: number; r: number }>;
}

function newAcc(): SpatialAcc {
    return { xs: [[], [], []], radial: [], extent: new Map() };
}

function accumulate(acc: SpatialAcc, step: number, t: number, pos: Vec3) {
    for (let k = 0; k < 3; k++) {
        acc.xs[k].push(pos[k]);
    }
    const r = len(pos);
    acc.radial.push(r);
    const cur = acc.extent.get(step);
    if (!cur || r > cur.r) {
        acc.extent.set(step, { t, r });
    }
}

function summarize(acc: SpatialAcc) {
    if (!acc.radial.length) {
        return null;
    }
    const axis = (k: number) => stats(acc.xs[k])!;
    const [x, y, z] = [axis(0), axis(1), axis(2)];
    let max = { t: 0, r: 0 };
    for (const v of acc.extent.values()) {
        if (v.r > max.r) {
            max = v;
        }
    }
    return {
        bounds_min: [x.min, y.min, z.min],
        bounds_max: [x.max, y.max, z.max],
        p5: [x.p5, y.p5, z.p5],
        p95: [x.p95, y.p95, z.p95],
        centroid: roundVec([acc.xs[0], acc.xs[1], acc.xs[2]].map((v) => v.reduce((a, b) => a + b, 0) / v.length) as Vec3),
        radial_m: stats(acc.radial),
        max_extent: { radius_m: round6(max.r), t_s: max.t },
    };
}

export function spatial(ctx: Context): EvidenceDraft[] {
    const effect = newAcc();
    const out: EvidenceDraft[] = [];
    for (const e of ctx.emitters) {
        const acc = newAcc();
        const centroids: Array<{ t_s: number; centroid: Vec3; alive: number }> = [];
        const keySteps = new Set<number>();
        const recorded = e.alive.filter((s) => ctx.capture.samples[s.step - 1].emitters[e.index].particles?.length);
        if (recorded.length) {
            keySteps.add(recorded[0].step);
            keySteps.add(recorded.reduce((m, s) => (s.alive > m.alive ? s : m)).step);
            keySteps.add(recorded[Math.floor(recorded.length / 2)].step);
            keySteps.add(recorded[recorded.length - 1].step);
        }
        for (const s of ctx.capture.samples) {
            const particles = s.emitters[e.index].particles ?? [];
            for (const p of particles) {
                accumulate(acc, s.step, s.t_s, p.pos);
                accumulate(effect, s.step, s.t_s, p.pos);
            }
            if (keySteps.has(s.step) && particles.length) {
                const c = particles.reduce((a, p) => add(a, p.pos), [0, 0, 0] as Vec3);
                centroids.push({ t_s: s.t_s, centroid: roundVec(scale(c, 1 / particles.length)), alive: particles.length });
            }
        }
        out.push(
            draft(e, "spatial", summarize(acc) ? { ...summarize(acc), centroid_at: centroids } : null, "all recorded particle positions (world, metres, Y-up; emitter at the origin); centroids at first, peak, middle and last recorded steps", {
                classification: "derived",
                locator: `samples.ndjson?emitter=${e.id}`,
            })
        );
    }
    out.push(draft(null, "spatial", summarize(effect), "all recorded particle positions of every emitter", { locator: "samples.ndjson" }));
    return out;
}
