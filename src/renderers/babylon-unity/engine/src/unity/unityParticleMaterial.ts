/**
 * A Unity particle material for UnityParticleSystem: its render state, its property values, and its shader translated
 * from the Unity source (UnityParticleShader, unityParticleShader.ts); without a shader it draws the default look (main
 * texture × material colour × particle colour). UnityParticleSystem.particleMaterial applies it;
 * UnityParticleMaterialFromUnity builds it.
 */

import { type Nullable } from "@babylonjs/core/types";
import { type BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { Constants } from "@babylonjs/core/Engines/constants";
import { type UnityParticleShader } from "./unityParticleShader";

/** Unity "Cull" values (a plain object, not an enum, so the module stays type-strippable). */
export const UnityCullMode = {
    /** Both faces. */
    Off: 0,
    /** Front faces culled. */
    Front: 1,
    /** Back faces culled. */
    Back: 2,
} as const;
/** A Unity "Cull" value. */
export type UnityCullMode = (typeof UnityCullMode)[keyof typeof UnityCullMode];

/**
 * Inputs of a Unity particle material for Babylon's particle shader.
 */
export class UnityParticleMaterial {
    /** Name (the Unity material's). */
    public name = "";
    /** The Unity shader it stands for (informative). */
    public shaderName = "";
    /** Blend factors [src, dst] in Unity BlendMode values ("Blend src dst"); [1, 0] is opaque. */
    public blend: number[] = [5, 10];
    /** Unity render queue (2000 opaque, 3000 transparent): the first draw-order key. */
    public renderQueue = 3000;
    /** Cull. */
    public cull: UnityCullMode = UnityCullMode.Off;
    /** ZWrite. */
    public zWrite = false;
    /** Main texture; null is white. */
    public mainTexture: Nullable<BaseTexture> = null;
    /** Main texture scale and offset (_MainTex_ST). */
    public mainTextureST: number[] = [1, 1, 0, 0];
    /** Material colour the texture is multiplied by (default look). */
    public tint: number[] = [1, 1, 1, 1];
    /** The material's own shader, translated from Unity; null draws the default look. */
    public shader: Nullable<UnityParticleShader> = null;
    /** Float properties (the shader's uniforms). */
    public floats: Record<string, number> = {};
    /** Colour and vector properties (rgba / xyzw). */
    public vectors: Record<string, number[]> = {};
    /** Texture properties: texture (null: the property's default) and _ST scale / offset. */
    public textures: Record<string, { texture: Nullable<BaseTexture>; st: number[] }> = {};

    /**
     * @param name material name
     */
    constructor(name = "") {
        this.name = name;
    }

    /** True when drawn with alpha blending (anything but Blend One Zero). */
    public get transparent(): boolean {
        return !(this.blend[0] === 1 && this.blend[1] === 0);
    }
}

/** A Unity material as the Particles Library exports it, with its textures loaded. */
export interface IUnityMaterialDescription {
    /** Material name. */
    name: string;
    /** Shader name. */
    shaderName: string;
    /** Float properties. */
    floats: Record<string, number>;
    /** Colour properties (rgba). */
    colors: Record<string, number[]>;
    /** Texture slots: texture (null when empty) and _ST scale / offset. */
    textures: Record<string, { texture: Nullable<BaseTexture>; st: number[] }>;
    /** Render queue; -1 or undefined: 3000 (the preview ignores the shader's queue tag). */
    renderQueue?: number;
    /** Vector properties (xyzw), when the exporter keeps them apart from colours. */
    vectors?: Record<string, number[]>;
}

// Unity's built-in particle shaders have a fixed "Blend src dst".
const BUILT_IN_BLEND: Record<string, number[]> = {
    "Legacy Shaders/Particles/Additive": [5, 1],
    "Legacy Shaders/Particles/Alpha Blended": [5, 10],
    "Legacy Shaders/Particles/Additive (Soft)": [1, 6],
    "Legacy Shaders/Particles/Alpha Blended Premultiply": [1, 10],
    "Legacy Shaders/Particles/Multiply": [0, 3],
    "Mobile/Particles/Additive": [5, 1],
    "Mobile/Particles/Alpha Blended": [5, 10],
    "Mobile/Particles/Multiply": [0, 3],
};
const MAIN_SLOTS = ["_MainTex", "_BaseMap", "_BaseColorMap", "_Main_Tex", "_MainTexture", "_MainTexture2D", "_Albedo", "_AlbedoMap", "_Texture", "_Tex"];
const NOT_MAIN = /mask|noise|dissol|distort|normal|bump|flow|ramp|matcap|occlusion|emission|detail|metallic|spec|parallax|lightmap|shadow|reflection|grab|cube/i;
const TINT_SLOTS: Array<[string, number]> = [
    ["_BaseColor", 1],
    ["_TintColor", 2],
    ["_Color", 1],
    ["_MainColor", 1],
    ["_Tint", 1],
];

/**
 * A Unity particle material for UnityParticleSystem. With its shader (translated from the Unity source): the shader's
 * render state (Blend / ZWrite / Cull, or the material floats they name) and every property value. Without: the
 * default look, its main texture × its colour property, with its blend, cull and ZWrite.
 * @param m the material
 * @param shader its shader translated from Unity, or null
 * @returns the particle material
 */
export function UnityParticleMaterialFromUnity(m: IUnityMaterialDescription, shader: Nullable<UnityParticleShader> = null): UnityParticleMaterial {
    const out = new UnityParticleMaterial(m.name);
    out.shaderName = m.shaderName;
    const f = m.floats;
    out.floats = { ...f };
    out.vectors = { ...(m.vectors || {}), ...m.colors };
    out.textures = { ...m.textures };
    const slots = Object.entries(m.textures);
    const main =
        MAIN_SLOTS.map((k) => slots.find(([s, t]) => s === k && t.texture)).find((x) => !!x) || slots.find(([s, t]) => !!t.texture && !NOT_MAIN.test(s));
    if (main) {
        out.mainTexture = main[1].texture;
        out.mainTextureST = main[1].st.slice();
    }
    const tint = TINT_SLOTS.map(([k, scale]) => m.colors[k] && m.colors[k].map((v, i) => (i < 3 ? v * scale : v))).find((x) => !!x);
    if (tint) {
        out.tint = tint;
    }
    const builtIn = BUILT_IN_BLEND[m.shaderName];
    if (shader) {
        out.shader = shader;
        const value = (v: number | string, fallback: number) => {
            if (typeof v === "number") {
                return v;
            }
            const p = shader.properties[v];
            return f[v] ?? (p ? p.value[0] : fallback);
        };
        const state = shader.state;
        out.blend = [value(state.blend[0], 1), value(state.blend[1], 0)];
        out.zWrite = value(state.zWrite, 1) > 0;
        out.cull = value(state.cull, 2) as UnityCullMode;
    } else if (builtIn) {
        out.blend = builtIn.slice();
    } else {
        // Blend floats a shader does not use are often left over from another one: only trust a transparent pair.
        const src = f._SrcBlend;
        const dst = f._DstBlend;
        out.blend = src !== undefined && dst !== undefined && !(src === 1 && dst === 0) ? [src, dst] : [5, 10];
        out.cull = (f._Cull ?? 0) as UnityCullMode;
        out.zWrite = (f._ZWrite ?? 0) > 0 && !out.transparent;
    }
    out.renderQueue = m.renderQueue !== undefined && m.renderQueue >= 0 ? m.renderQueue : 3000;
    if (URP_SURFACE_SHADERS.has(m.shaderName) && f._Surface !== undefined) {
        ApplyUrpSurfaceOptions(out, f, m.renderQueue);
    }
    return out;
}

// URP shaders whose material editor (BaseShaderGUI) derives Blend / ZWrite / queue from Surface Type and Blending Mode.
const URP_SURFACE_SHADERS = new Set([
    "Universal Render Pipeline/Particles/Unlit",
    "Universal Render Pipeline/Particles/Lit",
    "Universal Render Pipeline/Particles/Simple Lit",
    "Universal Render Pipeline/Unlit",
    "Universal Render Pipeline/Lit",
    "Universal Render Pipeline/Simple Lit",
    "Universal Render Pipeline/Complex Lit",
    "Universal Render Pipeline/Baked Lit",
]);

/**
 * The render state URP's BaseShaderGUI.SetupMaterialBlendMode gives a material from _Surface / _Blend. The editor runs it
 * whenever it loads the material (ShaderGUI.ValidateMaterial), so what Unity draws follows these two floats even when
 * the saved _SrcBlend / _DstBlend / _ZWrite are stale (materials converted from built-in shaders often keep One Zero).
 * @param out the particle material to set
 * @param f the material's floats
 * @param savedQueue the material's saved render queue (-1 / undefined: the shader's)
 */
function ApplyUrpSurfaceOptions(out: UnityParticleMaterial, f: Record<string, number>, savedQueue: number | undefined): void {
    const transparent = f._Surface === 1;
    let queue: number;
    let zWrite: boolean;
    if (!transparent) {
        out.blend = [1, 0];
        queue = (f._AlphaClip ?? 0) >= 0.5 ? 2450 : 2000;
        zWrite = true;
    } else {
        const mode = f._Blend ?? 0;
        // Alpha, Premultiply, Additive, Multiply.
        out.blend = mode === 1 ? [1, 10] : mode === 2 ? [5, 1] : mode === 3 ? [2, 0] : [5, 10];
        // "Preserve Specular Lighting" moves the alpha multiply into the shader.
        if ((f._BlendModePreserveSpecular ?? 0) > 0 && mode !== 1 && mode !== 3) {
            out.blend[0] = 1;
        }
        queue = 3000;
        zWrite = false;
    }
    // _ZWriteControl: 0 Auto, 1 ForceEnabled, 2 ForceDisabled.
    if (f._ZWriteControl === 1) {
        zWrite = true;
    } else if (f._ZWriteControl === 2) {
        zWrite = false;
    }
    out.zWrite = zWrite;
    out.floats._SrcBlend = out.blend[0];
    out.floats._DstBlend = out.blend[1];
    out.floats._ZWrite = zWrite ? 1 : 0;
    // _QueueControl: 0 Auto, 1 UserOverride; without it a saved queue of -1 is automatic.
    const automatic = f._QueueControl !== undefined && f._QueueControl >= 0 ? f._QueueControl === 0 : savedQueue === undefined || savedQueue < 0;
    if (automatic) {
        out.renderQueue = queue + (f._QueueOffset ?? 0);
    }
}

/**
 * Babylon alpha mode for a Unity "Blend src dst" pair (Unity BlendMode values). Babylon's modes set the colour factors
 * exactly for these pairs (OneMinusDstColor One is drawn as One OneMinusSrcColor); the canvas has no alpha, so their
 * alpha factors do not show.
 * @param src Unity source factor
 * @param dst Unity destination factor
 * @returns the alpha mode
 */
export function UnityBlendToAlphaMode(src: number, dst: number): number {
    switch (src + "," + dst) {
        case "1,0":
            return Constants.ALPHA_DISABLE;
        case "5,10":
            return Constants.ALPHA_COMBINE;
        case "5,1":
            return Constants.ALPHA_ADD;
        case "1,1":
            return Constants.ALPHA_ONEONE;
        case "1,10":
            return Constants.ALPHA_PREMULTIPLIED;
        case "2,0":
        case "0,3":
            return Constants.ALPHA_MULTIPLY;
        case "5,6":
            return Constants.ALPHA_MAXIMIZED;
        case "1,6":
        case "4,1":
            return Constants.ALPHA_SCREENMODE;
        default:
            return Constants.ALPHA_COMBINE;
    }
}
