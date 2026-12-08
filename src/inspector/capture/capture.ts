// Headless capture: runs a recipe through the real adapter mapping (toUnityData) and the real engine simulation
// (UnityParticleSimulation), with a fixed time step and seeded randomness, and records every live particle at every
// step. Pure TypeScript: no fs, no DOM, no Babylon scene, so the same code runs in Node (src/inspector/cli.ts) and in the
// browser (src/inspector/parity.ts). See docs/particle-inspector-spec.md, sections 5–6.
//
// Mirrors what the preview does (src/renderers/babylon-unity/adapter.ts):
//   load():     one simulation per emitter, in recipe order, gravity = emitter's gravityMps2, emitter node at the origin
//   restart():  UnityParticleRandomReset(recipe seed), then play() each system in recipe order
//   each frame: update() each system in recipe order (observer order = creation order)
// Differences, by design: fixed dt instead of the frame time, and Math.random seeded (see ./random.ts).
import { Vector3 } from "@babylonjs/core/Maths/math.vector.pure";
import {
    UnityParticleSimulation,
    UnityParticleRandomReset,
    type IUnitySimulationHost,
} from "../../renderers/babylon-unity/engine/src/unity/unityParticleSimulation";
import { toUnityData } from "../../renderers/babylon-unity/toUnityData";
import type { ParticleRecipe } from "../../recipe";
import type { AdapterIssue } from "../../renderers/types";
import { CAPTURE_VERSION, SCHEMA, type CaptureOptions, type CaptureResult, type EmitterSample, type ParticleSample, type StepSample } from "../schema";
import { withSeededMathRandom } from "./random";

export const DEFAULT_DT = 1 / 60;
export const MAX_CAPTURE_SEC = 30;

/** Rounds to 6 significant digits; -0 becomes 0. Keeps files small and identical across Node and browsers. */
export function round6(x: number): number {
    return x === 0 ? 0 : Number(x.toPrecision(6));
}

/** Latest time any particle can still be alive, plus 1 s, at most MAX_CAPTURE_SEC. */
export function defaultMaxSec(recipe: ParticleRecipe): number {
    let end = recipe.durationSec;
    for (const e of recipe.emitters) {
        end = Math.max(end, e.startSec + (e.durationSec ?? recipe.durationSec) + e.lifetimeSec[1]);
    }
    return Math.min(end + 1, MAX_CAPTURE_SEC);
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

/** Every live particle of one simulation, in birth order. Also used by the parity page on the preview's own systems. */
export function snapshot(id: string, sim: UnityParticleSimulation): EmitterSample {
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
            size: [round6(sim.size[h]), round6(sim.size[h + 1]), round6(sim.size[h + 2])],
            rot_z_rad: round6(sim.rotation[h + 2]),
            rgba: [round6(sim.color[c]), round6(sim.color[c + 1]), round6(sim.color[c + 2]), round6(sim.color[c + 3])],
        });
    }
    // Slot order changes with swap-remove; birth order does not.
    particles.sort((a, b) => a.id - b.id);
    return { id, alive: sim.count, active: sim.isActive, particles };
}

/**
 * Captures a recipe. The recipe must already pass checkRecipe().
 * @returns every live particle of every emitter at every step, plus the conditions of the run
 */
export function captureRecipe(recipe: ParticleRecipe, options: CaptureOptions = {}): CaptureResult {
    const seed = options.seed ?? recipe.seed;
    const dt = options.dt ?? DEFAULT_DT;
    const maxSec = Math.min(options.maxSec ?? defaultMaxSec(recipe), MAX_CAPTURE_SEC);
    if (!(dt > 0) || !Number.isFinite(dt)) {
        throw new Error(`dt must be a positive number of seconds, got ${dt}`);
    }
    if (!(maxSec > 0)) {
        throw new Error(`maxSec must be positive, got ${maxSec}`);
    }
    // The capture seed replaces the recipe seed everywhere the preview uses it (per-emitter randomSeed and the reset).
    const seeded: ParticleRecipe = { ...recipe, seed };

    return withSeededMathRandom(seed, () => {
        const issues: AdapterIssue[] = [];
        const sims = recipe.emitters.map((e, i) => {
            const { data, issues: found } = toUnityData(seeded, i);
            issues.push(...found);
            const sim = new UnityParticleSimulation(data, stubHost(e.gravityMps2));
            sim.linkSubEmitters();
            return sim;
        });
        UnityParticleRandomReset(seed);
        for (const sim of sims) {
            sim.play();
        }

        const samples: StepSample[] = [];
        const lastStep = Math.ceil(maxSec / dt - 1e-9);
        let finished = false;
        let step = 0;
        while (step < lastStep && !finished) {
            step++;
            for (const sim of sims) {
                sim.update(dt, step);
            }
            const emitters = sims.map((sim, i) => snapshot(recipe.emitters[i].id, sim));
            samples.push({ step, t_s: round6(step * dt), emitters });
            finished = emitters.every((e) => !e.active);
        }

        return {
            schema: SCHEMA,
            capture_version: CAPTURE_VERSION,
            recipe_name: recipe.name,
            seed,
            seed_control: "recipe seed (engine generators + per-emitter randomSeed) + stubbed Math.random (mulberry32)",
            dt_s: dt,
            max_s: maxSec,
            steps: step,
            truncated: !finished,
            time_origin: "play(): t = 0 is the effect start; emitter startSec is relative to it",
            space: "world, metres, Y-up; emitter fixed at the origin",
            colour_space: "sRGB 0–1 simulation colour and alpha, not final pixels",
            emitter_ids: recipe.emitters.map((e) => e.id),
            adapter_issues: issues,
            samples,
        };
    });
}
