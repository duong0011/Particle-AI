// One model call of the layer library (tag, assemble): a model CLI with the harness's model settings (run.ts SETTINGS)
// or another model (VIBE_MODEL), or the one the user picked for a playground turn (setModelOverride),
// from an empty folder without user config, structured output, optional pictures. Writes prompt.md, events.jsonl,
// stderr.log and response.txt into dir, and returns the parsed answer.
// The CLI: Claude Code (claude -p) by default, Codex (codex exec) with LAYERLIB_CLI=codex. A Codex model name (a
// step's default, or one picked in the playground) runs on Claude as CLAUDE_MODEL, with its reasoning effort.
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { SETTINGS } from "../harness/run";
import { execCodex, execModel, type OnEvent } from "../modellog/exec";
import { ROOT } from "./paths";

/** Which CLI runs the layer library's models. */
export const CLI: "claude" | "codex" = process.env.LAYERLIB_CLI === "codex" ? "codex" : "claude";

/** The Claude model a call runs on when its choice names no Claude model. */
export const CLAUDE_MODEL = "claude-sonnet-5-5";

/** A model choice as Claude takes it: a Claude model (or alias) as it is, else CLAUDE_MODEL; effort low…max. */
export function claudeChoice(m: ModelChoice): { model: string; effort: string } {
    const claude = /^(claude-|sonnet|opus|haiku|fable)/.test(m.model);
    const effort = ({ minimal: "low", none: "low" } as Record<string, string>)[m.reasoningEffort] ?? m.reasoningEffort;
    return { model: claude ? m.model : CLAUDE_MODEL, effort: ["low", "medium", "high", "xhigh", "max"].includes(effort) ? effort : "medium" };
}

/**
 * Pictures for Claude, which takes no image flag: their paths, in order, for it to open with its Read tool (granted on
 * their folders), as the prompt's last section.
 */
function picturesSection(images: string[]): string {
    if (!images.length) return "";
    return `\n\n## Pictures\n\nOpen every picture below with the Read tool before you answer, in this order; "the first picture" and so on mean this order.\n\n${images.map((f, i) => `${i + 1}. ${resolve(f)}`).join("\n")}\n`;
}

/**
 * Runs Claude Code headless (claude -p): no settings, CLAUDE.md, hooks or MCP of the user's (--setting-sources "",
 * --strict-mcp-config), no saved session, the answer held to the schema (--json-schema), events streamed to the log.
 * tools: the built-in tools it may use ("" none). Returns the structured answer as execCodex's callers read theirs.
 */
async function runClaude(o: { prompt: string; schema: string; images: string[]; cwd: string; tools: string; allowed: string[]; extra: string[]; model: ModelChoice; logDir: string; onEvent?: OnEvent }) {
    const c = claudeChoice(o.model);
    const tools = o.images.length && !o.tools.split(",").includes("Read") ? [o.tools, "Read"].filter(Boolean).join(",") : o.tools;
    const dirs = [...new Set(o.images.map((f) => dirname(resolve(f))))];
    const argv = [
        "-p",
        "--model", c.model,
        "--effort", c.effort,
        "--output-format", "stream-json",
        "--verbose",
        "--json-schema", readFileSync(join(ROOT, o.schema), "utf8"),
        "--setting-sources", "",
        "--strict-mcp-config",
        "--no-session-persistence",
        "--tools", tools,
        ...(o.allowed.length || o.images.length ? ["--allowedTools", ...new Set([...o.allowed, ...(o.images.length ? ["Read"] : [])])] : []),
        ...(dirs.length ? ["--add-dir", ...dirs] : []),
        ...o.extra,
    ];
    const prompt = o.prompt + picturesSection(o.images);
    const result = await execModel({ bin: "claude", argv, prompt, cwd: o.cwd, timeoutMs: SETTINGS.timeoutMs, logDir: o.logDir, meta: { model: c.model, reasoningEffort: c.effort, sandbox: tools || "no tools", images: o.images }, onEvent: o.onEvent });
    // The final event: { type: "result", is_error, structured_output, result }.
    let final: { is_error?: boolean; structured_output?: unknown; result?: string; subtype?: string } | null = null;
    for (const line of result.stdout.split("\n")) {
        try {
            const e = JSON.parse(line);
            if (e?.type === "result") final = e;
        } catch {
            // not an event line
        }
    }
    const error =
        !final ? `no answer (exit ${result.code}): ${(result.stderr.trim() || result.stdout.trim()).split("\n").slice(-3).join(" ")}`
        : final.is_error || final.structured_output === undefined ? `claude ${final.subtype ?? "error"}: ${String(final.result ?? "no structured output").slice(0, 300)}`
        : null;
    return { result, value: error ? null : final!.structured_output, error };
}

