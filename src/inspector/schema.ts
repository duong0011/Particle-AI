// Data contract of the particle inspector (docs/particle-inspector-spec.md, section 6). Bump CAPTURE_VERSION whenever
// the capture produces different numbers for the same inputs, so cached runs are not reused.
import type { AdapterIssue } from "../renderers/types";

export const SCHEMA = "ps-inspector/2";
export const CAPTURE_VERSION = "capture-0.1.0";

export interface CaptureOptions {
    /** Seed for the engine's generators and the stubbed Math.random. Default: the recipe's seed. */
    seed?: number;
    /** Fixed simulation step in seconds. Default 1/60. */
    dt?: number;
    /** Capture stops here even if particles are still alive. Default: durationSec + longest lifetime + 1, at most 30. */
    maxSec?: number;
}

/** One live particle at one step. Arrays are world space, metres, Y-up; colour is sRGB 0–1 (simulation colour). */
export interface ParticleSample {
    /** The engine's birth counter (born[]), unique per emitter within a capture. */
    id: number;
    age_s: number;
    lifetime_s: number;
    pos: [number, number, number];
    /** totalVelocity: the velocity that moved the particle during this step. */
    vel: [number, number, number];
    /** Current size per axis after the size curve; full quad width (the quad spans ±0.5 × size). */
    size: [number, number, number];
    rot_z_rad: number;
    rgba: [number, number, number, number];
}

export interface EmitterSample {
    id: string;
    alive: number;
    /** Simulation isActive: still emitting (or waiting for its start delay) or holding particles. */
    active: boolean;
    particles: ParticleSample[];
}

export interface StepSample {
    /** 1 = after the first update. */
    step: number;
    t_s: number;
    emitters: EmitterSample[];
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
    /** maxSec was reached before every emitter finished. */
    truncated: boolean;
    time_origin: string;
    space: string;
    colour_space: string;
    emitter_ids: string[];
    adapter_issues: AdapterIssue[];
    samples: StepSample[];
}
