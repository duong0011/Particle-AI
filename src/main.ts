// Preview page: loads one recipe, checks it, and plays it with the chosen renderer.
//   /?recipe=fire-explosion             → /recipes/fire-explosion.json, renderer babylon-unity
//   /?recipe=…&renderer=<id>            → another renderer from src/renderers/index.ts
// Drag to orbit, wheel to zoom. The effect replays by itself. window.preview holds the live objects for the console.
import { checkRecipe, type ParticleRecipe } from "./recipe";
import { renderers, DEFAULT_RENDERER, type PreviewEffect } from "./renderers";

const params = new URLSearchParams(location.search);
const recipeName = params.get("recipe") ?? "fire-explosion";
const rendererId = params.get("renderer") ?? DEFAULT_RENDERER;

const canvas = document.getElementById("view") as HTMLCanvasElement;
const overlay = document.getElementById("overlay") as HTMLDivElement;

function line(text: string, cls = "") {
    const div = document.createElement("div");
    div.textContent = text;
    if (cls) {
        div.className = cls;
    }
    overlay.append(div);
    return div;
}

const preview: { ready: boolean; recipe?: ParticleRecipe; effect?: PreviewEffect; errors: string[] } = { ready: false, errors: [] };
Object.assign(window, { preview });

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
    const host = await adapter.mount(canvas);
    const effect = await host.load(recipe);
    Object.assign(preview, { recipe, effect, host, ready: true });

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
    line(message, "error");
    console.error(err);
});
