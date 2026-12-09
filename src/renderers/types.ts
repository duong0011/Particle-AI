// The contract every renderer implements. The preview page only talks to these interfaces, so a new way of rendering
// (Three.js, a Unity build, Niagara…) is a new folder in src/renderers/ plus one line in src/renderers/index.ts.
import type { ParticleRecipe } from "../recipe";

/** Something in the recipe this renderer cannot draw exactly as written. Never dropped silently. */
export interface AdapterIssue {
    /** Emitter id, or "" for the whole recipe. */
    emitterId: string;
    /** Recipe field, e.g. "render.lengthScale". */
    field: string;
    severity: "unsupported" | "approximated";
    note: string;
}

export interface PreviewStats {
    /** Live particles over all emitters. */
    alive: number;
    /** Every emitter has stopped and has no particle left. */
    finished: boolean;
    /** Live particles per emitter, in recipe order. */
    emitters: { id: string; alive: number }[];
}

/** One recipe loaded into a renderer, playing. */
export interface PreviewEffect {
    /** Plays again from the start, with the recipe's seed. */
    restart(): void;
    /**
     * Still mode: restarts, advances the simulation in fixed steps of dtSec up to tSec and draws that frame. The same
     * frame every time when the caller seeds Math.random first. Throws for a dtSec the renderer cannot step.
     * @returns the number of steps taken
     */
    seek(tSec: number, dtSec: number): number;
    stats(): PreviewStats;
    readonly issues: AdapterIssue[];
    dispose(): void;
}

/** [x, y, z, radius] of one particle, metres. */
export type FramePoint = [number, number, number, number];

/** Orbit camera: distance from the target, and the target. The view direction is the renderer's default. */
export interface CameraView {
    radius: number;
    target: [number, number, number];
}

/** A renderer attached to a canvas. */
export interface PreviewHost {
    load(recipe: ParticleRecipe): Promise<PreviewEffect>;
    camera(): CameraView;
    setCamera(view: CameraView): void;
    /** Puts the camera on these particles (RENDER_PS.md section 6: mean centre, 92nd percentile radius). */
    frame(points: FramePoint[]): void;
    /** Shows or hides the floor grid. */
    setGrid(visible: boolean): void;
    /** Resolves once every mesh and shader of the scene can draw (still mode waits for it before seeking). */
    whenReady(): Promise<void>;
    dispose(): void;
}

export interface MountOptions {
    /** Frozen-frame review: no render loop, camera fit or auto replay; the page moves time with PreviewEffect.seek(). */
    still?: boolean;
    /** Floor grid at y = 0 (PREVIEW_GRID in preview-settings.ts). */
    grid?: boolean;
}

export interface RendererAdapter {
    /** Stable id, used in ?renderer=… */
    readonly id: string;
    /** Short human description. */
    readonly label: string;
    mount(canvas: HTMLCanvasElement, options?: MountOptions): Promise<PreviewHost>;
}
