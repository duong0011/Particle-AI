// Layer library viewer (/layerlib.html). Every effect is queried live from the Particles Library app through the dev
// server's /pp proxy (library.ts), cut or composed in memory (layers.ts) and built with the engine (UnityEffect).
//   ?layer=<card id>        one layer alone, where it stood in its source
//   ?ps=<psId>              a whole source effect, as the library plays it
//   ?assembled=<name>       an assembled effect: /layerlib/assembled/<name>.json (npm run layerlib -- assemble)
//   ?file=/layerlib/runs/…  an assembled effect from a run (expect.ts: the result pictured for compare)
//   ?file=/recipes/playground/<session>/t<nn>.json   a playground turn (edited layers come from their packs)
//   &only=<key>[,<key>]     with ?assembled / ?file: only these layers (layerKeys or layerId), framed to them
// A shader that does not compile is reported in window.layerlib.errors (Babylon's compile error), so the shots of a
// layer edit catch it.
// Roles are set by the AI (tag, then resolve where the tag and code's reading disagree). The side list lets a person
// override one: "Correct" confirms it, the role menu fixes it, ↺ takes the fix back (POST /layerlib-api/review, saved
// in cards.json for the layer and its copies). The filter shows the layers the AI settled or a person fixed.
// Still mode, for pictures that repeat:  &t=<seconds>[&seed=n]  steps 1/60 s with Math.random seeded, draws the frame
// at t, and stops; the camera is fitted to the particles at t. window.layerlib reports ready, errors and the frame.
import { Engine } from "@babylonjs/core/Engines/engine";
import { Logger } from "@babylonjs/core/Misc/logger";
import { Scene } from "@babylonjs/core/scene";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { UnityEffect, UnityParticleRandomReset } from "../renderers/babylon-unity/engine/src/index";
import { mathRandomSeed, mulberry32 } from "../inspector/capture/random";
import { composeLayers, cutLayer, layerKeys } from "./layers";
import { assembledParts, placedBox, texturesFor } from "./play";
import { tuneText } from "./tune";
import { Library } from "./library";
import { visibleMeasure } from "./visible-measure";
import { ROLES, type AssembledRecipe, type LayerCard, type LunaBundle } from "./types";

const PROXY = "/pp";
const BACKGROUND = "#474747";
const DEG = Math.PI / 180;
const BUILTIN: Record<string, string> = {
    "Default-Particle": new URL("../renderers/babylon-unity/engine/assets/Default-Particle.png", import.meta.url).href,
    "Default-ParticleSystem": new URL("../renderers/babylon-unity/engine/assets/Default-ParticleSystem.png", import.meta.url).href,
};

const params = new URLSearchParams(location.search);
const stillAt = params.get("t");
const seed = Number(params.get("seed") ?? 7);
const still = stillAt !== null;
// A fixed camera, "radius,x,y,z" (radius and target as a still reports them), so pictures of different layers of one
// effect line up pixel for pixel (light.ts); without it the camera fits what is shown.
const fixedCam = params.get("cam")?.split(",").map(Number);
if (still) document.body.classList.add("still");

const state: { ready: boolean; errors: string[]; still?: unknown; effect?: UnityEffect; report?: unknown } = { ready: false, errors: [] };
(window as unknown as { layerlib: typeof state }).layerlib = state;

const lib = new Library(PROXY);
const canvas = document.getElementById("view") as HTMLCanvasElement;
const side = document.getElementById("side") as HTMLDivElement;
const info = document.getElementById("info") as HTMLDivElement;
const engine = new Engine(canvas, true, { stencil: true, preserveDrawingBuffer: still }, true);
const scene = new Scene(engine);
scene.clearColor = Color4.FromHexString(`${BACKGROUND}FF`);
// Unity's default view: from −Z looking along +Z, FOV 40°, looking down 15°.
const camera = new ArcRotateCamera("cam", -Math.PI / 2, Math.PI / 2 - 15 * DEG, 6, new Vector3(0, 1, 0), scene);
camera.fov = 40 * DEG;
camera.minZ = 0.01;
camera.lowerRadiusLimit = 0.05;
camera.wheelDeltaPercentage = 0.02;
camera.attachControl(canvas, true);
if (still) scene.getAnimationRatio = () => 1;
else engine.runRenderLoop(() => scene.render());
window.addEventListener("resize", () => engine.resize());

const textures = texturesFor(lib);
void BUILTIN;

