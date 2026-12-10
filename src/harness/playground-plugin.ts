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
//        by an agent; { kind: "layer-revert", layerKey, baseTurn }: that layer's edit taken back (see TurnKind)
//   POST /api/playground/sessions/<id>/turns/<n>/stop stops a running turn
// Only one turn runs per session at a time: a follow-up builds on the previous answer.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { Plugin } from "vite";
import { EFFECT_KINDS, SESSION_ID, sessionDir, sessionsDir, turnFile, turnsDir, type PlaygroundTurn, type TurnKind } from "./playground-store";

const MAX_REQUEST = 8000;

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
        if (!["assemble", "layer-edit", "layer-revert"].includes(kind)) return bad("a turn assembles (layers from the library), edits a layer or takes a layer's edit back");
        const layerKey = typeof body.layerKey === "string" ? body.layerKey : "";
        if (kind !== "assemble" && !layerKey) return bad("which layer: layerKey");
        const request = kind === "layer-revert" ? `Hoàn tác lớp ${layerKey}` : typeof body.request === "string" ? body.request.trim() : "";
        if (!request) return bad("empty request");
        if (request.length > MAX_REQUEST) return bad(`request over ${MAX_REQUEST} characters`);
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

    const readBody = (req: IncomingMessage) =>
        new Promise<unknown>((done, failed) => {
            let text = "";
            req.on("data", (d) => (text += d));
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
