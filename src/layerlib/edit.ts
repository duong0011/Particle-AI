// The layer edit's workspace: one layer of an assembled effect as files a coding agent can read and change (the named
// particle system, its materials, its shaders as GLSL, its textures as PNG), and back into a LayerPack once the agent
// is done, with every change checked. Node only (fs).
//
//   <ws>/layer.json          { particleSystem (layer-doc.ts), renderer, extra }
//   <ws>/material.json       { materials: [ { name, shader: <dir>, renderQueue, floats, colors, textures } | null ], sprites }
//   <ws>/textures/*.png      textures.json: import settings per file
//   <ws>/shaders/<dir>/      program.json (shaderName, properties, state…), vertex.glsl, fragment.glsl
//   <ws>/templates/          two small particle shaders to start a new one from (never read back)
//   <ws>/context.md, pictures/, CONTRACT.md   read only (edit-context.ts, edit-contract.md)
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { docToDto, dtoToDoc, type Schema } from "./layer-doc";
import { slug, type LayerPack } from "./layers";
import { measurePack } from "./split";
import type { LayerMeasure, LunaMaterial, LunaProgram } from "./types";

/** Unity built-in particle materials: their main texture by the material's file id (unity-materials.js). */
const BUILTIN_MATERIAL_TEXTURE: Record<string, string> = { "10301": "Default-Particle", "10306": "Default-Particle", "10308": "Default-ParticleSystem" };
const BUILTIN_SHADER = "Mobile/Particles/Alpha Blended";
const MAX_TEXTURE = 1024;
/** Vertex inputs the engine fills (unityParticleShader.ts SHADER_INPUTS). */
const INPUTS = ["in_POSITION", "in_COLOR", "in_TEXCOORD0", "in_TEXCOORD1", "in_TEXCOORD2", "in_NORMAL", "in_TANGENT"];
/** Uniforms the engine sets every frame (unityParticleSystem.ts _setUnityGlobals). */
const GLOBALS = new Set(["_Time", "_SinTime", "_CosTime", "_WorldSpaceCameraPos", "_ProjectionParams", "_ScreenParams", "_ZBufferParams", "_MainLightPosition", "_MainLightColor", "_WorldSpaceLightPos0", "_LightColor0"]);

interface WsMaterial {
    name: string;
    /** Folder under shaders/. */
    shader: string;
    renderQueue: number;
    floats: Record<string, number | null>;
    colors: Record<string, (number | null)[]>;
    /** Slot → texture file under textures/ (or a Unity built-in texture) and its scale/offset. */
    textures: Record<string, { file?: string; builtin?: string; st: number[] } | null>;
    [k: string]: unknown;
}

const json = (v: unknown) => JSON.stringify(v, null, 1) + "\n";
const read = <T>(file: string): T => {
    try {
        return JSON.parse(readFileSync(file, "utf8")) as T;
    } catch (e) {
        throw new Error(`${basename(file)}: ${(e as Error).message}`);
    }
};
const sha = (b: Buffer) => createHash("sha1").update(b).digest("hex").slice(0, 12);

/** Bytes of a texture of the pack: a data: url, or fetched (the library's /v1/files/…, or a file the caller resolves). */
export type TextureBytes = (url: string) => Promise<Buffer>;

/**
 * Writes a pack as a workspace. Texture bytes come from fetchTexture (library or earlier edit). Returns what readWorkspace
 * needs to know besides the files: the source names of the textures (for a later report).
 */
