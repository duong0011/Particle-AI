// The contract every renderer implements. The preview page only talks to these interfaces, so a new way of rendering
// (Three.js, a Unity build, Niagara…) is a new folder in src/renderers/ plus one line in src/renderers/index.ts.
import type { ParticleRecipe } from "../recipe";
import type { IUnityShaderProgram } from "./babylon-unity/engine/src/unity/unityParticleShader";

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

/**
 * Preview-only material trial (?skin=<name>): emitters whose id matches a layer's keywords are drawn with that layer's
 * library material: its Unity shader translated to GLSL, its property values and textures, optionally a sheet with a
 * random tile per particle. The recipe and its simulation do not change (vertex colour and alpha still come from the
 * recipe), and every swap is reported as an AdapterIssue so a screenshot never passes for the recipe's own look.
 */
export interface PreviewSkin {
    name: string;
    layers: SkinLayer[];
}

/** A texture slot of a skin material. No file and no builtin: the shader property's default. */
export interface SkinTexture {
    /** File beside skin.json (a URL once the page has loaded the skin). */
    file?: string;
    /** A Unity built-in texture the engine ships ("Default-Particle"). */
    builtin?: string;
    /** _ST: scale x, y, offset x, y. */
    st: number[];
    /** Unity import "Alpha Source": 0 none (opaque), 1 the file's alpha, 2 from grey scale. */
    alphaUsage?: 0 | 1 | 2;
    mipmaps?: boolean;
    wrap?: "repeat" | "clamp";
}

export interface SkinLayer {
    role: string;
    /** Emitter id substrings; an emitter takes the first layer it matches. */
    keywords: string[];
    /** [columns, rows] of a texture sheet; each particle shows one tile picked at random. */
    tiles?: [number, number];
    /** Unity renderer vertex streams (ParticleSystemVertexStream values) the shader reads. */
    vertexStreams?: number[];
    material: {
        name: string;
        shaderName: string;
        /** Keywords of the translated variant. */
        keywords: string[];
        floats: Record<string, number>;
        colors: Record<string, number[]>;
        textures: Record<string, SkinTexture>;
    };
    /** The material's shader variant as GLSL ES 1.0 (unity-shader-glsl.ts). */
    program: IUnityShaderProgram;
}

export interface MountOptions {
    /** Frozen-frame review: no render loop, camera fit or auto replay; the page moves time with PreviewEffect.seek(). */
    still?: boolean;
    /** Floor grid at y = 0 (PREVIEW_GRID in preview-settings.ts). */
    grid?: boolean;
    /** Texture trial: preview only, see PreviewSkin. */
    skin?: PreviewSkin;
}

export interface RendererAdapter {
    /** Stable id, used in ?renderer=… */
    readonly id: string;
    /** Short human description. */
    readonly label: string;
    mount(canvas: HTMLCanvasElement, options?: MountOptions): Promise<PreviewHost>;
}
