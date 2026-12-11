// Translates a Unity ShaderLab shader (one CGPROGRAM / HLSLPROGRAM pass) to the GLSL ES 1.0 program the engine's
// UnityParticleShader runs, the way the Particles Library app does it (its main process, "shader-glsl"): pick the pass,
// #define the material's keywords, then DirectXShaderCompiler → SPIR-V → SPIRV-Cross with Unity's CGIncludes and the
// app's prelude. It runs the app's own toolchain from this Mac (`shader-toolchain/` inside Particles Library.app), so
// the GLSL matches what the library's preview draws.
//
// Ported from Particles Library (main.cjs: pW, mW, gW, RCe, PCe, kCe, oW, OCe). Not ported: the URP/BIRP option
// blocks (LCe; refused here) and Shader Graph.
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { IUnityShaderProgram, IUnityShaderProperty, IUnityShaderState } from "../renderers/babylon-unity/engine/src/unity/unityParticleShader";

export const DEFAULT_TOOLCHAIN = "/Applications/Particles Library.app/Contents/Resources/app.asar.unpacked/assets/shader-toolchain";

/** One pass of a ShaderLab shader, before translation. */
export interface ShaderLabPass {
    program: string;
    language: "cg" | "hlsl";
    vertex: string;
    fragment: string;
    /** `#pragma multi_compile / shader_feature` sets; a lone shader_feature keyword gets "_" (off) first. */
    keywordSets: string[][];
    state: IUnityShaderState;
    grabTextures: string[];
}

export interface ShaderLab {
    name: string;
    properties: Record<string, IUnityShaderProperty>;
    queue: number | null;
    pass: ShaderLabPass | null;
}

const BLEND: Record<string, number> = { zero: 0, one: 1, dstcolor: 2, srccolor: 3, oneminusdstcolor: 4, srcalpha: 5, oneminussrccolor: 6, dstalpha: 7, oneminusdstalpha: 8, srcalphasaturate: 9, oneminussrcalpha: 10 };
const ZTEST: Record<string, number> = { never: 1, less: 2, equal: 3, lequal: 4, greater: 5, notequal: 6, gequal: 7, always: 8 };
const QUEUE: Record<string, number> = { background: 1000, geometry: 2000, alphatest: 2450, transparent: 3000, overlay: 4000 };

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

/** A state value: a number, a named constant, or the material float it names ("[_SrcMode]" → "_SrcMode"). */
function stateValue(text: string, names: Record<string, number>): number | string {
    const prop = /^\[(\w+)\]$/.exec(text);
    if (prop) return prop[1];
    const n = names[text.toLowerCase()];
    return n === undefined ? Number(text) || 0 : n;
}