export async function writeWorkspace(ws: string, pack: LayerPack, schema: Schema, fetchTexture: TextureBytes): Promise<void> {
    mkdirSync(join(ws, "textures"), { recursive: true });
    mkdirSync(join(ws, "shaders"), { recursive: true });
    const ps = pack.object.particleSystem!;
    const { materials: _m, meshes: _x, ...renderer } = pack.object.renderer ?? {};
    writeFileSync(join(ws, "layer.json"), json({ particleSystem: dtoToDoc(schema, ps.dto), renderer, extra: pack.extra }));

    // Textures: one file per texture key, named after the texture.
    const files = new Map<string, string>();
    const imports: Record<string, unknown> = {};
    const used = new Set<string>();
    const fileOf = async (key: string | null | undefined): Promise<{ file?: string; builtin?: string } | null> => {
        if (!key) return null;
        const t = pack.textures[key];
        if (!t) return null;
        if (t.builtin) return { builtin: String(t.builtin) };
        if (!files.has(key)) {
            const url = String(t.url ?? "");
            const bytes = url.startsWith("data:") ? Buffer.from(url.slice(url.indexOf(",") + 1), "base64") : await fetchTexture(url);
            // The library serves some ".png" textures as JPEG: the file keeps the format it really has.
            const ext = pngSize(bytes) ? ".png" : bytes[0] === 0xff && bytes[1] === 0xd8 ? ".jpg" : ".png";
            const stem = slug(String(t.name ?? key).replace(/\.(png|jpe?g|tga|psd)$/i, "").split("{")[0]).slice(0, 40);
            let name = stem + ext;
            for (let n = 2; used.has(name); n++) name = `${stem}-${n}${ext}`;
            used.add(name);
            writeFileSync(join(ws, "textures", name), bytes);
            imports[name] = t.importer ?? {};
            files.set(key, name);
        }
        return { file: files.get(key) };
    };

    // Shaders: one folder per program.
    const dirs = new Map<string, string>();
    const usedDirs = new Set<string>();
    const dirOf = (key: string, p: LunaProgram, shaderName: string) => {
        if (!dirs.has(key)) {
            let dir = slug(shaderName.split("/").pop() + (p.keywords?.length ? "-" + p.keywords.join("-") : "")).slice(0, 48);
            for (let n = 2; usedDirs.has(dir); n++) dir = `${dir.replace(/-\d+$/, "")}-${n}`;
            usedDirs.add(dir);
            const { vertex, fragment, ...meta } = p as LunaProgram & { vertex: string; fragment: string };
            mkdirSync(join(ws, "shaders", dir), { recursive: true });
            writeFileSync(join(ws, "shaders", dir, "program.json"), json({ ...meta, shaderName }));
            writeFileSync(join(ws, "shaders", dir, "vertex.glsl"), vertex);
            writeFileSync(join(ws, "shaders", dir, "fragment.glsl"), fragment);
            dirs.set(key, dir);
        }
        return dirs.get(key)!;
    };

    const materials: (WsMaterial | null)[] = [];
    for (const key of pack.object.renderer?.materials ?? []) {
        const m = key ? pack.materials[key] : undefined;
        if (!key || !m) {
            materials.push(null);
            continue;
        }
        const program = m.program ? pack.programs[m.program] : undefined;
        if (!program) throw new Error(`material ${m.name}: no GLSL program`);
        const builtin = m.builtin === true;
        const shaderName = builtin ? BUILTIN_SHADER : String((pack.shaders?.[m.shader ?? ""] as { name?: string } | undefined)?.name ?? program.shaderName);
        const textures: WsMaterial["textures"] = {};
        if (builtin) {
            const name = BUILTIN_MATERIAL_TEXTURE[String(key).split(":").pop()!.replace(/\|.*$/, "")];
            if (name) textures._MainTex = { builtin: name, st: [1, 1, 0, 0] };
        } else for (const [slot, t] of Object.entries(m.textures ?? {})) textures[slot] = t?.texture ? { ...(await fileOf(t.texture)), st: t.st } : null;
        const { name, renderQueue, floats, colors, keywords } = m;
        materials.push({ name, shader: dirOf(m.program!, program, shaderName), renderQueue: (renderQueue as number) ?? 3000, floats: floats ?? {}, colors: colors ?? {}, textures, keywords: keywords ?? [] });
    }
    const sprites = ps.sprites?.texture ? { ...ps.sprites, texture: undefined, file: (await fileOf(ps.sprites.texture))?.file } : null;
    writeFileSync(join(ws, "material.json"), json({ materials, sprites }));
    writeFileSync(join(ws, "textures.json"), json(imports));
    writeTemplates(join(ws, "templates"));
}

