// What a layer shows, not what its quads span: measure.bounds counts every particle's quad whole (split.ts), but a
// soft halo draws over about half its quad and a flame sprite may fill only its lower part. This takes a few pictures
// of each layer alone (viewer, ?layer=<id>), counts the pixels clearly off the grey background, and maps
// their extent (2 % cut at each end) back to metres through the viewer's camera (Unity's default view: from −Z, FOV 40°,
// looking down 15°) onto the vertical plane through the camera's target. The pictures are pixels of the real engine;
// the mapping assumes the layer stands near that plane (depth spread moves it a little).
// When: a steady looping layer at 1.0, 1.9 and 2.8 s; a burst, a one-shot or a loop that repeats a burst at its peak
// and twice more before its particles die (visibleTimes), since most bursts are gone well before 1 s.
//   npm run layerlib -- visible [--only id,id] [--base url]   → card.visible in cards.json
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { decodePng } from "./colour";
import { SHOTS } from "./paths";
import { takeShots } from "./shots";
import { readCards, writeCards } from "./split";
import type { LayerCard, LayerMeasure } from "./types";

const BACKGROUND = [0x47, 0x47, 0x47];
const SIZE = 400;
/** Pictures of a looping layer: its steady state. */
const LOOP_TIMES = [1.0, 1.9, 2.8];
const FOV = (40 * Math.PI) / 180;
const PITCH = (15 * Math.PI) / 180;
/** A pixel shows when it is this far from the background (0–1, any channel): past a halo's faint rim and noise. */
const SHOWS = 0.08;

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a: V3): V3 => {
    const l = Math.hypot(...a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** World point (on the plane z = target z) under pixel (px, py) of a W×H picture, for the viewer's camera. */
export function pixelToWorld(px: number, py: number, W: number, H: number, cam: { radius: number; target: V3 }): [number, number] {
    const [tx, ty, tz] = cam.target;
    const eye: V3 = [tx, ty + cam.radius * Math.sin(PITCH), tz - cam.radius * Math.cos(PITCH)];
    const f = norm(sub(cam.target, eye));
    const right = norm(cross([0, 1, 0], f));
    const up = cross(f, right);
    const t = Math.tan(FOV / 2);
    const nx = ((px + 0.5) / W) * 2 - 1, ny = 1 - ((py + 0.5) / H) * 2;
    const d: V3 = [f[0] + nx * t * (W / H) * right[0] + ny * t * up[0], f[1] + nx * t * (W / H) * right[1] + ny * t * up[1], f[2] + nx * t * (W / H) * right[2] + ny * t * up[2]];
    const k = (tz - eye[2]) / d[2];
    return [eye[0] + k * d[0], eye[1] + k * d[1]];
}

/** Percentile of values, each counted n times ([value, n] pairs). */
function pct(items: [number, number][], p: number): number {
    const s = [...items].sort((a, b) => a[0] - b[0]);
    const total = s.reduce((a, [, n]) => a + n, 0);
    let acc = 0;
    for (const [v, n] of s) {
        acc += n;
        if (acc >= total * p) return v;
    }
    return s[s.length - 1]?.[0] ?? 0;
}

/**
 * Visible extent of pictures of one layer, in metres: the pixels that clearly differ from the background (SHOWS), 2 %
 * cut at each end. Counting pixels, not weighing them by brightness, keeps a flame's thin tips (weighed, the middle
 * 90 % of Blue Fire's tongues ended at 1.40 m; they show to 1.79 m) and still drops a halo's faint rim.
 */
export function visibleOf(pictures: { png: Buffer; camera: { radius: number; target: V3 } }[]): LayerCard["visible"] | undefined {
    const xs: [number, number][] = [], ys: [number, number][] = [];
    for (const { png, camera } of pictures) {
        const { width: W, height: H, channels, data } = decodePng(png);
        // Counted per row and per column first, then mapped: cheap and exact enough.
        const rows = new Float64Array(H), cols = new Float64Array(W);
        for (let y = 0; y < H; y++)
            for (let x = 0; x < W; x++) {
                const i = (y * W + x) * channels;
                const w = Math.max(Math.abs(data[i] - BACKGROUND[0]), Math.abs(data[i + 1] - BACKGROUND[1]), Math.abs(data[i + 2] - BACKGROUND[2])) / 255;
                if (w <= SHOWS) continue;
                rows[y]++;
                cols[x]++;
            }
        for (let y = 0; y < H; y++) if (rows[y]) ys.push([pixelToWorld(W / 2, y, W, H, camera)[1], rows[y]]);
        for (let x = 0; x < W; x++) if (cols[x]) xs.push([pixelToWorld(x, H / 2, W, H, camera)[0], cols[x]]);
    }
    if (!ys.length) return undefined;
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    return { x: [r3(pct(xs, 0.02)), r3(pct(xs, 0.98))], y: [r3(pct(ys, 0.02)), r3(pct(ys, 0.98))], frames: pictures.length };
}

/**
 * A measure with its bounds narrowed to what the layer shows: card.visible as fractions of the card's own bounds,
 * laid on this measure's bounds (the same layer tuned: its spans move, the part of the quad that shows does not).
 */
export function visibleMeasure(m: LayerMeasure, card: Pick<LayerCard, "measure" | "visible">): LayerMeasure {
    const v = card.visible;
    if (!v) return m;
    const b0 = card.measure.bounds;
    const along = (axis: "x" | "y"): [number, number] => {
        const [lo, hi] = b0[axis], span = hi - lo;
        if (!(span > 1e-6)) return m.bounds[axis];
        const f0 = Math.min(1, Math.max(0, (v[axis][0] - lo) / span)), f1 = Math.min(1, Math.max(f0, (v[axis][1] - lo) / span));
        const [a, b] = m.bounds[axis];
        const r3 = (x: number) => Math.round(x * 1000) / 1000;
        return [r3(a + f0 * (b - a)), r3(a + f1 * (b - a))];
    };
    const x = along("x"), y = along("y");
    return { ...m, bounds: { ...m.bounds, x, y }, width: Math.round((x[1] - x[0]) * 1000) / 1000, height: Math.round((y[1] - y[0]) * 1000) / 1000 };
}

/**
 * When to picture a layer. A steady loop: LOOP_TIMES. A burst, a one-shot, or a loop that repeats a burst (empty more
 * than a third of the time from 1 s on, emptySec: Explosion's 0.2 s shockwave every 2 s): its life from the peak live
 * count, at peakSec and a third and
 * two thirds of the way to when the peak's particles die (peakSec + the longest lifetime, no later than endSec, which
 * is when the whole system stops: the end of its duration, not its last particle). A burst with 0.35 s particles and a
 * 1 s duration is pictured at 0.033, 0.15 and 0.27 s, not at 1.0 s when nothing is left.
 */
export function visibleTimes(m: Pick<LayerMeasure, "loop" | "peakSec" | "lifetimeSec" | "endSec" | "dt" | "windowSec" | "emptySec">): number[] {
    // Cards measured before emptySec was added are taken as steady.
    const repeatsBurst = (m.emptySec ?? 0) > (m.windowSec - 1) / 3;
    if (m.loop && !repeatsBurst) return LOOP_TIMES;
    const start = Math.max(m.peakSec, m.dt);
    const end = Math.min(m.endSec ?? Infinity, start + m.lifetimeSec[1]);
    const span = Math.max(0, end - start);
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    return [...new Set([start, start + span / 3, start + (2 * span) / 3].map(r3))];
}

/** Pictures every drawable layer (or only those) at its visibleTimes and writes card.visible. */
export async function measureVisible(o: { base: string; only?: string[]; say: (s: string) => void }) {
    const cards = readCards();
    const todo = cards.filter((c) => c.drawable && c.measure.maxAlive && (!o.only || o.only.includes(c.id)));
    const dir = join(SHOTS, "visible");
    mkdirSync(dir, { recursive: true });
    const file = (c: LayerCard, t: number) => join(dir, `${c.id}-t${t.toFixed(3)}.png`);
    const shots = todo.flatMap((c) => visibleTimes(c.measure).map((t) => ({ query: `layer=${c.id}`, t, file: file(c, t) })));
    o.say(`${todo.length} layers, ${shots.length} pictures …`);
    const res = await takeShots({ base: o.base, shots, size: [SIZE, SIZE], say: o.say });
    const byFile = new Map(res.map((r) => [r.file, r]));
    let n = 0;
    for (const c of todo) {
        const pics = visibleTimes(c.measure).map((t) => byFile.get(file(c, t))).filter((r) => r?.ok);
        const pictures = pics.map((r) => ({ png: readFileSync(r!.file), camera: (JSON.parse(r!.note) as { camera: { radius: number; target: V3 } }).camera }));
        const v = pictures.length ? visibleOf(pictures) : undefined;
        if (v) {
            c.visible = v;
            n++;
        } else delete c.visible;
    }
    writeCards(cards);
    o.say(`visible: ${n}/${todo.length} layers measured`);
}
