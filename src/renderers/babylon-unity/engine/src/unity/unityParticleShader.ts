/**
 * A Unity particle shader as GLSL for UnityParticleSystem: the particle placement (unityParticlePlacement) feeds the
 * program's vertex inputs, Babylon's camera its Unity built-in uniforms. The program comes translated from the Unity
 * source by the Particles Library API (pp-luna `programs`: DirectXShaderCompiler → SPIR-V → SPIRV-Cross with Unity's
 * own CGIncludes; GLSL ES 1.0 with plain uniforms, one sampler2D per texture, vertex inputs in_<SEMANTIC>, varyings
 * xlv_<SEMANTIC>) with the render state and properties of its pass.
 */

import { ShaderStore } from "@babylonjs/core/Engines/shaderStore";
import "../shaders/ShadersInclude/unityParticlePlacement";

/** A ShaderLab property of the program's shader: its type and default. */
export interface IUnityShaderProperty {
    /** ShaderLab type: Float, Range, Int, Integer, Color, Vector, 2D, 3D, Cube. */
    type: string;
    /** Default value (one number for Float / Range / Int, four for Color / Vector). */
    value: number[];
    /** Default texture of a texture property ("white", "black", "gray", "bump", ""). */
    texture?: string;
}

/** Render state of the program's pass: Unity values, or the name of the material float holding it ("[_SrcBlend]"). */
export interface IUnityShaderState {
    /** Blend [src, dst]: Unity BlendMode numbers or property names; Blend Off is [1, 0]. */
    blend: Array<number | string>;
    /** ZWrite: 0 / 1 or a property name. */
    zWrite: number | string;
    /** ZTest: Unity CompareFunction or a property name. */
    zTest: number | string;
    /** Cull: 0 Off, 1 Front, 2 Back, or a property name. */
    cull: number | string;
}

/** A shader variant translated to GLSL ES 1.0 (the Particles Library API's pp-luna program). */
export interface IUnityShaderProgram {
    /** Unity shader name. */
    shaderName: string;
    /** Properties by name (defaults). */
    properties: Record<string, IUnityShaderProperty>;
    /** Render state of the pass. */
    state: IUnityShaderState;
    /**
     * Samplers a Built-in GrabPass of the shader fills (`GrabPass { }` → _GrabTexture, `GrabPass { "_Name" }` → _Name):
     * the screen behind the particle. Absent in bundles made before the API sent it.
     */
    grabTextures?: string[];
    /** Vertex stage. */
    vertex: string;
    /** Fragment stage. */
    fragment: string;
}

/** A uniform of a translated program. */
export interface IUnityShaderUniform {
    /** GLSL type (float, vec4, mat4, sampler2D…). */
    type: string;
    /** Name. */
    name: string;
}

const SHADER_INPUTS: Record<string, string> = {
    in_POSITION: "vec4(unityWorldPosition, 1.0)",
    in_COLOR: "unityParticleColor",
    in_TEXCOORD0: "unityTexcoord0",
    in_TEXCOORD1: "unityTexcoord1",
    in_TEXCOORD2: "unityTexcoord2",
    in_NORMAL: "vec4(unityWorldNormal, 0.0)",
    in_TANGENT: "vec4(1.0, 0.0, 0.0, 1.0)",
};
const SWIZZLE: Record<string, string> = { float: ".x", vec2: ".xy", vec3: ".xyz", vec4: "" };

let shaderCount = 0;

/**
 * A Unity particle shader translated to GLSL, ready for a UnityParticleSystem: the Babylon vertex / fragment sources
 * (registered in the ShaderStore under `shaderName`) and the uniforms it reads.
 */
export class UnityParticleShader {
    /** ShaderStore name of the Babylon sources. */
    public readonly shaderName: string;
    /** Uniforms (samplers excluded) of both stages. */
    public readonly uniforms: IUnityShaderUniform[] = [];
    /** Samplers of both stages. */
    public readonly samplers: IUnityShaderUniform[] = [];
    /** A label (the Unity shader name). */
    public readonly name: string;
    /** Render state of the pass. */
    public readonly state: IUnityShaderState;
    /** The shader's properties (defaults). */
    public readonly properties: Record<string, IUnityShaderProperty>;
    /** Samplers its GrabPasses fill: the screen behind the particle. */
    public readonly grabTextures: string[];

