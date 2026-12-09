// Preview page: loads one recipe, checks it, and plays it with the chosen renderer.
//   /?recipe=fire-explosion             → /recipes/fire-explosion.json, renderer babylon-unity
//   /?recipe=…&renderer=<id>            → another renderer from src/renderers/index.ts
// Drag to orbit, wheel to zoom. The effect replays by itself. window.preview holds the live objects for the console.
//
// Still mode, for reviews and screenshots that must repeat exactly:
//   /?recipe=…&t=0.3[&camera=radius,x,y,z]
// steps the simulation at 1/60 s with Math.random seeded as the inspector's capture does (same particles as
// `npm run inspect -- capture` for the recipe seed), draws the frame at t and stops. Without camera= the camera is
// fitted to the particles of the first 2 s of that same capture. window.preview.still reports t, steps, the camera
// and live particles per emitter; the overlay is hidden unless there is an error.
//
// Floor grid (y = 0, PREVIEW_GRID): on in the live preview, off in still mode; `grid=0` / `grid=1` overrides.
// Texture trial: `skin=<name>` draws matching emitters with the textures of /skins/<name>/skin.json (written by
// `npm run skin -- <name>`, not in git). Preview only: the recipe does not change, and the overlay lists each swap.
// Console: preview.host.setGrid(false).
import { checkRecipe, type ParticleRecipe } from "./recipe";
import { renderers, DEFAULT_RENDERER, type CameraView, type FramePoint, type PreviewEffect, type PreviewSkin } from "./renderers";
import { captureRecipe, DEFAULT_DT } from "./inspector/capture/capture";
import { mathRandomSeed, mulberry32 } from "./inspector/capture/random";
import { mountPlayground } from "./playground";

const params = new URLSearchParams(location.search);
const recipeName = params.get("recipe") ?? "fire-explosion";
const rendererId = params.get("renderer") ?? DEFAULT_RENDERER;
const stillAt = params.get("t");
const cameraParam = params.get("camera");
const gridParam = params.get("grid");
const skinParam = params.get("skin");
const grid = gridParam === null ? stillAt === null : gridParam === "1";

const canvas = document.getElementById("view") as HTMLCanvasElement;
const overlay = document.getElementById("overlay") as HTMLDivElement;
// The prompt panel (src/playground.ts); still mode stays a bare frame for screenshots.
const playground = stillAt === null ? mountPlayground(recipeName) : null;

function line(text: string, cls = "") {
    const div = document.createElement("div");
    div.textContent = text;
    if (cls) {
        div.className = cls;
    }
    overlay.append(div);
    return div;
}

interface Still {
    t: number;
    dt: number;
    steps: number;
    camera: CameraView;
    cameraSource: "url" | "fit to capture 0–2 s";
    alive: number;
    emitters: { id: string; alive: number }[];
}
const preview: { ready: boolean; recipe?: ParticleRecipe; effect?: PreviewEffect; still?: Still; errors: string[] } = { ready: false, errors: [] };
Object.assign(window, { preview });

/** The ?skin= texture trial, with texture paths made absolute; undefined without the parameter. */
async function loadSkin(): Promise<PreviewSkin | undefined> {
    if (skinParam === null) {
        return undefined;
    }
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(skinParam)) {
        throw new Error(`bad skin name "${skinParam}"`);
    }
    const base = `/skins/${skinParam}/`;
    const res = await fetch(`${base}skin.json`);
    if (!res.ok) {
        throw new Error(`skin "${skinParam}": ${base}skin.json not found (run npm run skin -- ${skinParam})`);
    }
    const skin = (await res.json()) as PreviewSkin;
    return { ...skin, layers: skin.layers.map((l) => ({ ...l, texture: base + l.texture })) };
}

function parseCamera(text: string): CameraView {
    const v = text.split(",").map(Number);
    if (v.length !== 4 || !v.every(Number.isFinite) || !(v[0] > 0)) {
        throw new Error(`camera must be radius,x,y,z, got "${text}"`);
    }
    return { radius: v[0], target: [v[1], v[2], v[3]] };
}

