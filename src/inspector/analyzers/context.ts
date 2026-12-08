// What every analyzer reads: per-emitter tracks (one per particle id), events and the declared settings. Pure.
import type { EmitterRecipe, ParticleRecipe } from "../../recipe";
import type { IUnityParticleSystemData } from "../../renderers/babylon-unity/engine/src/unity/unityParticleSystemData";
import type { CaptureEvent, CaptureResult, EmitterCoverage, ParticleSample } from "../schema";
import type { Vec3 } from "./math";
import { len, sub, scale } from "./math";

export type BirthEvent = Extract<CaptureEvent, { type: "birth" }>;
export type DeathEvent = Extract<CaptureEvent, { type: "death" }>;
export type SaturationEvent = Extract<CaptureEvent, { type: "saturation" }>;

export interface TrackPoint {
    step: number;
    t: number;
    p: ParticleSample;
}

export interface Track {
    id: number;
    birth: BirthEvent;
    death: DeathEvent | null;
    /** Recorded samples of this particle, in step order. */
    points: TrackPoint[];
}

/** Two samples of one particle exactly one simulation step apart. */
export interface StepPair {
    a: TrackPoint;
    b: TrackPoint;
    dt: number;
}

export interface EmitterContext {
    index: number;
    id: string;
    /** JSON pointer of this emitter in recipe.json. */
    pointer: string;
    recipe: EmitterRecipe;
    unity: IUnityParticleSystemData;
    coverage: EmitterCoverage;
    gravity: Vec3;
    drag: number;
    tracks: Track[];
    births: BirthEvent[];
    deaths: DeathEvent[];
    saturation: SaturationEvent[];
    /** Alive count at every step (also on steps whose particles were not recorded). */
    alive: Array<{ step: number; t: number; alive: number }>;
}

export interface Context {
    capture: CaptureResult;
    recipe: ParticleRecipe;
    dt: number;
    emitters: EmitterContext[];
}

export function buildContext(capture: CaptureResult, recipe: ParticleRecipe): Context {
    const emitters = recipe.emitters.map((r, index): EmitterContext => {
        const id = r.id;
        const births = capture.events.filter((e): e is BirthEvent => e.type === "birth" && e.emitter === id);
        const deaths = capture.events.filter((e): e is DeathEvent => e.type === "death" && e.emitter === id);
        const deathById = new Map(deaths.map((d) => [d.id, d]));
        const tracks = new Map<number, Track>(births.map((b) => [b.id, { id: b.id, birth: b, death: deathById.get(b.id) ?? null, points: [] }]));
        const alive: EmitterContext["alive"] = [];
        for (const s of capture.samples) {
            const e = s.emitters[index];
            alive.push({ step: s.step, t: s.t_s, alive: e.alive });
            for (const p of e.particles ?? []) {
                tracks.get(p.id)?.points.push({ step: s.step, t: s.t_s, p });
            }
        }
        return {
            index,
            id,
            pointer: `/emitters/${index}`,
            recipe: r,
            unity: capture.unity_data[index],
            coverage: capture.emitters[index],
            gravity: r.gravityMps2,
            drag: r.drag ?? 0,
            tracks: [...tracks.values()],
            births,
            deaths,
            saturation: capture.events.filter((e): e is SaturationEvent => e.type === "saturation" && e.emitter === id),
            alive,
        };
    });
    return { capture, recipe, dt: capture.dt_s, emitters };
}

/** Consecutive samples one simulation step apart (none when the size limit skipped steps). */
export function stepPairs(track: Track): StepPair[] {
    const out: StepPair[] = [];
    for (let k = 1; k < track.points.length; k++) {
        const a = track.points[k - 1];
        const b = track.points[k];
        if (b.step - a.step === 1) {
            out.push({ a, b, dt: b.t - a.t });
        }
    }
    return out;
}

/** The noise velocity of a sample: what the engine added on top of the persistent velocity this step. */
export const noiseVel = (p: ParticleSample): Vec3 => sub(p.vel, p.base_vel);

/**
 * The velocity before this step's drag, from the recorded (dragged) one: drag shortens the total velocity by drag·dt
 * along its direction and never reverses it, so it is undone exactly while the result is not zero.
 * @returns null when drag stopped the particle (the speed before drag cannot be recovered)
 */
export function undrag(vel: Vec3, drag: number, dt: number): Vec3 | null {
    const speed = len(vel);
    if (drag === 0) {
        return vel;
    }
    if (speed < 1e-9) {
        return null;
    }
    return scale(vel, (speed + drag * dt) / speed);
}

/** Position where the particle was spawned: its first step moved it by vel × age. */
export function birthPosition(first: ParticleSample): Vec3 {
    return sub(first.pos, scale(first.vel, first.age_s));
}

/**
 * The frame time of the update a particle was born in. Gravity is added for the whole frame, even to a particle born
 * part way through it: dt, except in the first update after the emitter's start delay, which only covers the time past
 * startSec (verified on fixtures: unityParticleSimulation.ts _updateParticles and update()).
 */
export function birthFrameDt(birthSampleT: number, startSec: number, dt: number): number {
    return Math.min(dt, birthSampleT - startSec);
}

/**
 * Start velocity: the birth step added gravity × frame time and this step's noise, then drag over the particle's own
 * age; undone exactly.
 * @returns null when drag stopped the particle in its first step
 */
export function startVelocity(first: ParticleSample, gravity: Vec3, drag: number, frameDt: number): Vec3 | null {
    const u = undrag(first.vel, drag, first.age_s);
    return u ? sub(sub(u, scale(gravity, frameDt)), noiseVel(first)) : null;
}

