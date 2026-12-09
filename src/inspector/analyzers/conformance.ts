// 7.1 Recipe conformance: every declared value of an emitter against what the simulation did. Pure.
// The engine model used here was verified against captures (spec section 2 and M2 notes): position moves by vel × step,
// the persistent velocity gains gravity × frame time, noise is added on top each step, and drag shortens the total
// velocity by drag × step without reversing it. With base_vel recorded, gravity and drag are checked exactly.
import type { AdapterIssue } from "../../renderers/types";
import { round6 } from "../capture/round";
import { birthFrameDt, birthPosition, noiseVel, startVelocity, stepPairs, undrag, type EmitterContext, type Track } from "./context";
import { add, angleDeg, evalCurve, evalGradient, len, medianVec, roundVec, scale, stats, sub, type Vec3 } from "./math";
import type { EvidenceDraft, Verdict } from "./types";

/** Velocities are stored with 6 significant digits; per-step accelerations inherit about 1e-3 m/s² of that. */
const ACCEL_TOL = 0.01;
const CURVE_TOL = 0.02;

interface Check {
    metric: string;
    field: string;
    unity: string;
    declared: unknown;
    verdict: Verdict;
    value: unknown;
    method: string;
    tolerance: string;
    time_range_s?: [number, number] | null;
    limitations?: string[];
    locator?: string;
}

function evidence(e: EmitterContext, c: Check): EvidenceDraft {
    return {
        key: `${e.id}:${c.metric}`,
        emitter_id: e.id,
        metric: c.metric,
        classification: "derived",
        time_range_s: c.time_range_s ?? null,
        method: c.method,
        value: c.value,
        declared: { field: `${e.pointer}/${c.field}`, value: c.declared, unity: c.unity },
        verdict: c.verdict,
        tolerance: c.tolerance,
        locator: c.locator ?? `events.ndjson?emitter=${e.id}`,
        limitations: c.limitations ?? [],
    };
}

const notTestable = (why: string) => ({ verdict: "not_testable" as Verdict, value: null, limitations: [why] });

/** Tracks whose first recorded sample is the step they were born in (always, unless the size limit skipped steps). */
function bornTracks(e: EmitterContext): Track[] {
    return e.tracks.filter((t) => t.points.length && t.points[0].step === t.birth.step);
}

function firstBirth(e: EmitterContext): number | null {
    return e.births.length ? Math.min(...e.births.map((b) => b.t_s)) : null;
}

/** Births at the burst instant, and burst particles spawned later because the emitter was full. */
function burstBirths(e: EmitterContext, dt: number) {
    const at = e.births.filter((b) => Math.abs(b.t_s - e.recipe.startSec) <= 1e-5).length;
    const later = e.recipe.ratePerSec ? null : e.births.filter((b) => b.t_s > e.recipe.startSec + 1e-5).length;
    return { at_burst_time: at, deferred: later, total: later === null ? null : at + later, dt };
}

/** Tolerance on a looping burst's time: the loop clock is float32 and wraps once per cycle. */
const LOOP_BURST_TOL_S = 1e-3;

/**
 * A looping burst's births per cycle start up to the last birth seen. Cycles start at startSec + k × cycle; prewarm
 * runs the loop clock for one longest lifetime before play, which shifts every later cycle back by that much.
 */
function loopBurstCycles(e: EmitterContext, cycle: number): { t_s: number; births: number }[] {
    const last = Math.max(...e.births.map((b) => b.t_s));
    const shift = e.recipe.prewarm ? e.recipe.lifetimeSec[1] % cycle : 0;
    const first = shift > LOOP_BURST_TOL_S ? cycle - shift : 0;
    const out: { t_s: number; births: number }[] = [];
    for (let k = 0; cycle > 0 && e.recipe.startSec + first + k * cycle <= last + LOOP_BURST_TOL_S; k++) {
        const t = e.recipe.startSec + first + k * cycle;
        out.push({ t_s: round6(t), births: e.births.filter((b) => Math.abs(b.t_s - t) <= LOOP_BURST_TOL_S).length });
    }
    return out;
}