// Babylon reports a shader that does not compile through its Logger ("Unable to compile effect", the GLSL log). The
// Logger keeps the console.error it found when it loaded, so a console.error set here never sees it: listen to the
// Logger's own entries (red = an error).
Logger.OnNewCacheEntry = (entry: string) => {
    if (!entry.includes("color:red")) return;
    const text = entry.replace(/<[^>]+>/g, "").trim();
    if (/compile|shader|effect/i.test(text)) state.errors.push(text.slice(0, 600));
};

async function json<T>(url: string): Promise<T> {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json() as Promise<T>;
}

type Box = { lo: Vector3; hi: Vector3 };

/** Box of what layers draw (their measured bounds: particle centre ± half its size), placed as in the effect. */
function boxOf(items: { card: LayerCard; scale?: number; offset?: [number, number, number] }[]): Box | null {
    let box: Box | null = null;
    for (const { card, scale = 1, offset = [0, 0, 0] } of items) {
        const b = card.measure.bounds;
        if (!card.drawable || !card.measure.maxAlive) continue;
        const lo = new Vector3(b.x[0] * scale + offset[0], b.y[0] * scale + offset[1], b.z[0] * scale + offset[2]);
        const hi = new Vector3(b.x[1] * scale + offset[0], b.y[1] * scale + offset[1], b.z[1] * scale + offset[2]);
        box = box ? { lo: Vector3.Minimize(box.lo, lo), hi: Vector3.Maximize(box.hi, hi) } : { lo, hi };
    }
    return box;
}

/** Box of the live particles' centres (middle 94 %), when no measured box is known. */
function boxOfPoints(points: Vector3[]): Box | null {
    if (!points.length) return null;
    const q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.max(0, Math.round((a.length - 1) * p)))];
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y), zs = points.map((p) => p.z);
    return { lo: new Vector3(q(xs, 0.03), q(ys, 0.03), q(zs, 0.03)), hi: new Vector3(q(xs, 0.97), q(ys, 0.97), q(zs, 0.97)) };
}

/** Points the camera at a box, its whole height and width in view. */
function fit(box: Box | null) {
    if (!box) return;
    const { lo, hi } = box;
    const centre = lo.add(hi).scale(0.5);
    const h = Math.max(hi.y - lo.y, (hi.x - lo.x) / engine.getAspectRatio(camera), 0.3) * 1.35;
    camera.target = centre;
    camera.radius = h / 2 / Math.tan(camera.fov / 2) + (hi.z - lo.z) / 2;
}

async function show(bundle: LunaBundle, label: string, measured: Box | null) {
    state.effect?.dispose();
    const effect = new UnityEffect(scene);
    state.effect = effect;
    await effect.build(bundle, await lib.schema(), textures);
    const problems = effect.report.flatMap((r) => r.features.filter((f) => f.status === "error" || f.status === "dropped").map((f) => `${r.path}: ${f.note}`));
    state.report = effect.report;
    info.innerHTML = "";
    info.append(label + "\n");
    for (const p of problems) {
        const e = document.createElement("div");
        e.className = "error";
        e.textContent = p;
        info.append(e);
    }
    if (still) {
        const t = Number(stillAt);
        Math.random = mulberry32(mathRandomSeed(seed));
        UnityParticleRandomReset(seed);
        effect.restart();
        const steps = Math.max(0, Math.round(t * 60));
        for (let k = 0; k < steps; k++) scene.render();
        if (fixedCam?.length === 4 && fixedCam.every(Number.isFinite)) {
            camera.radius = fixedCam[0];
            camera.target = new Vector3(fixedCam[1], fixedCam[2], fixedCam[3]);
        } else fit(measured ?? boxOfPoints(effect.positions()));
        effect.step(0, 0);
        scene.render();
        // Shaders compile in the background: wait for them (or their error) before the frame counts.
        await Promise.race([scene.whenReadyAsync(), new Promise((r) => setTimeout(r, 4000))]);
        scene.render();
        state.still = { t, steps, seed, alive: effect.alive, camera: { radius: camera.radius, target: camera.target.asArray() } };
    } else {
        // Fit once the effect has had 1 s to fill out; replay a finished effect.
        if (measured) fit(measured);
        else setTimeout(() => fit(boxOfPoints(effect.positions())), 1000);
        const timer = setInterval(() => {
            if (state.effect !== effect) return clearInterval(timer);
            if (effect.finished) effect.restart();
        }, 500);
    }
    state.ready = true;
}

