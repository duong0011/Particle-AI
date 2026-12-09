// Builds a preview texture trial (?skin=<name>) from references/<name>/skin.json:
//   npm run skin -- <name>
// Copies every layer's texture from the library on this Mac (by sha256) into public/skins/<name>/ and writes
// public/skins/<name>/skin.json for the preview page. public/skins/ is not in git: these are trial copies of
// library files, kept only on the machine that has the library.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PreviewSkin } from "../renderers/types";
import { ROOT } from "./run";

interface SkinSource {
    schema: "skin-source/1";
    name: string;
    source: { library: string; ps_id: string; blobs: string };
    layers: { role: string; keywords: string[]; file: string; sha256: string; tiles?: [number, number] }[];
}

function main(): number {
    const name = process.argv[2];
    if (!name || !/^[a-z0-9][a-z0-9_-]*$/.test(name)) {
        console.error("usage: npm run skin -- <name>   (reads references/<name>/skin.json)");
        return 2;
    }
    const src = JSON.parse(readFileSync(join(ROOT, "references", name, "skin.json"), "utf8")) as SkinSource;
    const blobs = src.source.blobs.replace(/^~/, homedir());
    const out = join(ROOT, "public", "skins", name);
    mkdirSync(out, { recursive: true });
    for (const l of src.layers) {
        const from = blobs.replace("<sha256>", l.sha256);
        if (!existsSync(from)) throw new Error(`${l.file}: not in the library on this Mac (${from})`);
        const bytes = readFileSync(from);
        const sha = createHash("sha256").update(bytes).digest("hex");
        if (sha !== l.sha256) throw new Error(`${l.file}: sha256 ${sha} differs from ${l.sha256}`);
        writeFileSync(join(out, l.file), bytes);
        console.log(`${l.role}: ${l.file} (${bytes.length} bytes)${l.tiles ? `, ${l.tiles[0]}×${l.tiles[1]} sheet` : ""}`);
    }
    const skin: PreviewSkin = { name: src.name, layers: src.layers.map(({ role, keywords, file, tiles }) => ({ role, keywords, texture: file, ...(tiles ? { tiles } : {}) })) };
    writeFileSync(join(out, "skin.json"), JSON.stringify(skin, null, 2) + "\n");
    console.log(`wrote public/skins/${name}/skin.json · open /?recipe=<name>&skin=${name}`);
    return 0;
}

try {
    process.exitCode = main();
} catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
}