/**
 * The Vibe pipeline's model (assemble.ts pickLayers, expect.ts): reading a request and adjusting library layers needs
 * no heavy reasoning, so a small, fast model. (gpt-6.2-luna is not offered to this account's Codex; gpt-6-luna is the
 * newest Luna it has.) Tag and resolve keep the harness's model (run.ts SETTINGS).
 */
export const VIBE_MODEL = { model: "gpt-6-luna", reasoningEffort: "low" };

/**
 * Appended to every prompt of callModel and callAgent: requests are often typed in Vietnamese, and every text the
 * model writes (summaries, reasons, notes, why) must still come back in English.
 */
export const ENGLISH_ONLY =
    "\n\n## Language\n\nWrite every text field of your answer in English, even when the request or the user's words are in another language. Quote the user's words only where a field asks for them.\n";

export interface ModelChoice {
    model: string;
    reasoningEffort: string;
}

/**
 * The model the user picked in the playground chat for one turn (src/harness/playground.ts sets it, once, before
 * the turn's steps run; each turn is its own process). It replaces every step's model, VIBE_MODEL and SETTINGS alike.
 */
let override: ModelChoice | undefined;
export function setModelOverride(m: ModelChoice | undefined) {
    override = m;
}
/** The model a step that would use `fallback` actually calls, as "model (effort)". */
export const modelLabel = (fallback: ModelChoice) => {
    const m = override ?? fallback;
    if (CLI === "claude") {
        const c = claudeChoice(m);
        return `${c.model} (${c.effort})`;
    }
    return `${m.model} (${m.reasoningEffort})`;
};

export async function callModel(o: { prompt: string; schema: string; images?: string[]; dir: string; model?: ModelChoice }): Promise<{ value: unknown; ms: number; error: string | null }> {
    const model = override ?? o.model ?? SETTINGS;
    const prompt = o.prompt + ENGLISH_ONLY;
    mkdirSync(o.dir, { recursive: true });
    writeFileSync(join(o.dir, "prompt.md"), prompt + (o.images?.length ? `\n\n<!-- images: ${o.images.join(", ")} -->\n` : ""));
    const workdir = mkdtempSync(join(tmpdir(), "layerlib-model-"));
    const responseFile = join(o.dir, "response.txt");
    if (CLI === "claude") {
        const started = Date.now();
        const r = await runClaude({ prompt, schema: o.schema, images: o.images ?? [], cwd: workdir, tools: "", allowed: [], extra: [], model, logDir: o.dir });
        rmSync(workdir, { recursive: true, force: true });
        return saveClaude(o.dir, r, Date.now() - started);
    }
    const argv = [
        "exec",
        "-m", model.model,
        "-c", `model_reasoning_effort="${model.reasoningEffort}"`,
        "-s", SETTINGS.sandbox,
        "--ignore-user-config",
        "--ignore-rules",
        "--ephemeral",
        "--skip-git-repo-check",
        "-C", workdir,
        "--output-schema", join(ROOT, o.schema),
        "-o", responseFile,
        "--json",
        ...(o.images ?? []).flatMap((f) => ["-i", f]),
        "-",
    ];
    const started = Date.now();
    const result = await execCodex({ argv, prompt, cwd: workdir, timeoutMs: SETTINGS.timeoutMs, logDir: o.dir });
    rmSync(workdir, { recursive: true, force: true });
    writeFileSync(join(o.dir, "events.jsonl"), result.stdout);
    writeFileSync(join(o.dir, "stderr.log"), result.stderr);
    const ms = Date.now() - started;
    let response = "";
    try {
        response = readFileSync(responseFile, "utf8");
    } catch {
        return { value: null, ms, error: `no answer (exit ${result.code}): ${result.stderr.trim().split("\n").slice(-3).join(" ")}` };
    }
    try {
        return { value: JSON.parse(response), ms, error: null };
    } catch (e) {
        return { value: null, ms, error: `not JSON: ${(e as Error).message}` };
    }
}

