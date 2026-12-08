// Data contract of the particle inspector (docs/particle-inspector-spec.md, section 6). Bump CAPTURE_VERSION whenever
// the capture produces different numbers for the same inputs (run ids also hash the capture code, so this is a label).
import type { AdapterIssue } from "../renderers/types";
import type { IUnityParticleSystemData } from "../renderers/babylon-unity/engine/src/unity/unityParticleSystemData";

export const SCHEMA = "ps-inspector/2";
export const CAPTURE_VERSION = "capture-0.3.0";

export interface CaptureOptions {
    /** Seed for the engine's generators and the stubbed Math.random. Default: the recipe's seed. */
    seed?: number;
    /** Fixed simulation step in seconds. Default 1/60. */
    dt?: number;
    /** Capture stops here even if particles are still alive. Default: see defaultMaxSec(). Capped at 30 s. */
    maxSec?: number;
    /**
     * Upper bound for the particle samples, in bytes of NDJSON (estimated before the capture from maxParticles × steps).
     * Above it particles are recorded every k-th step only; alive counts and events still cover every step.
     * Default 50 MB.
     */
    maxSampleBytes?: number;
}

/** One live particle at one step. Arrays are world space, metres, Y-up; colour is sRGB 0–1 (simulation colour). */
export interface ParticleSample {
    /** The engine's birth counter (born[]): 1, 2, 3… per emitter in spawn order. */
    id: number;
    age_s: number;
    lifetime_s: number;
    pos: [number, number, number];
    /** totalVelocity: the velocity that moved the particle during this step (pos_k − pos_k−1 = vel_k · dt). */
    vel: [number, number, number];
    /**
     * The engine's persistent velocity: start velocity + gravity + drag, without this step's noise (vel − base_vel is the
     * noise velocity; the engine rebuilds it every step and never accumulates it).
     */
    base_vel: [number, number, number];
    /** startSize × size curve, per axis; full quad width (the quad spans ±0.5 × size). */
    size: [number, number, number];
    /** Billboard rotation in degrees (the engine's rotation array is in degrees: it converts Unity's radians with RAD2DEG). */
    rot_z_deg: number;
    rgba: [number, number, number, number];
}

export interface EmitterSample {
    id: string;
    alive: number;
    /** Simulation isActive: still emitting (or waiting for its start delay) or holding particles. */
    active: boolean;
    /** Every live particle in birth order, or null on steps skipped by the size limit (see particle_stride). */
    particles: ParticleSample[] | null;
}

export interface StepSample {
    /** 1 = after the first update. */
    step: number;
    t_s: number;
    emitters: EmitterSample[];
}

/**
 * Events derived exactly from the particle ids of consecutive steps (spec section 6.3). Times are seconds from play().
 * A death happens during the update of `step`, i.e. in (t_{step−1}, t_step].
 */
export type CaptureEvent =
    | {
          type: "birth";
          emitter: string;
          id: number;
          step: number;
          /** Sample time minus the age the engine gave the particle (burst particles carry a sub-step age). */
          t_s: number;
          /** The particle at the end of its first step. */
          first: ParticleSample;
      }
    | {
          type: "death";
          emitter: string;
          id: number;
          step: number;
          t_range_s: [number, number];
          /** lifetime: its age reached its lifetime this step. unknown: removed earlier than that. */
          reason: "lifetime" | "unknown";
          /** Birth time + lifetime, when the reason is lifetime. */
          t_expected_s: number | null;
          /** The particle at the end of the last step it was alive. */
          last: ParticleSample;
      }
    | { type: "emitter_start"; emitter: string; step: number; /** time of the first birth */ t_s: number }
    | { type: "emitter_end"; emitter: string; step: number; /** isActive turned false during this step */ t_range_s: [number, number] }
    | {
          type: "saturation";
          emitter: string;
          /** First step of a run of steps with alive == maxParticles. */
          step: number;
          t_range_s: [number, number];
          steps: number;
          max_particles: number;
      }
    | {
          type: "unobserved";
          emitter: string;
          /** Birth-counter values never seen alive at a step: spawned and removed between two snapshots. */
          ids: [number, number];
          /** They were spawned between these steps (birth steps of the neighbouring observed ids). */
          step_range: [number, number];
          step: number;
      };

export type CaptureEventType = CaptureEvent["type"];

/** What the capture saw of one emitter. */
export interface EmitterCoverage {
    id: string;
    max_particles: number;
    births: number;
    deaths: number;
    /** Still alive when the capture stopped (only when truncated). Their deaths are not recorded. */
    alive_at_end: number;
    /** Particles that existed but were never observed at a step (see the unobserved event). */
    unobserved: number;
    peak_alive: number;
    peak_t_s: number;
    first_birth_t_s: number | null;
    /** Time of the step in which the last recorded death happened (the death itself is up to one step earlier). */
    last_death_by_t_s: number | null;
    saturated_steps: number;
}

export interface CaptureResult {
    schema: typeof SCHEMA;
    capture_version: typeof CAPTURE_VERSION;
    recipe_name: string;
    seed: number;
    seed_control: string;
    dt_s: number;
    max_s: number;
    steps: number;
    capture_window_s: [number, number];
    /** maxSec was reached before every emitter finished. */
    truncated: boolean;
    /** Particles are recorded on steps 1, 1 + k, 1 + 2k…; 1 = every step. */
    particle_stride: number;
    max_sample_bytes: number;
    time_origin: string;
    space: string;
    colour_space: string;
    emitters: EmitterCoverage[];
    adapter_issues: AdapterIssue[];
    limitations: string[];
    /** What toUnityData made of each emitter, in recipe order (the "declared" side next to the recipe). */
    unity_data: IUnityParticleSystemData[];
    samples: StepSample[];
    events: CaptureEvent[];
}
