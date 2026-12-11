// Headless capture: runs a recipe through the real adapter mapping (toUnityData) and the real engine simulation
// (UnityParticleSimulation), with a fixed time step and seeded randomness. Records every live particle (subject to the
// size limit) and derives exact lifecycle events at every step. Pure TypeScript: no fs, no DOM, no Babylon scene, so the
// same code runs in Node (src/inspector/node/cli.ts) and in the browser (src/inspector/parity.ts).
// See docs/particle-inspector-spec.md, sections 5–6.
//
// Mirrors what the preview does (src/renderers/babylon-unity/adapter.ts):
//   load():     one simulation per emitter, in recipe order, gravity = emitter's gravityMps2, emitter node at the origin
//   restart():  UnityParticleRandomReset(recipe seed), then play() each system in recipe order
//   each frame: update() each system in recipe order (observer order = creation order)
// Differences, by design: fixed dt instead of the frame time, Math.random seeded (see ./random.ts), and no sort()
// (a no-op while renderer.sortMode is 0; see the limitation added otherwise).
import { Vector3 } from "@babylonjs/core/Maths/math.vector.pure";
import {
    UnityParticleSimulation,
    UnityParticleRandomReset,
    type IUnitySimulationHost,
} from "../../renderers/babylon-unity/engine/src/unity/unityParticleSimulation";
import type { IUnityParticleSystemData } from "../../renderers/babylon-unity/engine/src/unity/unityParticleSystemData";
import { toUnityData } from "../../renderers/babylon-unity/toUnityData";
import type { ParticleRecipe } from "../../recipe";
import type { AdapterIssue } from "../../renderers/types";
import { CAPTURE_VERSION, SCHEMA, type CaptureOptions, type CaptureResult, type EmitterCoverage, type EmitterSample, type ParticleSample, type StepSample } from "../schema";
import { EventTracker } from "./events";
import { withSeededMathRandom } from "./random";
import { round6 } from "./round";

export const DEFAULT_DT = 1 / 60;
export const MAX_CAPTURE_SEC = 30;
export const DEFAULT_MAX_SAMPLE_BYTES = 50_000_000;
/** NDJSON bytes of one particle sample, rounded up from fire-explosion (≈ 265). Used only to pick the stride. */
export const BYTES_PER_PARTICLE_SAMPLE = 300;

/** Latest time any particle can still be alive, plus 1 s, at most MAX_CAPTURE_SEC. */
export function defaultMaxSec(recipe: ParticleRecipe): number {
    // A looping emitter never ends: the recipe's durationSec is the review window, with no tail.
    if (recipe.emitters.some((e) => e.loop)) {
        return Math.min(recipe.durationSec, MAX_CAPTURE_SEC);
    }
    let end = recipe.durationSec;
    for (const e of recipe.emitters) {
        end = Math.max(end, e.startSec + (e.durationSec ?? recipe.durationSec) + e.lifetimeSec[1]);
    }
    return Math.min(end + 1, MAX_CAPTURE_SEC);
}

/**
 * Particles are recorded on every k-th step so that maxParticles × recorded steps stays under the byte limit.
 * Pessimistic (assumes every emitter full at every step), so it is known before the capture starts.
 */
export function particleStride(recipe: ParticleRecipe, steps: number, maxSampleBytes: number): number {
    const worst = recipe.emitters.reduce((a, e) => a + e.maxParticles, 0) * steps * BYTES_PER_PARTICLE_SAMPLE;
    return Math.max(1, Math.ceil(worst / maxSampleBytes));
}

/** The host a simulation needs: no emitter node (origin, identity transform), no sub-emitters, the recipe's gravity. */
function stubHost(gravity: [number, number, number]): IUnitySimulationHost {
    return {
        getEmitterNode: () => null,
        getSubSimulations: () => [],
        gravity: new Vector3(gravity[0], gravity[1], gravity[2]),
        timeScale: 1,
    };
}

/** Every live particle of one simulation, in birth order. */
export function snapshotParticles(sim: UnityParticleSimulation): ParticleSample[] {
    const particles: ParticleSample[] = [];
    const p = new Vector3();
    for (let u = 0; u < sim.count; u++) {
        const h = 3 * u;
        const c = 4 * u;
        sim.particleWorldPosition(u, p);
        particles.push({
            id: sim.born[u],
            age_s: round6(sim.elapsed[u]),
            lifetime_s: round6(sim.lifetimes[u]),
            pos: [round6(p.x), round6(p.y), round6(p.z)],
            vel: [round6(sim.totalVelocity[h]), round6(sim.totalVelocity[h + 1]), round6(sim.totalVelocity[h + 2])],
            base_vel: [round6(sim.velocity[h]), round6(sim.velocity[h + 1]), round6(sim.velocity[h + 2])],
            size: [round6(sim.size[h]), round6(sim.size[h + 1]), round6(sim.size[h + 2])],
            rot_z_deg: round6(sim.rotation[h + 2]),
            rgba: [round6(sim.color[c]), round6(sim.color[c + 1]), round6(sim.color[c + 2]), round6(sim.color[c + 3])],
        });
    }
    // Slot order changes with swap-remove; birth order does not.
    particles.sort((a, b) => a.id - b.id);
    return particles;
}

/** One emitter at one step, particles included. Also used by the parity page on the preview's own systems. */
export function snapshot(id: string, sim: UnityParticleSimulation): EmitterSample {
    return { id, alive: sim.count, active: sim.isActive, particles: snapshotParticles(sim) };
}

