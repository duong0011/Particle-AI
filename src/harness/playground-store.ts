// Where the prompt playground keeps its sessions, and the shape of a turn file. Shared by the turn runner
// (playground.ts) and the dev-server API (playground-plugin.ts). Node built-ins only: vite.config.ts imports this.
import { join } from "node:path";

export const SESSION_ID = /^s-\d{8}-\d{6}-[a-z0-9]{4}$/;

export const sessionsDir = (root: string) => join(root, "evals/playground");
export const sessionDir = (root: string, id: string) => join(sessionsDir(root), id);
export const turnsDir = (root: string, id: string) => join(sessionDir(root, id), "turns");
export const turnFile = (root: string, id: string, n: number) => join(turnsDir(root, id), `${String(n).padStart(2, "0")}.json`);

/**
 * assemble: the request → layers picked from the layer library and placed (src/layerlib).
 * layer-edit: one layer of the effect on screen changed by an agent as asked (src/layerlib/edit-turn.ts); the other
 * layers stay as they are. layer-revert: that layer's edit taken back (code only).
 * recipe, plan, build, layer: the model wrote recipe fields itself. Removed; older sessions still hold such turns,
 * which the panel shows and opens but does not run or continue.
 */
export type TurnKind = "assemble" | "layer-edit" | "layer-revert" | "recipe" | "plan" | "build" | "layer";

/** Kinds whose result is an assembled effect a later turn can build on. */
export const EFFECT_KINDS: TurnKind[] = ["assemble", "layer-edit", "layer-revert"];

export interface PlaygroundTurn {
    n: number;
    kind: TurnKind;
    createdAt: string;
    request: string;
    /** With history: the assembled turn whose effect this one changes (default: latest valid). */
    baseTurn?: number;
    /** layer-edit, layer-revert: the layer (its key in the effect, layers.ts layerKeys). */
    layerKey?: string;
    /** What the runner is doing, one line per step, for the chat while it runs. */
    progress?: string[];
    /** What goes along with the request. */
    context: { history: boolean };
    /** running → done | failed (runner error) | stopped (user) | interrupted (process gone). */
    status: "running" | "done" | "failed" | "stopped" | "interrupted";
    pid?: number;
    finishedAt?: string;
    error?: string;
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
        /** What the user reads in the chat. */
        notes: string[];
    };
}
