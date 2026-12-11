// Shapes of the layer library prototype. A bundle is the Particles Library's pp-luna data (GET /v1/ps/<id>/luna),
// typed only as far as this code reads it.
import type { CompareResult, TunedLayer } from "./assemble";
import type { Blueprint } from "./expect";
import type { Placement } from "./layers";

export interface LunaObject {
    id: string;
    name: string;
    active?: boolean;
    activeInPrefab?: boolean;
    parent: string | null;
    children: string[];
    position: [number, number, number];
    /** Quaternion x, y, z, w. */
    rotation: [number, number, number, number];
    scale: [number, number, number];
    particleSystem?: { dto: unknown[]; path: string; sprites?: { texture?: string | null } | null; shapeMesh?: unknown; [k: string]: unknown };
    renderer?: { enabled?: boolean; enabledInPrefab?: boolean; materials?: (string | null)[]; meshes?: (string | null)[]; renderMode?: number; sortingOrder?: number; sortingFudge?: number; [k: string]: unknown };
    [k: string]: unknown;
}

export interface LunaMaterial {
    name: string;
    shader?: string;
    program?: string;
    textures?: Record<string, { texture: string | null; st: number[] }>;
    colors?: Record<string, number[]>;
    floats?: Record<string, number>;
    [k: string]: unknown;
}

export interface LunaProgram {
    shaderName: string;
    keywords: string[];
    state?: { blend?: (number | string)[] };
    grabTextures?: unknown;
    [k: string]: unknown;
}

export interface LunaBundle {
    format: string;
    version: number;
    psId: string;
    name: string;
    roots: string[];
    objects: LunaObject[];
    materials: Record<string, LunaMaterial>;
    textures: Record<string, { name?: string; url?: string | null; builtin?: string | null; [k: string]: unknown }>;
    shaders: Record<string, unknown>;
    programs: Record<string, LunaProgram>;
    meshes: Record<string, unknown>;
    patch?: { extra?: string; freeform?: string; [k: string]: unknown };
    warnings?: string[];
    [k: string]: unknown;
}

/** What code measured on one layer, alone, in a headless run of the engine (seeded, fixed dt). */
export interface LayerMeasure {
    /** Seconds simulated, and the step. */
    windowSec: number;
    dt: number;
    loop: boolean;
    prewarm: boolean;
    durationSec: number;
    /** Lifetime range of the particles born (s). */
    lifetimeSec: [number, number];
    maxAlive: number;
    /** When the live count first peaks (s). */
    peakSec: number;
    /** Mean live count from 1 s on (steady state of a loop). */
    meanAlive: number;
    /**
     * Seconds from 1 s on with no particle alive: the gaps of a loop (0 for one that never empties). Absent on cards
     * measured before it was added.
     */
    emptySec?: number;
    /** Time the last particle died, or null if still alive at the end (a loop). */
    endSec: number | null;
    /** Bounds of what is drawn (particle centre ± half its size), 5th–95th percentile over every sample, metres. */
    bounds: { x: [number, number]; y: [number, number]; z: [number, number] };
    width: number;
    height: number;
    /** Mean particle size (m) and speed (m/s). */
    meanSize: number;
    meanSpeed: number;
    /**
     * Mean of every sampled particle's unit velocity, normalised: the instantaneous heading, not where particles end up,
     * and with its agreement thrown away (a near-even burst with a slight lean reads as that lean). Use flow for where
     * a layer's particles travel.
     */
    meanDirection: [number, number, number];
    /** Where the particles travel, from each one's net displacement (flowOf). Absent on cards measured before it. */
    flow?: LayerFlow;
    /** Mean particle colour × material tint, rgba 0–1, and its hue name. */
    meanColor: [number, number, number, number];
    hue: string;
}

export const FLOWS = ["falls", "rises", "spreads", "sideways", "still", "mixed"] as const;
export type FlowLabel = (typeof FLOWS)[number];

/**
 * Where a layer's particles travel, world space (Y up): each particle's net displacement d, from where it was first
 * seen to where it was last seen in the run.
 */
export interface LayerFlow {
    /** falls / rises: most go down / up; spreads: they go every way (a burst); sideways: most go one level way;
     * still: they barely move next to their size; mixed: none of these. */
    label: FlowLabel;
    /** The direction they share (unit, normalised Σ d̂); [0, 0, 0] when none. */
    dir: [number, number, number];
    /** |Σ d̂| / N: 1 when every particle goes the same way, near 0 when they go every way. */
    coherence: number;
    /** Shares of particles whose d̂.y < −0.5 (more than 30° below level), > 0.5, and the rest. */
    down: number;
    up: number;
    level: number;
    /** Median |d| (m). */
    travelM: number;
}

