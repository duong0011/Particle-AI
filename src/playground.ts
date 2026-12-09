// Prompt playground panel. Three ways to ask the current model (src/harness/run.ts SETTINGS):
//   Cả hiệu ứng  one prompt → a whole recipe (as the baseline does)
//   Kế hoạch lớp one prompt → a layer plan you edit here, then "Tạo hiệu ứng theo kế hoạch" writes the recipe from it
//   Sửa một lớp  one prompt → one emitter of the recipe on screen changes; the runner copies the others unchanged
// Turns are kept per session on disk (evals/playground/), so later turns carry the earlier requests and the recipe
// they start from. The layer list shows or solos emitters of the recipe on screen (preview only: the recipe is not
// changed). "Hướng dẫn theo lớp" puts the entries of knowledge/layer-types.md for the layers a step works on into its
// context; each layer's type comes from the plan, or (Sửa lớp) from the type picker, which starts at the plan's type
// or a guess from the emitter's fields.
// Layout: three separate cards. Right column: "Lịch sử" (session picker, turns one line each; a click opens the
// details) above "Prompt mới" (mode, request, context options; always visible). Bottom left: "Lớp trong preview". API: src/harness/playground-plugin.ts. Not shown in still mode (?t=), so screenshots stay the same.
import type { PlaygroundTurn, TurnKind } from "./harness/playground-store";
import { LAYER_ROLES, LAYER_TYPES, MAX_LAYERS, checkPlan, guessLayerType, type LayerPlan, type LayerType, type PlanLayer } from "./layer-plan";
import type { ParticleRecipe } from "./recipe";
import { EFFECT_CHAT, chatHistory, chatOf } from "./playground-chat";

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
interface Info {
    context: {
        contract: { estTokens: number };
        knowledge: { files: number; estTokens: number };
        guide: { commonTokens: number; catalogueTokens: number; types: Record<string, number> };
    };
}
type Mode = "recipe" | "plan" | "layer";
interface Saved {
    session?: string;
    draft?: string;
    history?: boolean;
    knowledge?: boolean;
    layerGuide?: boolean;
    open?: boolean;
    mode?: Mode;
    /** The last mode of the effect chat (recipe or plan), to go back to from a layer chat. */
    effectMode?: Mode;
    /** The layer picked for "Sửa một lớp": its chat stays open across page loads. */
    layer?: string;
    /** Folded sections and the context options box. */
    historyOpen?: boolean;
    layersOpen?: boolean;
    optionsOpen?: boolean;
}

const API = "/api/playground";
const STORE = "particle-ai.playground";
const MODES: { mode: Mode; label: string; hint: string; send: string }[] = [
    { mode: "recipe", label: "Hiệu ứng", hint: "Model viết cả recipe; bật Nhớ lịch sử để sửa tiếp recipe đang xem", send: "Gửi" },
    { mode: "plan", label: "Kế hoạch lớp", hint: "Model đề xuất các lớp; sửa kế hoạch rồi tạo hiệu ứng", send: "Lập kế hoạch" },
    { mode: "layer", label: "Sửa lớp", hint: "Chỉ lớp được chọn đổi; các lớp khác giữ nguyên", send: "Sửa lớp" },
];
const KIND_LABEL: Record<TurnKind, string> = { recipe: "cả hiệu ứng", plan: "kế hoạch lớp", build: "theo kế hoạch", layer: "sửa lớp" };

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

const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const seconds = (ms: number) => `${(ms / 1000).toFixed(0)} s`;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** Edits of one plan turn, kept in localStorage so a page reload does not lose them. */
class PlanDraft {
    readonly key: string;
    plan: LayerPlan;
    constructor(
        session: string,
        readonly turn: number,
        readonly original: LayerPlan
    ) {
        this.key = `${STORE}.plan.${session}.${turn}`;
        let stored: LayerPlan | null = null;
        try {
            stored = JSON.parse(localStorage.getItem(this.key) ?? "null");
        } catch {
            stored = null;
        }
        this.plan = stored ?? clone(original);
    }
    save() {
        localStorage.setItem(this.key, JSON.stringify(this.plan));
    }
    reset() {
        this.plan = clone(this.original);
        localStorage.removeItem(this.key);
    }
}

type Recheckable = HTMLElement & { recheck?: () => void };

export interface Playground {
    /** The recipe on screen; `show` plays only the given emitter ids (preview only). */
    setRecipe(recipe: ParticleRecipe, show: (ids: string[]) => Promise<void>): void;
}