/** The particles the live fit would sample (first 2 s), taken from a seeded headless capture so it is repeatable. */
function fitPoints(recipe: ParticleRecipe): FramePoint[] {
    const capture = captureRecipe(recipe, { dt: DEFAULT_DT, maxSec: 2 });
    const points: FramePoint[] = [];
    for (const step of capture.samples) {
        for (const e of step.emitters) {
            for (const p of e.particles ?? []) {
                const size = Math.max(...p.size.map(Math.abs));
                if (size > 0 && p.rgba[3] > 0) {
                    points.push([p.pos[0], p.pos[1], p.pos[2], size / 2]);
                }
            }
        }
    }
    return points;
}

async function run() {
    const adapter = renderers[rendererId];
    if (!adapter) {
        throw new Error(`unknown renderer "${rendererId}" (known: ${Object.keys(renderers).join(", ")})`);
    }
    if (!/^[a-z0-9][a-z0-9_/-]*$/.test(recipeName)) {
        throw new Error(`bad recipe name "${recipeName}"`);
    }
    const response = await fetch(`/recipes/${recipeName}.json`);
    if (!response.ok) {
        throw new Error(`HTTP ${response.status} for /recipes/${recipeName}.json`);
    }
    const input: unknown = await response.json();
    const errors = checkRecipe(input);
    if (errors.length) {
        // An invalid recipe is never rendered.
        line(`${recipeName}: recipe không hợp lệ, không render`, "error");
        for (const e of errors) {
            line(`  ${e.path || "(root)"}: ${e.message}`, "error");
        }
        preview.errors = errors.map((e) => `${e.path}: ${e.message}`);
        console.error("recipe errors", errors);
        return;
    }
    const recipe = input as ParticleRecipe;
    if (stillAt !== null) {
        const t = Number(stillAt);
        if (!(t >= 0 && t <= 60)) {
            throw new Error(`t must be seconds in [0, 60], got "${stillAt}"`);
        }
        overlay.style.display = "none";
        const host = await adapter.mount(canvas, { still: true, grid, skin: await loadSkin() });
        const effect = await host.load(recipe);
        if (cameraParam) {
            host.setCamera(parseCamera(cameraParam));
        } else {
            host.frame(fitPoints(recipe));
        }
        // Shaders compile asynchronously: a mesh that is not ready (the floor grid) would be missing from the frame.
        await host.whenReady();
        const original = Math.random;
        Math.random = mulberry32(mathRandomSeed(recipe.seed));
        let steps: number;
        try {
            steps = effect.seek(t, DEFAULT_DT);
        } finally {
            Math.random = original;
        }
        const s = effect.stats();
        preview.still = {
            t,
            dt: DEFAULT_DT,
            steps,
            camera: host.camera(),
            cameraSource: cameraParam ? "url" : "fit to capture 0–2 s",
            alive: s.alive,
            emitters: s.emitters,
        };
        for (const i of effect.issues) {
            console.warn(`${i.emitterId}: ${i.field}: ${i.severity}: ${i.note}`);
        }
        Object.assign(preview, { recipe, effect, host, ready: true });
        return;
    }
    const host = await adapter.mount(canvas, { grid, skin: await loadSkin() });
    let effect = await host.load(recipe);
    Object.assign(preview, { recipe, effect, host, ready: true });
    // Show or solo layers from the panel: the renderer plays a copy of the recipe without the hidden emitters.
    // Live preview only; the other emitters' random draws differ from the full recipe's.
    playground?.setRecipe(recipe, async (ids) => {
        effect = await host.load({ ...recipe, emitters: recipe.emitters.filter((e) => ids.includes(e.id)) });
        preview.effect = effect;
    });

    line(`${recipe.name}  ·  ${recipe.emitters.length} emitter  ·  ${adapter.id}`);
    const stats = line("");
    for (const i of effect.issues) {
        line(`  ${i.emitterId} ${i.field}: ${i.severity}, ${i.note}`, "issue");
        console.warn(`${i.emitterId}: ${i.field}: ${i.severity}: ${i.note}`);
    }
    setInterval(() => {
        const s = effect.stats();
        stats.textContent = `alive ${s.alive}${s.finished ? "  ·  finished" : ""}`;
    }, 100);
}

run().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    preview.errors.push(message);
    overlay.style.display = "";
    line(message, "error");
    console.error(err);
});
