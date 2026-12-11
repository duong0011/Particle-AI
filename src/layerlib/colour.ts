// A layer's colour as it shows on screen, read from its picture (shots/layers/<id>.png: the layer alone on the grey
// #474747 background), and the recolour that turns it to a colour the model names. The model says only the colour a
// layer should show (recolorTo, a hex); code measures the colour it shows now (texture, material and particle colour
// together, as drawn) and works out the hue shift and saturation (tune.ts recolourFragment), so no model does hue
// arithmetic. Node only (fs, zlib).
import { existsSync, readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { layerShot } from "./shots";
import type { Tune } from "./tune";

/** What a layer shows: its main hue (degrees), how saturated it is (0–1), and that colour as hex. */
export interface ScreenColour {
    hex: string;
    hue: number;
    saturation: number;
}

/** Below this saturation a layer shows grey or white: it has no hue to shift, so it is tinted instead. */
const GREY = 0.15;
/**
 * Below this saturation a target colour is grey or white and takes the colour out. A pale tint is not: pastel pink
 * #ffd9e4 (0.15) and #ffe4ee (0.11) are colours. With GREY as the limit both became saturation 0, and the pale pink
 * specks of s-20261211-065303-be1a's cherry blossom rain showed white and grey.
 */
const NEUTRAL = 0.04;
/**
 * How far a recolour may scale what a layer draws to reach the target's lightness. A dark layer turned to a pastel
 * needs it: s-20261211-065303-be1a's glow (#5a6d6f, value 0.44) asked for #ffd6e4 showed #6f5d63, a muddy mauve, with
 * hue and saturation alone. Capped below tune's 3 so an additive glow is not blown out by its colour alone.
 */
const BRIGHT: [number, number] = [0.25, 2];

/** RGB pixels of an 8-bit, non-interlaced PNG (RGB or RGBA, as the headless browser writes them). */
export function decodePng(png: Buffer): { width: number; height: number; channels: number; data: Uint8Array } {
    if (png.readUInt32BE(0) !== 0x89504e47) throw new Error("not a PNG");
    let at = 8;
    let width = 0, height = 0, channels = 0;
    const idat: Buffer[] = [];
    while (at < png.length) {
        const len = png.readUInt32BE(at);
        const type = png.toString("ascii", at + 4, at + 8);
        const body = png.subarray(at + 8, at + 8 + len);
        if (type === "IHDR") {
            width = body.readUInt32BE(0);
            height = body.readUInt32BE(4);
            const depth = body[8], colour = body[9], interlace = body[12];
            if (depth !== 8 || interlace !== 0 || (colour !== 2 && colour !== 6)) throw new Error(`PNG: only 8-bit RGB/RGBA non-interlaced (depth ${depth}, colour type ${colour}, interlace ${interlace})`);
            channels = colour === 6 ? 4 : 3;
        } else if (type === "IDAT") idat.push(body);
        else if (type === "IEND") break;
        at += 12 + len;
    }
    const raw = inflateSync(Buffer.concat(idat));
    const stride = width * channels;
    const data = new Uint8Array(height * stride);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
        for (let x = 0; x < stride; x++) {
            const a = x >= channels ? data[y * stride + x - channels] : 0;
            const b = y > 0 ? data[(y - 1) * stride + x] : 0;
            const c = x >= channels && y > 0 ? data[(y - 1) * stride + x - channels] : 0;
            const p = a + b - c;
            const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
            const predict = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
            data[y * stride + x] = (line[x] + predict) & 255;
        }
    }
    return { width, height, channels, data };
}

function hsv(r: number, g: number, b: number) {
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    const s = max === 0 ? 0 : d / max;
    if (d === 0) return { h: 0, s, v: max };
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, s, v: max };
}

