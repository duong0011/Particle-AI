// Where the prompt playground keeps its sessions, and the shape of a turn file. Shared by the turn runner
// (playground.ts) and the dev-server API (playground-plugin.ts). Node built-ins only: vite.config.ts imports this.
import { join } from "node:path";

export const SESSION_ID = /^s-\d{8}-\d{6}-[a-z0-9]{4}$/;

export const sessionsDir = (root: string) => join(root, "evals/playground");
export const sessionDir = (root: string, id: string) => join(sessionsDir(root), id);
export const turnsDir = (root: string, id: string) => join(sessionDir(root, id), "turns");
export const turnFile = (root: string, id: string, n: number) => join(turnsDir(root, id), `${String(n).padStart(2, "0")}.json`);

/**
 * References the user attached in the chat (pictures or a video), kept per session:
 *   refs/<refId>/meta.json   RefMeta
 *   refs/<refId>/fNN.<ext>   the picture, or frames of the video (the page samples them, src/playground.ts)
 */
export const REF_ID = /^r-[a-z0-9]{8}$/;
export const REF_FILE = /^f\d{2}\.(png|jpg)$/;
export const refsDir = (root: string, id: string) => join(sessionDir(root, id), "refs");
export const refDir = (root: string, id: string, ref: string) => join(refsDir(root, id), ref);

export interface RefMeta {
    id: string;
    kind: "image" | "video";
    /** The file's name on the user's machine. */
    name: string;
    /** Picture files in refDir: one for a picture, the frames in time order for a video. */
    files: string[];
    /** Video: its length and each frame's time, in seconds. */
    durationSec?: number;
    frameTimes?: number[];
}

/** What the model read from a turn's references (src/layerlib/reference.ts). */
export interface RefNote {
    /** English, one or two lines, for the chat. */
    summary: string;
    /** English, for the next steps' prompts. */
    description: string;
}

/**
 * assemble: the request → layers picked from the layer library and placed (src/layerlib).
 * layer-edit: one layer of the effect on screen changed by an agent as asked (src/layerlib/edit-turn.ts); the other
 * layers stay as they are. layer-revert: that layer's edit taken back (code only). layer-add: a layer the user picked
 * from the library added to the effect (code only: placement by edit-turn.ts addLayer). layer-remove: a layer taken
 * out of the effect (code only, edit-turn.ts removeLayer).
 * recipe, plan, build, layer: the model wrote recipe fields itself. Removed; older sessions still hold such turns,
 * which the panel shows and opens but does not run or continue.
 */
export type TurnKind = "assemble" | "layer-edit" | "layer-revert" | "layer-add" | "layer-remove" | "recipe" | "plan" | "build" | "layer";

/** Kinds whose result is an assembled effect a later turn can build on. */
export const EFFECT_KINDS: TurnKind[] = ["assemble", "layer-edit", "layer-revert", "layer-add", "layer-remove"];

export interface PlaygroundTurn {
    n: number;
    kind: TurnKind;
    createdAt: string;
    request: string;
    /** With history: the assembled turn whose effect this one changes (default: latest valid). */
    baseTurn?: number;
    /** layer-edit, layer-revert, layer-remove: the layer (its key in the effect, layers.ts layerKeys); layer-add: set once it is added. */
    layerKey?: string;
    /** layer-add: the library layer (cards.json id) and its scale (none: addLayer picks one). */
    add?: { layerId: string; scale?: number };
    /** The model the user picked in the chat for every step of this turn; none: each step's default. */
    modelChoice?: { model: string; reasoningEffort: string };
    /** What the runner is doing, one line per step, for the chat while it runs. */
    progress?: string[];
    /** What goes along with the request. */
    context: { history: boolean };
    /** Pictures or a video the user attached to this request. */
    refs?: RefMeta[];
    /** assemble with refs: what the model read from them; it goes with the request to every step, and to later turns. */
    refNote?: RefNote;
    /** running → done | failed (runner error) | stopped (user) | interrupted (process gone). */
    status: "running" | "done" | "failed" | "stopped" | "interrupted";
    pid?: number;
    finishedAt?: string;
    error?: string;
    result?: {
        runDir: string;
        /** Model and reasoning effort the turn used (its pick, else run.ts SETTINGS / VIBE_MODEL). */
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
