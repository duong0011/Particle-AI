// Dev-server API for the prompt playground (the panel in src/playground.ts). Each turn runs in its own process
// (src/harness/playground.ts) because a model call takes minutes; the panel polls the session.
//   GET  /api/playground/sessions                     sessions, newest first
//   POST /api/playground/sessions                     new session
//   GET  /api/playground/sessions/<id>                session with its turns
//   DELETE /api/playground/sessions/<id>              deletes a session: its folder and its preview copies
//   POST /api/playground/sessions/prune               { keep: [ids] }: deletes every other session
//                                                     (sessions with a running turn are kept in both cases)
//   POST /api/playground/sessions/<id>/turns          starts a turn: { request, history, baseTurn? }: layers picked
//        from the layer library; { kind: "layer-edit", layerKey, request, baseTurn }: one layer of that effect changed
//        by an agent; { kind: "layer-revert", layerKey, baseTurn }: that layer's edit taken back;
//        { kind: "layer-add", layerId, scale?, baseTurn }: a library layer added to that effect;
//        { kind: "layer-remove", layerKey, baseTurn }: that layer taken out (see TurnKind)
//   POST /api/playground/sessions/<id>/turns/<n>/stop stops a running turn
//   GET  /api/playground/models                       the models Codex offers this account (CodexModel[])
//   POST /api/playground/sessions/<id>/refs           stores a reference the user attached: { kind: "image" | "video",
//        name, files: [data URL], durationSec?, frameTimes? } (a picture, or frames the page took from a video) → RefMeta
//   GET  /api/playground/sessions/<id>/refs/<ref>/<file> one of its pictures
// A turn takes references as { refs: [refId] } next to its request (assemble and layer-edit), and a model as
// { model: { model, reasoningEffort } } for every step of it (left out: each step's own default).
// Only one turn runs per session at a time: a follow-up builds on the previous answer.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Plugin } from "vite";
import { EFFECT_KINDS, REF_FILE, REF_ID, SESSION_ID, refDir, sessionDir, sessionsDir, turnFile, turnsDir, type PlaygroundTurn, type RefMeta, type TurnKind } from "./playground-store";

const MAX_REQUEST = 8000;
/** References per turn, pictures per reference (a video's frames), bytes per picture, bytes per upload. */
const MAX_REFS = 6;
const MAX_FILES = 12;
const MAX_PICTURE = 8 * 1024 * 1024;
const MAX_BODY = 80 * 1024 * 1024;
/** What a request says when the user sent only references. */
const REF_ONLY = { assemble: "Make an effect like the attached reference.", layer: "Change this layer to look like the attached reference." };

/** A model the chat offers: one Codex lists for this account. */
export interface CodexModel {
    slug: string;
    name: string;
    description: string;
    efforts: string[];
    defaultEffort: string;
}

/**
 * The models Codex lists for the signed-in account, from the cache it keeps ($CODEX_HOME/models_cache.json, refreshed
 * by Codex itself), best first. Hidden ones (visibility "hide") are left out, as Codex's own picker does.
 */
function codexModels(): CodexModel[] {
    const file = join(process.env.CODEX_HOME ?? join(homedir(), ".codex"), "models_cache.json");
    if (!existsSync(file)) throw new Error(`no Codex model list at ${file}: run codex once to fetch it`);
    type Entry = { slug: string; display_name?: string; description?: string; visibility?: string; priority?: number; default_reasoning_level?: string; supported_reasoning_levels?: { effort: string }[] };
    const models = (JSON.parse(readFileSync(file, "utf8")) as { models?: Entry[] }).models ?? [];
    return models
        .filter((m) => m.visibility !== "hide" && m.supported_reasoning_levels?.length)
        .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99))
        .map((m) => {
            const efforts = m.supported_reasoning_levels!.map((l) => l.effort);
            return { slug: m.slug, name: m.display_name ?? m.slug, description: m.description ?? "", efforts, defaultEffort: efforts.includes(m.default_reasoning_level ?? "") ? m.default_reasoning_level! : efforts[0] };
        });
}

