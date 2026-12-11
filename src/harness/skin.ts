// Builds a preview texture-and-shader trial (?skin=<name>) from references/<name>/skin.json:
//   npm run skin -- <name>
// For every layer it reads the library material (.mat in the effect's pack), translates the material's shader to
// GLSL for its keywords (unity-shader-glsl.ts, the Particles Library app's toolchain), copies the textures the
// translated shader samples (by sha256, from the library's blobs) and bakes gradient textures. Writes
// public/skins/<name>/skin.json and the files beside it. public/skins/ is not in git: these are trial copies of library
// files, kept only on the machine that has the library.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { deflateSync, zstdDecompressSync } from "node:zlib";
import type { PreviewSkin, SkinLayer, SkinTexture } from "../renderers/types";
import { ROOT } from "./run";
import { translateShader } from "./unity-shader-glsl";

interface SkinSource {
    schema: "skin-source/2";
    name: string;
    source: { library: string; ps_id: string; pack: string; blobs: string };
    /** sha256 of each texture file the pack names (the pack keeps only their .meta). */
    textures: Record<string, string>;
    layers: { role: string; keywords: string[]; material: string; tiles?: [number, number]; vertexStreams?: number[] }[];
}

const BUILTIN_GUID = "0000000000000000f000000000000000";
/** Unity built-in textures (builtin_extra fileID) the engine ships. */
const BUILTIN_TEXTURES: Record<number, string> = { 10300: "Default-Particle", 10301: "Default-Particle" };

const home = (p: string) => p.replace(/^~/, homedir());

/** Files of a ParticlePower pack: zstd of [uint32 LE header length][JSON {files:[{path,bytes}]}][file bytes…]. */
export function readPack(path: string): Map<string, Buffer> {
    const b = zstdDecompressSync(readFileSync(path));
    const n = b.readUInt32LE(0);
    const header = JSON.parse(b.subarray(4, 4 + n).toString("utf8")) as { files: { path: string; bytes: number }[] };
    const out = new Map<string, Buffer>();
    let at = 4 + n;
    for (const f of header.files) {
        out.set(f.path, b.subarray(at, at + f.bytes));
        at += f.bytes;
    }
    return out;
}

interface TexRef {
    /** Kept as text: local fileIDs exceed 2^53. */
    fileID: string;
    guid?: string;
    st: number[];
}

/** The parts of a Unity material (.mat YAML) a particle shader reads. */
export interface UnityMat {
    name: string;
    shaderGuid: string;
    keywords: string[];
    renderQueue: number;
    floats: Record<string, number>;
    colors: Record<string, number[]>;
    textures: Record<string, TexRef>;
    /** Gradient sub-assets (AllIn1Vfx bakes a gradient into a Texture2D named <slot>Tex{json}), by fileID. */
    gradients: Record<string, { mode: number; colorKeys: { color: { r: number; g: number; b: number }; time: number }[]; alphaKeys: { alpha: number; time: number }[] }>;
}

const num = (s: string) => Number(s.trim());
/** The fields of a YAML flow mapping on the line: "m_Scale: {x: 1, y: 2}" → { x: "1", y: "2" }. */
const fields = (s: string) => Object.fromEntries([...(/\{(.*)\}/.exec(s)?.[1] ?? "").matchAll(/(\w+):\s*([^,}]+)/g)].map((m) => [m[1], m[2].trim()]));

