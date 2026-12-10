// Prompt playground panel. One way to ask: Vibe. A request becomes layers picked from the layer library (effects the
// team likes, cut into layers and tagged: src/layerlib) and placed; the model never writes a recipe here.
// Turns are kept per session on disk (evals/playground/); with "Nhớ lịch sử", a follow-up changes the effect on screen.
// Older sessions may hold turns of the removed recipe modes: they are shown, and can be opened, but not continued.
// The layer list shows or solos emitters of a recipe on screen (preview only: the recipe is not changed). For an
// assembled effect it lists its layers: "Sửa" opens that layer's own chat (a tab above the messages) and the layer
// view (the layer alone beside the whole effect, src/main.ts); a request there changes only that layer
// (src/layerlib/edit-turn.ts). "Ẩn" takes a layer out of the whole view, "Hoàn tác" takes its edit back, and
// "Trước / Sau" shows the effect before the layer's last edit.
// Layout: "Chat" (session picker, turns) above "Prompt mới" (request, history option; always visible); "Lớp trong
// preview" bottom right. API: src/harness/playground-plugin.ts. Not shown in still mode (?t=), so screenshots stay
// the same.
import type { PlaygroundTurn } from "./harness/playground-store";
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
}

const API = "/api/playground";
const STORE = "particle-ai.playground";
/** Labels of turn kinds the panel no longer makes (older sessions). */
const LEGACY_LABEL: Record<string, string> = { recipe: "cả hiệu ứng (đã bỏ)", plan: "kế hoạch lớp (đã bỏ)", build: "theo kế hoạch (đã bỏ)", layer: "sửa lớp (đã bỏ)" };
/** Turn kinds whose result is an effect a next turn builds on (playground-store.ts EFFECT_KINDS). */
const EFFECT_KINDS = ["assemble", "layer-edit", "layer-revert"];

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

/** What the page does for an assembled effect on screen (src/main.ts playLayers). */
export interface AssembledView {
    /** The layer in the layer view when the page loaded (from layer=), or null. */
    focus: string | null;
    /** Opens the layer view on this layer (null closes it). */
    setFocus(key: string | null): Promise<void>;
    /** Layers left out of the whole view. */
    setHidden(keys: string[]): Promise<void>;
    /** Plays another turn's effect in both views without leaving this one (Trước / Sau); label "" for this one. */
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
    /** Trước / Sau: the base turn's effect is on show instead of this one. */
    let showingBefore = false;
    let layersBusy = "";
    let renderedTabs = "";
    let renderedHead = "";
    let poll = 0;
    /** Details opened or closed by hand in this page (key: session.turn). */
    const turnOpen = new Map<string, boolean>();
    /** Session and turn count of the last render, to scroll to the newest turn when one arrives. */
    let renderedTurns = "";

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

    const sessionSelect = el("select", { title: "Phiên prompt (lưu ở evals/playground/)" });
    const newButton = el("button", { textContent: "＋", type: "button", title: "Phiên mới (context trống)" });
    const deleteButton = el("button", { textContent: "🗑", type: "button", title: "Xoá phiên đang chọn (lượt, output của model, hiệu ứng preview)" });
    const pruneButton = el("button", { textContent: "Dọn", type: "button", title: "Xoá mọi phiên khác, giữ phiên đang chọn" });
    let sessionCount = 0;
    const historyCard = card("pg-history", "historyOpen");
    historyCard.title.textContent = "Chat";
    const turnsList = el("div", { className: "pg-turns" });
    // The session's id (and the turn on screen), to paste into a chat with Claude so it knows which prompt is meant.
    const idBox = el("input", { className: "pg-session-id", readOnly: true, placeholder: "chưa chọn phiên", title: "ID phiên (và lượt đang xem): dán cho Claude để nói về prompt này" });
    const copyButton = el("button", { textContent: "Copy ID", type: "button", title: "Copy ID phiên (và lượt đang xem)" });
    idBox.onfocus = () => idBox.select();
    copyButton.onclick = async () => {
        if (!idBox.value) return;
        try {
            await navigator.clipboard.writeText(idBox.value);
        } catch {
            idBox.select();
            document.execCommand("copy");
        }
        copyButton.textContent = "Đã copy ✓";
        setTimeout(() => (copyButton.textContent = "Copy ID"), 1500);
    };
    const chatTabs = el("div", { className: "pg-tabs" });
    historyCard.content.append(el("div", { className: "pg-session" }, sessionSelect, newButton, deleteButton, pruneButton, idBox, copyButton), chatTabs, turnsList);