function alive(pid: number | undefined): boolean {
    if (!pid) return false;
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

export function playground(): Plugin {
    let root = "";
    // This dev server's address: a turn pictures the effect and its reference through it (layerlib.html).
    let base = "";

    const readTurns = (id: string): PlaygroundTurn[] => {
        const dir = turnsDir(root, id);
        if (!existsSync(dir)) return [];
        return readdirSync(dir)
            .filter((f) => /^\d+\.json$/.test(f))
            .map((f) => {
                const path = join(dir, f);
                const t = JSON.parse(readFileSync(path, "utf8")) as PlaygroundTurn;
                // The runner died without writing its result (dev server restart, crash).
                if (t.status === "running" && t.pid && !alive(t.pid)) {
                    t.status = "interrupted";
                    t.finishedAt = new Date().toISOString();
                    writeFileSync(path, JSON.stringify(t, null, 2) + "\n");
                }
                return t;
            })
            .sort((a, b) => a.n - b.n);
    };

    const session = (id: string) => {
        const meta = JSON.parse(readFileSync(join(sessionDir(root, id), "session.json"), "utf8"));
        return { ...meta, turns: readTurns(id) };
    };

    const startTurn = (id: string, body: Record<string, unknown>) => {
        const bad = (error: string) => ({ status: 400, body: { error } });
        const kind = (body.kind ?? "assemble") as TurnKind;
        if (!["assemble", "layer-edit", "layer-revert", "layer-add", "layer-remove"].includes(kind)) return bad("a turn assembles (layers from the library), edits, adds or removes a layer, or takes a layer's edit back");
        const codeOnly = kind === "layer-revert" || kind === "layer-add" || kind === "layer-remove";
        const layerKey = typeof body.layerKey === "string" && kind !== "layer-add" ? body.layerKey : "";
        if (kind !== "assemble" && kind !== "layer-add" && !layerKey) return bad("which layer: layerKey");
        let add: PlaygroundTurn["add"];
        if (kind === "layer-add") {
            if (typeof body.layerId !== "string" || !body.layerId) return bad("which library layer: layerId");
            if (body.scale !== undefined && body.scale !== null && !(typeof body.scale === "number" && body.scale > 0 && body.scale <= 20)) return bad("scale: a number in 0–20");
            add = { layerId: body.layerId, ...(typeof body.scale === "number" ? { scale: body.scale } : {}) };
        }
        const refIds = Array.isArray(body.refs) ? body.refs : [];
        if (refIds.length && codeOnly) return bad("this turn takes no references");
        if (refIds.length > MAX_REFS) return bad(`at most ${MAX_REFS} references per request`);
        const refs: RefMeta[] = [];
        for (const r of refIds) {
            const file = typeof r === "string" && REF_ID.test(r) ? join(refDir(root, id, r), "meta.json") : "";
            if (!file || !existsSync(file)) return bad(`no reference ${String(r)} in this session`);
            refs.push(JSON.parse(readFileSync(file, "utf8")) as RefMeta);
        }
        // A code-only turn's line in the chat; the page sends the layer's name as request.
        const named = typeof body.request === "string" && body.request.trim() ? body.request.trim().slice(0, 200) : "";
        const typed =
            kind === "layer-revert"
                ? `Undo layer ${layerKey}`
                : kind === "layer-remove"
                  ? `Remove layer ${named || layerKey}`
                  : add
                    ? `Add layer ${named || add.layerId}${add.scale !== undefined ? ` ×${add.scale}` : ""}`
                    : typeof body.request === "string"
                      ? body.request.trim()
                      : "";
        const request = typed || (refs.length ? REF_ONLY[kind === "assemble" ? "assemble" : "layer"] : "");
        if (!request) return bad("empty request");
        if (request.length > MAX_REQUEST) return bad(`request over ${MAX_REQUEST} characters`);
        let modelChoice: PlaygroundTurn["modelChoice"];
        if (body.model !== undefined && body.model !== null) {
            const m = body.model as { model?: unknown; reasoningEffort?: unknown };
            const known = codexModels().find((x) => x.slug === m.model);
            if (!known) return bad(`model ${String(m.model)} is not one Codex offers this account`);
            if (typeof m.reasoningEffort !== "string" || !known.efforts.includes(m.reasoningEffort)) return bad(`${known.slug} takes reasoning effort ${known.efforts.join(", ")}`);
            if (codeOnly) return bad("this turn calls no model");
            modelChoice = { model: known.slug, reasoningEffort: m.reasoningEffort };
        }
        const turns = readTurns(id);
        if (turns.some((t) => t.status === "running")) return { status: 409, body: { error: "a turn is still running in this session" } };
        const turn: PlaygroundTurn = {
            n: (turns.at(-1)?.n ?? 0) + 1,
            kind,
            createdAt: new Date().toISOString(),
            request,
            context: { history: kind !== "assemble" || body.history !== false },
            status: "running",
            ...(layerKey ? { layerKey } : {}),
            ...(add ? { add } : {}),
            ...(refs.length ? { refs } : {}),
            ...(modelChoice ? { modelChoice } : {}),
        };
        if (body.baseTurn !== undefined && body.baseTurn !== null) {
            const base = turns.find((t) => t.n === body.baseTurn && EFFECT_KINDS.includes(t.kind) && t.status === "done" && t.result?.valid);
            if (!base) return bad(`turn ${body.baseTurn} has no valid assembled effect`);
            turn.baseTurn = base.n;
        } else if (kind !== "assemble") return bad("which effect: baseTurn");
        const n = turn.n;
        mkdirSync(turnsDir(root, id), { recursive: true });
        const file = turnFile(root, id, n);
        writeFileSync(file, JSON.stringify(turn, null, 2) + "\n");
        const log = openSync(join(turnsDir(root, id), `${String(n).padStart(2, "0")}.log`), "a");
        // Own process group, so stop can end the runner and the model CLI it started.
        const child = spawn(process.execPath, [join(root, "node_modules/tsx/dist/cli.mjs"), "src/harness/playground.ts", "turn", "--session", id, "--turn", String(n)], {
            cwd: root,
            detached: true,
            stdio: ["ignore", log, log],
            env: { ...process.env, ...(base ? { LAYERLIB_BASE: base } : {}) },
        });
        child.unref();
        turn.pid = child.pid;
        writeFileSync(file, JSON.stringify(turn, null, 2) + "\n");
        return { status: 202, body: turn };
    };

    const stopTurn = (id: string, n: number) => {
        const file = turnFile(root, id, n);
        if (!existsSync(file)) return { status: 404, body: { error: "no such turn" } };
        const t = JSON.parse(readFileSync(file, "utf8")) as PlaygroundTurn;
        if (t.status !== "running") return { status: 409, body: { error: `turn is ${t.status}` } };
        if (t.pid && alive(t.pid)) {
            try {
                process.kill(-t.pid, "SIGTERM");
            } catch {
                process.kill(t.pid, "SIGTERM");
            }
        }
        t.status = "stopped";
        t.finishedAt = new Date().toISOString();
        writeFileSync(file, JSON.stringify(t, null, 2) + "\n");
        return { status: 200, body: t };
    };

    const sessionIds = () => {
        const dir = sessionsDir(root);
        return existsSync(dir) ? readdirSync(dir).filter((d) => SESSION_ID.test(d)) : [];
    };

    /** Removes a session's turns, model outputs and preview copies. Inspector captures (.inspector/) are a shared cache. */
    const deleteSession = (id: string): string | null => {
        if (readTurns(id).some((t) => t.status === "running")) return "a turn is still running: stop it first";
        rmSync(sessionDir(root, id), { recursive: true, force: true });
        rmSync(join(root, "public/recipes/playground", id), { recursive: true, force: true });
        return null;
    };

    /** A reference's pictures, written from the page's data URLs (PNG or JPEG only: what the model takes). */
    const storeRef = (id: string, body: Record<string, unknown>) => {
        const bad = (error: string) => ({ status: 400, body: { error } });
        const kind = body.kind === "video" ? "video" : body.kind === "image" ? "image" : null;
        if (!kind) return bad("kind: image or video");
        const urls = Array.isArray(body.files) ? body.files : [];
        if (!urls.length || urls.length > (kind === "image" ? 1 : MAX_FILES)) return bad(kind === "image" ? "one picture" : `1–${MAX_FILES} frames`);
        const pictures: { ext: string; data: Buffer }[] = [];
        for (const u of urls) {
            const m = typeof u === "string" ? /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(u) : null;
            if (!m) return bad("pictures as PNG or JPEG data URLs");
            const data = Buffer.from(m[2], "base64");
            if (data.length > MAX_PICTURE) return bad(`a picture over ${MAX_PICTURE >> 20} MB`);
            pictures.push({ ext: m[1] === "png" ? "png" : "jpg", data });
        }
        const ref = `r-${randomBytes(4).toString("hex")}`;
        const dir = refDir(root, id, ref);
        mkdirSync(dir, { recursive: true });
        const files = pictures.map((p, i) => {
            const f = `f${String(i).padStart(2, "0")}.${p.ext}`;
            writeFileSync(join(dir, f), p.data);
            return f;
        });
        const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : undefined);
        const times = Array.isArray(body.frameTimes) ? body.frameTimes.map(num) : [];
        const meta: RefMeta = {
            id: ref,
            kind,
            name: typeof body.name === "string" ? body.name.slice(0, 200) : kind,
            files,
            ...(kind === "video" && num(body.durationSec) !== undefined ? { durationSec: num(body.durationSec) } : {}),
            ...(kind === "video" && times.length === files.length && times.every((t) => t !== undefined) ? { frameTimes: times as number[] } : {}),
        };
        writeFileSync(join(dir, "meta.json"), JSON.stringify(meta, null, 2) + "\n");
        return { status: 201, body: meta };
    };

    const readBody = (req: IncomingMessage) =>
        new Promise<unknown>((done, failed) => {
            let text = "";
            let size = 0;
            req.on("data", (d: Buffer) => {
                size += d.length;
                if (size > MAX_BODY) {
                    failed(new Error(`upload over ${MAX_BODY >> 20} MB`));
                    req.destroy();
                    return;
                }
                text += d;
            });
            req.on("end", () => {
                try {
                    done(text ? JSON.parse(text) : {});
                } catch (e) {
                    failed(e);
                }
            });
            req.on("error", failed);
        });

    const send = (res: ServerResponse, status: number, body: unknown, type = "application/json") => {
        res.statusCode = status;
        res.setHeader("content-type", `${type}; charset=utf-8`);
        res.end(type === "application/json" ? JSON.stringify(body) : String(body));
    };

    return {
        name: "particle-ai-playground",
        apply: "serve",
        configResolved(config) {
            root = config.root;
        },
        configureServer(server) {
            server.middlewares.use("/api/playground", async (req, res) => {
                if (!base && req.headers.host) base = `http://${req.headers.host}`;
                try {
                    const url = new URL(req.url ?? "/", "http://x");
                    const parts = url.pathname.split("/").filter(Boolean);
                    const method = req.method ?? "GET";
                    if (parts.length === 1 && parts[0] === "models" && method === "GET") return send(res, 200, codexModels());
                    if (parts[0] !== "sessions") return send(res, 404, { error: "not found" });
                    if (parts.length === 1 && method === "GET") {
                        const list = sessionIds()
                            .map((id) => {
                                const s = session(id);
                                return { id, createdAt: s.createdAt, turns: s.turns.length, title: s.turns[0]?.request.slice(0, 80) ?? "" };
                            })
                            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
                        return send(res, 200, list);
                    }
                    if (parts.length === 1 && method === "POST") {
                        const now = new Date();
                        const stamp = now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
                        const id = `s-${stamp}-${randomBytes(2).toString("hex")}`;
                        mkdirSync(turnsDir(root, id), { recursive: true });
                        writeFileSync(join(sessionDir(root, id), "session.json"), JSON.stringify({ id, createdAt: now.toISOString() }, null, 2) + "\n");
                        return send(res, 201, session(id));
                    }
                    if (parts.length === 2 && parts[1] === "prune" && method === "POST") {
                        const body = (await readBody(req)) as { keep?: unknown };
                        const keep = Array.isArray(body.keep) ? body.keep.filter((k): k is string => typeof k === "string") : [];
                        const deleted: string[] = [];
                        const kept: { id: string; reason: string }[] = [];
                        for (const sid of sessionIds()) {
                            if (keep.includes(sid)) continue;
                            const err = deleteSession(sid);
                            if (err) kept.push({ id: sid, reason: err });
                            else deleted.push(sid);
                        }
                        return send(res, 200, { deleted, kept });
                    }
                    const id = parts[1];
                    if (!SESSION_ID.test(id) || !existsSync(join(sessionDir(root, id), "session.json"))) {
                        return send(res, 404, { error: "no such session" });
                    }
                    if (parts.length === 2 && method === "GET") return send(res, 200, session(id));
                    if (parts.length === 2 && method === "DELETE") {
                        const err = deleteSession(id);
                        return err ? send(res, 409, { error: err }) : send(res, 200, { deleted: [id] });
                    }
                    if (parts.length === 3 && parts[2] === "turns" && method === "POST") {
                        const r = startTurn(id, (await readBody(req)) as Record<string, unknown>);
                        return send(res, r.status, r.body);
                    }
                    if (parts[2] === "refs" && parts.length === 3 && method === "POST") {
                        const r = storeRef(id, (await readBody(req)) as Record<string, unknown>);
                        return send(res, r.status, r.body);
                    }
                    if (parts[2] === "refs" && parts.length === 5 && method === "GET") {
                        const file = REF_ID.test(parts[3]) && REF_FILE.test(parts[4]) ? join(refDir(root, id, parts[3]), parts[4]) : "";
                        if (!file || !existsSync(file)) return send(res, 404, { error: "no such picture" });
                        res.statusCode = 200;
                        res.setHeader("content-type", file.endsWith(".png") ? "image/png" : "image/jpeg");
                        res.setHeader("cache-control", "private, max-age=86400, immutable");
                        return res.end(readFileSync(file));
                    }
                    const n = Number(parts[3]);
                    if (parts[2] === "turns" && Number.isInteger(n) && n > 0) {
                        if (parts[4] === "stop" && method === "POST") {
                            const r = stopTurn(id, n);
                            return send(res, r.status, r.body);
                        }
                    }
                    return send(res, 404, { error: "not found" });
                } catch (e) {
                    return send(res, 500, { error: (e as Error).message });
                }
            });
        },
    };
}
