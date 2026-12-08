// Dev-only parity check (docs/particle-inspector-spec.md, M0 exit gate). Not linked from the preview, not in the build.
//   http://localhost:5173/src/inspector/parity.html?recipe=fire-explosion
//
// Runs the same recipe twice in this browser, both with the same seeded Math.random and a 1/60 s step:
//   A. captureRecipe(): the headless capture the CLI uses (no scene).
//   B. the preview's own stack: babylonUnityAdapter.mount() + load(), then scene.render() frame by frame with the
//      render loop stopped and the animation ratio held at 1, reading each UnityParticleSystem's simulation.
// and compares every particle field at every step. It also prints the SHA-256 of A's samples.ndjson so it can be
// compared with the file the Node CLI wrote for the same run.
import { checkRecipe, type ParticleRecipe } from "../recipe";
import { babylonUnityAdapter } from "../renderers/babylon-unity/adapter";
import type { UnityParticleSystem } from "../renderers/babylon-unity/engine/src/unity/unityParticleSystem";
import type { Engine } from "@babylonjs/core/Engines/engine";
import type { Scene } from "@babylonjs/core/scene";
import { captureRecipe, snapshot, DEFAULT_DT } from "./capture/capture";
import { mathRandomSeed, mulberry32 } from "./capture/random";
import type { CaptureResult, EmitterSample, ParticleSample, StepSample } from "./schema";

const out = document.getElementById("out") as HTMLPreElement;
const say = (text: string) => {
    out.textContent += text + "\n";
};

type Field = Exclude<keyof ParticleSample, "id">;
const FIELDS: Field[] = ["age_s", "lifetime_s", "pos", "vel", "base_vel", "size", "rot_z_deg", "rgba"];

interface Parity {
    done: boolean;
    recipe?: string;
    steps?: { headless: number; preview: number };
    identical?: boolean;
    maxDiff?: Record<string, number>;
    firstMismatch?: string | null;
    headlessSha256?: string;
    error?: string;
}
const parity: Parity = { done: false };
Object.assign(window, { parity });

