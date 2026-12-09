// Where the prompt playground keeps its sessions, and the shape of a turn file. Shared by the turn runner
// (playground.ts) and the dev-server API (playground-plugin.ts). Node built-ins only: vite.config.ts imports this.
import { join } from "node:path";
import type { LayerPlan, LayerType } from "../layer-plan";

export const SESSION_ID = /^s-\d{8}-\d{6}-[a-z0-9]{4}$/;

export const sessionsDir = (root: string) => join(root, "evals/playground");
export const sessionDir = (root: string, id: string) => join(sessionsDir(root), id);
export const turnsDir = (root: string, id: string) => join(sessionDir(root, id), "turns");
export const turnFile = (root: string, id: string, n: number) => join(turnsDir(root, id), `${String(n).padStart(2, "0")}.json`);

/**
 * recipe: the request → a whole recipe (one prompt, as the baseline).
 * plan:   the request → a layer plan (no recipe yet).
 * build:  a plan (as the user edited it) → a recipe with one emitter per layer.
 * layer:  the request → one emitter of the base recipe changes; the others are copied unchanged.
 */
export type TurnKind = "recipe" | "plan" | "build" | "layer";

export interface PlaygroundTurn {
    n: number;
    kind: TurnKind;
    createdAt: string;
    request: string;
    /** layer, and recipe with history: the turn whose recipe is the starting point (default: latest valid). */
    baseTurn?: number;
    /** build: the plan turn the plan came from. */
    planTurn?: number;
    /** build: the plan as sent (the user's edits included). */
    plan?: LayerPlan;
    /** layer: the emitter id to change. */
    layer?: string;
    /** layer: the kind of that emitter, which picks its entry in knowledge/layer-types.md. */
    layerType?: LayerType;
    /** What goes into the model's context besides the output contract. */
    context: {
        history: boolean;
        knowledge: boolean;
        /** Per-layer guide (knowledge/layer-types.md, only the entries this step needs); plan, build and layer. */
        layerGuide?: boolean;
    };
    /** running → done | failed (runner error) | stopped (user) | interrupted (process gone). */
    status: "running" | "done" | "failed" | "stopped" | "interrupted";
    pid?: number;
    finishedAt?: string;
    error?: string;
    assembled?: {
        files: { path: string; sha256: string; bytes: number }[];
        knowledgeManifestSha256: string | null;
        /** Entries of the layer guide put in the prompt, with the guide file's hash; null when not used. */
        guide: { path: string; sha256: string; entries: string[] } | null;
        /** Extra prompt sections, in order (conversation, plan, current recipe…). */
        sections: string[];
        historyTurns: number[];
        baseRecipeTurn: number | null;
        promptSha256: string;
        /** About 4 characters per token: a budget figure, not a tokenizer count. */
        promptEstTokens: number;
    };
    result?: {
        runDir: string;
        /** Model and reasoning effort (run.ts SETTINGS). */
        model: string;
        exitCode: number | null;
        latencyMs: number;
        usage: unknown;
        parseError: string | null;
        valid: boolean;
        errors: string[];
        previewName: string | null;
        inspectorRun: string | null;
        findings: number;
        /** plan: the model's plan (valid or not). */
        plan?: LayerPlan;
        /** build and layer: the kind of each emitter of the recipe, from the plan and later layer edits. */
        layerTypes?: Record<string, LayerType>;
        /** Things the runner fixed or noticed (ids differing from the plan, a renamed emitter…). */
        notes: string[];
    };
}
