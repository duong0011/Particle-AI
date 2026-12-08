// Exact lifecycle events from consecutive snapshots (docs/particle-inspector-spec.md, section 6.3). Pure.
//
// Why this is exact for this engine: every spawned particle gets the next value of its simulation's birth counter
// (born[] = ++_bornCount), so ids are 1, 2, 3… with no reuse, and an id missing from that sequence is a particle that
// was never seen. Removal happens only in _cleanup at the start of an update, before emission, so a particle is always
// alive at the end of the step it was born in; unobserved ids are therefore not expected, but they are detected and
// reported rather than assumed away.
import type { CaptureEvent, EmitterCoverage, ParticleSample } from "../schema";
import { round6 } from "./round";

/** Death reason "lifetime" when age + dt reaches the lifetime within this tolerance (6-digit rounding, float32 ages). */
function lifetimeTolerance(lifetime: number): number {
    return 1e-5 + 1e-5 * lifetime;
}

const RANK: Record<CaptureEvent["type"], number> = {
    death: 0,
    unobserved: 1,
    emitter_start: 2,
    birth: 3,
    saturation: 4,
    emitter_end: 5,
};

interface EmitterState {
    id: string;
    maxParticles: number;
    alive: Map<number, ParticleSample>;
    births: Map<number, { step: number; t: number }>;
    active: boolean;
    deaths: number;
    lastDeathBy: number | null;
    peak: number;
    peakT: number;
    saturation: { step: number; t0: number; t1: number; steps: number } | null;
    saturatedSteps: number;
    started: boolean;
}

export interface StepInput {
    alive: number;
    active: boolean;
    /** Every live particle, in any order. */
    particles: ParticleSample[];
}

export class EventTracker {
    private readonly _emitters: EmitterState[];
    private readonly _events: CaptureEvent[] = [];
    private _lastT = 0;

    constructor(
        emitters: Array<{ id: string; maxParticles: number }>,
        private readonly _dt: number
    ) {
        this._emitters = emitters.map((e) => ({
            id: e.id,
            maxParticles: e.maxParticles,
            alive: new Map(),
            births: new Map(),
            active: true, // play() starts every emitter
            deaths: 0,
            lastDeathBy: null,
            peak: 0,
            peakT: 0,
            saturation: null,
            saturatedSteps: 0,
            started: false,
        }));
    }

    /** Feed one step: the state of every emitter after update `step` (time t). */
    public step(step: number, t: number, inputs: StepInput[]): void {
        const prevT = this._lastT;
        inputs.forEach((input, i) => {
            const e = this._emitters[i];
            const now = new Map(input.particles.map((p) => [p.id, p]));
            for (const [id, last] of e.alive) {
                if (now.has(id)) {
                    continue;
                }
                const lifetime = last.age_s + this._dt >= last.lifetime_s - lifetimeTolerance(last.lifetime_s);
                const birth = e.births.get(id);
                this._events.push({
                    type: "death",
                    emitter: e.id,
                    id,
                    step,
                    t_range_s: [prevT, t],
                    reason: lifetime ? "lifetime" : "unknown",
                    t_expected_s: lifetime && birth ? round6(birth.t + last.lifetime_s) : null,
                    last,
                });
                e.deaths++;
                e.lastDeathBy = t;
            }
            let firstBirth = Infinity;
            for (const p of input.particles) {
                if (e.alive.has(p.id)) {
                    continue;
                }
                const bt = round6(t - p.age_s);
                e.births.set(p.id, { step, t: bt });
                firstBirth = Math.min(firstBirth, bt);
                this._events.push({ type: "birth", emitter: e.id, id: p.id, step, t_s: bt, first: p });
            }
            if (!e.started && firstBirth < Infinity) {
                e.started = true;
                this._events.push({ type: "emitter_start", emitter: e.id, step, t_s: firstBirth });
            }
            e.alive = now;

            if (input.alive > e.peak) {
                e.peak = input.alive;
                e.peakT = t;
            }
            if (input.alive >= e.maxParticles) {
                e.saturatedSteps++;
                if (e.saturation) {
                    e.saturation.t1 = t;
                    e.saturation.steps++;
                } else {
                    e.saturation = { step, t0: t, t1: t, steps: 1 };
                }
            } else {
                this._closeSaturation(e);
            }
            if (e.active && !input.active) {
                this._events.push({ type: "emitter_end", emitter: e.id, step, t_range_s: [prevT, t] });
            }
            e.active = input.active;
        });
        this._lastT = t;
    }

    private _closeSaturation(e: EmitterState) {
        if (e.saturation) {
            const s = e.saturation;
            this._events.push({
                type: "saturation",
                emitter: e.id,
                step: s.step,
                t_range_s: [s.t0, s.t1],
                steps: s.steps,
                max_particles: e.maxParticles,
            });
            e.saturation = null;
        }
    }

    /** @returns every event in time order, and per-emitter coverage */
    public finish(): { events: CaptureEvent[]; coverage: EmitterCoverage[] } {
        const coverage = this._emitters.map((e): EmitterCoverage => {
            this._closeSaturation(e);
            const unobserved = this._unobserved(e);
            let firstBirth: number | null = null;
            for (const b of e.births.values()) {
                firstBirth = firstBirth === null ? b.t : Math.min(firstBirth, b.t);
            }
            return {
                id: e.id,
                max_particles: e.maxParticles,
                births: e.births.size,
                deaths: e.deaths,
                alive_at_end: e.alive.size,
                unobserved,
                peak_alive: e.peak,
                peak_t_s: e.peakT,
                first_birth_t_s: firstBirth,
                last_death_by_t_s: e.lastDeathBy,
                saturated_steps: e.saturatedSteps,
            };
        });
        const order = new Map(this._emitters.map((e, i) => [e.id, i]));
        const key = (ev: CaptureEvent) => ("id" in ev ? ev.id : "ids" in ev ? ev.ids[0] : 0);
        const events = this._events
            .map((ev, n) => ({ ev, n }))
            .sort(
                (a, b) =>
                    a.ev.step - b.ev.step ||
                    RANK[a.ev.type] - RANK[b.ev.type] ||
                    order.get(a.ev.emitter)! - order.get(b.ev.emitter)! ||
                    key(a.ev) - key(b.ev) ||
                    a.n - b.n
            )
            .map((x) => x.ev);
        return { events, coverage };
    }

    /** Gaps in 1…max observed id: adds one unobserved event per gap. @returns how many ids were never seen */
    private _unobserved(e: EmitterState): number {
        const ids = [...e.births.keys()].sort((a, b) => a - b);
        let missing = 0;
        let prev = 0;
        for (const id of ids) {
            if (id > prev + 1) {
                const stepFrom = prev > 0 ? e.births.get(prev)!.step : 0;
                const stepTo = e.births.get(id)!.step;
                this._events.push({ type: "unobserved", emitter: e.id, ids: [prev + 1, id - 1], step_range: [stepFrom, stepTo], step: stepTo });
                missing += id - 1 - prev;
            }
            prev = id;
        }
        return missing;
    }
}
