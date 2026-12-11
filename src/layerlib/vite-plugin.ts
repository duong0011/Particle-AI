// Dev-server API of the layer library viewer:
//   POST /layerlib-api/assemble {request, rounds} → runs the assemble step (and refine rounds when asked) with this
//        dev server as the shots' base, streaming the CLI's lines back; last "@@done <name>" or "@@error <message>".
//        One run at a time.
//   POST /layerlib-api/review {id, role, note?} → a person approves or fixes a layer's role (review.ts), saved in
//        cards.json for the layer and its copies; {id, role: null} takes the review back. → {cards: [changed cards]}
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { applyReview } from "./review";
import type { LayerCard } from "./types";

// import.meta.url, not import.meta.dirname: Vite bundles the config and rewrites only import.meta.url to this file.
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const INDEX = join(ROOT, "public", "layerlib", "assembled", "index.json");
// paths.ts CARDS_FILE; not imported, since it resolves from import.meta.dirname, which the bundled config does not keep.
const CARDS = join(ROOT, "public", "layerlib", "cards.json");

export function layerlibApi(): Plugin {
    let busy = false;
    return {
        name: "layerlib-api",
        configureServer(server) {
            server.middlewares.use("/layerlib-api/review", (req, res) => {
                const send = (status: number, body: unknown) => void res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(JSON.stringify(body));
                if (req.method !== "POST") return send(405, { error: "POST only" });
                let body = "";
                req.on("data", (d) => (body += d));
                req.on("end", () => {
                    try {
                        const j = JSON.parse(body || "{}") as { id?: unknown; role?: unknown; note?: unknown };
                        if (typeof j.id !== "string" || !j.id) return send(400, { error: "id: layer id" });
                        const cards = JSON.parse(readFileSync(CARDS, "utf8")) as LayerCard[];
                        const review = j.role === null ? null : { role: String(j.role ?? ""), note: typeof j.note === "string" ? j.note : undefined };
                        const changed = applyReview(cards, j.id, review);
                        writeFileSync(CARDS, JSON.stringify(cards, null, 2) + "\n");
                        send(200, { cards: changed });
                    } catch (e) {
                        send(400, { error: (e as Error).message });
                    }
                });
            });
            server.middlewares.use("/layerlib-api/assemble", (req, res) => {
                if (req.method !== "POST") return void res.writeHead(405).end();
                if (busy) return void res.writeHead(409, { "content-type": "text/plain; charset=utf-8" }).end("@@error another effect is being assembled, wait until it is done\n");
                let body = "";
                req.on("data", (d) => (body += d));
                req.on("end", () => {
                    let request = "", rounds = 0;
                    try {
                        const j = JSON.parse(body) as { request?: unknown; rounds?: unknown };
                        request = String(j.request ?? "").trim().slice(0, 500);
                        rounds = Math.max(0, Math.min(5, Math.floor(Number(j.rounds) || 0)));
                    } catch {
                        // bad body: answered below
                    }
                    if (!request) return void res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }).end("@@error missing request\n");
                    busy = true;
                    res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
                    const base = `http://${req.headers.host ?? "localhost:5173"}`;
                    const args = ["tsx", "src/layerlib/cli.ts", "assemble", request, "--base", base, ...(rounds ? ["--rounds", String(rounds)] : [])];
                    const child = spawn("npx", args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
                    const before = newest();
                    child.stdout.on("data", (d) => res.write(String(d).split("\n").filter((l) => !l.startsWith("shots/")).join("\n")));
                    child.stderr.on("data", (d) => res.write(String(d)));
                    child.on("close", (code) => {
                        busy = false;
                        const name = newest();
                        res.end(code === 0 && name && name !== before ? `\n@@done ${name}\n` : `\n@@error assembly did not finish (exit ${code})\n`);
                    });
                    // The page went away: stop the run. (Not req "close": that fires once the body is read.)
                    res.on("close", () => {
                        if (!res.writableEnded) child.kill("SIGTERM");
                    });
                });
            });
        },
    };
}

function newest(): string | null {
    if (!existsSync(INDEX)) return null;
    const index = JSON.parse(readFileSync(INDEX, "utf8")) as { name: string }[];
    return index[0]?.name ?? null;
}
