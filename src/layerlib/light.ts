// A blown-out core: on 16 fires a Codex picture review called 8 cores "near white, the colour lost". Two causes: the
// library flames' textures carry a white-hot centre that a recolour (hue, saturation) cannot colour, since white has
// no hue and no saturation to scale; and an additive glow over the core adds up to white. This measures the share of a
// picture's lit pixels that are near white (whiteShare) and, past WHITE_LIMIT, calms the core in steps (calmStep):
// first the additive glow over it dims, then the core's layers dim a little and are tinted toward the flame's own
// colour (tint multiplies the particle colour, which a white texture takes: white turns that colour's pale shade).
// Each step is pictured again (real engine pixels) until the share is under the limit or the steps run out.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { decodePng, hexToRgb } from "./colour";
import { OUT } from "./paths";
import { takeShots } from "./shots";
import { TUNE_LIMITS, type Tune } from "./tune";
import { ASSEMBLED_FORMAT, type AssembledRecipe } from "./types";

/**
 * Share of lit pixels (brightest channel ≥ 200) that are near white (brightest ≥ 235, saturation < 0.25). On the 16
 * fires of 2026-12-10, 7 of the 8 a Codex review tagged blown-out were at 11–38 %; of the 8 it did not tag, only a pale
 * ice flame (21 %, asked pale) was over 10 %.
 */
export const WHITE_LIMIT = 0.1;

export function whiteShare(png: Buffer): { share: number; lit: number } {
    const { width: W, height: H, channels: ch, data } = decodePng(png);
    let lit = 0, white = 0;
    for (let i = 0; i < W * H; i++) {
        const r = data[i * ch], g = data[i * ch + 1], b = data[i * ch + 2];
        const mx = Math.max(r, g, b);
        if (mx < 200) continue;
        lit++;
        if (mx >= 235 && (mx - Math.min(r, g, b)) / mx < 0.25) white++;
    }
    return { share: lit ? white / lit : 0, lit };
}

/**
 * True when the request or the blueprint's colours ask for white (a white-hot core is then what was asked). Requests
 * may be typed in Vietnamese, so "trắng" (white) and "bạc" (silver) are matched too: this is input, not output text.
 */
export function wantsWhite(request: string, colors: string[]): boolean {
    return /\b(white|ivory|silver)\b|trắng|bạc/i.test([request, ...colors].join(" "));
}

/** The layers one step changes: roles and blends as the assembled layers carry them. */
export interface LitLayer {
    layerId: string;
    role: string;
    /** additive, premultiplied, alpha, … (card.blend) */
    blend: string;
    tune?: Tune;
}

const clamp = (k: "brightness", v: number) => Math.min(TUNE_LIMITS[k][1], Math.max(TUNE_LIMITS[k][0], v));
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Step n (1-based) of calming a blown-out core. 1: every additive glow ×0.75 brightness. 2 and 3: every energy-core
 * layer ×0.85 brightness and tinted toward the flame's colour (each channel × 1 − 0.35·(1 − colour)), and glows ×0.85.
 * Returns the layers' new tunes and a note per layer.
 */
export function calmStep(layers: LitLayer[], step: number, flameHex: string | null): { tunes: Map<string, Tune>; notes: string[] } {
    const tunes = new Map<string, Tune>();
    const notes: string[] = [];
    const rgb = flameHex ? hexToRgb(flameHex) : null;
    const pale = rgb ? (rgb.map((c) => r3(1 - 0.35 * (1 - c))) as [number, number, number]) : null;
    for (const l of layers) {
        const t: Tune = { ...l.tune };
        const glow = l.role === "glow" && l.blend !== "alpha";
        if (step === 1 && glow) t.brightness = r3(clamp("brightness", (t.brightness ?? 1) * 0.75));
        else if (step >= 2 && glow) t.brightness = r3(clamp("brightness", (t.brightness ?? 1) * 0.85));
        else if (step >= 2 && l.role === "energy-core") {
            t.brightness = r3(clamp("brightness", (t.brightness ?? 1) * 0.85));
            if (pale) t.tint = (t.tint ?? [1, 1, 1]).map((c, i) => r3(c * pale[i])) as [number, number, number];
        } else continue;
        tunes.set(l.layerId, t);
        notes.push(`${l.layerId}: brightness ×${r3((t.brightness ?? 1) / (l.tune?.brightness ?? 1))}${t.tint !== l.tune?.tint && t.tint ? `, tint ${t.tint.join(",")}` : ""}`);
    }
    return { tunes, notes };
}

/** Pictures of a result at times (layerlib.html still mode); the white share of each. */
export async function pictureWhite(o: { base: string; result: AssembledRecipe; dir: string; times: number[]; say: (s: string) => void }): Promise<{ share: number; files: string[] } | null> {
    mkdirSync(o.dir, { recursive: true });
    const file = join(o.dir, "candidate.json");
    writeFileSync(file, JSON.stringify({ format: ASSEMBLED_FORMAT, ...o.result }, null, 2) + "\n");
    const url = "/" + relative(join(OUT, ".."), file).split("\\").join("/");
    const shots = o.times.map((t) => ({ query: `file=${encodeURIComponent(url)}`, t, file: join(o.dir, `got-t${t.toFixed(2)}.png`) }));
    const r = await takeShots({ base: o.base, shots, size: [560, 560], say: () => {} });
    if (!r.every((x) => x.ok)) return null;
    const s = shots.map((x) => whiteShare(readFileSync(x.file)));
    const lit = s.reduce((a, x) => a + x.lit, 0);
    return { share: lit ? s.reduce((a, x) => a + x.share * x.lit, 0) / lit : 0, files: shots.map((x) => x.file) };
}
