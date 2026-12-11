// Every model call goes through here: runs `codex exec --json` (execCodex) or `claude -p --output-format stream-json`
// (execModel with bin "claude"), and logs the call live into .model-log/<id>/ for the model-log dashboard (npm run
// models): call.json (settings, status, timing, usage), prompt.md, events.jsonl (each CLI event as it arrives, with
// its time since the start), stderr.log and, at the end, response.txt.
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
    /** The CLI child process (codex or claude), once it has started. */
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

type ExecResult = { code: number | null; stdout: string; stderr: string; ms: number };

/** Called with each CLI event as it arrives (a line that is not JSON comes as { type: "raw", text }), t ms after the start. */
export type OnEvent = (e: unknown, t: number) => void;

export function execCodex(o: { argv: string[]; prompt: string; cwd: string; timeoutMs: number; logDir: string; onEvent?: OnEvent }): Promise<ExecResult> {
    const effort = flag(o.argv, "-c")?.match(/model_reasoning_effort="?([^"]+)"?/)?.[1] ?? null;
    return execModel({
        ...o,
        bin: "codex",
        meta: { model: flag(o.argv, "-m"), reasoningEffort: effort, sandbox: flag(o.argv, "-s"), images: o.argv.flatMap((a, i) => (o.argv[i - 1] === "-i" ? [a] : [])) },
        responseFile: flag(o.argv, "-o"),
    });
}

/**
 * A model CLI (codex or claude) run with the prompt on stdin, logged as execCodex says. meta is what call.json shows;
 * responseFile, when the CLI writes its answer to a file, is copied to the log as response.txt. onEvent sees each event
 * live (a caller's progress lines); an exception it throws is the caller's bug and is not caught here.
 */
export function execModel(o: {
    bin: "codex" | "claude";
    argv: string[];
    prompt: string;
    cwd: string;
    timeoutMs: number;
    logDir: string;
    meta: Pick<CallRecord, "model" | "reasoningEffort" | "sandbox" | "images">;
    responseFile?: string | null;
    onEvent?: OnEvent;
}): Promise<ExecResult> {
    const id = newId();
    const dir = join(MODEL_LOG, id);
    mkdirSync(dir, { recursive: true });
    const record: CallRecord = {
        id,
        label: relative(ROOT, resolve(o.logDir)),
        pid: process.pid,
        startedAt: new Date().toISOString(),
        ...o.meta,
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
        const child = spawn(o.bin, o.argv, { cwd: o.cwd, stdio: ["pipe", "pipe", "pipe"] });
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
                    // Codex reports usage on turn.completed, Claude on its final result event.
                    const type = (e as { type?: string }).type;
                    if (type === "turn.completed" || type === "result") record.usage = (e as { usage?: unknown }).usage;
                    o.onEvent?.(e, t);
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
            const out = o.responseFile;
            if (out && existsSync(out)) writeFileSync(join(dir, "response.txt"), readFileSync(out));
            Object.assign(record, { status: timedOut ? "timeout" : code === 0 ? "done" : "failed", finishedAt: new Date().toISOString(), ms, exitCode: code });
            save();
            done({ code, stdout, stderr, ms });
        });
        child.stdin.end(o.prompt);
    });
}