function tagLine(c: LayerCard): string {
    const t = c.tags;
    const hint = t && c.roleHint && c.roleHint.role !== t.role ? [`<span class="tag" title="${esc(c.roleHint.why)}">code: ${c.roleHint.role}</span>`] : [];
    const parts = t ? [`<span class="tag role" title="${esc(t.evidence ?? "")}">${t.role}</span>`, ...hint, ...[t.style, ...t.colors, t.shape].filter(Boolean).map((x) => `<span class="tag">${x}</span>`)] : [];
    return parts.join("");
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Type a request: the dev server assembles it (vite-plugin.ts) and the page opens the result. */
function promptBox() {
    const box = document.createElement("form");
    box.className = "ask";
    box.innerHTML = `<h2>Make an effect</h2>
<textarea rows="3" placeholder="e.g. a big campfire with grey smoke and flying embers"></textarea>
<div class="row"><label>Self-fix rounds <select><option value="0">0 (assemble only)</option><option value="1">1</option><option value="2">2</option><option value="3">3</option></select></label><button type="submit">Assemble</button></div>
<pre class="log"></pre>`;
    const text = box.querySelector("textarea")!;
    const rounds = box.querySelector("select")!;
    const button = box.querySelector("button")!;
    const log = box.querySelector("pre")!;
    text.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            box.requestSubmit();
        }
    });
    box.onsubmit = async (e) => {
        e.preventDefault();
        const request = text.value.trim();
        if (!request) return;
        button.disabled = true;
        log.textContent = `Assembling… (each model call ~30–60 s${rounds.value !== "0" ? `, plus ${rounds.value} fix round(s)` : ""})\n`;
        try {
            const r = await fetch("/layerlib-api/assemble", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ request, rounds: Number(rounds.value) }) });
            const reader = r.body!.getReader();
            const dec = new TextDecoder();
            let all = "";
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                all += dec.decode(value, { stream: true });
                log.textContent = all.replace(/\n?@@(done|error).*$/s, "");
                log.scrollTop = log.scrollHeight;
            }
            const m = /@@done (\S+)/.exec(all);
            if (m) location.search = `?assembled=${encodeURIComponent(m[1])}`;
            else log.textContent += `\n${/@@error (.*)/.exec(all)?.[1] ?? "error"}`;
        } catch (err) {
            log.textContent += `\n${err instanceof Error ? err.message : String(err)}`;
        } finally {
            button.disabled = false;
        }
    };
    return box;
}

// ---- role review ---------------------------------------------------------------------------------------------------

const byPerson = (c: LayerCard) => c.review?.by === "person";
const byAi = (c: LayerCard) => c.review?.by === "ai";
const FILTERS = {
    all: { label: "All", keep: (_: LayerCard) => true },
    ai: { label: "AI settled", keep: byAi },
    person: { label: "Fixed by a person", keep: byPerson },
};
type Filter = keyof typeof FILTERS;
const FILTER_KEY = "layerlib.reviewFilter";
let filter: Filter = (() => {
    try {
        const f = localStorage.getItem(FILTER_KEY);
        return f && f in FILTERS ? (f as Filter) : "all";
    } catch {
        return "all";
    }
})();

/** Counts and the filter of the layer list. */
function reviewFilter(cards: LayerCard[], current: string | null): HTMLElement {
    const box = document.createElement("div");
    box.className = "review-filter";
    const tagged = cards.filter((c) => c.drawable && c.tags);
    const head = document.createElement("div");
    head.className = "t";
    head.textContent = `Roles set by the AI for ${tagged.length} layers; ${tagged.filter(byAi).length} layers where the tag and the code's reading disagreed, the AI reviewed and settled; ${tagged.filter(byPerson).length} layers fixed by a person.`;
    box.append(head);
    for (const [key, f] of Object.entries(FILTERS) as [Filter, (typeof FILTERS)[Filter]][]) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = `${f.label} (${cards.filter((c) => c.tags && f.keep(c)).length})`;
        b.className = key === filter ? "on" : "";
        b.onclick = () => {
            filter = key;
            try {
                localStorage.setItem(FILTER_KEY, key);
            } catch {
                // the filter is only a convenience
            }
            redraw(cards, current);
        };
        box.append(b);
    }
    return box;
}