    const layersCard = card("pg-layers", "layersOpen");

    const history = el("input", { type: "checkbox", checked: state.history ?? true });
    const historyLabel = el("label", { className: "pg-option", title: "Gửi kèm các yêu cầu trước và hiệu ứng đang xem, để sửa tiếp nó" }, history, el("span", { textContent: "Nhớ lịch sử" }));
    const contextNote = el("span", { className: "pg-note pg-context" });
    const input = el("textarea", { rows: 3, value: state.draft ?? "", placeholder: "Mô tả hiệu ứng, hoặc điều cần sửa…" });
    const sendButton = el("button", { textContent: "Gửi", type: "button", className: "pg-primary", title: "Enter để gửi, Shift+Enter xuống hàng" });
    const status = el("div", { className: "pg-status" });
    const composerCard = card("pg-composer");
    composerCard.title.textContent = "Prompt mới";
    composerCard.content.append(input, el("div", { className: "pg-row" }, historyLabel, contextNote, sendButton), status);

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

    const running = () => session?.turns.find((t) => t.status === "running");
    const showError = (e: unknown) => (status.textContent = (e as Error).message);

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
            const emission = [e.burst ? `burst ${e.burst.count.join("–")}` : "", e.ratePerSec ? `${e.ratePerSec}/s` : ""].filter(Boolean).join(" + ");
            const full = `${e.render.blend} · ${emission} · sống ${e.lifetimeSec.join("–")} s · từ ${e.startSec} s`;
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
        if (!confirm(`Bỏ mọi chỉnh sửa của lớp ${layerName(key)}?\nLớp về lại bản gốc trong thư viện (các lượt cũ vẫn còn trong chat).`)) return;
        await api(`/sessions/${sessionId}/turns`, { method: "POST", body: JSON.stringify({ kind: "layer-revert", layerKey: key, baseTurn: base }) });
        await refresh();
    }

    function renderAssembledLayers() {
        const { root, title, extra, content } = layersCard;
        content.replaceChildren();
        extra.replaceChildren();
        root.style.display = "";
        const a = assembled!;
        const keys = keysOf();
        title.textContent = `Lớp của hiệu ứng · ${a.layers.length - hidden.size}/${a.layers.length}`;
        extra.append(el("span", { className: "pg-note", textContent: "Sửa: chat riêng cho lớp đó" }));
        a.layers.forEach((l, i) => {
            const key = keys[i];
            const c = cardOf(i);
            const box = el("input", { type: "checkbox", checked: !hidden.has(key), title: "Hiện lớp này trong khung tổng" });
            box.onchange = () => {
                if (box.checked) hidden.delete(key);
                else if (hidden.size < a.layers.length - 1) hidden.add(key);
                else box.checked = true;
                view?.setHidden([...hidden]).catch(showError);
                renderLayers();
            };
            const edit = el("button", { type: "button", textContent: chat === key ? "đang sửa" : "Sửa", className: `pg-small${chat === key ? " on" : ""}`, title: "Chat riêng cho lớp này; xem lớp riêng bên cạnh hiệu ứng" });
            edit.onclick = () => openChat(chat === key ? "" : key).catch(showError);
            const actions = el("span", { className: "pg-layer-actions" }, edit);
            if (l.edit) {
                const undo = el("button", { type: "button", textContent: "Hoàn tác", className: "pg-small", title: "Bỏ mọi chỉnh sửa của lớp này" });
                undo.onclick = () => revert(key).catch(showError);
                undo.disabled = !!running();
                actions.prepend(undo);
            }
            const note = [c ? c.sourceName : l.psId, `×${l.scale ?? 1}`, l.edit ? `đã sửa r${l.edit.rev}` : ""].filter(Boolean).join(" · ");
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
            const b = el("button", { type: "button", className: `pg-tab${chat === key ? " on" : ""}`, textContent: text, title: key || "Chat cho cả hiệu ứng" });
            b.onclick = () => openChat(key).catch(showError);
            return b;
        };
        chatTabs.append(tab("", "Cả hiệu ứng"));
        for (const key of keysOf()) if (key === chat || withTurns.has(key)) chatTabs.append(tab(key, layerName(key)));
        if (chat) {
            const close = el("button", { type: "button", className: "pg-tab close", textContent: "×", title: "Đóng chat lớp (về chat cả hiệu ứng)" });
            close.onclick = () => openChat("").catch(showError);
            chatTabs.append(close);
        }
    }

    /** Trước / Sau: when the effect on screen came from an edit of the open layer, its base turn is "before". */
    function beforeAfter(): HTMLElement | "" {
        const onScreen = viewedTurn();
        const t = session?.turns.find((x) => x.n === onScreen);
        if (!chat || !t || !EFFECT_KINDS.includes(t.kind) || t.kind === "assemble" || t.layerKey !== chat || t.baseTurn === undefined) return "";
        const base = session!.turns.find((x) => x.n === t.baseTurn);
        const name = base?.result?.previewName;
        if (!name) return "";
        const b = el("button", { type: "button", className: `pg-small${showingBefore ? " on" : ""}`, textContent: showingBefore ? `Sau (#${t.n}) ▶` : `◀ Trước (#${base!.n})`, title: "Xem hiệu ứng trước / sau lần sửa lớp này" });
        b.onclick = async () => {
            showingBefore = !showingBefore;
            renderTurns();
            await view?.setVersion(showingBefore ? name : t.result!.previewName!, showingBefore ? `trước (#${base!.n})` : "").catch(showError);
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
            contextNote.textContent = base ? `chỉ sửa lớp ${layerName(chat)} của #${base}` : "chưa có hiệu ứng";
            input.placeholder = `Yêu cầu cho lớp ${layerName(chat)}: màu, chuyển động, texture mới, shader… (chỉ lớp này đổi)`;
        } else {
            contextNote.textContent = history.checked && base ? `sửa tiếp #${base}` : "hiệu ứng mới";
            input.placeholder = "Mô tả hiệu ứng, hoặc điều cần sửa…";
        }
        historyLabel.style.display = chat ? "none" : "";
    }

    function badge(t: PlaygroundTurn) {
        const r = t.result;
        if (t.status === "running") return { cls: "run", text: `đang chạy ${seconds(Date.now() - Date.parse(t.createdAt))}` };
        if (t.status !== "done") return { cls: "bad", text: t.status === "failed" ? "lỗi runner" : t.status === "stopped" ? "đã dừng" : "bị ngắt" };
        if (r?.valid) return { cls: "ok", text: "hợp lệ" };
        return { cls: "bad", text: r?.parseError ? "không ra JSON" : `${r?.errors.length ?? 0} lỗi` };
    }

    /** The chat: each turn is the user's message on the right and the answer on the left. */
    function renderTurns() {
        const content = turnsList;
        content.replaceChildren();
        const onScreen = viewedTurn();
        idBox.value = session ? `${session.id}${onScreen ? ` #${onScreen}` : ""}` : "";
        copyButton.disabled = !session;
        // Drawn again only when it changes, so the Trước / Sau button is not swapped under the pointer while polling.
        const headSig = `${chat}|${onScreen}|${showingBefore}|${session?.turns.length ?? 0}`;
        if (headSig !== renderedHead) {
            renderedHead = headSig;
            historyCard.extra.replaceChildren(beforeAfter(), onScreen ? el("span", { className: "pg-viewing", textContent: ` ▶ đang xem #${onScreen}` }) : "");
        }
        // A layer's chat shows that layer's turns; the effect's chat shows the rest (layer turns as one line each).
        const turns = (session?.turns ?? []).filter((t) => (chat ? t.layerKey === chat : true));
        if (!session || !turns.length) {
            content.append(el("div", { className: "pg-empty", textContent: !session ? "Viết yêu cầu đầu tiên ở dưới." : "Chưa có tin nhắn." }));
            renderedTurns = "";
            return;
        }
        for (const t of turns) {
            const r = t.result;
            const legacy = LEGACY_LABEL[t.kind];
            if (!chat && t.layerKey) {
                // In the effect's chat, a layer's turn is one line that opens the layer's chat.
                const b = badge(t);
                const link = el("button", { type: "button", className: "pg-small pg-layer-turn", textContent: `#${t.n} lớp ${layerName(t.layerKey)}: ${shorten(t.request, 60)} · ${b.cls === "ok" ? "xong" : b.text}` });
                link.onclick = () => openChat(t.layerKey!).catch(showError);
                const row = el("div", { className: `pg-turn${t.n === onScreen ? " current" : ""}` }, link);
                row.dataset.turn = String(t.n);
                content.append(row);
                continue;
            }
            const b = badge(t);
            const isCurrent = t.n === onScreen;
            const key = `${session.id}.${t.n}`;
            const time = new Date(t.createdAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });

            const kindLabel = legacy ?? (t.kind === "layer-revert" ? "hoàn tác" : "");
            const user = el(
                "div",
                { className: "pg-msg user" },
                el("div", { className: "pg-msg-meta", textContent: kindLabel ? `${time} · ${kindLabel}` : time, title: `#${t.n}` }),
                el("div", { className: "pg-msg-text", textContent: t.request.trim() || "(không có chữ)" })
            );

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
            const outcome = t.status === "running" ? `Đang làm… ${seconds(Date.now() - Date.parse(t.createdAt))}` : b.cls === "ok" ? "Xong" : b.text;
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
            const detailsToggle = el("button", { type: "button", className: "pg-small pg-msg-toggle", textContent: detailsOpen ? "Ẩn chi tiết ▴" : "Chi tiết ▾" });
            detailsToggle.onclick = () => (turnOpen.set(key, !detailsOpen), renderTurns());
            ai.append(detailsToggle);
            if (detailsOpen) {
                const meta: string[] = [b.text];
                if (r) meta.push(r.model, seconds(r.latencyMs));
                if (t.baseTurn) meta.push(`sửa tiếp #${t.baseTurn}`);
                meta.push(t.context.history ? "nhớ lịch sử" : "không nhớ lịch sử");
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
        sendButton.textContent = busy ? "Đang chạy…" : "Gửi";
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
        // The layer card depends on the session only through "a turn is running" (Hoàn tác is off meanwhile): drawing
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
        if (!confirm(`Xoá phiên "${label}"?\nMọi lượt, output của model và hiệu ứng preview của phiên sẽ bị xoá hẳn, không khôi phục được.`)) return;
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
            input.focus();
        } catch (e) {
            showError(e);
        }
    };
    history.onchange = () => (save({ history: history.checked }), renderContextNote());
    input.oninput = () => save({ draft: input.value });
    input.onkeydown = (e) => {
        // Enter sends, Shift+Enter is a new line; skip while an IME (Vietnamese Telex, etc.) is composing.
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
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
            const payload: Record<string, unknown> = chat ? { kind: "layer-edit", layerKey: chat, request, baseTurn: base } : { request, history: history.checked };
            if (chat && base === undefined) throw new Error("Chưa có hiệu ứng để sửa lớp.");
            if (!chat && history.checked && base !== undefined) payload.baseTurn = base;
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