/** Two small particle shaders in the engine's conventions, to start a new shader from. */
function writeTemplates(dir: string) {
    const vertex = `uniform mat4 unity_MatrixVP;
uniform mat4 unity_ObjectToWorld;
uniform vec4 _MainTex_ST;
attribute vec4 in_POSITION;
attribute vec4 in_COLOR;
attribute vec2 in_TEXCOORD0;
varying vec4 xlv_COLOR;
varying vec2 xlv_TEXCOORD0;

void main()
{
    gl_Position = unity_MatrixVP * (unity_ObjectToWorld * vec4(in_POSITION.xyz, 1.0));
    xlv_COLOR = in_COLOR;
    xlv_TEXCOORD0 = in_TEXCOORD0 * _MainTex_ST.xy + _MainTex_ST.zw;
}
`;
    const fragment = `uniform sampler2D _MainTex;
uniform vec4 _TintColor;
uniform vec4 _Time;
varying vec4 xlv_COLOR;
varying vec2 xlv_TEXCOORD0;

void main()
{
    gl_FragColor = texture2D(_MainTex, xlv_TEXCOORD0) * clamp(xlv_COLOR, vec4(0.0), vec4(1.0)) * _TintColor;
}
`;
    const base = (blend: number[], name: string) => ({
        shaderName: `Edit/${name}`,
        keywords: [],
        language: "glsl",
        source: "edit",
        queue: 3000,
        properties: { _MainTex: { type: "2D", value: [], texture: "white" }, _TintColor: { type: "Color", value: [1, 1, 1, 1] } },
        state: { blend, zWrite: 0, zTest: 4, cull: 0 },
        grabTextures: [],
    });
    for (const [name, blend] of [["additive", [5, 1]], ["alpha-blended", [5, 10]]] as const) {
        mkdirSync(join(dir, name), { recursive: true });
        writeFileSync(join(dir, name, "program.json"), json(base([...blend], name === "additive" ? "Additive" : "Alpha Blended")));
        writeFileSync(join(dir, name, "vertex.glsl"), vertex);
        writeFileSync(join(dir, name, "fragment.glsl"), fragment);
    }
}

/** Width and height of a PNG, or null when the bytes are not a PNG. */
export function pngSize(b: Buffer): [number, number] | null {
    if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47 || b.toString("ascii", 12, 16) !== "IHDR") return null;
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

const pot = (n: number) => n > 0 && (n & (n - 1)) === 0;

/**
 * Problems of a GLSL ES 1.0 program in the engine's conventions (unityParticleShader.ts). Errors stop the edit; notes
 * are things that will draw, but maybe not as meant. The real compile happens in the page (the shots).
 */
