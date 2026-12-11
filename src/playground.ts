// Prompt playground panel. One way to ask: Vibe. A request becomes layers picked from the layer library (effects the
// team likes, cut into layers and tagged: src/layerlib) and placed; the model never writes a recipe here.
// Turns are kept per session on disk (evals/playground/); with "Remember history", a follow-up changes the effect on screen.
// Older sessions may hold turns of the removed recipe modes: they are shown, and can be opened, but not continued.
// The layer list shows or solos emitters of a recipe on screen (preview only: the recipe is not changed). For an
// assembled effect it lists its layers: "Edit" opens that layer's own chat (a tab above the messages) and the layer
// view (the layer alone beside the whole effect, src/main.ts); a request there changes only that layer
// (src/layerlib/edit-turn.ts). "Hide" takes a layer out of the whole view, "Undo" takes its edit back, and
// "Before / After" shows the effect before the layer's last edit. "+ Add layer" picks a layer from the library (search,
// role, scale) and adds it to the effect (a layer-add turn, code only); "Remove" takes a layer out (layer-remove); that
// turn stays in the effect's chat, where Before / After shows the effect with and without the layer.
// References: pictures or a video can go with a request (📎, paste or drop on the composer). The page shrinks a
// picture and samples a video into frames (no upload of the video itself), stores them in the session when the
// request is sent, and the turn reads them (src/layerlib/reference.ts; a layer edit's agent sees them).
// Layout: "Chat" (session picker, turns) above "New prompt" (request, history option; always visible); "Layers in
// preview" bottom right. API: src/harness/playground-plugin.ts. Not shown in still mode (?t=), so screenshots stay
// the same.
import type { PlaygroundTurn, RefMeta } from "./harness/playground-store";
import type { ParticleRecipe } from "./recipe";
import { layerKeys } from "./layerlib/layers";
import type { AssembledLayers, LayerCard } from "./layerlib/types";

interface Session {
    id: string;
    createdAt: string;
    turns: PlaygroundTurn[];
}
interface SessionSummary {
    id: string;
    createdAt: string;
    turns: number;
    title: string;
}
interface Saved {
    session?: string;
    draft?: string;
    history?: boolean;
    open?: boolean;
    /** Folded sections. */
    historyOpen?: boolean;
    layersOpen?: boolean;
    /** The model picked for the next turns ("" or none: each step's default) and its reasoning effort. */
    model?: string;
    effort?: string;
}
/** A model Codex offers this account (playground-plugin.ts CodexModel). */
interface CodexModel {
    slug: string;
    name: string;
    description: string;
    efforts: string[];
    defaultEffort: string;
}

const API = "/api/playground";
const STORE = "particle-ai.playground";
/** Labels of turn kinds the panel no longer makes (older sessions). */
const LEGACY_LABEL: Record<string, string> = { recipe: "whole effect (removed)", plan: "layer plan (removed)", build: "from plan (removed)", layer: "layer edit (removed)" };
/** Turn kinds whose result is an effect a next turn builds on (playground-store.ts EFFECT_KINDS). */
const EFFECT_KINDS = ["assemble", "layer-edit", "layer-revert", "layer-add", "layer-remove"];