export function hexToRgb(hex: string): [number, number, number] | null {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const toHex = (rgb: number[]) => "#" + rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("");

/**
 * The colour a picture of one layer shows. The background is grey (no hue), so a pixel's hue is the layer's whether it
 * adds or blends. Hue: mean over the pixels, weighted by chroma (as vectors, so red at 350° and 10° average to red).
 * Saturation and hex: the mean of the tenth of pixels that differ most from the background (the layer's own colour,
 * least diluted by the grey).
 */
export function pictureColour(png: Buffer): ScreenColour | null {
    const { data, channels } = decodePng(png);
    const BG = 71 / 255;
    let x = 0, y = 0, weight = 0;
    const strong: { diff: number; r: number; g: number; b: number }[] = [];
    for (let i = 0; i < data.length; i += channels) {
        const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
        const diff = Math.max(Math.abs(r - BG), Math.abs(g - BG), Math.abs(b - BG));
        if (diff < 0.03) continue;
        const c = hsv(r, g, b);
        const chroma = c.s * c.v;
        x += Math.cos((c.h * Math.PI) / 180) * chroma;
        y += Math.sin((c.h * Math.PI) / 180) * chroma;
        weight += chroma;
        strong.push({ diff, r, g, b });
    }
    if (!strong.length) return null;
    strong.sort((a, b) => b.diff - a.diff);
    const top = strong.slice(0, Math.max(1, Math.ceil(strong.length / 10)));
    const mean = [0, 1, 2].map((k) => top.reduce((s, p) => s + [p.r, p.g, p.b][k], 0) / top.length);
    const hue = weight > 1e-6 ? ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360 : 0;
    return { hex: toHex(mean), hue: Math.round(hue), saturation: Math.round(hsv(mean[0], mean[1], mean[2]).s * 100) / 100 };
}

function rgbOf(h: number, s: number, v: number): [number, number, number] {
    const f = (n: number) => {
        const k = (n + h / 60) % 6;
        return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    };
    return [f(5), f(3), f(1)];
}

/**
 * The colour a layer shows once its tune's recolour is applied (hue shift, saturation factor, then tint), as hex: what
 * the compare step sees as the layer's colour in the result. The library colour when the tune has no recolour.
 */
export function shownColour(now: ScreenColour | null, tune?: Pick<Tune, "hue" | "saturation" | "tint" | "brightness">): string | null {
    if (!now) return null;
    const rgb = hexToRgb(now.hex)!;
    const c = hsv(...rgb);
    const h = (((c.h + (tune?.hue ?? 0)) % 360) + 360) % 360;
    const shown = rgbOf(h, Math.min(1, c.s * (tune?.saturation ?? 1)), Math.min(1, c.v * (tune?.brightness ?? 1)));
    const tint = tune?.tint ?? [1, 1, 1];
    return toHex(shown.map((v, i) => v * tint[i]));
}

const cache = new Map<string, ScreenColour | null>();

/** The colour a library layer shows (from its picture), or null without a picture. */
export function layerColour(layerId: string): ScreenColour | null {
    if (!cache.has(layerId)) {
        const file = layerShot(layerId);
        cache.set(layerId, existsSync(file) ? pictureColour(readFileSync(file)) : null);
    }
    return cache.get(layerId)!;
}

/**
 * The recolour that turns a layer showing `now` into `target` (hex): a hue shift and a saturation factor on what its
 * shader draws. A grey or white target takes the colour out (saturation 0); a pale one (pastel pink) keeps its hue at
 * its low saturation. A grey layer has no hue to turn: it is tinted
 * instead (particle colour × the target, brightest channel 1), which colours a white or grey texture. Problems say what
 * could not be done.
 */
export function recolourTo(now: ScreenColour | null, target: string): { tune: Pick<Tune, "hue" | "saturation" | "tint" | "brightness">; problems: string[] } {
    const rgb = hexToRgb(target);
    if (!rgb) return { tune: {}, problems: [`recolorTo "${target}" is not a #RRGGBB colour`] };
    const t = hsv(...rgb);
    if (!now) return { tune: t.s < NEUTRAL ? { saturation: 0 } : {}, problems: t.s < NEUTRAL ? [] : ["no picture of the layer, so its colour is unknown: not recoloured"] };
    // Lightness: what the layer draws × the target's value over the value it shows now, within BRIGHT.
    const v = hsv(...hexToRgb(now.hex)!).v;
    const ratio = v > 1e-3 ? Math.min(BRIGHT[1], Math.max(BRIGHT[0], t.v / v)) : 1;
    const brightness = Math.abs(ratio - 1) > 0.05 ? { brightness: Math.round(ratio * 100) / 100 } : {};
    if (t.s < NEUTRAL) return { tune: { saturation: 0, ...brightness }, problems: [] };
    if (now.saturation < GREY) {
        const max = Math.max(...rgb);
        return { tune: { tint: rgb.map((v) => Math.round((v / max) * 100) / 100) as [number, number, number], ...brightness }, problems: [] };
    }
    const shift = ((((t.h - now.hue) % 360) + 540) % 360) - 180;
    const saturation = Math.round(Math.min(1.5, Math.max(0, t.s / now.saturation)) * 100) / 100;
    return { tune: { ...(Math.abs(shift) >= 1 ? { hue: Math.round(shift) } : {}), ...(Math.abs(saturation - 1) > 0.02 ? { saturation } : {}), ...brightness }, problems: [] };
}