/** Approve, fix or take back the role of one layer; the answer updates it and its copies. */
function reviewBar(c: LayerCard, cards: LayerCard[], current: string | null): HTMLElement {
    const bar = document.createElement("div");
    bar.className = "review";
    bar.onclick = (e) => e.stopPropagation();
    const r = c.review;
    const state = document.createElement("span");
    state.className = `state ${r ? r.status : "todo"}`;
    state.textContent = !r
        ? "AI set"
        : r.by === "ai"
          ? `AI settled${r.status === "fixed" ? ` (tag said ${r.modelRole})` : ""}`
          : r.status === "ok"
            ? "✓ confirmed by a person"
            : `✎ fixed by a person (AI: ${r.prior?.role ?? r.modelRole})`;
    state.className = `state ${r ? (r.by === "ai" ? "ai" : r.status) : "todo"}`;
    if (r?.note) state.title = r.note;
    const send = async (role: string | null) => {
        bar.classList.add("busy");
        try {
            const res = await fetch("/layerlib-api/review", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: c.id, role }) });
            const body = (await res.json()) as { cards?: LayerCard[]; error?: string };
            if (!res.ok || !body.cards) throw new Error(body.error ?? `HTTP ${res.status}`);
            for (const changed of body.cards) {
                const i = cards.findIndex((x) => x.id === changed.id);
                if (i >= 0) cards[i] = changed;
            }
            redraw(cards, current);
        } catch (e) {
            state.textContent = `error: ${(e as Error).message}`;
            state.className = "state error";
            bar.classList.remove("busy");
        }
    };
    const ok = document.createElement("button");
    ok.type = "button";
    ok.textContent = "✓ Correct";
    ok.title = `Role "${c.tags!.role}" is correct`;
    ok.disabled = r?.by === "person" && r.status === "ok";
    ok.onclick = () => send(c.tags!.role);
    const pick = document.createElement("select");
    pick.title = "Fix the role";
    pick.append(new Option("Fix role…", ""), ...ROLES.map((role) => new Option(role, role, false, false)));
    pick.onchange = () => pick.value && send(pick.value);
    bar.append(state, ok, pick);
    if (r?.by === "person") {
        const undo = document.createElement("button");
        undo.type = "button";
        undo.textContent = "↺";
        undo.title = `Drop the fix: back to the role the AI set (${r.prior?.role ?? r.modelRole})`;
        undo.onclick = () => send(null);
        bar.append(undo);
    }
    return bar;
}

/** Draws the list again where it was scrolled. */
function redraw(cards: LayerCard[], current: string | null) {
    const top = side.scrollTop;
    sidebar(cards, current).then(() => (side.scrollTop = top), (e) => console.error(e));
}

async function sidebar(cards: LayerCard[], current: string | null) {
    side.innerHTML = "";
    side.append(promptBox());
    let assembled: { name: string; request: string; round?: number; score?: number | null }[] = [];
    try {
        assembled = await json("/layerlib/assembled/index.json");
    } catch {
        // none yet
    }
    if (assembled.length) {
        const h = document.createElement("h2");
        h.textContent = "Assembled effects";
        side.append(h);
        for (const a of assembled) {
            const d = document.createElement("div");
            d.className = "assembled";
            const meta = [a.round ? `round ${a.round}` : "", a.score ? `${a.score}/10` : ""].filter(Boolean).join(" · ");
            d.innerHTML = `<b>${esc(a.name)}</b>${meta ? ` <span class="t">${meta}</span>` : ""}<br><span class="t">${esc(a.request)}</span>`;
            d.onclick = () => (location.search = `?assembled=${encodeURIComponent(a.name)}`);
            side.append(d);
        }
    }
    side.append(reviewFilter(cards, current));
    const bySource = new Map<string, LayerCard[]>();
    for (const c of cards.filter(FILTERS[filter].keep)) bySource.set(c.psId, [...(bySource.get(c.psId) ?? []), c]);
    for (const [psId, list] of bySource) {
        const h = document.createElement("h2");
        h.innerHTML = `${list[0].sourceName} <a>${psId} ▶</a>`;
        (h.querySelector("a") as HTMLAnchorElement).onclick = () => (location.search = `?ps=${psId}`);
        side.append(h);
        for (const c of list) {
            const d = document.createElement("div");
            d.className = `layer ${c.blend}${c.drawable ? "" : " off"}${c.id === current ? " on" : ""}`;
            const m = c.measure;
            d.innerHTML = `<span class="n">${c.objectName}</span><span class="t">${c.blend} · ${c.shader} · ${m.width}×${m.height} m · ${m.hue}${c.notes.length ? " · ⚠ " + c.notes.join("; ") : ""}</span><span>${tagLine(c)}</span>`;
            d.title = c.tags?.description ?? "";
            d.onclick = () => (location.search = `?layer=${c.id}`);
            if (c.tags) d.append(reviewBar(c, cards, current));
            side.append(d);
        }
    }
}