    /**
     * @param program the shader variant as GLSL ES 1.0, its render state and properties
     */
    constructor(program: IUnityShaderProgram) {
        this.name = program.shaderName;
        this.state = program.state;
        this.properties = program.properties;
        this.grabTextures = program.grabTextures || [];
        const vertexGLSL = program.vertex;
        const fragmentGLSL = program.fragment;
        this.shaderName = "unityParticleShader" + ++shaderCount;
        // Uniforms the stage never reads out (Unity's includes declare many).
        const clean = (glsl: string) => {
            // GLSL ES 1.0 lod / grad lookups in their GLSL ES 3 names (WebGL2 and WebGPU), in both stages.
            // Precision qualifiers out: Babylon declares highp itself, its WebGPU GLSL processor reads uniform /
            // varying declarations without them, and a uniform must have one precision in both stages.
            const text = glsl
                .replace(/^[ \t]*#line[^\n]*$/gm, "")
                .replace(/\b(?:highp|mediump|lowp)\s+/g, "")
                .replace(/\btexture2DLod(?:EXT)?\s*\(/g, "textureLod(")
                .replace(/\btextureCubeLod(?:EXT)?\s*\(/g, "textureLod(")
                .replace(/\btexture2DGrad(?:EXT)?\s*\(/g, "textureGrad(");
            return text.replace(/^\s*uniform\s+\w+\s+(\w+)\s*(?:\[\s*\d+\s*\])?\s*;[ \t]*$/gm, (line, name: string) => {
                const uses = text.match(new RegExp("\\b" + name + "\\b", "g"));
                return uses && uses.length > 1 ? line : "";
            });
        };
        // Vertex: the program's inputs become globals filled from the particle placement.
        const inputs: Array<[string, string]> = [];
        let vertex = clean(vertexGLSL).replace(/^\s*attribute\s+(\w+)\s+(in_\w+)\s*;/gm, (_all, type: string, input: string) => {
            inputs.push([type, input]);
            return type + " " + input + ";";
        });
        vertex = vertex.replace(/\bvoid\s+main\s*\(\s*\)/, "void unityShaderMain()");
        const assign = inputs
            .map(([type, input]) => {
                const value = SHADER_INPUTS[input] || "vec4(0.0)";
                return "\t" + input + " = " + (type === "vec4" ? value : "(" + value + ")" + (SWIZZLE[type] ?? "")) + ";";
            })
            .join("\n");
        const vertexSource =
            "#include<unityParticlePlacement>\n" +
            vertex +
            "\nvoid main(void) {\n\tvec3 unityWorldPosition;\n\tvec4 unityParticleColor;\n\tvec4 unityTexcoord0;\n\tvec4 unityTexcoord1;\n\tvec4 unityTexcoord2;\n\tvec3 unityWorldNormal;\n" +
            "\tunityParticlePlace(unityWorldPosition, unityParticleColor, unityTexcoord0, unityTexcoord1, unityTexcoord2, unityWorldNormal);\n" +
            assign +
            "\n\tunityShaderMain();\n}\n";
        const fragmentSource = clean(fragmentGLSL).replace(/gl_FragData\s*\[\s*0\s*\]/g, "gl_FragColor");
        ShaderStore.ShadersStore[this.shaderName + "VertexShader"] = vertexSource;
        ShaderStore.ShadersStore[this.shaderName + "PixelShader"] = fragmentSource;
        const seen = new Set<string>();
        const re = /^\s*uniform\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+(\w+)\s*(?:\[\s*\d+\s*\])?\s*;/gm;
        for (const src of [vertexSource, fragmentSource]) {
            for (let m = re.exec(src); m; m = re.exec(src)) {
                if (seen.has(m[2])) {
                    continue;
                }
                seen.add(m[2]);
                (m[1].startsWith("sampler") ? this.samplers : this.uniforms).push({ type: m[1], name: m[2] });
            }
        }
    }

    /** Releases the ShaderStore sources. */
    public dispose(): void {
        delete ShaderStore.ShadersStore[this.shaderName + "VertexShader"];
        delete ShaderStore.ShadersStore[this.shaderName + "PixelShader"];
    }
}