/** Standing limitations (spec 6.4) plus the ones this run adds. */
export function captureLimitations(r: {
    dt: number;
    maxSec: number;
    truncated: boolean;
    stride: number;
    maxSampleBytes: number;
    coverage: EmitterCoverage[];
    unityData: IUnityParticleSystemData[];
}): string[] {
    const out = [
        "Final on-screen opacity, colour and size are not measured: texture, blend mode, stretched length and draw order act after the simulation.",
        "Random draws differ from the live preview (Math.random is stubbed here); the simulation rules and distributions are the same.",
        `Results depend on the time step (dt = ${round6(r.dt)} s); compare only runs with the same dt.`,
    ];
    if (r.truncated) {
        const alive = r.coverage.filter((c) => c.alive_at_end > 0).map((c) => `${c.id} ${c.alive_at_end}`);
        const looping = r.coverage.filter((_, i) => r.unityData[i].main.loop).map((c) => c.id);
        const why = looping.length ? `: looping emitters (${looping.join(", ")}) never end, so the window is the recipe's durationSec` : " before the effect ended";
        out.push(`Capture stopped at max-sec ${round6(r.maxSec)} s${why}${alive.length ? ` (still alive: ${alive.join(", ")}); their deaths are not recorded` : ""}.`);
    }
    if (r.stride > 1) {
        out.push(`Particles recorded every ${r.stride}th step only (size limit ${Math.round(r.maxSampleBytes / 1e6)} MB); alive counts and events cover every step.`);
    }
    for (const c of r.coverage) {
        if (c.unobserved > 0) {
            out.push(`${c.unobserved} particle(s) of ${c.id} were never observed at a step (spawned and removed between snapshots); see the unobserved events.`);
        }
    }
    r.unityData.forEach((d, i) => {
        if (d.renderer.sortMode) {
            out.push(`${r.coverage[i].id} has renderer.sortMode ${d.renderer.sortMode}: the preview reorders particles each frame and the capture does not; re-run the parity page before trusting this capture.`);
        }
    });
    return out;
}

/**
 * Captures a recipe. The recipe must already pass checkRecipe().
 * @returns the samples, exact lifecycle events, coverage and conditions of the run
 */
export function captureRecipe(recipe: ParticleRecipe, options: CaptureOptions = {}): CaptureResult {
    const seed = options.seed ?? recipe.seed;
    const dt = options.dt ?? DEFAULT_DT;
    const maxSec = Math.min(options.maxSec ?? defaultMaxSec(recipe), MAX_CAPTURE_SEC);
    const maxSampleBytes = options.maxSampleBytes ?? DEFAULT_MAX_SAMPLE_BYTES;
    if (!(dt > 0) || !Number.isFinite(dt)) {
        throw new Error(`dt must be a positive number of seconds, got ${dt}`);
    }
    if (!(maxSec > 0)) {
        throw new Error(`maxSec must be positive, got ${maxSec}`);
    }
    if (!(maxSampleBytes > 0)) {
        throw new Error(`maxSampleBytes must be positive, got ${maxSampleBytes}`);
    }
    const lastStep = Math.ceil(maxSec / dt - 1e-9);
    const stride = particleStride(recipe, lastStep, maxSampleBytes);
    // The capture seed replaces the recipe seed everywhere the preview uses it (per-emitter randomSeed and the reset).
    const seeded: ParticleRecipe = { ...recipe, seed };

    return withSeededMathRandom(seed, () => {
        const issues: AdapterIssue[] = [];
        const unityData: IUnityParticleSystemData[] = [];
        const sims = recipe.emitters.map((e, i) => {
            const { data, issues: found } = toUnityData(seeded, i);
            issues.push(...found);
            unityData.push(data);
            const sim = new UnityParticleSimulation(data, stubHost(e.gravityMps2));
            sim.linkSubEmitters();
            return sim;
        });
        UnityParticleRandomReset(seed);
        for (const sim of sims) {
            sim.play();
        }

        const tracker = new EventTracker(
            recipe.emitters.map((e) => ({ id: e.id, maxParticles: e.maxParticles })),
            dt
        );
        const samples: StepSample[] = [];
        let finished = false;
        let step = 0;
        let t = 0;
        while (step < lastStep && !finished) {
            step++;
            for (const sim of sims) {
                sim.update(dt, step);
            }
            t = round6(step * dt);
            const states = sims.map((sim) => ({ alive: sim.count, active: sim.isActive, particles: snapshotParticles(sim) }));
            tracker.step(step, t, states);
            const keep = (step - 1) % stride === 0;
            samples.push({
                step,
                t_s: t,
                emitters: states.map((s, i) => ({ id: recipe.emitters[i].id, alive: s.alive, active: s.active, particles: keep ? s.particles : null })),
            });
            finished = states.every((s) => !s.active);
        }
        const { events, coverage } = tracker.finish();

        return {
            schema: SCHEMA,
            capture_version: CAPTURE_VERSION,
            recipe_name: recipe.name,
            seed,
            seed_control: "recipe seed (engine generators + per-emitter randomSeed) + stubbed Math.random (mulberry32)",
            dt_s: dt,
            max_s: maxSec,
            steps: step,
            capture_window_s: [0, t],
            truncated: !finished,
            particle_stride: stride,
            max_sample_bytes: maxSampleBytes,
            time_origin: "play(): t = 0 is the effect start; emitter startSec is relative to it",
            space: "world, metres, Y-up; emitter fixed at the origin",
            colour_space: "sRGB 0–1 simulation colour and alpha, not final pixels",
            emitters: coverage,
            adapter_issues: issues,
            limitations: captureLimitations({ dt, maxSec, truncated: !finished, stride, maxSampleBytes, coverage, unityData }),
            unity_data: unityData,
            samples,
            events,
        };
    });
}
