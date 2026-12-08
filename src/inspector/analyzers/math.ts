// Small numeric helpers shared by the analyzers. Pure.
import type { ColorKey, CurveKey } from "../../recipe";
import { round6 } from "../capture/round";
import type { Stats } from "./types";

export type Vec3 = [number, number, number];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: Vec3): number => Math.sqrt(dot(a, a));
export const maxAbs = (a: Vec3): number => Math.max(Math.abs(a[0]), Math.abs(a[1]), Math.abs(a[2]));

/** Angle between two vectors in degrees; null if either is (near) zero. */
export function angleDeg(a: Vec3, b: Vec3): number | null {
    const la = len(a);
    const lb = len(b);
    if (la < 1e-9 || lb < 1e-9) {
        return null;
    }
    const c = Math.min(1, Math.max(-1, dot(a, b) / (la * lb)));
    return (Math.acos(c) * 180) / Math.PI;
}

/** Linear-interpolated quantile of sorted values. */
function quantileSorted(sorted: number[], q: number): number {
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** @returns n, min, p5, median, p95, max (6 significant digits), or null when there are no finite values */
export function stats(values: number[]): Stats | null {
    const v = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!v.length) {
        return null;
    }
    return {
        n: v.length,
        min: round6(v[0]),
        p5: round6(quantileSorted(v, 0.05)),
        median: round6(quantileSorted(v, 0.5)),
        p95: round6(quantileSorted(v, 0.95)),
        max: round6(v[v.length - 1]),
    };
}

export function median(values: number[]): number | null {
    return stats(values)?.median ?? null;
}

export const roundVec = (v: Vec3): Vec3 => [round6(v[0]), round6(v[1]), round6(v[2])];

/** Per-axis median of vectors. */
export function medianVec(vs: Vec3[]): Vec3 | null {
    if (!vs.length) {
        return null;
    }
    return [median(vs.map((v) => v[0]))!, median(vs.map((v) => v[1]))!, median(vs.map((v) => v[2]))!];
}

/** A recipe curve at normalized age x: piecewise linear between keys, held flat outside them. */
export function evalCurve(keys: CurveKey[], x: number): number {
    if (x <= keys[0][0]) {
        return keys[0][1];
    }
    for (let i = 1; i < keys.length; i++) {
        if (x <= keys[i][0]) {
            const [t0, v0] = keys[i - 1];
            const [t1, v1] = keys[i];
            return v0 + ((v1 - v0) * (x - t0)) / (t1 - t0);
        }
    }
    return keys[keys.length - 1][1];
}

export function hexToRgb(hex: string): Vec3 {
    const n = parseInt(hex.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** A recipe colour gradient at normalized age x, per channel like evalCurve (sRGB 0–1). */
export function evalGradient(keys: ColorKey[], x: number): Vec3 {
    const rgb = keys.map(([t, hex]) => [t, hexToRgb(hex)] as const);
    return [0, 1, 2].map((c) => evalCurve(rgb.map(([t, v]) => [t, v[c]] as CurveKey), x)) as Vec3;
}

/** Rec. 709 luma on sRGB values: an approximate brightness, not a colour-managed luminance. */
export function luma(rgb: readonly number[]): number {
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/** Counts per fixed-width time bin; only non-empty bins, as [bin start, count]. */
export function bins(times: number[], width: number): Array<[number, number]> {
    const counts = new Map<number, number>();
    for (const t of times) {
        const b = Math.floor(t / width + 1e-9);
        counts.set(b, (counts.get(b) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([b, n]) => [round6(b * width), n]);
}

/** Medians of value per normalized-age bin (count bins over [0, 1]); null for empty bins. */
export function byAge(points: Array<{ x: number; v: number }>, count = 10): Array<number | null> {
    const groups: number[][] = Array.from({ length: count }, () => []);
    for (const { x, v } of points) {
        groups[Math.min(count - 1, Math.max(0, Math.floor(x * count)))].push(v);
    }
    return groups.map((g) => median(g));
}