async function main() {
    const cards = await json<LayerCard[]>("/layerlib/cards.json").catch(() => [] as LayerCard[]);
    const layerId = params.get("layer");
    const psId = params.get("ps");
    const assembledName = params.get("assembled");
    // A result being checked by compare (expect.ts): a file this server serves, not listed.
    const assembledFile = params.get("file");
    if (!still) await sidebar(cards, layerId);
    if (layerId) {
        const c = cards.find((x) => x.id === layerId);
        if (!c) throw new Error(`no layer ${layerId} in cards.json`);
        const t = c.tags;
        const roleLines = t
            ? [
                  `role ${t.role}${c.review?.by === "person" ? ` (${c.review.status === "ok" ? "confirmed" : "fixed"} by a person)` : c.review?.by === "ai" ? " (AI settled after the tag and code disagreed)" : ""}`,
                  ...(c.review?.by === "ai" && c.review.note ? [`AI settled: ${c.review.note}`] : c.review?.prior?.note ? [`AI had settled ${c.review.prior.role}: ${c.review.prior.note}`] : []),
                  t.evidence ? `tag (${c.review?.modelRole ?? t.role}): ${t.evidence}` : "",
                  c.roleHint ? `code reads (${c.roleHint.role}): ${c.roleHint.why}` : "",
              ].filter(Boolean)
            : [];
        await show(cutLayer(await lib.bundle(c.psId), c.objectId, await lib.schema()), [`${c.sourceName} / ${c.objectName}  (${c.id})`, t?.description ?? "", ...roleLines].filter(Boolean).join("\n"), boxOf([{ card: c }]));
    } else if (psId) {
        const b = await lib.bundle(psId);
        await show(b, `${b.name}  (${psId}, original)`, boxOf(cards.filter((c) => c.psId === psId).map((card) => ({ card }))));
    } else if (assembledName || assembledFile) {
        if (assembledFile && !/^\/(layerlib\/runs|recipes\/playground)\/[\w./-]+\.json$/.test(assembledFile)) throw new Error(`file must be a .json under /layerlib/runs/ or /recipes/playground/: ${assembledFile}`);
        const a = await json<AssembledRecipe & { round?: number; changes?: string; missing?: string; review?: { score: number; problems: string[] } }>(assembledFile ?? `/layerlib/assembled/${encodeURIComponent(assembledName!)}.json`);
        const only = params.get("only")?.split(",").filter(Boolean);
        const keys = layerKeys(a.layers);
        const layers = a.layers.filter((l, i) => !only || only.includes(keys[i]) || only.includes(l.layerId));
        if (!layers.length) throw new Error(`no layer ${only?.join(", ")} in ${a.name}`);
        const parts = await assembledParts(lib, layers);
        const bundle = composeLayers(a.name, parts, await lib.schema());
        const box = placedBox(
            parts.map(({ placement: l, pack }) => {
                const card = cards.find((c) => c.psId === l.psId && c.objectId === l.objectId);
                return { measure: pack ? pack.measure : card?.drawable ? visibleMeasure(card.measure, card) : undefined, scale: l.scale, offset: l.offset };
            })
        );
        await show(bundle, `${a.name}: "${a.request}"\n${a.summary}\n` + layers.map((l) => `· ${l.layerId}${l.edit ? ` (edited r${l.edit.rev})` : ""} ×${l.scale ?? 1}${l.tune && !l.edit ? ` (${tuneText(l.tune)})` : ""}: ${l.why}`).join("\n") +
            (a.round ? `\nRound ${a.round}: ${a.changes ?? ""}` : "") +
            (a.review ? `\nModel self-score ${a.review.score}/10 (for reference only): ${a.review.problems.join(" · ")}` : "") +
            (a.missing ? `\nMissing: ${a.missing}` : ""), box ? { lo: Vector3.FromArray(box.lo), hi: Vector3.FromArray(box.hi) } : null);
    } else {
        info.textContent = "Pick a layer, a source effect or an assembled effect in the left column.";
        state.ready = true;
    }
}

main().catch((e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    state.errors.push(msg);
    info.innerHTML = `<div class="error">${msg}</div>`;
    console.error(e);
});