/** Reads a Unity material file (serializedVersion 6, Force Text). */
export function parseMat(text: string): UnityMat {
    const docs = text.split(/^--- !u!/m);
    const mat = docs.find((d) => /^21 &/.test(d));
    if (!mat) throw new Error("no Material in the file");
    const lines = mat.split("\n");
    const get = (key: string) => (lines.find((l) => l.startsWith(`  ${key}:`)) || "").slice(key.length + 3).trim();
    // m_ShaderKeywords may continue on more-indented lines; newer files list m_ValidKeywords instead.
    const keywords: string[] = [];
    const ki = lines.findIndex((l) => l.startsWith("  m_ShaderKeywords:"));
    if (ki >= 0) {
        keywords.push(...lines[ki].slice("  m_ShaderKeywords:".length).trim().split(/\s+/).filter(Boolean));
        for (let i = ki + 1; i < lines.length && /^    \S/.test(lines[i]) && !lines[i].trimStart().startsWith("-"); i++) keywords.push(...lines[i].trim().split(/\s+/));
    }
    const vi = lines.findIndex((l) => l.startsWith("  m_ValidKeywords:"));
    if (vi >= 0) for (let i = vi + 1; i < lines.length && /^  - /.test(lines[i]); i++) keywords.push(lines[i].slice(4).trim());
    const out: UnityMat = {
        name: get("m_Name"),
        shaderGuid: fields(get("m_Shader")).guid ?? "",
        keywords: [...new Set(keywords)],
        renderQueue: Number(get("m_CustomRenderQueue") || -1),
        floats: {},
        colors: {},
        textures: {},
        gradients: {},
    };
    let section = "";
    for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        const s = /^    (m_TexEnvs|m_Floats|m_Colors|m_Ints):/.exec(l);
        if (s) {
            section = s[1];
            continue;
        }
        if (/^    \S/.test(l) || /^  \S/.test(l)) section = /^    - /.test(l) ? section : "";
        const e = /^    - (\w+):\s*(.*)$/.exec(l);
        if (!e || !section) continue;
        if (section === "m_Floats" || section === "m_Ints") out.floats[e[1]] = num(e[2]);
        else if (section === "m_Colors") {
            const c = fields(e[2]);
            out.colors[e[1]] = [num(c.r ?? c.x), num(c.g ?? c.y), num(c.b ?? c.z), num(c.a ?? c.w)];
        } else if (section === "m_TexEnvs") {
            // The entry's lines up to the next "    - ", with Unity's wrapped lines joined back.
            const block: string[] = [];
            for (let j = i + 1; j < lines.length && /^      /.test(lines[j]); j++) {
                if (/^        m_/.test(lines[j]) || !block.length) block.push(lines[j].trim());
                else block[block.length - 1] += " " + lines[j].trim();
            }
            const line = (k: string) => fields(block.find((b) => b.startsWith(k + ":")) ?? "");
            const t = line("m_Texture");
            const sc = line("m_Scale");
            const of = line("m_Offset");
            out.textures[e[1]] = { fileID: t.fileID ?? "0", guid: t.guid, st: [num(sc.x ?? "1"), num(sc.y ?? "1"), num(of.x ?? "0"), num(of.y ?? "0")] };
        }
    }
    for (const d of docs) {
        const id = /^28 &(-?\d+)/.exec(d);
        const g = id && /m_Name: \w+?Tex(\{.*\})\s*$/m.exec(d);
        if (id && g) out.gradients[id[1]] = JSON.parse(g[1]);
    }
    return out;
}