/**
 * A coding agent in a workspace (the layer edit, edit-turn.ts): Codex with write access to that folder only
 * (workspace-write: no network for its commands; its image tool still works), the harness's model (run.ts SETTINGS),
 * no user config, a structured final report. Tool calls are its job here, not a sign of trouble (unlike D2's calls).
 * Writes prompt.md, events.jsonl, stderr.log and response.txt into logDir.
 */
export async function callAgent(o: {
    workspace: string;
    prompt: string;
    schema: string;
    images?: string[];
    logDir: string;
    model?: ModelChoice;
    /**
     * The CLI for this call, over LAYERLIB_CLI: codex when the agent must draw a texture (its image tool; Claude has
     * none). A Claude model picked in the playground does not run on Codex: the harness's model (SETTINGS) does.
     */
    cli?: "claude" | "codex";
    /** Progress lines while the agent works (agentProgress): what it says it is doing, and that it is still running. */
    say?: (s: string) => void;
}): Promise<{ value: unknown; ms: number; error: string | null }> {
    const cli = o.cli ?? CLI;
    const picked = override ?? o.model ?? SETTINGS;
    const model = cli === "codex" && /^(claude-|sonnet|opus|haiku|fable)/.test(picked.model) ? SETTINGS : picked;
    const prompt = o.prompt + ENGLISH_ONLY;
    mkdirSync(o.logDir, { recursive: true });
    writeFileSync(join(o.logDir, "prompt.md"), prompt + (o.images?.length ? `\n\n<!-- images: ${o.images.join(", ")} -->\n` : ""));
    const responseFile = join(o.logDir, "response.txt");
    rmSync(responseFile, { force: true });
    // events.jsonl fills as the agent works (it was written only at the end: s-20261211-145946-bcaf looked hung).
    const eventsFile = join(o.logDir, "events.jsonl");
    writeFileSync(eventsFile, "");
    const progress = agentProgress(o.say ?? (() => {}));
    const onEvent: OnEvent = (e, t) => {
        appendFileSync(eventsFile, JSON.stringify(e) + "\n");
        progress.event(e, t);
    };
    try {
        return await runAgent(o, cli, model, prompt, responseFile, onEvent);
    } finally {
        progress.stop();
    }
}

