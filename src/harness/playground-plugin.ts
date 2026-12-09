// Dev-server API for the prompt playground (the panel in src/playground.ts). Each turn runs in its own process
// (src/harness/playground.ts) because a model call takes minutes; the panel polls the session.
//   GET  /api/playground/info                         context sizes (estimates)
//   GET  /api/playground/sessions                     sessions, newest first
//   POST /api/playground/sessions                     new session
//   GET  /api/playground/sessions/<id>                session with its turns
//   DELETE /api/playground/sessions/<id>              deletes a session: its folder and its preview copies
//   POST /api/playground/sessions/prune               { keep: [ids] }: deletes every other session
//                                                     (sessions with a running turn are kept in both cases)
//   POST /api/playground/sessions/<id>/turns          starts a turn: { kind, request, history, knowledge } and
//        baseTurn (recipe to start from), planTurn + plan (build), layer (layer); see TurnKind
//   POST /api/playground/sessions/<id>/turns/<n>/stop stops a running turn
//   GET  /api/playground/sessions/<id>/turns/<n>/prompt  the exact prompt the model got (text)
// Only one turn runs per session at a time: a follow-up builds on the previous answer.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { Plugin } from "vite";
import { LAYER_TYPES, checkPlan, type LayerPlan, type LayerType } from "../layer-plan";
import { entryId, isCommon, readGuide } from "./layer-guide";
import { SESSION_ID, sessionDir, sessionsDir, turnFile, turnsDir, type PlaygroundTurn, type TurnKind } from "./playground-store";

const KINDS: TurnKind[] = ["recipe", "plan", "build", "layer"];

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

    const contextInfo = () => {
        const est = (path: string) => (existsSync(join(root, path)) ? Math.round(readFileSync(join(root, path), "utf8").length / 4) : 0);
        let knowledge = { files: 0, estTokens: 0 };
        try {
            const m = JSON.parse(readFileSync(join(root, "knowledge/manifest.json"), "utf8"));
            const files = m.files.filter((f: { status: string }) => f.status !== "retired");
            knowledge = { files: files.length, estTokens: files.reduce((a: number, f: { estTokens: number }) => a + f.estTokens, 0) };
        } catch {
            // no knowledge manifest: the panel shows 0 files
        }
        let guide = { commonTokens: 0, catalogueTokens: 0, types: {} as Record<string, number> };
        try {
            const { entries } = readGuide(root);
            const tokens = (text: string) => Math.round(text.length / 4);
            const all = [...entries.values()];
            guide = {
                commonTokens: all.filter((e) => isCommon(e.id)).reduce((a, e) => a + tokens(e.text), 0),
                catalogueTokens: all.filter((e) => !isCommon(e.id)).reduce((a, e) => a + tokens(e.useFor) + 6, 0),
                types: Object.fromEntries(LAYER_TYPES.map((t) => [t.id, tokens(entries.get(entryId(t.id))?.text ?? "")])),
            };
        } catch {
            // no guide file: the panel shows 0
        }
        return { contract: { estTokens: est("src/harness/contract.md") }, knowledge, guide };
    };

    const startTurn = (id: string, body: Record<string, unknown>) => {
        const bad = (error: string) => ({ status: 400, body: { error } });
        const kind = (body.kind ?? "recipe") as TurnKind;
        if (!KINDS.includes(kind)) return bad(`kind must be ${KINDS.join(" | ")}`);
        const request = typeof body.request === "string" ? body.request.trim() : "";
        // A build may go without a note: the plan is the request.
        if (!request && kind !== "build") return bad("empty request");
        if (request.length > MAX_REQUEST) return bad(`request over ${MAX_REQUEST} characters`);
        const turns = readTurns(id);
        if (turns.some((t) => t.status === "running")) return { status: 409, body: { error: "a turn is still running in this session" } };
        const recipeTurn = (n: unknown) => turns.find((t) => t.n === n && t.status === "done" && t.kind !== "plan" && t.result?.valid);
        const turn: PlaygroundTurn = {
            n: (turns.at(-1)?.n ?? 0) + 1,
            kind,
            createdAt: new Date().toISOString(),
            request,
            context: { history: body.history !== false, knowledge: body.knowledge === true, layerGuide: body.layerGuide !== false },
            status: "running",
        };
        if (body.baseTurn !== undefined && body.baseTurn !== null) {
            if (!recipeTurn(body.baseTurn)) return bad(`turn ${body.baseTurn} has no valid recipe`);
            turn.baseTurn = body.baseTurn as number;
        }
        if (kind === "build") {
            const from = turns.find((t) => t.n === body.planTurn && t.kind === "plan" && t.status === "done");
            if (!from) return bad(`turn ${body.planTurn} is not a finished plan`);
            const errors = checkPlan(body.plan);
            if (errors.length) return bad(`plan: ${errors.slice(0, 5).join("; ")}`);
            turn.planTurn = from.n;
            turn.plan = body.plan as LayerPlan;
        }
        if (kind === "layer") {
            if (typeof body.layer !== "string" || !body.layer) return bad("layer: emitter id");
            if (turn.baseTurn === undefined) return bad("layer: baseTurn (the recipe to change)");
            turn.layer = body.layer;
            if (body.layerType !== undefined) {
                if (!LAYER_TYPES.some((t) => t.id === body.layerType)) return bad(`layerType must be ${LAYER_TYPES.map((t) => t.id).join(" | ")}`);
                turn.layerType = body.layerType as LayerType;
            }
        }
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
                try {
                    const url = new URL(req.url ?? "/", "http://x");
                    const parts = url.pathname.split("/").filter(Boolean);
                    const method = req.method ?? "GET";
                    if (parts[0] === "info" && method === "GET") {
                        return send(res, 200, { context: contextInfo() });
                    }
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
                        if (parts[4] === "prompt" && method === "GET") {
                            const path = join(turnsDir(root, id), String(n).padStart(2, "0"), "prompt.md");
                            return existsSync(path) ? send(res, 200, readFileSync(path, "utf8"), "text/plain") : send(res, 404, "no prompt yet", "text/plain");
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
