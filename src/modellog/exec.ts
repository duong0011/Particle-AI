// Every model call goes through here: runs `codex exec --json`, and logs the call live into .model-log/<id>/ for the
// model-log dashboard (npm run models): call.json (settings, status, timing, usage), prompt.md, events.jsonl (each
// Codex event as it arrives, with its time since the start), stderr.log and, at the end, response.txt.
// The caller still writes its own copies (prompt.md, events.jsonl, ...) where it always did.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
export const MODEL_LOG = resolve(ROOT, ".model-log");

export interface CallRecord {
    id: string;
    /** The caller's own log folder, relative to the repo: says which stage made the call. */
    label: string;
    /** The process that made the call (the dev server or a harness run). */
    pid: number;
    /** The `codex` child process, once it has started. */
    codexPid?: number;
    startedAt: string;
    model: string | null;
    reasoningEffort: string | null;
    sandbox: string | null;
    images: string[];
    promptChars: number;
    argv: string[];
    status: "running" | "done" | "failed" | "timeout";
    finishedAt?: string;
    ms?: number;
    exitCode?: number | null;
    usage?: unknown;
}

const flag = (argv: string[], name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] ?? null : null;
};

function newId(): string {
    const d = new Date();
    const p = (n: number, w = 2) => String(n).padStart(w, "0");
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${p(d.getMilliseconds(), 3)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function execCodex(o: { argv: string[]; prompt: string; cwd: string; timeoutMs: number; logDir: string }): Promise<{ code: number | null; stdout: string; stderr: string; ms: number }> {
    const id = newId();
    const dir = join(MODEL_LOG, id);
    mkdirSync(dir, { recursive: true });
    const effort = flag(o.argv, "-c")?.match(/model_reasoning_effort="?([^"]+)"?/)?.[1] ?? null;
    const record: CallRecord = {
        id,
        label: relative(ROOT, resolve(o.logDir)),
        pid: process.pid,
        startedAt: new Date().toISOString(),
        model: flag(o.argv, "-m"),
        reasoningEffort: effort,
        sandbox: flag(o.argv, "-s"),
        images: o.argv.flatMap((a, i) => (o.argv[i - 1] === "-i" ? [a] : [])),
        promptChars: o.prompt.length,
        argv: o.argv,
        status: "running",
    };
    const save = () => writeFileSync(join(dir, "call.json"), JSON.stringify(record, null, 2) + "\n");
    save();
    writeFileSync(join(dir, "prompt.md"), o.prompt);
    writeFileSync(join(dir, "events.jsonl"), "");

    return new Promise((done, failed) => {
        const started = Date.now();
        const child = spawn("codex", o.argv, { cwd: o.cwd, stdio: ["pipe", "pipe", "pipe"] });
        if (child.pid != null) {
            record.codexPid = child.pid;
            save();
        }
        let stdout = "", stderr = "", partial = "", timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            child.kill("SIGTERM");
        }, o.timeoutMs);
        const logLines = (text: string) => {
            const t = Date.now() - started;
            const out = text
                .split("\n")
                .filter((l) => l.trim())
                .map((l) => {
                    let e: unknown;
                    try {
                        e = JSON.parse(l);
                    } catch {
                        e = { type: "raw", text: l };
                    }
                    if ((e as { type?: string }).type === "turn.completed") record.usage = (e as { usage?: unknown }).usage;
                    return JSON.stringify({ t, e }) + "\n";
                })
                .join("");
            if (out) appendFileSync(join(dir, "events.jsonl"), out);
        };
        child.stdout.on("data", (d) => {
            stdout += d;
            partial += d;
            const cut = partial.lastIndexOf("\n");
            if (cut >= 0) {
                logLines(partial.slice(0, cut));
                partial = partial.slice(cut + 1);
            }
        });
        child.stderr.on("data", (d) => {
            stderr += d;
            appendFileSync(join(dir, "stderr.log"), d);
        });
        child.on("error", (err) => {
            clearTimeout(timer);
            Object.assign(record, { status: "failed", finishedAt: new Date().toISOString(), ms: Date.now() - started, exitCode: null });
            save();
            failed(err);
        });
        child.on("close", (code) => {
            clearTimeout(timer);
            if (partial) logLines(partial);
            const ms = Date.now() - started;
            const out = flag(o.argv, "-o");
            if (out && existsSync(out)) writeFileSync(join(dir, "response.txt"), readFileSync(out));
            Object.assign(record, { status: timedOut ? "timeout" : code === 0 ? "done" : "failed", finishedAt: new Date().toISOString(), ms, exitCode: code });
            save();
            done({ code, stdout, stderr, ms });
        });
        child.stdin.end(o.prompt);
    });
}