export function mountPlayground(currentRecipe: string): Playground {
    const params = new URLSearchParams(location.search);
    const state = saved();
    let sessionId = params.get("session") ?? state.session ?? "";
    let session: Session | null = null;
    let info: Info | null = null;
    let mode: Mode = state.mode ?? "recipe";
    let effectMode: Mode = state.effectMode && state.effectMode !== "layer" ? state.effectMode : "recipe";
    let recipe: ParticleRecipe | null = null;
    let show: ((ids: string[]) => Promise<void>) | null = null;
    let visible = new Set<string>();
    let poll = 0;
    const editors = new Map<string, Recheckable>();
    /** Details and plan editors opened or closed by hand in this page (key: session.turn, session.turn.plan). */
    const turnOpen = new Map<string, boolean>();
    /** Session and turn count of the last render, to scroll to the newest turn when one arrives. */
    let renderedTurns = "";

    /** The turn whose recipe is on screen, when it belongs to the open session. */
    const viewedTurn = (): number | undefined => {
        const m = /^playground\/(s-[^/]+)\/t(\d+)$/.exec(currentRecipe);
        return m && m[1] === sessionId ? Number(m[2]) : undefined;
    };

    // ---- layout: three separate cards ---------------------------------------------------------------------------
    //   right column: "Lịch sử" (session + turns) above "Prompt mới" (the composer, always visible)
    //   bottom left:  "Lớp trong preview" (show/hide/solo emitters on screen; preview only); on narrow windows it
    //                 moves to the top of the right column, since a dock beside the column would cover the composer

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

    const sessionSelect = el("select", { title: "Phiên prompt (lưu ở evals/playground/)" });
    const newButton = el("button", { textContent: "＋", type: "button", title: "Phiên mới (context trống)" });
    const deleteButton = el("button", { textContent: "🗑", type: "button", title: "Xoá phiên đang chọn (lượt, output của model, recipe preview)" });
    const pruneButton = el("button", { textContent: "Dọn", type: "button", title: "Xoá mọi phiên khác, giữ phiên đang chọn" });
    let sessionCount = 0;
    const historyCard = card("pg-history", "historyOpen");
    historyCard.title.textContent = "Chat";
    const chatTabs = el("div", { className: "pg-chats", role: "tablist", title: "Chat hiệu ứng và chat riêng của từng lớp" });
    const turnsList = el("div", { className: "pg-turns" });
    historyCard.content.append(el("div", { className: "pg-session" }, sessionSelect, newButton, deleteButton, pruneButton), chatTabs, turnsList);

    const layersCard = card("pg-layers", "layersOpen");

    const modeBox = el("div", { className: "pg-modes", role: "tablist" });
    const modeButtons = MODES.map((m) => {
        const b = el("button", { type: "button", textContent: m.label, title: m.hint });
        b.onclick = () => setMode(m.mode);
        modeBox.append(b);
        return { ...m, button: b };
    });
    const layerSelect = el("select", { title: "Lớp sẽ được sửa" });
    const typeSelect = el("select", { title: "Loại lớp: chọn entry hướng dẫn trong knowledge/layer-types.md" }, ...LAYER_TYPES.map((t) => el("option", { value: t.id, textContent: `${t.id} · ${t.label}` })));
    /** Types the user picked by hand in this page, per emitter id. */
    const typeOverrides = new Map<string, LayerType>();
    const layerRow = el("div", { className: "pg-row pg-layer-pick" }, el("span", { textContent: "Lớp" }), layerSelect, el("span", { textContent: "loại" }), typeSelect);

    const history = el("input", { type: "checkbox", checked: state.history ?? true });
    const knowledge = el("input", { type: "checkbox", checked: state.knowledge ?? false });
    const layerGuide = el("input", { type: "checkbox", checked: state.layerGuide ?? true });
    const option = (box: HTMLInputElement, label: string, help: HTMLElement | string) =>
        el("label", { className: "pg-option" }, box, el("span", {}, el("b", { textContent: label }), typeof help === "string" ? el("span", { className: "pg-note", textContent: help }) : help));
    const layerGuideHelp = el("span", { className: "pg-note" });
    const knowledgeHelp = el("span", { className: "pg-note" });
    const layerGuideLabel = option(layerGuide, "Hướng dẫn theo lớp", layerGuideHelp);
    const contextNote = el("div", { className: "pg-note pg-tokens" });
    const guideNote = el("div", { className: "pg-note", textContent: "Hướng dẫn lớp: chỉ cho Kế hoạch lớp và Sửa lớp." });
    const options = el(
        "div",
        { className: "pg-options" },
        option(history, "Nhớ lịch sử", "Chat trước + recipe đang xem"),
        layerGuideLabel,
        guideNote,
        option(knowledge, "Toàn bộ knowledge", knowledgeHelp),
        contextNote
    );
    const optionsButton = el("button", { type: "button", className: "pg-options-toggle", title: "Những gì gửi kèm yêu cầu" });
    const input = el("textarea", { rows: 3, value: state.draft ?? "" });
    const sendButton = el("button", { textContent: "Gửi", type: "button", className: "pg-primary" });
    const status = el("div", { className: "pg-status" });
    const composerCard = card("pg-composer");
    composerCard.title.textContent = "Prompt mới";
    composerCard.content.append(
        modeBox,
        layerRow,
        input,
        el("div", { className: "pg-row" }, optionsButton, sendButton),
        options,
        status
    );

    const toggle = el("button", { type: "button", className: "pg-toggle", title: "Ẩn/hiện các khung prompt" });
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
        toggle.textContent = open ? "‹ Ẩn chat" : "Chat ›";
        // The preview takes the width the sidebar leaves (index.html): let the renderer size its canvas again.
        document.body.classList.toggle("pg-open", open);
        window.dispatchEvent(new Event("resize"));
        save({ open });
    };
    setOpen(state.open ?? true);
    toggle.onclick = () => setOpen(!panel.classList.contains("open"));

    const setOptionsOpen = (open: boolean) => {
        options.classList.toggle("open", open);
        save({ optionsOpen: open });
        renderContextNote();
    };
    options.classList.toggle("open", state.optionsOpen ?? false);
    optionsButton.onclick = () => setOptionsOpen(!options.classList.contains("open"));

    const running = () => session?.turns.find((t) => t.status === "running");
    const showError = (e: unknown) => (status.textContent = (e as Error).message);

    function setMode(m: Mode) {
        mode = m;
        if (m !== "layer") effectMode = m;
        save({ mode: m, effectMode });
        renderControls();
        renderLayers();
        renderTurns();
    }

    /** Opens the chat of one layer: "Sửa một lớp" with that layer picked. */
    function openLayerChat(id: string) {
        layerSelect.value = id;
        save({ layer: id });
        syncType();
        setMode("layer");
    }

    /** The chat on screen follows the composer: the picked layer's chat in "Sửa một lớp", else the effect chat. */
    const currentChat = () => (mode === "layer" && layerSelect.value ? chatOf({ kind: "layer", layer: layerSelect.value }) : EFFECT_CHAT);

    // ---- layers of the recipe on screen -------------------------------------------------------------------------

    /** The type of an emitter: picked by hand, else from the turn that made the recipe, else a guess. */
    function typeOf(id: string): LayerType {
        const hand = typeOverrides.get(id);
        if (hand) return hand;
        const viewed = viewedTurn();
        const fromTurn = session?.turns.find((t) => t.n === viewed)?.result?.layerTypes?.[id];
        if (fromTurn) return fromTurn;
        const e = recipe?.emitters.find((x) => x.id === id);
        return e ? guessLayerType(e) : "other";
    }

    function syncType() {
        if (layerSelect.value) typeSelect.value = typeOf(layerSelect.value);
    }

    async function applyVisible() {
        if (!recipe || !show) return;
        await show(recipe.emitters.map((e) => e.id).filter((id) => visible.has(id)));
        renderLayers();
    }

    function renderLayers() {
        const { root, title, extra, content } = layersCard;
        content.replaceChildren();
        extra.replaceChildren();
        root.style.display = recipe ? "" : "none";
        if (!recipe) return;
        const r = recipe;
        title.textContent = `Lớp trong preview · ${visible.size}/${r.emitters.length}`;
        if (visible.size !== r.emitters.length) {
            const all = el("button", { type: "button", textContent: "Hiện tất cả", className: "pg-small" });
            all.onclick = () => ((visible = new Set(r.emitters.map((e) => e.id))), applyVisible().catch(showError));
            extra.append(all);
        } else {
            extra.append(el("span", { className: "pg-note", textContent: "bật/tắt chỉ đổi preview" }));
        }
        for (const e of r.emitters) {
            const box = el("input", { type: "checkbox", checked: visible.has(e.id), title: "Hiện lớp này trong preview" });
            box.onchange = () => {
                if (box.checked) visible.add(e.id);
                else if (visible.size > 1) visible.delete(e.id);
                else box.checked = true; // keep at least one layer playing
                applyVisible().catch(showError);
            };
            const solo = el("button", { type: "button", textContent: "solo", className: "pg-small", title: "Chỉ hiện lớp này" });
            solo.onclick = () => ((visible = new Set([e.id])), applyVisible().catch(showError));
            const edit = el("button", { type: "button", textContent: "sửa", className: "pg-small", title: "Viết yêu cầu chỉ cho lớp này" });
            edit.onclick = () => {
                openLayerChat(e.id);
                input.focus();
            };
            const emission = [e.burst ? `burst ${e.burst.count.join("–")}` : "", e.ratePerSec ? `${e.ratePerSec}/s` : ""].filter(Boolean).join(" + ");
            const detail = `${typeOf(e.id)} · ${emission}`;
            const full = `${typeOf(e.id)} · ${e.render.blend} · ${emission} · sống ${e.lifetimeSec.join("–")} s · từ ${e.startSec} s`;
            const picked = mode === "layer" && layerSelect.value === e.id;
            content.append(
                el(
                    "div",
                    { className: `pg-layer${visible.has(e.id) ? "" : " off"}${picked ? " picked" : ""}`, title: `${e.id}: ${full}` },
                    el("label", {}, box, el("span", { className: "pg-layer-id", textContent: e.id })),
                    el("span", { className: "pg-note", textContent: detail }),
                    solo,
                    edit
                )
            );
        }
    }

    // ---- plan editor ---------------------------------------------------------------------------------------------

    function planEditor(t: PlaygroundTurn): Recheckable {
        const key = `${sessionId}.${t.n}`;
        const cached = editors.get(key);
        if (cached) return cached;
        const draft = new PlanDraft(sessionId, t.n, t.result!.plan!);
        for (const l of draft.plan.layers) l.type ??= "other"; // plans made before layer types
        const root: Recheckable = el("div", { className: "pg-plan" });
        const errors = el("div", { className: "pg-errors" });
        const note = el("input", { type: "text", placeholder: "Ghi chú thêm khi sinh recipe (tuỳ chọn)" });
        const build = el("button", { type: "button", textContent: "Tạo hiệu ứng theo kế hoạch", className: "pg-primary" });
        const check = () => {
            const problems = checkPlan(draft.plan);
            errors.textContent = problems.slice(0, 6).join("\n");
            build.disabled = problems.length > 0 || !!running();
            build.title = problems.length ? "Kế hoạch còn lỗi" : "";
        };
        const changed = () => (draft.save(), check());
        const stop = (e: Event) => e.stopPropagation();

        const text = (get: () => string, set: (v: string) => void, placeholder: string, area = false) => {
            const f = area ? el("textarea", { rows: 2, value: get(), placeholder, title: placeholder }) : el("input", { type: "text", value: get(), placeholder, title: placeholder });
            f.oninput = () => (set(f.value), changed());
            f.onkeydown = stop;
            return f;
        };
        const num = (get: () => number, set: (v: number) => void, title: string) => {
            const f = el("input", { type: "number", step: "0.01", min: "0", value: String(get()), title, className: "pg-num" });
            f.oninput = () => (set(Number(f.value)), changed());
            f.onkeydown = stop;
            return f;
        };
        const field = (label: string, input: HTMLElement) => el("label", { className: "pg-field" }, el("span", { className: "pg-field-label", textContent: label }), input);
        const choice = <T extends string>(options: readonly T[], get: () => T, set: (v: T) => void, title: string) => {
            const f = el("select", { title }, ...options.map((o) => el("option", { value: o, textContent: o })));
            f.value = get();
            f.onchange = () => (set(f.value as T), changed());
            return f;
        };

        const draw = () => {
            const p = draft.plan;
            const layers = p.layers.map((l: PlanLayer, i: number) => {
                const remove = el("button", { type: "button", textContent: "✕", className: "pg-small", title: "Bỏ lớp này" });
                remove.onclick = () => (p.layers.splice(i, 1), changed(), draw());
                const up = el("button", { type: "button", textContent: "↑", className: "pg-small", title: "Lên trên (thứ tự emitter)", disabled: i === 0 });
                up.onclick = () => (([p.layers[i - 1], p.layers[i]] = [p.layers[i], p.layers[i - 1]]), changed(), draw());
                return el(
                    "div",
                    { className: `pg-plan-layer role-${l.role}` },
                    el("div", { className: "pg-row" }, el("span", { className: "pg-field-label", textContent: `Lớp ${i + 1}` }), text(() => l.id, (v) => (l.id = v), "id (slug)"), up, remove),
                    el(
                        "div",
                        { className: "pg-row pg-wrap" },
                        field("Loại lớp", choice(LAYER_TYPES.map((x) => x.id), () => l.type, (v) => (l.type = v), "loại lớp (entry hướng dẫn)")),
                        field("Vai trò", choice(LAYER_ROLES, () => l.role, (v) => (l.role = v), "vai trò")),
                        field("Blend", choice(["additive", "alpha"] as const, () => l.blend, (v) => (l.blend = v), "blend"))
                    ),
                    el(
                        "div",
                        { className: "pg-row pg-times" },
                        "bắt đầu",
                        num(() => l.startSec, (v) => (l.startSec = v), "startSec"),
                        "s · sống",
                        num(() => l.lifetimeSec[0], (v) => (l.lifetimeSec[0] = v), "lifetime min"),
                        "–",
                        num(() => l.lifetimeSec[1], (v) => (l.lifetimeSec[1] = v), "lifetime max"),
                        "s"
                    ),
                    field("Nhiệm vụ", text(() => l.purpose, (v) => (l.purpose = v), "Nhiệm vụ của lớp", true)),
                    field("Phát hạt", text(() => l.emission, (v) => (l.emission = v), "burst/rate, bao nhiêu hạt", true)),
                    field("Chuyển động", text(() => l.motion, (v) => (l.motion = v), "tốc độ, hướng, drag, gravity", true)),
                    field("Hình", text(() => l.look, (v) => (l.look = v), "size, màu theo tuổi, opacity, texture, billboard/stretched", true))
                );
            });
            const add = el("button", { type: "button", textContent: "+ lớp", disabled: p.layers.length >= MAX_LAYERS });
            add.onclick = () => {
                p.layers.push({ id: `layer-${p.layers.length + 1}`, type: "other", role: "tertiary", purpose: "", startSec: 0, lifetimeSec: [0.3, 0.6], blend: "additive", emission: "", motion: "", look: "" });
                changed();
                draw();
            };
            const reset = el("button", { type: "button", textContent: "↺ bản của model" });
            reset.onclick = () => {
                draft.reset();
                for (const l of draft.plan.layers) l.type ??= "other";
                changed();
                draw();
            };
            const jump = el("button", { type: "button", textContent: "↓ Đến nút tạo hiệu ứng", className: "pg-small pg-jump" });
            jump.onclick = () => {
                build.scrollIntoView({ block: "nearest", behavior: "smooth" });
                if (!build.disabled) build.focus({ preventScroll: true });
            };
            root.replaceChildren(
                jump,
                el("div", { className: "pg-row" }, el("span", { className: "pg-field-label", textContent: "Tên" }), text(() => p.name, (v) => (p.name = v), "Tên"), num(() => p.durationSec, (v) => (p.durationSec = v), "durationSec"), "s"),
                field("Tóm tắt", text(() => p.summary, (v) => (p.summary = v), "Hiệu ứng đọc thế nào", true)),
                ...layers,
                el("div", { className: "pg-row" }, add, reset),
                errors,
                note,
                el("div", { className: "pg-row pg-end" }, build)
            );
            check();
        };
        note.onkeydown = stop;
        build.onclick = async () => {
            build.disabled = true;
            try {
                await api(`/sessions/${sessionId}/turns`, {
                    method: "POST",
                    body: JSON.stringify({ kind: "build", planTurn: t.n, plan: draft.plan, request: note.value, history: history.checked, knowledge: knowledge.checked, layerGuide: layerGuide.checked }),
                });
                note.value = "";
                status.textContent = "Đang sinh recipe theo kế hoạch…";
                await refresh();
            } catch (e) {
                showError(e);
                check();
            }
        };
        draw();
        root.recheck = check;
        editors.set(key, root);
        return root;
    }

    // ---- turns ---------------------------------------------------------------------------------------------------

    /** The recipe a new turn starts from: the one on screen when it is in this session, else the latest valid. */
    function baseForNext(): number | undefined {
        const viewed = viewedTurn();
        const ok = (t: PlaygroundTurn) => t.status === "done" && t.kind !== "plan" && !!t.result?.valid;
        if (viewed && session?.turns.some((t) => t.n === viewed && ok(t))) return viewed;
        if (mode === "layer") return undefined;
        return [...(session?.turns ?? [])].reverse().find(ok)?.n;
    }

    function renderContextNote() {
        const guideApplies = mode !== "recipe";
        layerGuide.disabled = knowledge.checked;
        layerGuideLabel.style.display = guideApplies ? "" : "none";
        guideNote.style.display = guideApplies ? "none" : "";
        layerGuideLabel.classList.toggle("disabled", layerGuide.disabled);
        layerGuideHelp.textContent = knowledge.checked
            ? "Đã nằm trong toàn bộ knowledge."
            : mode === "plan"
              ? "Gửi kèm hướng dẫn chung và danh sách loại lớp."
              : "Gửi kèm hướng dẫn cho loại của lớp đang sửa.";

        // The button says in a few words what goes with the request.
        const parts: string[] = [];
        if (history.checked) parts.push("lịch sử");
        if (knowledge.checked) parts.push("toàn bộ knowledge");
        else if (layerGuide.checked && guideApplies) parts.push("hướng dẫn lớp");
        optionsButton.textContent = `Context: ${parts.length ? parts.join(" + ") : "chỉ hợp đồng"} ${options.classList.contains("open") ? "▴" : "▾"}`;

        if (!info) return;
        const c = info.context;
        knowledgeHelp.textContent = `${c.knowledge.files} file nháp, ~${Math.round(c.knowledge.estTokens / 100) / 10}k token. Để thử nghiệm.`;
        const tokens = [`hợp đồng ~${c.contract.estTokens}`];
        if (knowledge.checked) tokens.push(`knowledge ~${c.knowledge.estTokens}`);
        else if (layerGuide.checked && guideApplies) {
            const g = c.guide;
            tokens.push(mode === "plan" ? `hướng dẫn + danh sách loại lớp ~${g.commonTokens + g.catalogueTokens}` : `hướng dẫn + layer.${typeSelect.value} ~${g.commonTokens + (g.types[typeSelect.value] ?? 0)}`);
        }
        const base = baseForNext();
        if (history.checked) {
            const prior = chatHistory(session?.turns ?? [], { kind: mode, layer: layerSelect.value }).length;
            tokens.push(prior ? `${prior} yêu cầu trước${base && mode !== "layer" ? ` + recipe #${base}` : ""}` : "chưa có lượt trước");
        }
        if (mode === "layer") tokens.push(base ? `recipe #${base}` : "chưa có recipe để sửa");
        contextNote.textContent = `Token ước lượng: ${tokens.join(" · ")}`;
    }

    function badge(t: PlaygroundTurn) {
        const r = t.result;
        if (t.status === "running") return { cls: "run", text: `đang chạy ${seconds(Date.now() - Date.parse(t.createdAt))}` };
        if (t.status !== "done") return { cls: "bad", text: t.status === "failed" ? "lỗi runner" : t.status === "stopped" ? "đã dừng" : "bị ngắt" };
        if (r?.valid) return { cls: "ok", text: t.kind === "plan" ? `${r.plan?.layers.length ?? 0} lớp` : "hợp lệ" };
        return { cls: "bad", text: r?.parseError ? "không ra JSON" : `${r?.errors.length ?? 0} lỗi` };
    }

    /** Tabs: the effect chat, then one chat per layer of the recipe on screen (and layers changed earlier). */
    function renderChatTabs() {
        const chat = currentChat();
        const turns = session?.turns ?? [];
        const count = (c: string) => turns.filter((t) => chatOf(t) === c).length;
        const onScreen = recipe?.emitters.map((e) => e.id) ?? [];
        const edited = turns.filter((t) => t.kind === "layer" && t.layer && !onScreen.includes(t.layer)).map((t) => t.layer!);
        const tab = (label: string, c: string, onclick: (() => void) | null, title: string) => {
            const n = count(c);
            const b = el("button", { type: "button", className: `pg-chat-tab${c === chat ? " active" : ""}${c === EFFECT_CHAT ? " effect" : ""}`, title, disabled: !onclick });
            b.append(label, n ? el("span", { className: "pg-chat-count", textContent: String(n) }) : "");
            b.setAttribute("role", "tab");
            b.setAttribute("aria-selected", String(c === chat));
            if (onclick) b.onclick = onclick;
            return b;
        };
        chatTabs.replaceChildren(
            tab("Hiệu ứng", EFFECT_CHAT, () => setMode(effectMode), "Chat cả hiệu ứng: viết recipe, kế hoạch lớp, sinh theo kế hoạch"),
            ...onScreen.map((id) => tab(id, chatOf({ kind: "layer", layer: id }), () => openLayerChat(id), `Chat riêng của lớp ${id}: chỉ các yêu cầu sửa lớp này`)),
            ...[...new Set(edited)].map((id) => tab(id, chatOf({ kind: "layer", layer: id }), null, `Lớp ${id} không có trong recipe đang xem`))
        );
    }

    /** One chat on screen: each turn is the user's message on the right and the model's answer on the left. */
    function renderTurns() {
        renderChatTabs();
        const content = turnsList;
        content.replaceChildren();
        const chat = currentChat();
        const layer = chat === EFFECT_CHAT ? null : layerSelect.value;
        const onScreen = viewedTurn();
        historyCard.title.textContent = layer ? `Chat · lớp ${layer}` : "Chat · hiệu ứng";
        historyCard.extra.replaceChildren(onScreen ? el("span", { className: "pg-viewing", textContent: `▶ đang xem #${onScreen}` }) : "");
        const turns = session?.turns.filter((t) => chatOf(t) === chat) ?? [];
        if (!session || !turns.length) {
            content.append(
                el("div", {
                    className: "pg-empty",
                    textContent: !session
                        ? "Viết yêu cầu đầu tiên ở dưới."
                        : layer
                          ? `Chưa sửa lớp ${layer}.`
                          : "Chưa có tin nhắn.",
                })
            );
            renderedTurns = "";
            return;
        }
        const lastPlan = [...turns].reverse().find((t) => t.kind === "plan")?.n;
        for (const t of turns) {
            const r = t.result;
            const kind = t.kind ?? "recipe";
            const b = badge(t);
            const isCurrent = t.n === onScreen;
            const key = `${session.id}.${t.n}`;
            const time = new Date(t.createdAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
            const what =
                kind === "build" ? `sinh theo kế hoạch #${t.planTurn}` : kind === "layer" ? `sửa lớp${t.layerType ? ` · ${t.layerType}` : ""}` : KIND_LABEL[kind];

            // The user's message.
            const text = t.request.trim() || (kind === "build" ? `Sinh recipe theo kế hoạch #${t.planTurn}.` : "(không có chữ)");
            const user = el(
                "div",
                { className: "pg-msg user" },
                el("div", { className: "pg-msg-meta", textContent: time, title: `#${t.n} · ${what}` }),
                el("div", { className: "pg-msg-text", textContent: text })
            );

            // The model's answer: outcome and the way to see it, then notes, errors, the plan, details on demand.
            const action = el("span", { className: "pg-turn-action" });
            if (t.status === "running") {
                const stopButton = el("button", { type: "button", textContent: "Dừng", className: "pg-small" });
                stopButton.onclick = async () => {
                    stopButton.disabled = true;
                    await api(`/sessions/${session!.id}/turns/${t.n}/stop`, { method: "POST" }).catch(showError);
                    await refresh();
                };
                action.append(stopButton);
            } else if (r?.valid && r.previewName) {
                action.append(
                    isCurrent
                        ? el("span", { className: "pg-viewing", textContent: "đang xem" })
                        : el("a", { href: previewUrl(session.id, r.previewName), textContent: "Xem", className: "pg-view" })
                );
            }
            const outcome =
                t.status === "running"
                    ? `Đang làm… ${seconds(Date.now() - Date.parse(t.createdAt))}`
                    : b.cls === "ok"
                      ? kind === "plan"
                          ? `Kế hoạch ${r?.plan?.layers.length ?? 0} lớp`
                          : `${kind === "layer" ? "Đã sửa" : "Xong"}${r?.findings ? ` · ${r.findings} findings` : ""}`
                      : b.text;
            const ai = el(
                "div",
                { className: "pg-msg ai" },
                el("div", { className: "pg-msg-status" }, el("span", { className: `pg-dot ${b.cls}`, title: b.text }), el("span", { className: "pg-msg-outcome", textContent: outcome }), action)
            );
            if (r?.notes?.length) ai.append(el("div", { className: "pg-warn", textContent: r.notes.join("\n") }));
            if (r && !r.valid) ai.append(el("div", { className: "pg-errors", textContent: r.parseError ?? r.errors.slice(0, 4).join("\n") }));
            if (t.error) ai.append(el("div", { className: "pg-errors", textContent: t.error }));
            if (kind === "plan" && r?.plan) {
                const planOpen = turnOpen.get(`${key}.plan`) ?? t.n === lastPlan;
                const planToggle = el("button", { type: "button", className: "pg-small pg-msg-toggle", textContent: planOpen ? "Thu gọn kế hoạch ▴" : "Mở kế hoạch ▾" });
                planToggle.onclick = () => (turnOpen.set(`${key}.plan`, !planOpen), renderTurns());
                ai.append(planToggle);
                if (planOpen) ai.append(planEditor(t));
            }
            const detailsOpen = turnOpen.get(key) ?? false;
            const detailsToggle = el("button", { type: "button", className: "pg-small pg-msg-toggle", textContent: detailsOpen ? "Ẩn chi tiết ▴" : "Chi tiết ▾" });
            detailsToggle.onclick = () => (turnOpen.set(key, !detailsOpen), renderTurns());
            ai.append(detailsToggle);
            if (detailsOpen) {
                const meta: string[] = [b.text];
                if (r) {
                    meta.push(r.model, seconds(r.latencyMs));
                    const usage = r.usage as { input_tokens?: number; output_tokens?: number } | null;
                    if (usage?.input_tokens) meta.push(`in ${usage.input_tokens} / out ${usage.output_tokens ?? "?"} token`);
                }
                if (t.assembled?.baseRecipeTurn) meta.push(`từ recipe #${t.assembled.baseRecipeTurn}`);
                if (t.assembled?.historyTurns?.length) meta.push(`nhớ lượt ${t.assembled.historyTurns.map((n) => `#${n}`).join(", ")}`);
                const flags = [t.context.history ? "lịch sử" : "", t.context.knowledge ? "knowledge" : t.context.layerGuide && kind !== "recipe" ? "hướng dẫn lớp" : ""].filter(Boolean);
                meta.push(`context: ${flags.length ? flags.join(" + ") : "chỉ hợp đồng"}`);
                ai.append(el("div", { className: "pg-note", textContent: meta.join(" · ") }));
                if (t.assembled || t.status === "done") {
                    ai.append(el("div", { className: "pg-links" }, el("a", { href: `${API}/sessions/${session.id}/turns/${t.n}/prompt`, target: "_blank", textContent: "Prompt đã gửi ↗" })));
                }
            }
            const row = el("div", { className: `pg-turn${isCurrent ? " current" : ""}` }, user, ai);
            row.dataset.turn = String(t.n);
            content.append(row);
        }
        for (const editor of editors.values()) editor.recheck?.();

        // A new chat or a new turn: show the newest message, next to the composer.
        const now = `${session.id}:${chat}:${turns.length}`;
        if (now !== renderedTurns) {
            renderedTurns = now;
            requestAnimationFrame(() => (turnsList.scrollTop = turnsList.scrollHeight));
        }
    }

    function renderControls() {
        const busy = !!running();
        const current = MODES.find((m) => m.mode === mode)!;
        for (const m of modeButtons) {
            m.button.classList.toggle("active", m.mode === mode);
            m.button.setAttribute("aria-selected", String(m.mode === mode));
        }
        layerRow.style.display = mode === "layer" ? "" : "none";
        const ids = recipe?.emitters.map((e) => e.id) ?? [];
        if (Array.from(layerSelect.options, (o) => o.value).join() !== ids.join()) {
            const keep = layerSelect.value || saved().layer || "";
            layerSelect.replaceChildren(...ids.map((id) => el("option", { value: id, textContent: id })));
            if (ids.includes(keep)) layerSelect.value = keep;
            syncType();
            renderTurns();
        }
        const canLayer = mode !== "layer" || (baseForNext() !== undefined && ids.length > 0);
        sendButton.disabled = busy || !canLayer;
        sendButton.textContent = busy ? "Đang chạy…" : current.send;
        input.disabled = mode === "layer" && !canLayer;
        sendButton.title = "⌘/Ctrl+Enter";
        input.placeholder =
            mode === "plan"
                ? "Hiệu ứng muốn làm…"
                : mode === "layer"
                  ? canLayer
                      ? `Lớp "${layerSelect.value}" cần đổi gì?`
                      : "Mở (Xem) một recipe của phiên này trước."
                  : "Mô tả hiệu ứng, hoặc điều cần sửa…";
        renderContextNote();
    }

    async function loadSessions(select?: string) {
        const list = await api<SessionSummary[]>("/sessions");
        sessionSelect.replaceChildren(
            el("option", { value: "", textContent: list.length ? "Chọn phiên…" : "Chưa có phiên" }),
            ...list.map((s) =>
                el("option", {
                    value: s.id,
                    textContent: `${new Date(s.createdAt).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · ${shorten(s.title || "(trống)", 48)} (${s.turns})`,
                    title: s.title,
                })
            )
        );
        sessionSelect.value = select && list.some((s) => s.id === select) ? select : "";
        sessionSelect.title = list.find((s) => s.id === sessionSelect.value)?.title || "Phiên prompt (lưu ở evals/playground/)";
        sessionCount = list.length;
        deleteButton.disabled = !sessionSelect.value;
        pruneButton.disabled = list.length - (sessionSelect.value ? 1 : 0) === 0;
    }

    /** After a delete: drop the plan drafts of deleted sessions, and leave a preview whose recipe was deleted. */
    function afterDelete(deleted: string[]) {
        for (const key of Object.keys(localStorage)) {
            if (deleted.some((id) => key.startsWith(`${STORE}.plan.${id}.`))) localStorage.removeItem(key);
        }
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
        renderTurns();
        // Layer types come from the session's turns: redraw the list and the type picker once they are in.
        renderLayers();
        syncType();
        renderControls();
        const now = running();
        clearTimeout(poll);
        if (now) poll = window.setTimeout(() => refresh().catch(showError), 2000);
        if (before && !now && session) {
            const done = session.turns.find((t) => t.n === before.n);
            // A recipe this page asked for is ready: play it. A plan stays here to be edited.
            if (done?.result?.valid && done.result.previewName) location.href = previewUrl(session.id, done.result.previewName);
            else if (done?.kind === "plan") status.textContent = done.result?.valid ? "Kế hoạch xong: sửa ở trên rồi bấm Tạo hiệu ứng theo kế hoạch." : "Kế hoạch không hợp lệ.";
            await loadSessions(sessionId);
        }
    }

    async function selectSession(id: string) {
        sessionId = id;
        save({ session: id });
        await refresh();
    }

    sessionSelect.onchange = () => selectSession(sessionSelect.value).catch(showError);
    deleteButton.onclick = async () => {
        const id = sessionSelect.value;
        if (!id) return;
        const label = sessionSelect.selectedOptions[0]?.textContent ?? id;
        if (!confirm(`Xoá phiên "${label}"?\nMọi lượt, output của model và recipe preview của phiên sẽ bị xoá hẳn, không khôi phục được.`)) return;
        try {
            await api(`/sessions/${id}`, { method: "DELETE" });
            if (afterDelete([id])) return;
            sessionId = "";
            save({ session: "" });
            await loadSessions();
            await refresh();
            status.textContent = "Đã xoá phiên.";
        } catch (e) {
            showError(e);
        }
    };
    pruneButton.onclick = async () => {
        const keep = sessionSelect.value;
        const others = sessionCount - (keep ? 1 : 0);
        if (others <= 0) return;
        const what = keep ? `${others} phiên khác (giữ phiên đang chọn)` : `cả ${others} phiên`;
        if (!confirm(`Xoá ${what}?\nPhiên đang chạy một lượt được giữ lại. Dữ liệu bị xoá hẳn, không khôi phục được.`)) return;
        try {
            const r = await api<{ deleted: string[]; kept: { id: string; reason: string }[] }>("/sessions/prune", {
                method: "POST",
                body: JSON.stringify({ keep: keep ? [keep] : [] }),
            });
            if (afterDelete(r.deleted)) return;
            await loadSessions(sessionId);
            status.textContent = `Đã xoá ${r.deleted.length} phiên.${r.kept.length ? ` Giữ ${r.kept.length} phiên đang chạy.` : ""}`;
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
            if (mode === "layer") setMode("recipe");
            input.focus();
        } catch (e) {
            showError(e);
        }
    };
    history.onchange = () => (save({ history: history.checked }), renderContextNote());
    knowledge.onchange = () => (save({ knowledge: knowledge.checked }), renderControls());
    layerSelect.onchange = () => openLayerChat(layerSelect.value);
    typeSelect.onchange = () => {
        typeOverrides.set(layerSelect.value, typeSelect.value as LayerType);
        renderLayers();
        renderContextNote();
    };
    layerGuide.onchange = () => (save({ layerGuide: layerGuide.checked }), renderContextNote());
    input.oninput = () => save({ draft: input.value });
    input.onkeydown = (e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            sendButton.click();
        }
        e.stopPropagation(); // keep typing away from the canvas camera controls
    };

    sendButton.onclick = async () => {
        const request = input.value.trim();
        if (!request) {
            status.textContent = "Viết yêu cầu trước khi gửi.";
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
            const payload: Record<string, unknown> = { kind: mode, request, history: history.checked, knowledge: knowledge.checked, layerGuide: layerGuide.checked };
            if (mode === "layer") Object.assign(payload, { baseTurn: base, layer: layerSelect.value, layerType: typeSelect.value });
            else if (history.checked && base !== undefined) payload.baseTurn = base;
            await api(`/sessions/${sessionId}/turns`, { method: "POST", body: JSON.stringify(payload) });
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

    (async () => {
        info = await api<Info>("/info");
        await loadSessions(sessionId);
        await refresh();
    })().catch((e) => {
        status.textContent = `Playground không chạy được: ${(e as Error).message} (cần npm run dev)`;
        sendButton.disabled = true;
    });

    return {
        setRecipe(r, fn) {
            recipe = r;
            show = fn;
            visible = new Set(r.emitters.map((e) => e.id));
            renderLayers();
            renderControls();
        },
    };
}
