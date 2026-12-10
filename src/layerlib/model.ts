// One model call of the layer library (tag, assemble): Codex CLI with the harness's model settings (run.ts SETTINGS)
// or another model (VIBE_MODEL),
// from an empty folder without user config, structured output, optional pictures. Writes prompt.md, events.jsonl,
// stderr.log and response.txt into dir, and returns the parsed answer.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SETTINGS } from "../harness/run";
import { ROOT } from "./paths";

/**
 * The Vibe pipeline's model (assemble.ts pickLayers, expect.ts): reading a request and adjusting library layers needs
 * no heavy reasoning, so a small, fast model. (gpt-6.2-luna is not offered to this account's Codex; gpt-6-luna is the
 * newest Luna it has.) Tag and resolve keep the harness's model (run.ts SETTINGS).
 */
export const VIBE_MODEL = { model: "gpt-6-luna", reasoningEffort: "low" };

export async function callModel(o: { prompt: string; schema: string; images?: string[]; dir: string; model?: { model: string; reasoningEffort: string } }): Promise<{ value: unknown; ms: number; error: string | null }> {
    const model = o.model ?? SETTINGS;
    mkdirSync(o.dir, { recursive: true });
    writeFileSync(join(o.dir, "prompt.md"), o.prompt + (o.images?.length ? `\n\n<!-- images: ${o.images.join(", ")} -->\n` : ""));
    const workdir = mkdtempSync(join(tmpdir(), "layerlib-model-"));
    const responseFile = join(o.dir, "response.txt");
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
    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((done, failed) => {
        const child = spawn("codex", argv, { cwd: workdir, stdio: ["pipe", "pipe", "pipe"] });
        let stdout = "", stderr = "";
        const timer = setTimeout(() => child.kill("SIGTERM"), SETTINGS.timeoutMs);
        child.stdout.on("data", (d) => (stdout += d));
        child.stderr.on("data", (d) => (stderr += d));
        child.on("error", failed);
        child.on("close", (code) => {
            clearTimeout(timer);
            done({ code, stdout, stderr });
        });
        child.stdin.end(o.prompt);
    });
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
export async function callAgent(o: { workspace: string; prompt: string; schema: string; images?: string[]; logDir: string; model?: { model: string; reasoningEffort: string } }): Promise<{ value: unknown; ms: number; error: string | null }> {
    const model = o.model ?? SETTINGS;
    mkdirSync(o.logDir, { recursive: true });
    writeFileSync(join(o.logDir, "prompt.md"), o.prompt + (o.images?.length ? `\n\n<!-- images: ${o.images.join(", ")} -->\n` : ""));
    const responseFile = join(o.logDir, "response.txt");
    rmSync(responseFile, { force: true });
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
    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((done, failed) => {
        const child = spawn("codex", argv, { cwd: o.workspace, stdio: ["pipe", "pipe", "pipe"] });
        let stdout = "", stderr = "";
        const timer = setTimeout(() => child.kill("SIGTERM"), SETTINGS.timeoutMs);
        child.stdout.on("data", (d) => (stdout += d));
        child.stderr.on("data", (d) => (stderr += d));
        child.on("error", failed);
        child.on("close", (code) => {
            clearTimeout(timer);
            done({ code, stdout, stderr });
        });
        child.stdin.end(o.prompt);
    });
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