async function sha256(text: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Same bytes as samples.ndjson written by the CLI (src/inspector/node/store.ts). */
function ndjson(capture: CaptureResult): string {
    return capture.samples.map((s) => JSON.stringify(s)).join("\n") + "\n";
}

/** B: the preview's renderer, stepped by hand. */
async function capturePreview(recipe: ParticleRecipe, maxSteps: number): Promise<StepSample[]> {
    const canvas = document.getElementById("view") as HTMLCanvasElement;
    const previewHost = await babylonUnityAdapter.mount(canvas);
    // The babylon-unity host and effect expose these members; PreviewHost/PreviewEffect do not declare them.
    const host = previewHost as unknown as { engine: Engine; scene: Scene; dispose(): void };
    const effect = (await previewHost.load(recipe)) as unknown as { systems: UnityParticleSystem[]; restart(): void };
    host.engine.stopRenderLoop();
    // UnityParticleSystem._tick: dt = updateSpeed × (animation ratio || 1) / 60. Hold the ratio at 1 → dt = 1/60.
    host.scene.getAnimationRatio = () => 1;
    const original = Math.random;
    Math.random = mulberry32(mathRandomSeed(recipe.seed));
    const steps: StepSample[] = [];
    try {
        effect.restart();
        for (let step = 1; step <= maxSteps; step++) {
            host.scene.render();
            const emitters = effect.systems.map((ps, i) => snapshot(recipe.emitters[i].id, ps.simulation!));
            steps.push({ step, t_s: 0, emitters });
            if (emitters.every((e) => !e.active)) {
                break;
            }
        }
    } finally {
        Math.random = original;
        host.dispose();
    }
    return steps;
}

/** The preview's systems ran a few frames before the restart, so their birth counters start higher. */
function idOffsets(a: StepSample[], b: StepSample[], emitterCount: number): number[] {
    const first = (steps: StepSample[], i: number) => {
        for (const s of steps) {
            const particles = s.emitters[i].particles;
            if (particles?.length) {
                return particles[0].id;
            }
        }
        return 0;
    };
    return Array.from({ length: emitterCount }, (_, i) => first(b, i) - first(a, i));
}

function compare(a: StepSample[], b: StepSample[], emitterCount: number) {
    const maxDiff: Record<string, number> = { alive: 0 };
    for (const f of FIELDS) {
        maxDiff[f] = 0;
    }
    let firstMismatch: string | null = null;
    const offsets = idOffsets(a, b, emitterCount);
    const note = (where: string) => {
        firstMismatch ??= where;
    };
    if (a.length !== b.length) {
        note(`step count: headless ${a.length}, preview ${b.length}`);
    }
    for (let k = 0; k < Math.min(a.length, b.length); k++) {
        for (let i = 0; i < emitterCount; i++) {
            const ea: EmitterSample = a[k].emitters[i];
            const eb: EmitterSample = b[k].emitters[i];
            const where = `step ${k + 1} ${ea.id}`;
            if (ea.alive !== eb.alive || ea.active !== eb.active) {
                maxDiff.alive = Math.max(maxDiff.alive, Math.abs(ea.alive - eb.alive));
                note(`${where}: alive ${ea.alive}/${eb.alive}, active ${ea.active}/${eb.active}`);
                continue;
            }
            // Default size limit: both runs record particles at every step.
            ea.particles!.forEach((pa, j) => {
                const pb = eb.particles![j];
                if (pb.id - offsets[i] !== pa.id) {
                    note(`${where}: particle ${j} id ${pa.id} vs ${pb.id - offsets[i]}`);
                    return;
                }
                for (const f of FIELDS) {
                    const va = ([] as number[]).concat(pa[f]);
                    const vb = ([] as number[]).concat(pb[f]);
                    va.forEach((x, n) => {
                        const d = Math.abs(x - vb[n]);
                        if (d > maxDiff[f]) {
                            maxDiff[f] = d;
                        }
                        if (d > 1e-6) {
                            note(`${where} #${pa.id} ${f}[${n}]: ${x} vs ${vb[n]}`);
                        }
                    });
                }
            });
        }
    }
    return { maxDiff, firstMismatch, offsets };
}

async function run() {
    const name = new URLSearchParams(location.search).get("recipe") ?? "fire-explosion";
    if (!/^[a-z0-9][a-z0-9_/-]*$/.test(name)) {
        throw new Error(`bad recipe name "${name}"`);
    }
    const response = await fetch(`/recipes/${name}.json`);
    if (!response.ok) {
        throw new Error(`HTTP ${response.status} for /recipes/${name}.json`);
    }
    const input: unknown = await response.json();
    const errors = checkRecipe(input);
    if (errors.length) {
        throw new Error(`invalid recipe: ${errors.map((e) => `${e.path}: ${e.message}`).join("; ")}`);
    }
    const recipe = input as ParticleRecipe;
    parity.recipe = name;

    const headless = captureRecipe(recipe, { dt: DEFAULT_DT });
    parity.headlessSha256 = await sha256(ndjson(headless));
    say(`recipe ${name} · seed ${recipe.seed} · dt 1/60`);
    say(`A headless: ${headless.steps} steps, samples.ndjson sha256 ${parity.headlessSha256}`);

    const preview = await capturePreview(recipe, headless.steps + 5);
    say(`B preview stack: ${preview.length} steps`);
    const { maxDiff, firstMismatch, offsets } = compare(headless.samples, preview, recipe.emitters.length);
    parity.steps = { headless: headless.steps, preview: preview.length };
    parity.maxDiff = maxDiff;
    parity.firstMismatch = firstMismatch;
    parity.identical = firstMismatch === null;
    say(`birth-id offsets (preview frames before restart): ${offsets.join(", ")}`);
    say(`max |A − B| per field: ${Object.entries(maxDiff).map(([k, v]) => `${k} ${v}`).join(", ")}`);
    say(parity.identical ? "PARITY: identical (all fields within 1e-6)" : `PARITY: MISMATCH, first at ${firstMismatch}`);
}

run()
    .catch((err: unknown) => {
        parity.error = err instanceof Error ? err.message : String(err);
        say(`error: ${parity.error}`);
        console.error(err);
    })
    .finally(() => {
        parity.done = true;
    });