/** A 256 × 1 RGBA PNG of a Unity gradient (Blend mode: linear between keys; Fixed mode: step), as Unity bakes it. */
export function gradientPng(g: UnityMat["gradients"][string]): Buffer {
    const W = 256;
    const at = <K extends { time: number }>(keys: K[], t: number, val: (k: K) => number[]) => {
        const ks = [...keys].sort((a, b) => a.time - b.time);
        if (t <= ks[0].time) return val(ks[0]);
        for (let i = 1; i < ks.length; i++) {
            if (t <= ks[i].time) {
                if (g.mode === 1) return val(ks[i]);
                const f = (t - ks[i - 1].time) / (ks[i].time - ks[i - 1].time || 1);
                return val(ks[i - 1]).map((v, c) => v + (val(ks[i])[c] - v) * f);
            }
        }
        return val(ks[ks.length - 1]);
    };
    const raw = Buffer.alloc((W * 4 + 1) * 1);
    for (let x = 0; x < W; x++) {
        const t = x / (W - 1);
        const [r, gg, b] = at(g.colorKeys, t, (k) => [k.color.r, k.color.g, k.color.b]);
        const [a] = at(g.alphaKeys, t, (k) => [k.alpha]);
        [r, gg, b, a].forEach((v, c) => (raw[1 + x * 4 + c] = Math.round(Math.min(1, Math.max(0, v)) * 255)));
    }
    const crcTable = Array.from({ length: 256 }, (_, n) => {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        return c >>> 0;
    });
    const crc = (buf: Buffer) => {
        let c = 0xffffffff;
        for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type: string, data: Buffer) => {
        const len = Buffer.alloc(4);
        len.writeUInt32BE(data.length);
        const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
        const c = Buffer.alloc(4);
        c.writeUInt32BE(crc(td));
        return Buffer.concat([len, td, c]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(W, 0);
    ihdr.writeUInt32BE(1, 4);
    ihdr.set([8, 6, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** Texture import settings from a .meta file that change how it is drawn. */
function importSettings(meta: string): Pick<SkinTexture, "alphaUsage" | "mipmaps" | "wrap"> {
    const v = (k: string) => Number((new RegExp(`^\\s*${k}:\\s*(-?\\d+)`, "m").exec(meta) || [])[1] ?? NaN);
    return { alphaUsage: v("alphaUsage") === 2 ? 2 : v("alphaUsage") === 0 ? 0 : 1, mipmaps: v("enableMipMap") === 1, wrap: v("wrapU") === 1 ? "clamp" : "repeat" };
}

async function main(): Promise<number> {
    const name = process.argv[2];
    if (!name || !/^[a-z0-9][a-z0-9_-]*$/.test(name)) {
        console.error("usage: npm run skin -- <name>   (reads references/<name>/skin.json)");
        return 2;
    }
    const src = JSON.parse(readFileSync(join(ROOT, "references", name, "skin.json"), "utf8")) as SkinSource;
    if (src.schema !== "skin-source/2") throw new Error(`references/${name}/skin.json: schema must be skin-source/2`);
    const pack = readPack(home(src.source.pack));
    const out = join(ROOT, "public", "skins", name);
    mkdirSync(out, { recursive: true });
    // guid → pack path, from the .meta files.
    const byGuid = new Map<string, string>();
    for (const [p, b] of pack) {
        const g = p.endsWith(".meta") && /^guid: (\w+)/m.exec(b.toString("utf8"));
        if (g) byGuid.set(g[1], p.slice(0, -5));
    }
    const includes: Record<string, string> = {};
    for (const [p, b] of pack) if (/\.(cginc|hlsl|glslinc)$/.test(p)) includes[p] = b.toString("utf8");
    const written = new Set<string>();
    const layers: SkinLayer[] = [];
    for (const l of src.layers) {
        const matText = pack.get(l.material);
        if (!matText) throw new Error(`${l.role}: ${l.material} not in the pack`);
        const mat = parseMat(matText.toString("utf8"));
        const shaderPath = byGuid.get(mat.shaderGuid);
        if (!shaderPath) throw new Error(`${l.role}: shader ${mat.shaderGuid} of ${mat.name} not in the pack`);
        const program = await translateShader(pack.get(shaderPath)!.toString("utf8"), includes, mat.keywords);
        const sampled = new Set([...(program.vertex + program.fragment).matchAll(/^uniform\s+(?:\w+\s+)?sampler2D\s+(\w+)\s*;/gm)].map((m) => m[1]));
        const textures: Record<string, SkinTexture> = {};
        for (const [slot, t] of Object.entries(mat.textures)) {
            if (!sampled.has(slot)) {
                textures[slot] = { st: t.st };
                continue;
            }
            if (t.guid === BUILTIN_GUID && BUILTIN_TEXTURES[Number(t.fileID)]) {
                textures[slot] = { builtin: BUILTIN_TEXTURES[Number(t.fileID)], st: t.st };
            } else if (!t.guid && mat.gradients[t.fileID]) {
                const file = `${mat.name}${slot}.png`;
                writeFileSync(join(out, file), gradientPng(mat.gradients[t.fileID]));
                textures[slot] = { file, st: t.st, alphaUsage: 1, mipmaps: false, wrap: "clamp" };
            } else if (t.guid && byGuid.has(t.guid)) {
                const path = byGuid.get(t.guid)!;
                const file = path.split("/").pop()!;
                const sha = src.textures[file];
                if (!sha) throw new Error(`${l.role}: ${mat.name}.${slot} samples ${file}; add its sha256 to "textures"`);
                if (!written.has(file)) {
                    const from = home(src.source.blobs).replace("<sha256>", sha);
                    if (!existsSync(from)) throw new Error(`${file}: not in the library on this Mac (${from})`);
                    const bytes = readFileSync(from);
                    const got = createHash("sha256").update(bytes).digest("hex");
                    if (got !== sha) throw new Error(`${file}: sha256 ${got} differs from ${sha}`);
                    writeFileSync(join(out, file), bytes);
                    written.add(file);
                }
                textures[slot] = { file, st: t.st, ...importSettings(pack.get(path + ".meta")?.toString("utf8") ?? "") };
            } else if (t.fileID !== "0") {
                throw new Error(`${l.role}: ${mat.name}.${slot} (fileID ${t.fileID}, guid ${t.guid}) cannot be resolved`);
            } else {
                textures[slot] = { st: t.st };
            }
        }
        const { keywords: variant, queue: _queue, log: _log, ...shader } = program;
        layers.push({
            role: l.role,
            keywords: l.keywords,
            ...(l.tiles ? { tiles: l.tiles } : {}),
            ...(l.vertexStreams ? { vertexStreams: l.vertexStreams } : {}),
            material: { name: mat.name, shaderName: program.shaderName, keywords: variant, floats: mat.floats, colors: mat.colors, textures },
            program: shader,
        });
        const used = Object.entries(textures).filter(([, t]) => t.file || t.builtin).map(([s, t]) => `${s}=${t.file ?? t.builtin}${t.alphaUsage === 2 ? " (alpha from grey)" : ""}`);
        console.log(`${l.role}: ${mat.name} · ${program.shaderName} [${variant.join(" ")}] · ${used.join(", ")}${l.tiles ? ` · ${l.tiles[0]}×${l.tiles[1]} sheet` : ""}`);
    }
    const skin: PreviewSkin = { name: src.name, layers };
    writeFileSync(join(out, "skin.json"), JSON.stringify(skin) + "\n");
    console.log(`wrote public/skins/${name}/skin.json · open /?recipe=<name>&skin=${name}`);
    return 0;
}

if (process.argv[1]?.endsWith("skin.ts")) {
    main().then(
        (code) => (process.exitCode = code),
        (e) => {
            console.error((e as Error).message);
            process.exitCode = 1;
        },
    );
}