async function runAgent(
    o: { workspace: string; schema: string; images?: string[]; logDir: string },
    cli: "claude" | "codex",
    model: ModelChoice,
    prompt: string,
    responseFile: string,
    onEvent: OnEvent
): Promise<{ value: unknown; ms: number; error: string | null }> {
    if (cli === "claude") {
        // Its files in the workspace, and the commands its prompt gives it (node … edit-check). Claude has no image
        // generation tool: a request for a new texture is reported back, not drawn.
        const started = Date.now();
        const r = await runClaude({
            prompt,
            schema: o.schema,
            images: o.images ?? [],
            cwd: o.workspace,
            tools: "Read,Edit,Write,Glob,Grep,Bash",
            allowed: ["Read", "Edit", "Write", "Glob", "Grep", "Bash(node *)"],
            extra: ["--permission-mode", "acceptEdits"],
            model,
            logDir: o.logDir,
            onEvent,
        });
        return saveClaude(o.logDir, r, Date.now() - started);
    }
    const argv = [
        "exec",
        "-m", model.model,
        "-c", `model_reasoning_effort="${model.reasoningEffort}"`,
        "-s", "workspace-write",
        "--ignore-user-config",
        "--ignore-rules",
        "--ephemeral",
        "--skip-git-repo-check",
        "-C", o.workspace,
        "--output-schema", join(ROOT, o.schema),
        "-o", responseFile,
        "--json",
        ...(o.images ?? []).flatMap((f) => ["-i", f]),
        "-",
    ];
    const started = Date.now();
    const result = await execCodex({ argv, prompt, cwd: o.workspace, timeoutMs: SETTINGS.timeoutMs, logDir: o.logDir, onEvent });
    writeFileSync(join(o.logDir, "events.jsonl"), result.stdout);
    writeFileSync(join(o.logDir, "stderr.log"), result.stderr);
    const ms = Date.now() - started;
    let response = "";
    try {
        response = readFileSync(responseFile, "utf8");
    } catch {
        return { value: null, ms, error: `no answer (exit ${result.code}): ${result.stderr.trim().split("\n").slice(-3).join(" ")}` };
    }
    try {
        return { value: JSON.parse(response), ms, error: null };
    } catch (e) {
        return { value: null, ms, error: `not JSON: ${(e as Error).message}` };
    }
}

/** A Claude run's logs and answer, written as the Codex path writes them (events.jsonl, stderr.log, response.txt). */
/** How long the agent may be quiet before a "still working" line. */
const QUIET_MS = 60_000;

/**
 * Progress lines from an agent's events: what it says it will do (Codex agent_message, Claude assistant text; not its
 * final JSON report), and after QUIET_MS without a line, that it is still working, how long and how many commands it
 * has run (image generation and long thinking send no events).
 */
export function agentProgress(say: (s: string) => void) {
    const started = Date.now();
    let commands = 0;
    let lastSaid = started;
    const line = (s: string) => {
        lastSaid = Date.now();
        say(s);
    };
    const clock = (ms: number) => `${Math.floor(ms / 60_000)}m ${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}s`;
    const timer = setInterval(() => {
        if (Date.now() - lastSaid < QUIET_MS) return;
        line(`agent still working (${clock(Date.now() - started)}, ${commands} command${commands === 1 ? "" : "s"} run)`);
    }, 5_000);
    timer.unref();
    const text = (s: string) => {
        const t = s.trim().replace(/\s+/g, " ");
        if (!t || t.startsWith("{")) return;
        line(`agent: ${t.length > 160 ? t.slice(0, 157) + "…" : t}`);
    };
    return {
        event(e: unknown, _t: number) {
            const ev = e as { type?: string; item?: { type?: string; text?: string }; message?: { content?: { type?: string; text?: string }[] } };
            if (ev.type === "item.completed" && ev.item?.type === "agent_message") text(ev.item.text ?? "");
            else if (ev.type === "item.completed" && ev.item?.type === "command_execution") commands++;
            else if (ev.type === "assistant")
                for (const c of ev.message?.content ?? []) {
                    if (c.type === "text") text(c.text ?? "");
                    else if (c.type === "tool_use") commands++;
                }
        },
        stop() {
            clearInterval(timer);
        },
    };
}

function saveClaude(dir: string, r: Awaited<ReturnType<typeof runClaude>>, ms: number): { value: unknown; ms: number; error: string | null } {
    writeFileSync(join(dir, "events.jsonl"), r.result.stdout);
    writeFileSync(join(dir, "stderr.log"), r.result.stderr);
    if (r.error) return { value: null, ms, error: r.error };
    writeFileSync(join(dir, "response.txt"), JSON.stringify(r.value, null, 2) + "\n");
    return { value: r.value, ms, error: null };
}

/** Runs tasks with at most n at once. */
export async function pool<T, R>(items: T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(n, items.length) }, async () => {
            while (next < items.length) {
                const i = next++;
                out[i] = await fn(items[i]);
            }
        })
    );
    return out;
}