async function api<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${API}${path}`, { headers: { "content-type": "application/json" }, ...init });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
    return body as T;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    Object.assign(node, props);
    node.append(...children);
    return node;
}

function saved(): Saved {
    try {
        return JSON.parse(localStorage.getItem(STORE) ?? "{}");
    } catch {
        return {};
    }
}
function save(patch: Saved) {
    localStorage.setItem(STORE, JSON.stringify({ ...saved(), ...patch }));
}

function previewUrl(session: string, previewName: string) {
    const p = new URLSearchParams(location.search);
    p.set("recipe", previewName);
    p.set("session", session);
    return `${location.pathname}?${p}`;
}

/** A reference picked in the composer, not stored yet: its pictures as data URLs (PNG or JPEG). */
interface PendingRef {
    kind: "image" | "video";
    name: string;
    files: string[];
    durationSec?: number;
    frameTimes?: number[];
}
const MAX_REFS = 6;
/** Longest side of a picture sent to the model, and of a video frame. */
const PICTURE_PX = 1600;
const FRAME_PX = 1024;
/** Frames taken from a video: evenly over its length, at most this many. */
const VIDEO_FRAMES = 8;

/** Draws a picture or a video frame at most `max` px on its long side; PNG when it may have transparency. */
function encode(source: CanvasImageSource, w: number, h: number, max: number, png: boolean): string {
    const k = Math.min(1, max / Math.max(w, h));
    const canvas = el("canvas", { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) });
    canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
    return png ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", 0.88);
}

async function readPicture(file: File): Promise<PendingRef> {
    const bitmap = await createImageBitmap(file).catch(() => {
        throw new Error(`Could not open image ${file.name}`);
    });
    const png = /png|gif|webp/.test(file.type);
    const data = encode(bitmap, bitmap.width, bitmap.height, PICTURE_PX, png);
    bitmap.close();
    return { kind: "image", name: file.name || "pasted image", files: [data] };
}

async function readVideo(file: File): Promise<PendingRef> {
    const url = URL.createObjectURL(file);
    const video = el("video", { muted: true, preload: "auto", playsInline: true, src: url });
    const once = (event: string) =>
        new Promise<void>((done, failed) => {
            const ok = () => (video.removeEventListener("error", bad), done());
            const bad = () => (video.removeEventListener(event, ok), failed(new Error(`The browser could not open video ${file.name}: export it again as MP4 (H.264) or WebM`)));
            video.addEventListener(event, ok, { once: true });
            video.addEventListener("error", bad, { once: true });
        });
    try {
        await once("loadeddata");
        let duration = video.duration;
        if (!Number.isFinite(duration)) {
            // Some WebM files give no length until the end is reached.
            video.currentTime = 1e9;
            await once("seeked");
            duration = video.currentTime;
        }
        if (!(duration > 0) || !video.videoWidth) throw new Error(`Video ${file.name} has no picture`);
        const count = Math.max(2, Math.min(VIDEO_FRAMES, Math.ceil(duration * 4)));
        const files: string[] = [];
        const frameTimes: number[] = [];
        for (let i = 0; i < count; i++) {
            const t = (duration * (i + 0.5)) / count;
            video.currentTime = t;
            await once("seeked");
            files.push(encode(video, video.videoWidth, video.videoHeight, FRAME_PX, false));
            frameTimes.push(Math.round(t * 100) / 100);
        }
        return { kind: "video", name: file.name || "pasted video", files, durationSec: Math.round(duration * 100) / 100, frameTimes };
    } finally {
        video.removeAttribute("src");
        video.load();
        URL.revokeObjectURL(url);
    }
}

const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const seconds = (ms: number) => `${(ms / 1000).toFixed(0)} s`;

/** What the page does for an assembled effect on screen (src/main.ts playLayers). */
export interface AssembledView {
    /** The layer in the layer view when the page loaded (from layer=), or null. */
    focus: string | null;
    /** Opens the layer view on this layer (null closes it). */
    setFocus(key: string | null): Promise<void>;
    /** Layers left out of the whole view. */
    setHidden(keys: string[]): Promise<void>;
    /** Plays another turn's effect in both views without leaving this one (Before / After); label "" for this one. */
    setVersion(previewName: string, label: string): Promise<void>;
}

export interface Playground {
    /** The recipe on screen; `show` plays only the given emitter ids (preview only). */
    setRecipe(recipe: ParticleRecipe, show: (ids: string[]) => Promise<void>): void;
    /** The assembled effect on screen and how to change its views. */
    setAssembled(recipe: AssembledLayers, view: AssembledView): void;
}

export function mountPlayground(currentRecipe: string): Playground {
    const params = new URLSearchParams(location.search);
    const state = saved();
    let sessionId = params.get("session") ?? state.session ?? "";
    let session: Session | null = null;
    let recipe: ParticleRecipe | null = null;
    let show: ((ids: string[]) => Promise<void>) | null = null;
    let visible = new Set<string>();
    let assembled: AssembledLayers | null = null;
    let view: AssembledView | null = null;
    let cards: LayerCard[] = [];
    /** The chat on show: "" the whole effect, else a layer's key. */
    let chat = "";
    let hidden = new Set<string>();
    /** Before / After: the base turn's effect is on show instead of this one. */
    let showingBefore = false;
    let layersBusy = "";
    let renderedTabs = "";
    let renderedHead = "";
    let poll = 0;
    /** Details opened or closed by hand in this page (key: session.turn). */
    const turnOpen = new Map<string, boolean>();
    /** Session and turn count of the last render, to scroll to the newest turn when one arrives. */
    let renderedTurns = "";
    /** References picked for the next request. */
    let pending: PendingRef[] = [];
    let reading = 0;

    /** The turn whose effect is on screen, when it belongs to the open session. */
    const viewedTurn = (): number | undefined => {
        const m = /^playground\/(s-[^/]+)\/t(\d+)$/.exec(currentRecipe);
        return m && m[1] === sessionId ? Number(m[2]) : undefined;
    };

    /** A card with a title bar; foldable cards keep their open state in localStorage. */
    const card = (className: string, fold?: "historyOpen" | "layersOpen") => {
        const caret = el("span", { className: "pg-caret" });
        const title = el("span", { className: "pg-card-title" });
        const extra = el("span", { className: "pg-card-extra" });
        const titleBox = fold ? el("button", { type: "button", className: "pg-fold" }, caret, title) : el("span", { className: "pg-fold" }, title);
        const head = el("div", { className: "pg-card-head" }, titleBox, extra);
        const content = el("div", { className: "pg-card-body" });
        const root = el("div", { className: `pg-card ${className}` }, head, content);
        if (fold) {
            const setOpen = (open: boolean) => {
                root.classList.toggle("closed", !open);
                caret.textContent = open ? "▾" : "▸";
            };
            setOpen(state[fold] ?? true);
            titleBox.onclick = () => {
                const open = root.classList.contains("closed");
                setOpen(open);
                save({ [fold]: open });
            };
        }
        return { root, title, extra, content };
    };

    const sessionSelect = el("select", { title: "Prompt session (saved in evals/playground/)" });
    const newButton = el("button", { textContent: "＋", type: "button", title: "New session (empty context)" });
    const deleteButton = el("button", { textContent: "🗑", type: "button", title: "Delete the selected session (turns, model output, preview effects)" });
    const pruneButton = el("button", { textContent: "Clean up", type: "button", title: "Delete every other session, keep the selected one" });
    let sessionCount = 0;
    const historyCard = card("pg-history", "historyOpen");
    historyCard.title.textContent = "Chat";
    const turnsList = el("div", { className: "pg-turns" });
    // The session's id (and the turn on screen), to paste into a chat with Claude so it knows which prompt is meant.
    const idBox = el("input", { className: "pg-session-id", readOnly: true, placeholder: "no session selected", title: "Session ID (and the turn on screen): paste it to Claude to talk about this prompt" });
    const copyButton = el("button", { textContent: "Copy ID", type: "button", title: "Copy the session ID (and the turn on screen)" });
    idBox.onfocus = () => idBox.select();
    copyButton.onclick = async () => {
        if (!idBox.value) return;
        try {
            await navigator.clipboard.writeText(idBox.value);
        } catch {
            idBox.select();
            document.execCommand("copy");
        }
        copyButton.textContent = "Copied ✓";
        setTimeout(() => (copyButton.textContent = "Copy ID"), 1500);
    };
    const chatTabs = el("div", { className: "pg-tabs" });
    historyCard.content.append(el("div", { className: "pg-session" }, sessionSelect, newButton, deleteButton, pruneButton, idBox, copyButton), chatTabs, turnsList);

    const layersCard = card("pg-layers", "layersOpen");

    const history = el("input", { type: "checkbox", checked: state.history ?? true });
    const historyLabel = el("label", { className: "pg-option", title: "Send the earlier requests and the effect on screen along, to keep editing it" }, history, el("span", { textContent: "Remember history" }));
    const contextNote = el("span", { className: "pg-note pg-context" });
    const input = el("textarea", { rows: 3, value: state.draft ?? "", placeholder: "Describe the effect, or what to change…" });
    const sendButton = el("button", { textContent: "Send", type: "button", className: "pg-primary", title: "Enter to send, Shift+Enter for a new line" });
    const status = el("div", { className: "pg-status" });
    const fileInput = el("input", { type: "file", accept: "image/*,video/*", multiple: true, hidden: true });
    const attachButton = el("button", { type: "button", className: "pg-attach-button", textContent: "📎", title: "Attach reference pictures or a video (or paste / drag and drop here)" });
    const attachList = el("div", { className: "pg-attach" });
    const DEFAULT_MODEL_TITLE = "Each step uses its own default model (layer picking, tuning, reading references, layer-edit agent); the turn's actual models are in Details";
    const modelSelect = el("select", { className: "pg-model-select", title: DEFAULT_MODEL_TITLE });
    const effortSelect = el("select", { className: "pg-effort-select", title: "Reasoning effort" });
    /** Filled from /api/playground/models; empty until it answers (only "Default" then). */
    let models: CodexModel[] = [];
    const modelRow = el("div", { className: "pg-row pg-model" }, el("span", { className: "pg-note", textContent: "Model" }), modelSelect, effortSelect);
    const composerCard = card("pg-composer");
    composerCard.title.textContent = "New prompt";
    composerCard.content.append(input, attachList, modelRow, el("div", { className: "pg-row" }, attachButton, fileInput, historyLabel, contextNote, sendButton), status);

    const toggle = el("button", { type: "button", className: "pg-toggle", title: "Show/hide the prompt panels" });
    const body = el("div", { className: "pg-body" }, historyCard.root, composerCard.root);
    const panel = el("div", { id: "playground" }, toggle, body);
    const layersDock = el("div", { id: "pg-layers-dock" }, layersCard.root);
    document.body.append(panel, layersDock);
    // Below this width the sidebar covers the window, so the layers card goes inside it; keep in step with index.html.
    const narrow = matchMedia("(max-width: 759px)");
    const placeLayers = () => (narrow.matches ? body.insertBefore(layersCard.root, composerCard.root) : layersDock.append(layersCard.root));
    placeLayers();
    narrow.addEventListener("change", placeLayers);

    const setOpen = (open: boolean) => {
        panel.classList.toggle("open", open);
        layersDock.classList.toggle("open", open);
        toggle.textContent = open ? "‹ Hide chat" : "Chat ›";
        // The preview takes the width the sidebar leaves (index.html): let the renderer size its canvas again.
        document.body.classList.toggle("pg-open", open);
        window.dispatchEvent(new Event("resize"));
        save({ open });
    };
    setOpen(state.open ?? true);
    toggle.onclick = () => setOpen(!panel.classList.contains("open"));

    const running = () => session?.turns.find((t) => t.status === "running");
    const showError = (e: unknown) => (status.textContent = (e as Error).message);

    // ---- references for the next request -------------------------------------------------------------------------

    function renderPending() {
        attachList.replaceChildren();
        attachList.style.display = pending.length || reading ? "" : "none";
        pending.forEach((p, i) => {
            const remove = el("button", { type: "button", className: "pg-attach-remove", textContent: "×", title: "Remove this reference" });
            remove.onclick = () => ((pending = pending.filter((_, j) => j !== i)), renderPending());
            const label = p.kind === "video" ? `▶ ${p.durationSec ?? "?"} s · ${p.files.length} frames` : "image";
            attachList.append(
                el(
                    "div",
                    { className: "pg-attach-item", title: p.name },
                    el("img", { src: p.files[0], alt: p.name }),
                    el("span", { className: "pg-attach-label", textContent: label }),
                    remove
                )
            );
        });
        if (reading) attachList.append(el("span", { className: "pg-note", textContent: `reading ${reading} file(s)…` }));
    }

    async function addFiles(list: ArrayLike<File>) {
        const files = Array.from(list).filter((f) => /^(image|video)\//.test(f.type));
        if (!files.length) return false;
        const room = MAX_REFS - pending.length - reading;
        if (room <= 0) {
            status.textContent = `At most ${MAX_REFS} references per send.`;
            return true;
        }
        if (files.length > room) status.textContent = `At most ${MAX_REFS} references: dropped ${files.length - room} file(s).`;
        const take = files.slice(0, room);
        reading += take.length;
        renderPending();
        for (const f of take) {
            try {
                pending.push(await (f.type.startsWith("video/") ? readVideo(f) : readPicture(f)));
            } catch (e) {
                showError(e);
            } finally {
                reading--;
                renderPending();
            }
        }
        return true;
    }

    /** Stores the picked references in the session; returns their ids. */
    async function uploadPending(): Promise<string[]> {
        const ids: string[] = [];
        for (const [i, p] of pending.entries()) {
            status.textContent = `Sending reference ${i + 1}/${pending.length}…`;
            const meta = await api<RefMeta>(`/sessions/${sessionId}/refs`, { method: "POST", body: JSON.stringify(p) });
            ids.push(meta.id);
        }
        return ids;
    }

    attachButton.onclick = () => fileInput.click();
    fileInput.onchange = () => {
        const files = Array.from(fileInput.files ?? []);
        fileInput.value = "";
        addFiles(files).catch(showError);
    };
    input.addEventListener("paste", (e) => {
        const files = Array.from(e.clipboardData?.files ?? []);
        if (files.some((f) => /^(image|video)\//.test(f.type))) {
            e.preventDefault();
            addFiles(files).catch(showError);
        }
    });
    const composer = composerCard.root;
    const dragging = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
    composer.addEventListener("dragover", (e) => {
        if (!dragging(e)) return;
        e.preventDefault();
        composer.classList.add("pg-drop");
    });
    composer.addEventListener("dragleave", (e) => {
        if (!composer.contains(e.relatedTarget as Node | null)) composer.classList.remove("pg-drop");
    });
    composer.addEventListener("drop", (e) => {
        composer.classList.remove("pg-drop");
        if (!dragging(e)) return;
        e.preventDefault();
        addFiles(e.dataTransfer!.files).catch(showError);
    });
    renderPending();

    /** A turn's references in its message: pictures, a video as a strip of its frames; each opens full size. */
    function refThumbs(sid: string, refs: RefMeta[]): HTMLElement {
        const box = el("div", { className: "pg-msg-refs" });
        for (const r of refs) {
            const url = (f: string) => `${API}/sessions/${sid}/refs/${r.id}/${f}`;
            const shown = r.kind === "video" ? r.files.filter((_, i) => i % Math.ceil(r.files.length / 4) === 0) : r.files;
            const item = el("div", { className: `pg-msg-ref ${r.kind}`, title: r.kind === "video" ? `${r.name} · ${r.durationSec ?? "?"} s · ${r.files.length} khung` : r.name });
            shown.forEach((f) => item.append(el("a", { href: url(f), target: "_blank", rel: "noopener" }, el("img", { src: url(f), alt: r.name, loading: "lazy" }))));
            if (r.kind === "video") item.append(el("span", { className: "pg-attach-label", textContent: `▶ ${r.durationSec ?? "?"} s` }));
            box.append(item);
        }
        return box;
    }

    // ---- layers of the recipe on screen -------------------------------------------------------------------------

    async function applyVisible() {
        if (!recipe || !show) return;
        await show(recipe.emitters.map((e) => e.id).filter((id) => visible.has(id)));
        renderLayers();
    }

    function renderLayers() {
        if (assembled) return renderAssembledLayers();
        const { root, title, extra, content } = layersCard;
        content.replaceChildren();
        extra.replaceChildren();
        root.style.display = recipe ? "" : "none";
        if (!recipe) return;
        const r = recipe;
        title.textContent = `Layers in preview · ${visible.size}/${r.emitters.length}`;
        if (visible.size !== r.emitters.length) {
            const all = el("button", { type: "button", textContent: "Show all", className: "pg-small" });
            all.onclick = () => ((visible = new Set(r.emitters.map((e) => e.id))), applyVisible().catch(showError));
            extra.append(all);
        } else {
            extra.append(el("span", { className: "pg-note", textContent: "toggling only changes the preview" }));
        }
        for (const e of r.emitters) {
            const box = el("input", { type: "checkbox", checked: visible.has(e.id), title: "Show this layer in the preview" });
            box.onchange = () => {
                if (box.checked) visible.add(e.id);
                else if (visible.size > 1) visible.delete(e.id);
                else box.checked = true; // keep at least one layer playing
                applyVisible().catch(showError);
            };
            const solo = el("button", { type: "button", textContent: "solo", className: "pg-small", title: "Show only this layer" });
            solo.onclick = () => ((visible = new Set([e.id])), applyVisible().catch(showError));
            const emission = [e.burst ? `burst ${e.burst.count.join("–")}` : "", e.ratePerSec ? `${e.ratePerSec}/s` : ""].filter(Boolean).join(" + ");
            const full = `${e.render.blend} · ${emission} · lives ${e.lifetimeSec.join("–")} s · from ${e.startSec} s`;
            content.append(
                el(
                    "div",
                    { className: `pg-layer${visible.has(e.id) ? "" : " off"}`, title: `${e.id}: ${full}` },
                    el("label", {}, box, el("span", { className: "pg-layer-id", textContent: e.id })),
                    el("span", { className: "pg-note", textContent: `${e.render.blend} · ${emission}` }),
                    solo
                )
            );
        }
    }

    // ---- layers of an assembled effect ---------------------------------------------------------------------------

    const keysOf = () => (assembled ? layerKeys(assembled.layers) : []);
    const cardOf = (i: number) => {
        const l = assembled?.layers[i];
        return l ? cards.find((c) => c.psId === l.psId && c.objectId === l.objectId) : undefined;
    };
    /** A layer's name in the chat: its role and object ("smoke · Smoke_Dark"). */
    const layerName = (key: string) => {
        const i = keysOf().indexOf(key);
        const c = i >= 0 ? cardOf(i) : undefined;
        return c ? `${c.tags?.role ?? "?"} · ${c.objectName}` : key;
    };

    async function openChat(key: string) {
        chat = key;
        showingBefore = false;
        renderAll();
        await view?.setFocus(key || null);
        input.focus();
    }

    async function revert(key: string) {
        if (!sessionId || running()) return;
        const base = baseForNext();
        if (base === undefined) return;
        if (!confirm(`Drop every edit of layer ${layerName(key)}?\nThe layer goes back to its original in the library (earlier turns stay in the chat).`)) return;
        await api(`/sessions/${sessionId}/turns`, { method: "POST", body: JSON.stringify({ kind: "layer-revert", layerKey: key, baseTurn: base }) });
        await refresh();
    }

    // ---- adding a layer from the library ------------------------------------------------------------------------

    /** The picker is open. Its inputs live across renders, so typing in them is not lost when the card is drawn again. */
    let adding = false;
    const addSearch = el("input", { type: "text", placeholder: "Search: name, source, colour, description…" });
    const addRole = el("select", { title: "Layer role" });
    const addScale = el("input", {
        type: "number",
        min: "0.05",
        max: "20",
        step: "0.05",
        placeholder: "auto",
        className: "pg-add-scale",
        title: "Scale of the added layer. Empty: as a layer from the same source in the effect, else the median scale of the layers",
    });
    const addList = el("div", { className: "pg-add-list" });
    const addBox = el("div", { className: "pg-add" }, el("div", { className: "pg-add-filters" }, addSearch, addRole, el("span", { className: "pg-note", textContent: "×" }), addScale), addList);
    for (const input of [addSearch, addRole, addScale]) input.onkeydown = (e) => e.stopPropagation(); // not the camera
    addSearch.oninput = () => renderAddList();
    addRole.onchange = () => renderAddList();

    /** Library layers the engine draws and the tag step named. */
    const addable = () => cards.filter((c) => c.drawable && c.tags);

    function renderAddList() {
        const list = addable();
        const roles = [...new Set(list.map((c) => c.tags!.role))].sort();
        if (addRole.options.length !== roles.length + 1) {
            const picked = addRole.value;
            addRole.replaceChildren(el("option", { value: "", textContent: "All roles" }), ...roles.map((r) => el("option", { value: r, textContent: r })));
            addRole.value = roles.includes(picked) ? picked : "";
        }
        const q = addSearch.value.trim().toLowerCase();
        const text = (c: LayerCard) => [c.id, c.objectName, c.sourceName, c.blend, c.tags!.role, c.tags!.style, c.tags!.description, ...c.tags!.colors, ...c.tags!.keywords].join(" ").toLowerCase();
        const hits = list.filter((c) => (!addRole.value || c.tags!.role === addRole.value) && (!q || q.split(/\s+/).every((w) => text(c).includes(w))));
        const inEffect = new Set(assembled?.layers.map((l) => l.layerId));
        const blocked = !!running() || baseForNext() === undefined;
        const MAX = 80;
        addList.replaceChildren();
        if (!list.length) addList.append(el("div", { className: "pg-note", textContent: cards.length ? "The library has no tagged layers yet." : "Could not read the layer library (cards.json)." }));
        else if (!hits.length) addList.append(el("div", { className: "pg-note", textContent: "No layer matches." }));
        for (const c of hits.slice(0, MAX)) {
            const add = el("button", { type: "button", textContent: "Add", className: "pg-small", disabled: blocked, title: blocked ? "Wait for the running turn to finish" : "Add this layer to the effect (a new turn)" });
            add.onclick = () => addFromLibrary(c).catch(showError);
            const note = [c.objectName, c.sourceName, c.blend, c.tags!.colors.join("/"), inEffect.has(c.id) ? "already in" : ""].filter(Boolean).join(" · ");
            addList.append(
                el(
                    "div",
                    { className: "pg-layer", title: `${c.id}\n${c.tags!.description}\n${c.tags!.style} · ${c.emission}` },
                    el("span", { className: "pg-layer-id", textContent: c.tags!.role }),
                    el("span", { className: "pg-note", textContent: note }),
                    add
                )
            );
        }
        if (hits.length > MAX) addList.append(el("div", { className: "pg-note", textContent: `…and ${hits.length - MAX} more layers: narrow the filter to see them.` }));
    }

    async function addFromLibrary(c: LayerCard) {
        if (!sessionId || running()) return;
        const base = baseForNext();
        if (base === undefined) throw new Error("No effect to add a layer to yet.");
        const raw = addScale.value.trim();
        const scale = raw ? Number(raw) : undefined;
        if (scale !== undefined && !(scale > 0 && scale <= 20)) throw new Error("Scale must be greater than 0 and at most 20.");
        const payload = { kind: "layer-add", layerId: c.id, request: `${c.tags?.role ?? "?"} · ${c.objectName}`, baseTurn: base, ...(scale !== undefined ? { scale } : {}) };
        await api(`/sessions/${sessionId}/turns`, { method: "POST", body: JSON.stringify(payload) });
        adding = false;
        status.textContent = "";
        await refresh();
        renderLayers();
    }

    async function removeFromEffect(key: string) {
        if (!sessionId || running() || keysOf().length < 2) return;
        const base = baseForNext();
        if (base === undefined) return;
        if (!confirm(`Remove layer ${layerName(key)} from the effect?\nThis makes a new turn: the previous effect stays in the chat (Before / After to compare, View to go back).`)) return;
        await api(`/sessions/${sessionId}/turns`, { method: "POST", body: JSON.stringify({ kind: "layer-remove", layerKey: key, request: layerName(key), baseTurn: base }) });
        await refresh();
    }

    function renderAssembledLayers() {
        const { root, title, extra, content } = layersCard;
        content.replaceChildren();
        extra.replaceChildren();
        root.style.display = "";
        const a = assembled!;
        const keys = keysOf();
        title.textContent = `Effect layers · ${a.layers.length - hidden.size}/${a.layers.length}`;
        const addButton = el("button", { type: "button", textContent: adding ? "Close" : "+ Add layer", className: `pg-small${adding ? " on" : ""}`, title: "Add a layer from the library to the effect" });
        addButton.onclick = () => {
            adding = !adding;
            renderLayers();
            if (adding) addSearch.focus();
        };
        extra.append(el("span", { className: "pg-note", textContent: "Edit: a chat for that layer alone " }), addButton);
        if (adding) {
            renderAddList();
            content.append(addBox);
        }
        a.layers.forEach((l, i) => {
            const key = keys[i];
            const c = cardOf(i);
            const box = el("input", { type: "checkbox", checked: !hidden.has(key), title: "Show this layer in the whole-effect view" });
            box.onchange = () => {
                if (box.checked) hidden.delete(key);
                else if (hidden.size < a.layers.length - 1) hidden.add(key);
                else box.checked = true;
                view?.setHidden([...hidden]).catch(showError);
                renderLayers();
            };
            const edit = el("button", { type: "button", textContent: chat === key ? "editing" : "Edit", className: `pg-small${chat === key ? " on" : ""}`, title: "A chat for this layer alone; shows the layer by itself beside the effect" });
            edit.onclick = () => openChat(chat === key ? "" : key).catch(showError);
            const remove = el("button", { type: "button", textContent: "Remove", className: "pg-small", title: "Remove this layer from the effect (a new turn)" });
            remove.onclick = () => removeFromEffect(key).catch(showError);
            remove.disabled = !!running() || a.layers.length < 2;
            const actions = el("span", { className: "pg-layer-actions" }, edit, remove);
            if (l.edit) {
                const undo = el("button", { type: "button", textContent: "Undo", className: "pg-small", title: "Drop every edit of this layer" });
                undo.onclick = () => revert(key).catch(showError);
                undo.disabled = !!running();
                actions.prepend(undo);
            }
            const note = [c ? c.sourceName : l.psId, `×${l.scale ?? 1}`, l.edit ? `edited r${l.edit.rev}` : ""].filter(Boolean).join(" · ");
            content.append(
                el(
                    "div",
                    { className: `pg-layer${hidden.has(key) ? " off" : ""}${chat === key ? " focus" : ""}`, title: `${key}${l.edit ? `\n${l.edit.summary}` : ""}\n${l.why}` },
                    el("label", {}, box, el("span", { className: "pg-layer-id", textContent: c?.tags?.role ?? "?" })),
                    el("span", { className: "pg-note", textContent: `${c?.objectName ?? key} · ${note}` }),
                    actions
                )
            );
        });
    }

    function renderTabs() {
        const withTurns = new Set((session?.turns ?? []).map((t) => t.layerKey).filter(Boolean));
        const sig = `${!!assembled}|${chat}|${[...withTurns].join(",")}|${cards.length}`;
        if (sig === renderedTabs) return;
        renderedTabs = sig;
        chatTabs.replaceChildren();
        chatTabs.style.display = assembled ? "" : "none";
        if (!assembled) return;
        const tab = (key: string, text: string) => {
            const b = el("button", { type: "button", className: `pg-tab${chat === key ? " on" : ""}`, textContent: text, title: key || "Chat for the whole effect" });
            b.onclick = () => openChat(key).catch(showError);
            return b;
        };
        chatTabs.append(tab("", "Whole effect"));
        for (const key of keysOf()) if (key === chat || withTurns.has(key)) chatTabs.append(tab(key, layerName(key)));
        if (chat) {
            const close = el("button", { type: "button", className: "pg-tab close", textContent: "×", title: "Close the layer chat (back to the whole-effect chat)" });
            close.onclick = () => openChat("").catch(showError);
            chatTabs.append(close);
        }
    }

    /** Before / After: when the effect on screen came from an edit of the open layer, its base turn is "before". */
    function beforeAfter(): HTMLElement | "" {
        const onScreen = viewedTurn();
        const t = session?.turns.find((x) => x.n === onScreen);
        if (!t || !EFFECT_KINDS.includes(t.kind) || t.kind === "assemble" || t.baseTurn === undefined) return "";
        if (chat ? t.layerKey !== chat || t.kind === "layer-remove" : t.kind !== "layer-remove") return "";
        const base = session!.turns.find((x) => x.n === t.baseTurn);
        const name = base?.result?.previewName;
        if (!name) return "";
        const b = el("button", { type: "button", className: `pg-small${showingBefore ? " on" : ""}`, textContent: showingBefore ? `After (#${t.n}) ▶` : `◀ Before (#${base!.n})`, title: chat ? "View the effect before / after this layer edit" : "View the effect before / after removing the layer" });
        b.onclick = async () => {
            showingBefore = !showingBefore;
            renderTurns();
            await view?.setVersion(showingBefore ? name : t.result!.previewName!, showingBefore ? `before (#${base!.n})` : "").catch(showError);
        };
        return b;
    }

    function renderAll() {
        renderLayers();
        renderTabs();
        renderTurns();
        renderControls();
    }

    // ---- turns ---------------------------------------------------------------------------------------------------

    /** The effect a follow-up changes: the one on screen when it is an effect turn of this session, else the latest. */
    function baseForNext(): number | undefined {
        const ok = (t: PlaygroundTurn) => t.status === "done" && EFFECT_KINDS.includes(t.kind) && !!t.result?.valid;
        const viewed = viewedTurn();
        if (viewed && session?.turns.some((t) => t.n === viewed && ok(t))) return viewed;
        return [...(session?.turns ?? [])].reverse().find(ok)?.n;
    }

    function renderContextNote() {
        const base = baseForNext();
        if (chat) {
            contextNote.textContent = base ? `edits only layer ${layerName(chat)} of #${base}` : "no effect yet";
            input.placeholder = `Request for layer ${layerName(chat)}: colour, motion, new texture, shader… (only this layer changes)`;
        } else {
            contextNote.textContent = history.checked && base ? `continues #${base}` : "new effect";
            input.placeholder = "Describe the effect, or what to change…";
        }
        historyLabel.style.display = chat ? "none" : "";
    }

    /** The model picker: "Default", then what Codex offers; the effort list follows the model. */
    function renderModels() {
        const picked = models.find((m) => m.slug === state.model);
        modelSelect.replaceChildren(
            el("option", { value: "", textContent: "Default" }),
            ...models.map((m) => el("option", { value: m.slug, textContent: m.name, title: m.description }))
        );
        modelSelect.value = picked?.slug ?? "";
        modelSelect.title = picked ? `${picked.name}: ${picked.description}` : DEFAULT_MODEL_TITLE;
        effortSelect.replaceChildren(...(picked?.efforts ?? []).map((e) => el("option", { value: e, textContent: e })));
        effortSelect.value = picked && state.effort && picked.efforts.includes(state.effort) ? state.effort : (picked?.defaultEffort ?? "");
        effortSelect.style.display = picked ? "" : "none";
    }

    /** What the next turn sends as its model (none: each step's default). */
    const chosenModel = () => (modelSelect.value ? { model: modelSelect.value, reasoningEffort: effortSelect.value } : undefined);

    function badge(t: PlaygroundTurn) {
        const r = t.result;
        if (t.status === "running") return { cls: "run", text: `running ${seconds(Date.now() - Date.parse(t.createdAt))}` };
        if (t.status !== "done") return { cls: "bad", text: t.status === "failed" ? "runner error" : t.status === "stopped" ? "stopped" : "interrupted" };
        if (r?.valid) return { cls: "ok", text: "valid" };
        return { cls: "bad", text: r?.parseError ? "no JSON" : `${r?.errors.length ?? 0} errors` };
    }

    /** The chat: each turn is the user's message on the right and the answer on the left. */
    function renderTurns() {
        const content = turnsList;
        content.replaceChildren();
        const onScreen = viewedTurn();
        idBox.value = session ? `${session.id}${onScreen ? ` #${onScreen}` : ""}` : "";
        copyButton.disabled = !session;
        // Drawn again only when it changes, so the Before / After button is not swapped under the pointer while polling.
        const headSig = `${chat}|${onScreen}|${showingBefore}|${session?.turns.length ?? 0}`;
        if (headSig !== renderedHead) {
            renderedHead = headSig;
            historyCard.extra.replaceChildren(beforeAfter(), onScreen ? el("span", { className: "pg-viewing", textContent: ` ▶ viewing #${onScreen}` }) : "");
        }
        // A layer's chat shows that layer's turns; the effect's chat shows the rest (layer turns as one line each).
        const turns = (session?.turns ?? []).filter((t) => (chat ? t.layerKey === chat && t.kind !== "layer-remove" : true));
        if (!session || !turns.length) {
            content.append(el("div", { className: "pg-empty", textContent: !session ? "Write the first request below." : "No messages yet." }));
            renderedTurns = "";
            return;
        }
        for (const t of turns) {
            const r = t.result;
            const legacy = LEGACY_LABEL[t.kind];
            if (!chat && t.layerKey && t.kind !== "layer-remove") {
                // In the effect's chat, a layer's turn is one line that opens the layer's chat.
                const b = badge(t);
                const link = el("button", { type: "button", className: "pg-small pg-layer-turn", textContent: `#${t.n} layer ${layerName(t.layerKey)}: ${shorten(t.request, 60)} · ${b.cls === "ok" ? "done" : b.text}` });
                link.onclick = () => openChat(t.layerKey!).catch(showError);
                const row = el("div", { className: `pg-turn${t.n === onScreen ? " current" : ""}` }, link);
                row.dataset.turn = String(t.n);
                content.append(row);
                continue;
            }
            const b = badge(t);
            const isCurrent = t.n === onScreen;
            const key = `${session.id}.${t.n}`;
            const time = new Date(t.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

            const kindLabel = legacy ?? (t.kind === "layer-revert" ? "undo" : t.kind === "layer-add" ? "add layer" : t.kind === "layer-remove" ? "remove layer" : "");
            const user = el(
                "div",
                { className: "pg-msg user" },
                el("div", { className: "pg-msg-meta", textContent: kindLabel ? `${time} · ${kindLabel}` : time, title: `#${t.n}` }),
                el("div", { className: "pg-msg-text", textContent: t.request.trim() || "(no text)" })
            );
            if (t.refs?.length) user.insertBefore(refThumbs(session.id, t.refs), user.lastChild);

            const action = el("span", { className: "pg-turn-action" });
            if (t.status === "running") {
                const stopButton = el("button", { type: "button", textContent: "Stop", className: "pg-small" });
                stopButton.onclick = async () => {
                    stopButton.disabled = true;
                    await api(`/sessions/${session!.id}/turns/${t.n}/stop`, { method: "POST" }).catch(showError);
                    await refresh();
                };
                action.append(stopButton);
            } else if (r?.valid && r.previewName) {
                action.append(
                    isCurrent
                        ? el("span", { className: "pg-viewing", textContent: "viewing" })
                        : el("a", { href: previewUrl(session.id, r.previewName), textContent: "View", className: "pg-view" })
                );
            }
            const outcome = t.status === "running" ? `Working… ${seconds(Date.now() - Date.parse(t.createdAt))}` : b.cls === "ok" ? "Done" : b.text;
            const ai = el(
                "div",
                { className: "pg-msg ai" },
                el("div", { className: "pg-msg-status" }, el("span", { className: `pg-dot ${b.cls}`, title: b.text }), el("span", { className: "pg-msg-outcome", textContent: outcome }), action)
            );
            if (t.status === "running" && t.progress?.length) ai.append(el("div", { className: "pg-note pg-progress", textContent: t.progress.slice(-4).join("\n") }));
            if (r?.notes?.length) ai.append(el("div", { className: legacy ? "pg-warn" : "pg-msg-text", textContent: r.notes.join("\n") }));
            if (r && !r.valid) ai.append(el("div", { className: "pg-errors", textContent: r.parseError ?? r.errors.slice(0, 4).join("\n") }));
            if (t.error) ai.append(el("div", { className: "pg-errors", textContent: t.error }));
            const detailsOpen = turnOpen.get(key) ?? false;
            const detailsToggle = el("button", { type: "button", className: "pg-small pg-msg-toggle", textContent: detailsOpen ? "Hide details ▴" : "Details ▾" });
            detailsToggle.onclick = () => (turnOpen.set(key, !detailsOpen), renderTurns());
            ai.append(detailsToggle);
            if (detailsOpen) {
                const meta: string[] = [b.text];
                if (r) meta.push(r.model, seconds(r.latencyMs));
                if (t.baseTurn) meta.push(`continues #${t.baseTurn}`);
                meta.push(t.context.history ? "remembers history" : "no history");
                ai.append(el("div", { className: "pg-note", textContent: meta.join(" · ") }));
                if (r?.runDir) ai.append(el("div", { className: "pg-note", textContent: r.runDir }));
            }
            const row = el("div", { className: `pg-turn${isCurrent ? " current" : ""}` }, user, ai);
            row.dataset.turn = String(t.n);
            content.append(row);
        }

        // A new session or a new turn: show the newest message, next to the composer.
        const now = `${session.id}:${turns.length}`;
        if (now !== renderedTurns) {
            renderedTurns = now;
            requestAnimationFrame(() => (turnsList.scrollTop = turnsList.scrollHeight));
        }
    }

    function renderControls() {
        const busy = !!running();
        sendButton.disabled = busy;
        sendButton.textContent = busy ? "Running…" : "Send";
        renderContextNote();
    }

    async function loadSessions(select?: string) {
        const list = await api<SessionSummary[]>("/sessions");
        sessionSelect.replaceChildren(
            el("option", { value: "", textContent: list.length ? "Choose a session…" : "No sessions yet" }),
            ...list.map((s) =>
                el("option", {
                    value: s.id,
                    textContent: `${new Date(s.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · ${shorten(s.title || "(empty)", 48)} (${s.turns})`,
                    title: s.title,
                })
            )
        );
        sessionSelect.value = select && list.some((s) => s.id === select) ? select : "";
        sessionSelect.title = list.find((s) => s.id === sessionSelect.value)?.title || "Prompt session (saved in evals/playground/)";
        sessionCount = list.length;
        deleteButton.disabled = !sessionSelect.value;
        pruneButton.disabled = list.length - (sessionSelect.value ? 1 : 0) === 0;
    }

    /** After a delete: leave a preview whose effect was deleted. */
    function afterDelete(deleted: string[]) {
        if (deleted.some((id) => currentRecipe.startsWith(`playground/${id}/`))) {
            const p = new URLSearchParams(location.search);
            p.delete("recipe");
            p.delete("session");
            const query = p.toString();
            location.href = `${location.pathname}${query ? `?${query}` : ""}`;
            return true;
        }
        return false;
    }

    async function refresh() {
        const before = running();
        session = sessionId ? await api<Session>(`/sessions/${sessionId}`).catch(() => null) : null;
        if (!session) sessionId = "";
        renderTabs();
        renderTurns();
        renderControls();
        // The layer card depends on the session only through "a turn is running" (Undo is off meanwhile): drawing
        // it on every poll would swap its buttons under the user's pointer.
        const busy = String(!!running());
        if (assembled && busy !== layersBusy) renderLayers();
        layersBusy = busy;
        const now = running();
        clearTimeout(poll);
        if (now) poll = window.setTimeout(() => refresh().catch(showError), 2000);
        if (before && !now && session) {
            // An effect this page asked for is ready: play it.
            const done = session.turns.find((t) => t.n === before.n);
            if (done?.result?.valid && done.result.previewName) location.href = previewUrl(session.id, done.result.previewName);
            await loadSessions(sessionId);
        }
    }

    async function selectSession(id: string) {
        sessionId = id;
        save({ session: id });
        await refresh();
        // Play the session's latest effect, so the preview matches the chat (a session without one leaves it as is).
        const last = [...(session?.turns ?? [])].reverse().find((t) => t.status === "done" && t.result?.valid && t.result.previewName);
        const name = last?.result?.previewName;
        if (session && name && new URLSearchParams(location.search).get("recipe") !== name) location.href = previewUrl(session.id, name);
    }

    sessionSelect.onchange = () => selectSession(sessionSelect.value).catch(showError);
    deleteButton.onclick = async () => {
        const id = sessionSelect.value;
        if (!id) return;
        const label = sessionSelect.selectedOptions[0]?.textContent ?? id;
        if (!confirm(`Delete session "${label}"?\nAll of its turns, model output and preview effects will be deleted for good and cannot be recovered.`)) return;
        try {
            await api(`/sessions/${id}`, { method: "DELETE" });
            if (afterDelete([id])) return;
            sessionId = "";
            save({ session: "" });
            await loadSessions();
            await refresh();
            status.textContent = "Session deleted.";
        } catch (e) {
            showError(e);
        }
    };
    pruneButton.onclick = async () => {
        const keep = sessionSelect.value;
        const others = sessionCount - (keep ? 1 : 0);
        if (others <= 0) return;
        const what = keep ? `${others} other session(s) (keeping the selected one)` : `all ${others} session(s)`;
        if (!confirm(`Delete ${what}?\nSessions with a running turn are kept. The data is deleted for good and cannot be recovered.`)) return;
        try {
            const r = await api<{ deleted: string[]; kept: { id: string; reason: string }[] }>("/sessions/prune", {
                method: "POST",
                body: JSON.stringify({ keep: keep ? [keep] : [] }),
            });
            if (afterDelete(r.deleted)) return;
            await loadSessions(sessionId);
            status.textContent = `Deleted ${r.deleted.length} session(s).${r.kept.length ? ` Kept ${r.kept.length} running session(s).` : ""}`;
        } catch (e) {
            showError(e);
        }
    };
    newButton.onclick = async () => {
        try {
            const s = await api<Session>("/sessions", { method: "POST" });
            await loadSessions(s.id);
            await selectSession(s.id);
            status.textContent = "";
            input.focus();
        } catch (e) {
            showError(e);
        }
    };
    history.onchange = () => (save({ history: history.checked }), renderContextNote());
    modelSelect.onchange = () => {
        state.model = modelSelect.value;
        state.effort = undefined;
        save({ model: state.model, effort: undefined });
        renderModels();
    };
    modelRow.onkeydown = (e) => e.stopPropagation(); // arrow keys pick an option, not move the camera
    effortSelect.onchange = () => {
        state.effort = effortSelect.value;
        save({ effort: state.effort });
    };
    input.oninput = () => save({ draft: input.value });
    // Enter sends, Shift+Enter is a new line. An Enter that ends an IME composition (macOS Vietnamese Telex underlines
    // the word being typed) also sends, once the IME has put the word in: Chrome fires keydown before compositionend,
    // Safari after it (keyCode 229 either way).
    let composing = false;
    let sendAfterCompose = false;
    input.addEventListener("compositionstart", () => (composing = true));
    input.addEventListener("compositionend", () => {
        composing = false;
        if (!sendAfterCompose) return;
        sendAfterCompose = false;
        setTimeout(() => sendButton.click());
    });
    input.onkeydown = (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            if (composing) {
                sendAfterCompose = true; // let the IME commit the word; compositionend sends
                return void e.stopPropagation();
            }
            e.preventDefault();
            if (e.isComposing || e.keyCode === 229) setTimeout(() => sendButton.click());
            else sendButton.click();
        }
        e.stopPropagation(); // keep typing away from the canvas camera controls
    };

    sendButton.onclick = async () => {
        const request = input.value.trim();
        if (reading) {
            status.textContent = "Wait until the references are read.";
            return;
        }
        if (!request && !pending.length) {
            status.textContent = "Write a request (or attach a picture/video) before sending.";
            input.focus();
            return;
        }
        if (running()) return;
        sendButton.disabled = true;
        status.textContent = "";
        try {
            if (!sessionId) {
                const s = await api<Session>("/sessions", { method: "POST" });
                await loadSessions(s.id);
                sessionId = s.id;
                save({ session: s.id });
            }
            const base = baseForNext();
            const payload: Record<string, unknown> = chat ? { kind: "layer-edit", layerKey: chat, request, baseTurn: base } : { request, history: history.checked };
            if (chat && base === undefined) throw new Error("No effect to edit a layer of yet.");
            if (!chat && history.checked && base !== undefined) payload.baseTurn = base;
            const model = chosenModel();
            if (model) payload.model = model;
            if (pending.length) payload.refs = await uploadPending();
            await api(`/sessions/${sessionId}/turns`, { method: "POST", body: JSON.stringify(payload) });
            pending = [];
            renderPending();
            input.value = "";
            save({ draft: "" });
            status.textContent = "";
            await refresh();
            await loadSessions(sessionId);
        } catch (e) {
            showError(e);
            renderControls();
        }
    };

    renderModels();
    api<CodexModel[]>("/models").then(
        (list) => ((models = list), renderModels()),
        (e) => (status.textContent = `Could not read the model list: ${(e as Error).message}`)
    );

    (async () => {
        await loadSessions(sessionId);
        await refresh();
    })().catch((e) => {
        status.textContent = `The playground cannot run: ${(e as Error).message} (needs npm run dev)`;
        sendButton.disabled = true;
    });

    return {
        setRecipe(r, fn) {
            recipe = r;
            show = fn;
            visible = new Set(r.emitters.map((e) => e.id));
            renderLayers();
        },
        setAssembled(r, v) {
            assembled = r;
            view = v;
            chat = v.focus ?? "";
            hidden = new Set();
            renderAll();
            fetch("/layerlib/cards.json")
                .then((x) => (x.ok ? (x.json() as Promise<LayerCard[]>) : []))
                .then((list) => ((cards = list), renderAll()))
                .catch(() => {});
        },
    };
}