export interface LayerCard {
    id: string;
    /** The source effect. */
    psId: string;
    /** The object's id in the source prefab: with psId, the pointer the layer is cut from. */
    objectId: string;
    sourceName: string;
    /** Name and hierarchy path of the GameObject in the prefab. */
    objectName: string;
    path: string;
    prefabActive: boolean;
    blend: "additive" | "alpha" | "premultiplied" | "distortion" | "other";
    renderMode: string;
    shader: string;
    material: string;
    keywords: string[];
    textures: string[];
    sheet: string | null;
    simulationSpace: "local" | "world" | "custom";
    emission: string;
    shape: string;
    /** Engine coverage: features the engine draws only approximately or not at all. */
    drawable: boolean;
    notes: string[];
    measure: LayerMeasure;
    /**
     * Where the layer shows on screen (visible.ts), in metres in the same frame as measure.bounds: the extent of the
     * pixels its pictures clearly draw over the background. measure.bounds counts every quad whole; a soft halo shows about half
     * of its quad, a flame sprite may sit in the lower part of its quad.
     */
    visible?: { x: [number, number]; y: [number, number]; frames: number };
    /** From the tag step (model). */
    tags?: LayerTags;
    /** The role the measurements point to by the knowledge entries' numbers (roles.ts roleHint), set by the tag step. */
    roleHint?: { role: string; why: string };
    /** Tags copied from this card: the same layer, tagged once (roles.ts sameLayerKey). */
    tagsFrom?: string;
    /**
     * The settled role when the tag model and code's reading disagreed (resolve.ts, by: "ai") or when a person reviewed
     * it (/layerlib.html, by: "person", which wins over everything). tags.role carries it; modelRole is what the tag
     * model said, so a later re-tag can show a disagreement without undoing a person's review.
     */
    review?: LayerReview;
}

export interface LayerReview {
    role: Role;
    /** ai: settled by the resolve step from the knowledge, numbers and picture; person: set on the page. */
    by: "ai" | "person";
    /** ok: the tag model's role was kept; fixed: another role was chosen. */
    status: "ok" | "fixed";
    modelRole: string;
    at: string;
    /** For by: "ai", the AI's reason (English) and what settled it; for a person, what they wrote. */
    note?: string;
    /** The AI's settled role a person's review replaced; taking the person's review back restores it. */
    prior?: LayerReview;
}

/**
 * What a layer does in an effect (src/layerlib/roles.ts: the knowledge entries of each). Not "stream": continuous
 * emission is how a layer emits (emitMode, measured), not a job; in a looping fire every layer is continuous.
 */
export const ROLES = ["flash", "energy-core", "gas-puffs", "smoke", "sparks", "embers", "debris", "shockwave", "glints", "glow", "other"] as const;
export type Role = (typeof ROLES)[number];

export interface LayerTags {
    /** roles.ts ROLES: what the layer does, by knowledge/layer-types.md and the sustained-fire entries. */
    role: string;
    /** Which measured numbers match which knowledge entry's numbers; when role differs from roleHint, why. */
    evidence: string;
    element: string[];
    style: string;
    colors: string[];
    shape: string;
    motion: string;
    keywords: string[];
    description: string;
    standalone: string;
}

/** An effect put together from layers: pointers and placements only (assembled/<name>.json). */
export interface AssembledRecipe {
    name: string;
    request: string;
    summary: string;
    layers: (Placement & { layerId: string; why: string })[];
}

/** Marks an assembled effect file that the preview page (src/main.ts) plays from the library instead of a recipe. */
export const ASSEMBLED_FORMAT = "layerlib/assembled";

/** An assembled effect as the playground writes it (public/recipes/playground/<session>/t<nn>.json). */
export interface AssembledLayers {
    format: typeof ASSEMBLED_FORMAT;
    name: string;
    request: string;
    summary: string;
    layers: AssembledRecipe["layers"];
    missing: string;
    problems: string[];
    /** What the tune step changed (scales and tunes, by the knowledge base), and why ("" if nothing). */
    tuneNote?: string;
    /** Tuned layers, measured before and after their tune (assemble.ts TunedLayer). */
    tuned?: TunedLayer[];
    /** What a good effect for the request needs (expect.ts), and the result compared with its reference effect. */
    blueprint?: Blueprint;
    compared?: CompareResult;
}