/** @param recipeDurationSec the recipe's durationSec, the default emission duration of every emitter */
export function conformance(e: EmitterContext, dt: number, issues: AdapterIssue[], recipeDurationSec: number): EvidenceDraft[] {
    const r = e.recipe;
    const out: Check[] = [];
    // A prewarmed particle is first seen long after its birth: its start values cannot be recovered.
    const tracks = bornTracks(e).filter((t) => !(r.prewarm && t.birth.t_s < r.startSec - 1e-5));

    // ---------------------------------------------------------------- timing and counts
    const fb = firstBirth(e);
    const cycle = r.durationSec ?? recipeDurationSec;
    if (r.prewarm) {
        // Prewarm runs one longest lifetime before play: the first particles are born that far back, and the
        // earliest still alive on the first step may be born up to that long before startSec.
        const back = r.lifetimeSec[1] + 2 * dt;
        out.push({
            metric: "conformance.startSec",
            field: "startSec",
            unity: "main.startDelay, main.prewarm",
            declared: { startSec: r.startSec, prewarm: true },
            ...(fb === null
                ? notTestable("no particle was born")
                : { verdict: fb <= r.startSec + 1e-5 && fb >= r.startSec - back - 1e-5 ? "match" : "mismatch", value: { first_birth_s: fb, expected_s: [round6(r.startSec - back), r.startSec] } }),
            method: "first birth time; a prewarmed emitter's first particles are born up to one longest lifetime before startSec",
            tolerance: "±1e-5 s",
            time_range_s: fb === null ? null : [fb, fb],
        });
    } else {
        const rateOnly = !r.burst && (r.ratePerSec ?? 0) > 0;
        const window: [number, number] = rateOnly ? [r.startSec, r.startSec + 1 / r.ratePerSec! + dt] : [r.startSec, r.startSec];
        out.push({
            metric: "conformance.startSec",
            field: "startSec",
            unity: "main.startDelay",
            declared: r.startSec,
            ...(fb === null
                ? notTestable("no particle was born")
                : { verdict: fb >= window[0] - 1e-5 && fb <= window[1] + 1e-5 ? "match" : "mismatch", value: { first_birth_s: fb, expected_s: window.map(round6) } }),
            method: rateOnly ? "first birth time; rate emission starts one rate interval after startSec (rate grid)" : "first birth time (burst at startSec)",
            tolerance: "±1e-5 s",
            time_range_s: fb === null ? null : [fb, fb],
        });
    }
    if (r.burst && r.loop) {
        const [min, max] = r.burst.count;
        const cycles = e.births.length ? loopBurstCycles(e, cycle) : [];
        const saturated = e.saturation.length > 0;
        const bad = cycles.filter((c) => c.births < min || (!r.ratePerSec && c.births > max));
        out.push({
            metric: "conformance.burst.count",
            field: "burst/count",
            unity: "emission.bursts[0].count, main.loop",
            declared: { count: r.burst.count, cycleSec: cycle },
            ...(cycles.length === 0
                ? notTestable("no particle was born")
                : bad.length && saturated
                  ? notTestable("the emitter was at maxParticles: a cycle's burst may have been cut")
                  : { verdict: bad.length ? "mismatch" : "match", value: { cycles: cycles.length, per_cycle: cycles, outside_range: bad.length } }),
            method: "births within 1 ms of each cycle start (startSec + k × cycle, shifted by the prewarm time); with rate emission too, only the minimum is checked",
            tolerance: `inside [min, max] per cycle, cycle start ±${LOOP_BURST_TOL_S} s`,
            time_range_s: cycles.length ? [cycles[0].t_s, cycles[cycles.length - 1].t_s] : null,
        });
    } else if (r.burst) {
        const b = burstBirths(e, dt);
        const [min, max] = r.burst.count;
        const capped = b.at_burst_time >= r.maxParticles;
        let verdict: Verdict;
        let limitations: string[] = [];
        if (b.total !== null) {
            verdict = b.total >= min && b.total <= max ? "match" : "mismatch";
        } else if (capped) {
            verdict = "not_testable";
            limitations = ["the emitter was full at the burst and also emits by rate: deferred burst particles cannot be told from rate ones"];
        } else {
            verdict = b.at_burst_time >= min && b.at_burst_time <= max ? "match" : "mismatch";
        }
        out.push({
            metric: "conformance.burst.count",
            field: "burst/count",
            unity: "emission.bursts[0].count",
            declared: r.burst.count,
            verdict,
            value: { at_burst_time: b.at_burst_time, deferred: b.deferred, total: b.total },
            method: "births at startSec, plus later births of a burst-only emitter (spawned when room freed up)",
            tolerance: "inside [min, max]",
            time_range_s: [r.startSec, r.startSec],
            limitations,
        });
    }
    if ((r.ratePerSec ?? 0) > 0) {
        const rate = r.ratePerSec!;
        // A looping emitter emits until the capture stops: measure up to the last birth seen.
        const lastBirth = e.births.length ? Math.max(...e.births.map((b) => b.t_s)) : r.startSec;
        const dur = r.loop ? Math.max(1 / rate, lastBirth - r.startSec) : (r.durationSec ?? recipeDurationSec);
        const end = r.startSec + dur;
        // A looping burst fires inside the window too: take its cycles' births out (at most max per cycle).
        const burstBorn = r.loop && r.burst && e.births.length ? loopBurstCycles(e, r.durationSec ?? recipeDurationSec).filter((c) => c.t_s > r.startSec + 1e-5).reduce((a, c) => a + Math.min(c.births, r.burst!.count[1]), 0) : 0;
        const n = e.births.filter((b) => b.t_s > r.startSec + 1e-5 && b.t_s <= end + 1e-5).length - burstBorn;
        const expected = rate * dur;
        const tol = Math.max(1, 0.1 * expected);
        const saturated = e.saturation.some((s) => s.t_range_s[0] <= end && s.t_range_s[1] >= r.startSec);
        const ok = Math.abs(n - expected) <= tol;
        out.push({
            metric: "conformance.ratePerSec",
            field: "ratePerSec",
            unity: "emission.rateOverTime",
            declared: { ratePerSec: rate, durationSec: dur },
            ...(ok || !saturated ? { verdict: ok ? "match" : "mismatch", value: { births: n, expected: round6(expected), per_sec: round6(n / dur) } } : notTestable("the emitter was at maxParticles during its emission window")),
            method: r.loop ? "births after startSec and up to the last birth (looping: emission never stops); prewarm births before startSec are left out" : "births after startSec and up to startSec + durationSec",
            tolerance: `±${round6(tol)} births (10%, at least 1)`,
            time_range_s: [r.startSec, round6(end)],
        });
    }
    {
        const lifetimes = e.births.map((b) => b.first.lifetime_s);
        const [min, max] = r.lifetimeSec;
        const tol = 1e-5 + 1e-5 * max;
        const outside = lifetimes.filter((l) => l < min - tol || l > max + tol).length;
        const unknown = e.deaths.filter((d) => d.reason !== "lifetime").length;
        out.push({
            metric: "conformance.lifetimeSec",
            field: "lifetimeSec",
            unity: "main.startLifetime",
            declared: r.lifetimeSec,
            ...(lifetimes.length
                ? {
                      verdict: outside === 0 && unknown === 0 ? "match" : "mismatch",
                      value: { lifetime_s: stats(lifetimes), outside_range: outside, deaths_not_by_lifetime: unknown, lifetime_deaths: e.deaths.length - unknown },
                  }
                : notTestable("no particle was born")),
            method: "lifetime the engine gave each particle at birth; every death checked to happen when age reaches it",
            tolerance: `±${round6(tol)} s`,
        });
    }

    // ---------------------------------------------------------------- start values
    const frameDt = (t: Track) => birthFrameDt(t.points[0].t, r.startSec, dt);
    const starts = tracks
        .map((t) => ({ t, v0: startVelocity(t.points[0].p, e.gravity, e.drag, frameDt(t)), pos0: birthPosition(t.points[0].p) }))
        .filter((s): s is { t: Track; v0: Vec3; pos0: Vec3 } => s.v0 !== null);
    {
        const [a, b] = r.speedMps;
        const lo = a * b > 0 ? Math.min(Math.abs(a), Math.abs(b)) : 0;
        const hi = Math.max(Math.abs(a), Math.abs(b));
        const tol = 1e-4 * Math.max(1, hi);
        const speeds = starts.map((s) => len(s.v0));
        const outside = speeds.filter((v) => v < lo - tol || v > hi + tol).length;
        out.push({
            metric: "conformance.speedMps",
            field: "speedMps",
            unity: "main.startSpeed",
            declared: r.speedMps,
            ...(speeds.length ? { verdict: outside ? "mismatch" : "match", value: { start_speed: stats(speeds), outside_range: outside } } : notTestable("no start velocity could be recovered")),
            method: "start speed recovered from the first sample: undo drag over the particle's age, gravity over the birth frame and the step's noise",
            tolerance: `±${round6(tol)} m/s`,
        });
    }
    {
        const s = r.shape;
        const radius = s.type === "point" ? 0 : s.radius;
        const rTol = 1e-4 + 1e-4 * radius;
        // Spawn positions relative to the shape's offset.
        const o = s.offsetM ?? [0, 0, 0];
        for (const x of starts) {
            x.pos0 = [x.pos0[0] - o[0], x.pos0[1] - o[1], x.pos0[2] - o[2]];
        }
        const radii = starts.map((x) => len(x.pos0));
        const tooFar = radii.filter((d) => d > radius + rTol).length;
        const up: Vec3 = [0, 1, 0];
        let badDir = 0;
        let maxAngle: number | null = null;
        const angles: number[] = [];
        for (const x of starts) {
            if (s.type === "hemisphere") {
                if (x.pos0[1] < -rTol || x.v0[1] < -1e-3 * len(x.v0)) {
                    badDir++;
                }
            } else if (s.type === "cone") {
                const ang = angleDeg(x.v0, up);
                if (ang !== null) {
                    angles.push(ang);
                    if (ang > (s.angleDeg ?? 25) + 0.5) {
                        badDir++;
                    }
                }
            } else if (s.type === "sphere" && len(x.pos0) > 1e-3) {
                const ang = angleDeg(x.v0, x.pos0);
                if (ang !== null) {
                    angles.push(ang);
                    if (ang > 1) {
                        badDir++;
                    }
                }
            }
        }
        maxAngle = angles.length ? round6(Math.max(...angles)) : null;
        const upward = starts.filter((x) => x.v0[1] > 0).length;
        const angleIssue = issues.find((i) => i.field === "shape.angleDeg");
        out.push({
            metric: "conformance.shape",
            field: "shape",
            unity: "shape.shapeType, shape.radius, shape.angle, shape.rotation, shape.position",
            declared: s,
            ...(starts.length
                ? {
                      verdict: tooFar === 0 && badDir <= 0.01 * starts.length ? "match" : "mismatch",
                      value: {
                          spawn_radius: stats(radii),
                          beyond_radius: tooFar,
                          direction_violations: badDir,
                          max_direction_angle_deg: maxAngle,
                          direction_angle_meaning: s.type === "cone" ? "from +Y" : s.type === "sphere" ? "from the outward spawn direction" : null,
                          upward_fraction: round6(upward / starts.length),
                      },
                  }
                : notTestable("no start velocity could be recovered")),
            method: "spawn position = first position − vel × age − shape offset; start direction as in conformance.speedMps",
            tolerance: `radius +${round6(rTol)} m; cone angle +0.5°; sphere direction ≤ 1° from outward; ≤ 1% of particles may violate a direction rule`,
            limitations: angleIssue ? [`adapter: ${angleIssue.note}`] : [],
        });
    }

    // ---------------------------------------------------------------- forces
    const pairs = e.tracks.flatMap(stepPairs);
    {
        const gObs: Vec3[] = [];
        let stopped = 0;
        for (const { a, b, dt: h } of pairs) {
            const u = undrag(b.p.vel, e.drag, h);
            if (!u) {
                stopped++;
                continue;
            }
            gObs.push(scale(sub(sub(u, noiseVel(b.p)), a.p.base_vel), 1 / h));
        }
        const dev = gObs.map((g) => len(sub(g, e.gravity)));
        const d = stats(dev);
        const tol = ACCEL_TOL + 1e-3 * len(e.gravity);
        out.push({
            metric: "conformance.gravityMps2",
            field: "gravityMps2",
            unity: "UnityParticleSystem.gravity × main.gravityModifier",
            declared: e.gravity,
            ...(gObs.length
                ? { verdict: d!.p95 <= tol ? "match" : "mismatch", value: { observed_median: roundVec(medianVec(gObs)!), deviation: d, step_pairs: gObs.length, stopped_by_drag: stopped } }
                : notTestable(pairs.length ? "every step pair was stopped by drag" : "no particle was recorded on two consecutive steps")),
            method: "per step: (velocity before drag − noise − previous persistent velocity) / dt, using the declared drag",
            tolerance: `95th percentile of |observed − declared| ≤ ${round6(tol)} m/s²`,
            locator: `samples.ndjson?emitter=${e.id}`,
        });
    }
    {
        const dObs: number[] = [];
        for (const { a, b, dt: h } of pairs) {
            if (len(b.p.vel) < 1e-9) {
                continue; // stopped: the drag that acted is not recoverable
            }
            const before = add(add(a.p.base_vel, scale(e.gravity, h)), noiseVel(b.p));
            dObs.push((len(before) - len(b.p.vel)) / h);
        }
        const d = stats(dObs.map((x) => Math.abs(x - e.drag)));
        const tol = ACCEL_TOL + 1e-3 * e.drag;
        out.push({
            metric: "conformance.drag",
            field: "drag",
            unity: "limitVelocityOverLifetime.drag",
            declared: r.drag ?? 0,
            ...(dObs.length ? { verdict: d!.p95 <= tol ? "match" : "mismatch", value: { observed: stats(dObs), deviation: d } } : notTestable("no moving particle was recorded on two consecutive steps")),
            method: "per step: speed lost between (previous persistent velocity + declared gravity × dt + noise) and the recorded velocity, / dt",
            tolerance: `95th percentile of |observed − declared| ≤ ${round6(tol)} m/s²`,
            locator: `samples.ndjson?emitter=${e.id}`,
        });
    }
    {
        const speeds = e.tracks.flatMap((t) => t.points.map((p) => len(noiseVel(p.p))));
        const declared = r.noise && r.noise.strength > 0;
        const present = speeds.some((v) => v > 1e-4);
        out.push({
            metric: "conformance.noise",
            field: "noise",
            unity: "noise.strength, noise.frequency",
            declared: r.noise ?? null,
            ...(speeds.length ? { verdict: present === !!declared ? "match" : "mismatch", value: { noise_speed: stats(speeds) } } : notTestable("no particle was recorded")),
            method: "|vel − base_vel| per sample: the velocity noise added that step (presence is checked, not amplitude)",
            tolerance: "present when declared with strength > 0, absent (≤ 1e-4 m/s) otherwise",
            locator: `samples.ndjson?emitter=${e.id}`,
        });
    }

    // ---------------------------------------------------------------- over-lifetime curves
    {
        const starts: number[] = [];
        let worst = { dev: 0, id: 0, age: 0 };
        for (const t of e.tracks) {
            if (!t.points.length) {
                continue;
            }
            const f = t.points[0].p;
            const c0 = evalCurve(r.sizeCurve, f.age_s / f.lifetime_s);
            if (Math.abs(c0) < 1e-6) {
                continue;
            }
            const start = f.size[0] / c0;
            starts.push(start);
            for (const { p } of t.points) {
                const x = p.age_s / p.lifetime_s;
                const expected = start * evalCurve(r.sizeCurve, x);
                const dev = Math.max(...p.size.map((s) => Math.abs(s - expected))) / Math.max(Math.abs(start), 1e-9);
                if (dev > worst.dev) {
                    worst = { dev, id: t.id, age: x };
                }
            }
        }
        const [min, max] = r.startSize;
        const tol = 1e-4 * Math.max(1, max);
        const outside = starts.filter((s) => s < min - tol || s > max + tol).length;
        out.push({
            metric: "conformance.size",
            field: "sizeCurve",
            unity: "main.startSize, sizeOverLifetime.x",
            declared: { startSize: r.startSize, sizeCurve: r.sizeCurve },
            ...(starts.length
                ? {
                      verdict: outside === 0 && worst.dev <= CURVE_TOL ? "match" : "mismatch",
                      value: { start_size: stats(starts), start_size_outside_range: outside, max_curve_deviation: round6(worst.dev), worst: worst.dev > 0 ? { id: worst.id, normalized_age: round6(worst.age) } : null },
                  }
                : notTestable("no particle was recorded")),
            method: "start size = first size / curve(age/lifetime); every sample against start size × curve, all axes, relative to start size",
            tolerance: `start size inside range ±${round6(tol)}; curve deviation ≤ ${CURVE_TOL}`,
            locator: `samples.ndjson?emitter=${e.id}`,
        });
    }
    {
        let worstA = { dev: 0, id: 0, age: 0 };
        let worstC = { dev: 0, id: 0, age: 0 };
        let n = 0;
        for (const t of e.tracks) {
            for (const { p } of t.points) {
                n++;
                const x = p.age_s / p.lifetime_s;
                const da = Math.abs(p.rgba[3] - evalCurve(r.opacityCurve, x));
                if (da > worstA.dev) {
                    worstA = { dev: da, id: t.id, age: x };
                }
                const rgb = evalGradient(r.colorGradient, x);
                const dc = Math.max(...rgb.map((v, k) => Math.abs(p.rgba[k] - v)));
                if (dc > worstC.dev) {
                    worstC = { dev: dc, id: t.id, age: x };
                }
            }
        }
        const one = (w: typeof worstA) => (n ? { verdict: (w.dev <= CURVE_TOL ? "match" : "mismatch") as Verdict, value: { samples: n, max_deviation: round6(w.dev), worst: w.dev > 0 ? { id: w.id, normalized_age: round6(w.age) } : null } } : notTestable("no particle was recorded"));
        out.push({
            metric: "conformance.opacityCurve",
            field: "opacityCurve",
            unity: "colorOverLifetime.color (alpha keys)",
            declared: r.opacityCurve,
            ...one(worstA),
            method: "simulation alpha of every sample against the curve at age/lifetime (start alpha 1)",
            tolerance: `≤ ${CURVE_TOL}`,
            locator: `samples.ndjson?emitter=${e.id}`,
        });
        out.push({
            metric: "conformance.colorGradient",
            field: "colorGradient",
            unity: "colorOverLifetime.color (colour keys)",
            declared: r.colorGradient,
            ...one(worstC),
            method: "simulation RGB (sRGB 0–1) of every sample against the gradient at age/lifetime, worst channel",
            tolerance: `≤ ${CURVE_TOL} per channel`,
            locator: `samples.ndjson?emitter=${e.id}`,
        });
    }
    {
        const omegas: number[] = [];
        const rot0: number[] = [];
        for (const t of tracks) {
            const ps = stepPairs(t);
            // rot_z_deg is in degrees already (spec 6.2), so the spin comes out in deg/s.
            const w = ps.length ? ps.map(({ a, b, dt: h }) => (b.p.rot_z_deg - a.p.rot_z_deg) / h) : [];
            const omega = w.length ? w.reduce((x, y) => x + y, 0) / w.length : r.angularVelocityDeg ? null : 0;
            if (omega === null) {
                continue;
            }
            omegas.push(omega);
            const f = t.points[0].p;
            rot0.push(f.rot_z_deg - omega * f.age_s);
        }
        const declaredW = r.angularVelocityDeg ?? [0, 0];
        const wTol = 0.05 + 1e-4 * Math.max(...declaredW.map(Math.abs));
        const wOut = omegas.filter((w) => w < declaredW[0] - wTol || w > declaredW[1] + wTol).length;
        out.push({
            metric: "conformance.angularVelocityDeg",
            field: "angularVelocityDeg",
            unity: "rotationOverLifetime.z",
            declared: r.angularVelocityDeg ?? null,
            ...(omegas.length ? { verdict: wOut ? "mismatch" : "match", value: { spin_deg_s: stats(omegas), outside_range: wOut } } : notTestable("no particle was recorded on two consecutive steps")),
            method: "mean rotation change per step of each particle (deg/s); 0 expected when not declared",
            tolerance: `±${round6(wTol)} deg/s`,
            locator: `samples.ndjson?emitter=${e.id}`,
        });
        const declaredR = r.startRotationDeg ?? [0, 0];
        const rTol = 0.01;
        const rOut = rot0.filter((x) => x < declaredR[0] - rTol || x > declaredR[1] + rTol).length;
        out.push({
            metric: "conformance.startRotationDeg",
            field: "startRotationDeg",
            unity: "main.startRotation",
            declared: r.startRotationDeg ?? null,
            ...(rot0.length ? { verdict: rOut ? "mismatch" : "match", value: { start_rotation_deg: stats(rot0), outside_range: rOut } } : notTestable("no particle was recorded")),
            method: "first rotation − spin × age, in degrees; 0 expected when not declared",
            tolerance: `±${rTol}°`,
            locator: `samples.ndjson?emitter=${e.id}`,
        });
    }
    out.push({
        metric: "conformance.maxParticles",
        field: "maxParticles",
        unity: "main.maxParticles",
        declared: r.maxParticles,
        verdict: e.coverage.peak_alive <= r.maxParticles ? "match" : "mismatch",
        value: { peak_alive: e.coverage.peak_alive, saturated_steps: e.coverage.saturated_steps },
        method: "peak alive count over all steps",
        tolerance: "peak ≤ maxParticles",
        time_range_s: [e.coverage.peak_t_s, e.coverage.peak_t_s],
    });

    return out.map((c) => evidence(e, c));
}