export function lintProgram(p: { vertex: string; fragment: string; properties: Record<string, { type: string }>; state?: unknown; grabTextures?: unknown }, material: { textures: Record<string, unknown>; floats: Record<string, unknown>; colors: Record<string, unknown> }, where: string) {
    const errors: string[] = [], notes: string[] = [];
    const strip = (s: string) => s.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const v = strip(p.vertex), f = strip(p.fragment);
    for (const [stage, src] of [["vertex", v], ["fragment", f]] as const) {
        if (!/\bvoid\s+main\s*\(\s*(void)?\s*\)/.test(src)) errors.push(`${where}/${stage}.glsl: no void main()`);
        if (/^\s*#version/m.test(src)) errors.push(`${where}/${stage}.glsl: no #version (GLSL ES 1.0, the engine adds what it needs)`);
        if (/^\s*(in|out)\s+\w+\s+\w+\s*;/m.test(src)) errors.push(`${where}/${stage}.glsl: GLSL ES 1.0 uses attribute / varying, not in / out`);
        if (/\btexture\s*\(/.test(src)) errors.push(`${where}/${stage}.glsl: use texture2D(), not texture()`);
    }
    if (!/\bgl_Position\s*=/.test(v)) errors.push(`${where}/vertex.glsl: gl_Position is never written`);
    if (!/\bgl_Frag(Color|Data\s*\[\s*0\s*\])\s*=/.test(f)) errors.push(`${where}/fragment.glsl: gl_FragColor is never written`);
    for (const m of v.matchAll(/^\s*attribute\s+\w+\s+(\w+)\s*;/gm)) if (!INPUTS.includes(m[1])) errors.push(`${where}/vertex.glsl: attribute ${m[1]}: the engine fills only ${INPUTS.join(", ")}`);
    const varyings = (s: string) => new Map([...s.matchAll(/^\s*varying\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+(\w+)\s*;/gm)].map((m) => [m[2], m[1]]));
    const vv = varyings(v), fv = varyings(f);
    for (const [name, type] of fv) {
        if (!vv.has(name)) errors.push(`${where}/fragment.glsl: varying ${name} is not written by the vertex stage`);
        else if (vv.get(name) !== type) errors.push(`${where}: varying ${name} is ${vv.get(name)} in vertex.glsl, ${type} in fragment.glsl`);
    }
    const decl = /^\s*uniform\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+(\w+)\s*(?:\[[^\]]*\])?\s*;/gm;
    const body = (v + "\n" + f).replace(decl, "");
    const seen = new Set<string>();
    for (const m of (v + "\n" + f).matchAll(decl)) {
        const [, type, name] = m;
        if (seen.has(name) || !new RegExp(`\\b${name}\\b`).test(body)) continue;
        seen.add(name);
        if (type.startsWith("sampler")) {
            const engineFilled = ["_CameraDepthTexture", "_CameraOpaqueTexture"].includes(name) || (Array.isArray(p.grabTextures) && p.grabTextures.includes(name));
            if (type !== "sampler2D") errors.push(`${where}: uniform ${name}: only sampler2D`);
            else if (!engineFilled && !(name in material.textures) && p.properties[name]?.type !== "2D") notes.push(`${where}: sampler ${name} has no texture in material.json and no 2D property: it reads white`);
        } else if (!GLOBALS.has(name) && !name.startsWith("unity_") && !/_(ST|TexelSize)$/.test(name) && !(name in p.properties) && !(name in material.floats) && !(name in material.colors)) {
            notes.push(`${where}: uniform ${name} is neither a built-in, a property in program.json nor a float/colour of the material: it reads 0`);
        }
    }
    return { errors, notes };
}

/**
 * Reads a workspace back as a pack. base: the pack the workspace was written from (meshes, and the original DTO the
 * named doc is written over). New or changed textures must be PNG with sides a power of two up to 1024. Texture urls in
 * the pack are tex/<file> (relative to the pack); files lists the workspace files to publish next to it.
 */
export function readWorkspace(ws: string, base: LayerPack, schema: Schema, baseTextures: Map<string, string> = new Map()) {
    const errors: string[] = [], notes: string[] = [];
    const layer = read<{ particleSystem: Record<string, unknown>; renderer?: Record<string, unknown>; extra?: Record<string, unknown> | null }>(join(ws, "layer.json"));
    const mat = read<{ materials: (WsMaterial | null)[]; sprites: ({ file?: string } & Record<string, unknown>) | null }>(join(ws, "material.json"));
    const imports = existsSync(join(ws, "textures.json")) ? read<Record<string, Record<string, unknown>>>(join(ws, "textures.json")) : {};
    const ps = base.object.particleSystem!;
    let dto = ps.dto;
    try {
        dto = docToDto(schema, layer.particleSystem, ps.dto);
    } catch (e) {
        errors.push(`layer.json: ${(e as Error).message}`);
    }
    if (layer.extra !== null && layer.extra !== undefined && (typeof layer.extra !== "object" || Array.isArray(layer.extra))) errors.push("layer.json extra: an object or null");

    const textures: LayerPack["textures"] = {};
    const files: string[] = [];
    const textureKey = (ref: { file?: string; builtin?: string } | null | undefined, where: string): string | null => {
        if (!ref) return null;
        if (ref.builtin) {
            if (!["Default-Particle", "Default-ParticleSystem"].includes(ref.builtin)) errors.push(`${where}: built-in texture ${ref.builtin}: only Default-Particle, Default-ParticleSystem`);
            const k = `b:${ref.builtin}`;
            textures[k] = { name: ref.builtin, url: null, builtin: ref.builtin, importer: { alphaUsage: 1, mipmaps: true } };
            return k;
        }
        const file = String(ref.file ?? "");
        if (!/^[\w.-]+\.(png|jpg)$/i.test(file)) {
            errors.push(`${where}: texture file "${file}": a .png under textures/`);
            return null;
        }
        const path = join(ws, "textures", file);
        if (!existsSync(path)) {
            errors.push(`${where}: textures/${file} does not exist`);
            return null;
        }
        const k = `t:${file}`;
        if (!textures[k]) {
            const bytes = readFileSync(path);
            const size = pngSize(bytes);
            const changed = baseTextures.get(file) !== sha(bytes);
            if (changed && !size) errors.push(`textures/${file}: not a PNG (a new or changed texture is a PNG)`);
            else if (changed && size && (!pot(size[0]) || !pot(size[1]) || size[0] > MAX_TEXTURE || size[1] > MAX_TEXTURE))
                errors.push(`textures/${file}: ${size[0]}×${size[1]}; a new or changed texture has sides that are powers of two, at most ${MAX_TEXTURE}`);
            textures[k] = { name: file, url: `tex/${file}`, builtin: null, importer: { alphaUsage: 1, mipmaps: true, ...(imports[file] ?? {}) } };
            files.push(path);
        }
        return k;
    };

    const materials: LayerPack["materials"] = {}, programs: LayerPack["programs"] = {}, shaders: LayerPack["shaders"] = {};
    const keys: (string | null)[] = [];
    (mat.materials ?? []).forEach((m, i) => {
        if (!m) return keys.push(null);
        const where = `material.json materials[${i}]`;
        const dir = String(m.shader ?? "");
        const pdir = join(ws, "shaders", dir);
        if (!/^[\w.-]+$/.test(dir) || !existsSync(join(pdir, "program.json"))) {
            errors.push(`${where}.shader: "${dir}" is not a folder under shaders/ with program.json, vertex.glsl, fragment.glsl`);
            return keys.push(null);
        }
        const pk = `p:${dir}`;
        if (!programs[pk]) {
            const meta = read<LunaProgram & { properties?: Record<string, { type: string }> }>(join(pdir, "program.json"));
            const vertex = existsSync(join(pdir, "vertex.glsl")) ? readFileSync(join(pdir, "vertex.glsl"), "utf8") : "";
            const fragment = existsSync(join(pdir, "fragment.glsl")) ? readFileSync(join(pdir, "fragment.glsl"), "utf8") : "";
            const state = meta.state as { blend?: unknown[]; zWrite?: unknown; zTest?: unknown; cull?: unknown } | undefined;
            if (!state || !Array.isArray(state.blend) || state.blend.length !== 2) errors.push(`shaders/${dir}/program.json: state.blend is [src, dst]`);
            const lint = lintProgram({ vertex, fragment, properties: meta.properties ?? {}, state, grabTextures: meta.grabTextures }, { textures: m.textures ?? {}, floats: m.floats ?? {}, colors: m.colors ?? {} }, `shaders/${dir}`);
            errors.push(...lint.errors);
            notes.push(...lint.notes);
            programs[pk] = { ...meta, properties: meta.properties ?? {}, keywords: meta.keywords ?? [], shaderName: String(meta.shaderName ?? `Edit/${dir}`), vertex, fragment };
            shaders[`s:${dir}`] = { name: String(meta.shaderName ?? `Edit/${dir}`) };
        }
        const tex: LunaMaterial["textures"] = {};
        for (const [slot, t] of Object.entries(m.textures ?? {})) {
            const st = Array.isArray(t?.st) && t!.st.length === 4 ? t!.st : [1, 1, 0, 0];
            tex[slot] = { texture: textureKey(t, `${where}.textures.${slot}`), st };
        }
        const mk = `m${i}`;
        materials[mk] = { name: String(m.name ?? mk), builtin: false, shader: `s:${dir}`, program: pk, renderQueue: m.renderQueue ?? 3000, floats: (m.floats ?? {}) as Record<string, number>, colors: (m.colors ?? {}) as Record<string, number[]>, textures: tex, keywords: (m.keywords as string[]) ?? [] };
        keys.push(mk);
    });
    if (!keys.some(Boolean) && (base.object.renderer?.materials ?? []).some(Boolean)) errors.push("material.json: the layer needs at least one material");

    const { materials: _m, meshes, ...rendererBase } = base.object.renderer ?? {};
    const renderer = { ...rendererBase, ...(layer.renderer ?? {}), materials: keys, meshes };
    let sprites = ps.sprites ?? null;
    if (mat.sprites?.file) {
        const { file, ...rest } = mat.sprites;
        sprites = { ...rest, texture: textureKey({ file }, "material.json sprites") };
    } else if (mat.sprites === null) sprites = null;

    const pack: LayerPack = {
        ...base,
        object: { ...base.object, renderer, particleSystem: { ...ps, dto, sprites } },
        extra: layer.extra ?? null,
        materials,
        programs,
        shaders,
        textures,
    };
    return { pack, files, errors, notes };
}

/** sha1 (12 hex) of every texture file of a workspace, to tell later which ones the agent changed. */
export function textureHashes(ws: string): Map<string, string> {
    const dir = join(ws, "textures");
    const out = new Map<string, string>();
    if (!existsSync(dir)) return out;
    for (const f of readdirSync(dir)) if (statSync(join(dir, f)).isFile()) out.set(f, sha(readFileSync(join(dir, f))));
    return out;
}

/** Publishes a pack: layer-pack.json and its textures under tex/ in outDir. */
export function publishPack(outDir: string, pack: LayerPack, files: string[]) {
    mkdirSync(join(outDir, "tex"), { recursive: true });
    for (const f of files) cpSync(f, join(outDir, "tex", basename(f)));
    writeFileSync(join(outDir, "layer-pack.json"), JSON.stringify(pack) + "\n");
}

/** What the check needs inside the workspace (the agent's commands have no network): schema, base pack, hashes. */
export function prepareCheck(ws: string, base: LayerPack, schema: Schema, scale = 1) {
    mkdirSync(join(ws, ".check"), { recursive: true });
    writeFileSync(join(ws, ".check", "schema.json"), JSON.stringify(schema));
    writeFileSync(join(ws, ".check", "base-pack.json"), JSON.stringify(base));
    // The layer's placement scale: the measuring tool reports numbers as the effect draws the layer.
    writeFileSync(join(ws, ".check", "placement.json"), JSON.stringify({ scale }));
    writeFileSync(join(ws, ".check", "textures.json"), JSON.stringify(Object.fromEntries(textureHashes(ws))));
}

/** The check the agent runs (npm run layerlib -- edit-check <ws>), and code after it: readWorkspace on the workspace's own copies. */
export function checkWorkspace(ws: string) {
    const schema = read<Schema>(join(ws, ".check", "schema.json"));
    const base = read<LayerPack>(join(ws, ".check", "base-pack.json"));
    const hashes = new Map(Object.entries(read<Record<string, string>>(join(ws, ".check", "textures.json"))));
    return readWorkspace(ws, base, schema, hashes);
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * The numbers a person reads, before → after, scaled as the effect draws the layer. all: every row (the agent's
 * measuring tool), else only the rows that changed (the chat note).
 */
export function measureRows(a: LayerMeasure | undefined, b: LayerMeasure | undefined, scale: number, all = false): string[] {
    if (!a || !b) return [];
    const row = (name: string, x: number, y: number, unit: string) =>
        r2(x) === r2(y) ? (all ? `${name} ${r2(x)}${unit} (unchanged)` : null) : `${name} ${r2(x)} → ${r2(y)}${unit} (×${r2(x) ? r2(y / x) : "∞"})`;
    return [
        row("particle size", a.meanSize * scale, b.meanSize * scale, " m"),
        row("speed", a.meanSpeed * scale, b.meanSpeed * scale, " m/s"),
        row("max lifetime", a.lifetimeSec[1], b.lifetimeSec[1], " s"),
        row("particles alive (max)", a.maxAlive, b.maxAlive, ""),
        row("particles alive (mean)", a.meanAlive, b.meanAlive, ""),
        row("height", a.height * scale, b.height * scale, " m"),
        row("width", a.width * scale, b.width * scale, " m"),
        a.hue !== b.hue ? `particle colour ${a.hue} → ${b.hue}` : all ? `particle colour ${a.hue} (unchanged)` : null,
    ].filter((x): x is string => !!x);
}

/**
 * The agent's measuring tool (edit-check prints it after OK): the layer in the workspace run headless in the engine,
 * as code will measure it afterwards, next to the layer it started from. Particle colour is the start colour ×
 * colour over lifetime; textures and shaders are not measured (look at a picture for those).
 */
export function measureWorkspace(ws: string, pack: LayerPack): { rows: string[]; scale: number } {
    const schema = read<Schema>(join(ws, ".check", "schema.json"));
    const base = read<LayerPack>(join(ws, ".check", "base-pack.json"));
    const file = join(ws, ".check", "placement.json");
    const scale = existsSync(file) ? read<{ scale: number }>(file).scale : 1;
    const before = base.measure ?? measurePack(base, schema);
    const after = measurePack(pack, schema);
    return { rows: measureRows(before, after, scale, true), scale };
}