/** Name, properties, queue and the first program pass of a ShaderLab source (Particles Library pW). */
export function parseShaderLab(source: string): ShaderLab {
    if (/^\/\*\*\* (?:URP|BIRP|OPTION|#define URP_VERSION)/m.test(source)) {
        throw new Error("URP/BIRP option blocks are not supported");
    }
    const text = stripComments(source);
    const name = (/Shader\s+"([^"]*)"/.exec(text) || [])[1] || "";
    const properties: Record<string, IUnityShaderProperty> = {};
    const at = text.search(/Properties\s*\{/);
    let rest = text;
    if (at >= 0) {
        let depth = 0;
        let i = text.indexOf("{", at);
        const open = i;
        for (; i < text.length; i++) {
            if (text[i] === "{") depth++;
            else if (text[i] === "}" && --depth === 0) break;
        }
        const body = text.slice(open + 1, i);
        rest = text.slice(0, at) + text.slice(i + 1);
        const re = /(?:\[[^\]]*\]\s*)*(\w+)\s*\(\s*"[^"]*"\s*,\s*(\w+)\s*(?:\([^)]*\))?\s*\)\s*=\s*("[^"]*"\s*\{\s*\}|\([^)]*\)|[-+.\deE]+)/g;
        for (let m = re.exec(body); m; m = re.exec(body)) {
            const v = m[3].trim();
            properties[m[1]] = v.startsWith('"')
                ? { type: m[2], value: [], texture: /"([^"]*)"/.exec(v)![1] }
                : v.startsWith("(")
                  ? { type: m[2], value: v.slice(1, -1).split(",").map((x) => Number(x.trim()) || 0) }
                  : { type: m[2], value: [Number(v) || 0] };
        }
    }
    const start = rest.search(/\b(CGPROGRAM|HLSLPROGRAM)\b/);
    const head = start >= 0 ? rest.slice(0, start) : rest;
    const q = /"Queue"\s*=\s*"(\w+)\s*([+-]\s*\d+)?"/i.exec(head);
    const queue = q ? (QUEUE[q[1].toLowerCase()] ?? 3000) + (q[2] ? Number(q[2].replace(/\s/g, "")) : 0) : null;
    if (start < 0) return { name, properties, queue, pass: null };

    const end = rest.slice(start).search(/\b(ENDCG|ENDHLSL)\b/);
    const kind = rest.slice(start).match(/^\w+/)![0];
    const shared: string[] = [];
    const inc = /\b(?:CGINCLUDE|HLSLINCLUDE)\b([\s\S]*?)\b(?:ENDCG|ENDHLSL)\b/g;
    for (let m = inc.exec(head); m; m = inc.exec(head)) shared.push(m[1]);
    const program = shared.join("\n") + rest.slice(start + kind.length, start + end);
    const last = (re: RegExp) => {
        let found: RegExpExecArray | null = null;
        for (let m = re.exec(head); m; m = re.exec(head)) found = m;
        return found;
    };
    const blend = last(/\bBlend\s+(Off|\[\w+\]|\w+)(?:\s+(\[\w+\]|\w+))?/gi);
    const zWrite = last(/\bZWrite\s+(\[\w+\]|\w+)/gi);
    const zTest = last(/\bZTest\s+(\[\w+\]|\w+)/gi);
    const cull = last(/\bCull\s+(\[\w+\]|\w+)/gi);
    const keywordSets: string[][] = [];
    const kw = /#pragma\s+(multi_compile|shader_feature)(?:_local)?(?:_fragment|_vertex)?\s+([^\n]*)/g;
    for (let m = kw.exec(program); m; m = kw.exec(program)) {
        const names = m[2].trim().split(/\s+/);
        keywordSets.push(m[1] === "shader_feature" && names.length === 1 ? ["_", names[0]] : names);
    }
    const lastSub = head.slice(Math.max(0, head.search(/\bSubShader\b(?![\s\S]*\bSubShader\b)/)));
    const grabTextures: string[] = [];
    for (const m of lastSub.matchAll(/\bGrabPass\s*\{\s*(?:"(\w*)")?/g)) {
        const g = m[1] || "_GrabTexture";
        if (!grabTextures.includes(g)) grabTextures.push(g);
    }
    return {
        name,
        properties,
        queue,
        pass: {
            program,
            language: kind === "HLSLPROGRAM" ? "hlsl" : "cg",
            vertex: (/#pragma\s+vertex\s+(\w+)/.exec(program) || [])[1] || "vert",
            fragment: (/#pragma\s+fragment\s+(\w+)/.exec(program) || [])[1] || "frag",
            keywordSets,
            state: {
                blend: !blend || blend[1].toLowerCase() === "off" ? [1, 0] : [stateValue(blend[1], BLEND), stateValue(blend[2] || "zero", BLEND)],
                zWrite: zWrite ? stateValue(zWrite[1], { off: 0, on: 1 }) : 1,
                zTest: zTest ? stateValue(zTest[1], ZTEST) : 4,
                cull: cull ? stateValue(cull[1], { off: 0, front: 1, back: 2 }) : 2,
            },
            grabTextures,
        },
    };
}

/** The keyword picked from each set: the material's, else the set's first; "_" means none (Particles Library mW). */
export function passKeywords(pass: ShaderLabPass, materialKeywords: string[]): string[] {
    const out: string[] = [];
    for (const set of pass.keywordSets) {
        const k = set.find((s) => materialKeywords.includes(s)) || set[0];
        if (k && !/^_+$/.test(k) && !out.includes(k)) out.push(k);
    }
    return out;
}

/** The pass program with the variant's #defines and its #pragma lines removed (Particles Library gW). */
export function variantSource(pass: ShaderLabPass, materialKeywords: string[]): string {
    const defines = ["#define UNITY_VERSION 202203", "#define SHADER_TARGET 30", ...passKeywords(pass, materialKeywords).map((k) => `#define ${k} 1`)];
    return defines.join("\n") + "\n" + pass.program.replace(/^[ \t]*#(?:pragma|include_with_pragmas)\b[^\n]*$/gm, "");
}

/**
 * HLSL lets a function assign a global (a uniform); SPIR-V does not. Every global scalar/vector assigned inside a
 * block gets a `static <type> <name>_mutable = <name>;` copy that the blocks use instead (Particles Library RCe).
 */
export function mutableGlobals(src: string): string {
    const depth = new Int16Array(src.length);
    let d = 0;
    for (let u = 0; u < src.length; u++) {
        if (src.startsWith("//", u)) {
            const nl = src.indexOf("\n", u);
            for (; u < (nl < 0 ? src.length : nl); u++) depth[u] = d;
            depth[u] = d;
            continue;
        }
        if (src.startsWith("/*", u)) {
            const close = src.indexOf("*/", u + 2);
            const stop = close < 0 ? src.length : close + 2;
            for (; u < stop; u++) depth[u] = d;
            u--;
            continue;
        }
        if (src[u] === "{") d++;
        depth[u] = d;
        if (src[u] === "}") d = Math.max(0, d - 1);
    }
    const globals = new Map<string, { type: string; statement: string }>();
    const decl = /^[ \t]*(?:uniform\s+)?((?:float|half|fixed|int|uint|bool)(?:[1-4](?:x[1-4])?)?)\s+(\w+(?:\s*,\s*\w+)*)\s*;/gm;
    for (let m = decl.exec(src); m; m = decl.exec(src)) {
        if (depth[m.index] === 0) for (const n of m[2].split(",").map((x) => x.trim())) globals.set(n, { type: m[1], statement: m[0] });
    }
    const assigned = [...globals.keys()].filter((n) => {
        const re = new RegExp("(?<![.\\w])" + n + "\\b(?:\\s*\\.\\s*\\w+)?\\s*(?:[-+*/%]?=(?!=)|\\+\\+|--)|(?:\\+\\+|--)\\s*" + n + "\\b", "g");
        for (let m = re.exec(src); m; m = re.exec(src)) if (depth[m.index] > 0) return true;
        return false;
    });
    if (!assigned.length) return src;
    let out = "";
    let from = 0;
    const use = new RegExp("(?<![.\\w])(" + assigned.join("|") + ")\\b", "g");
    for (let m = use.exec(src); m; m = use.exec(src)) {
        if (depth[m.index] !== 0) {
            out += src.slice(from, m.index) + m[1] + "_mutable";
            from = m.index + m[1].length;
        }
    }
    out += src.slice(from);
    const copies = new Map<string, string>();
    for (const n of assigned) {
        const { type, statement } = globals.get(n)!;
        copies.set(statement, (copies.get(statement) || "") + ` static ${type} ${n}_mutable = ${n};`);
    }
    for (const [statement, add] of copies) out = out.replace(statement, statement + add);
    return out;
}

/** SPIRV-Cross puts uniforms in a struct block: back to plain uniforms (Particles Library PCe). */
export function flattenUniformBlocks(glsl: string): string {
    let t = glsl;
    for (const [line, type, inst] of [...t.matchAll(/^uniform\s+(\w+)\s+(\w+)\s*;\s*$/gm)]) {
        const s = new RegExp("struct\\s+" + type + "\\s*\\{([^}]*)\\};\\s*", "m").exec(t);
        if (!s) continue;
        const members = s[1].split(";").map((x) => x.trim()).filter(Boolean).map((x) => "uniform " + x + ";");
        t = t.replace(s[0], "").replace(line, members.join("\n"));
        t = t.replace(new RegExp("\\b" + inst + "\\.", "g"), "");
    }
    return t;
}

/** SPIRV_Cross_Combined<image><sampler> → the Unity texture name (Particles Library kCe). */
export function renameCombinedSamplers(glsl: string, images: string[]): string {
    const combined = [...new Set(glsl.match(/\bSPIRV_Cross_Combined\w+/g) || [])];
    const byImage = new Map<string, string[]>();
    for (const c of combined) {
        const tail = c.slice("SPIRV_Cross_Combined".length);
        const img = images.filter((i) => tail.startsWith(i)).sort((a, b) => b.length - a.length)[0];
        if (!img) continue;
        if (!byImage.has(img)) byImage.set(img, []);
        byImage.get(img)!.push(c);
    }
    let out = glsl;
    for (const [img, list] of byImage) {
        const base = img.replace(/_t$/, "");
        for (const c of list) {
            const name = list.length === 1 ? base : base + "_" + c.slice(("SPIRV_Cross_Combined" + img).length).replace(/^_+/, "");
            out = out.replace(new RegExp("\\b" + c + "\\b", "g"), name);
        }
    }
    return out;
}

interface Toolchain {
    dxc: string;
    spirvCross: string;
    includes: string[];
}

/** The app's toolchain, checked for this machine. */
export function toolchain(dir = DEFAULT_TOOLCHAIN): Toolchain {
    const meta = join(dir, "toolchain.json");
    if (!existsSync(meta)) throw new Error(`shader toolchain not found (${meta}); install Particles Library`);
    const t = JSON.parse(readFileSync(meta, "utf8")) as { platform: string };
    if (t.platform !== `${process.platform}-${process.arch}`) throw new Error(`shader toolchain is for ${t.platform}, not ${process.platform}-${process.arch}`);
    return { dxc: join(dir, "bin", "dxc"), spirvCross: join(dir, "bin", "spirv-cross"), includes: ["prelude", "cg", "packages"].map((x) => join(dir, "include", x)) };
}

function run(cmd: string, args: string[]): Promise<{ ok: boolean; stdout: string; log: string }> {
    return new Promise((resolve) => {
        execFile(cmd, args, { encoding: "utf8", maxBuffer: 64 << 20 }, (err, stdout, stderr) => {
            resolve({ ok: !err, stdout: stdout ?? "", log: ((stderr ?? "") + (err && !stderr ? String(err.message) : "")).trim() });
        });
    });
}

async function stage(tc: Toolchain, dir: string, main: string, kind: "vertex" | "fragment", entry: string): Promise<{ glsl: string | null; log: string }> {
    const spv = join(dir, kind + ".spv");
    const inc = [dir, ...tc.includes].flatMap((p) => ["-I", p]);
    const c = await run(tc.dxc, ["-spirv", "-T", kind === "vertex" ? "vs_6_0" : "ps_6_0", "-E", entry, "-HV", "2018", "-O3", "-fspv-target-env=vulkan1.0", "-Wno-conversion", "-Wno-parentheses-equality", ...inc, "-Fo", spv, main]);
    if (!c.ok) return { glsl: null, log: c.log };
    const reflect = await run(tc.spirvCross, [spv, "--reflect"]);
    let images: string[] = [];
    try {
        images = ((JSON.parse(reflect.stdout).separate_images || []) as { name: string }[]).map((i) => i.name.replace(/\./g, "_"));
    } catch {
        // no separate images
    }
    const x = await run(tc.spirvCross, [spv, "--es", "--version", "100", "--remove-unused-variables"]);
    if (!x.ok) return { glsl: null, log: c.log + "\n" + x.log };
    let g = x.stdout.replace(/^#version[^\n]*\n/m, "").replace(/^\s*precision\s+\w+\s+\w+\s*;\s*$/gm, "").replace(/^#extension[^\n]*\n/gm, "");
    g = renameCombinedSamplers(flattenUniformBlocks(g), images);
    g =
        kind === "vertex"
            ? g.replace(/\bin_var_(\w+)/g, "in_$1").replace(/\bout_var_(\w+)/g, "xlv_$1")
            : g
                  .replace(/^\s*varying\s+(?:\w+\s+)?float\s+in_var_VFACE\s*;[ \t]*$/m, "")
                  .replace(/\bin_var_VFACE\b/g, "(gl_FrontFacing ? 1.0 : -1.0)")
                  .replace(/\bin_var_(\w+)/g, "xlv_$1");
    return { glsl: g, log: c.log };
}

/**
 * The shader variant for a material's keywords, as GLSL ES 1.0 for UnityParticleShader.
 * @param source the .shader file
 * @param includes files the shader #includes (its .cginc), by path; written beside it by base name
 * @param materialKeywords the material's enabled keywords
 */
export async function translateShader(source: string, includes: Record<string, string>, materialKeywords: string[], toolchainDir = DEFAULT_TOOLCHAIN): Promise<IUnityShaderProgram & { keywords: string[]; queue: number | null; log: string }> {
    const lab = parseShaderLab(source);
    if (!lab.pass) throw new Error(`${lab.name}: no CGPROGRAM / HLSLPROGRAM pass`);
    const pass = lab.pass;
    const tc = toolchain(toolchainDir);
    const dir = mkdtempSync(join(tmpdir(), "pai-glsl-"));
    try {
        for (const [path, code] of Object.entries(includes)) writeFileSync(join(dir, basename(path)), code);
        writeFileSync(join(dir, "program.hlsl"), mutableGlobals(variantSource(pass, materialKeywords)));
        const main = join(dir, "main.hlsl");
        writeFileSync(main, `#include "${pass.language === "hlsl" ? "prelude-hlsl.hlsl" : "prelude.hlsl"}"\n#include "program.hlsl"\n`);
        const [v, f] = await Promise.all([stage(tc, dir, main, "vertex", pass.vertex), stage(tc, dir, main, "fragment", pass.fragment)]);
        const log = [v.log, f.log].filter(Boolean).join("\n");
        if (!v.glsl || !f.glsl) throw new Error(`${lab.name}: GLSL translation failed: ${log.slice(0, 1200)}`);
        return { shaderName: lab.name, properties: lab.properties, state: pass.state, grabTextures: pass.grabTextures, vertex: v.glsl, fragment: f.glsl, keywords: passKeywords(pass, materialKeywords), queue: lab.queue, log };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
