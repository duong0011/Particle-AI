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
}

/** One recipe loaded into a renderer, playing. */
export interface PreviewEffect {
    /** Plays again from the start, with the recipe's seed. */
    restart(): void;
    stats(): PreviewStats;
    readonly issues: AdapterIssue[];
    dispose(): void;
}

/** A renderer attached to a canvas. */
export interface PreviewHost {
    load(recipe: ParticleRecipe): Promise<PreviewEffect>;
    dispose(): void;
}

export interface RendererAdapter {
    /** Stable id, used in ?renderer=… */
    readonly id: string;
    /** Short human description. */
    readonly label: string;
    mount(canvas: HTMLCanvasElement): Promise<PreviewHost>;
}
