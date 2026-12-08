// Text formatting for the report and the CLI queries. Pure.
import type { Stats } from "../analyzers/types";

/** Token estimate used for every budget: characters / 4 (spec section 9; labelled "est." in output). */
export function estTokens(text: string): number {
    return Math.ceil(text.length / 4);
}

/** 3 significant digits; tiny non-zero values in short exponent form; null → "–". */
export function num(x: number | null | undefined): string {
    if (x === null || x === undefined || !Number.isFinite(x)) {
        return "–";
    }
    if (x === 0) {
        return "0";
    }
    if (Math.abs(x) < 1e-3) {
        return x.toExponential(0);
    }
    return String(Number(x.toPrecision(3)));
}

/** Seconds, to the millisecond. */
export function sec(x: number | null | undefined): string {
    return x === null || x === undefined || !Number.isFinite(x) ? "–" : String(Number(x.toFixed(3)));
}

/** A vector; components below 0.1% of the largest one shown as 0. */
export function vec(v: readonly number[] | null | undefined): string {
    if (!v) {
        return "–";
    }
    const big = Math.max(...v.map(Math.abs));
    return `[${v.map((c) => (Math.abs(c) < 1e-3 * big ? "0" : num(c))).join(", ")}]`;
}

export function isStats(x: unknown): x is Stats {
    return !!x && typeof x === "object" && "n" in x && "median" in x && "p95" in x && "min" in x && "max" in x;
}

/** "3.89–6.5, med 4.98 (p5–p95 4.01–6.25, n 31)"; one value when all are equal. */
export function stats(s: Stats | null | undefined, unit = ""): string {
    if (!s) {
        return "–";
    }
    const u = unit ? ` ${unit}` : "";
    if (s.min === s.max) {
        return `${num(s.min)}${u} (n ${s.n})`;
    }
    return `${num(s.min)}–${num(s.max)}${u}, med ${num(s.median)} (p5–p95 ${num(s.p5)}–${num(s.p95)}, n ${s.n})`;
}

/** Short form: "3.89–6.5 (med 4.98)". */
export function range(s: Stats | null | undefined, unit = ""): string {
    if (!s) {
        return "–";
    }
    const u = unit ? ` ${unit}` : "";
    return s.min === s.max ? `${num(s.min)}${u}` : `${num(s.min)}–${num(s.max)}${u} (med ${num(s.median)})`;
}

/**
 * Any evidence value as indented "key: value" lines: stats on one line, number arrays inline, small objects of
 * scalars inline. Used by the emitter query, where readable beats exact (exact values: the evidence query).
 */
export function compact(value: unknown, indent = "  "): string[] {
    const lines: string[] = [];
    const scalar = (v: unknown): string | null => {
        if (v === null || v === undefined) {
            return "–";
        }
        if (typeof v === "number") {
            return num(v);
        }
        if (typeof v === "string" || typeof v === "boolean") {
            return String(v);
        }
        if (isStats(v)) {
            return stats(v);
        }
        const flat = (x: unknown): x is unknown[] => Array.isArray(x) && x.every((y) => y === null || ["number", "string", "boolean"].includes(typeof y));
        const item = (y: unknown) => (y === null ? "–" : typeof y === "number" ? num(y) : String(y));
        if (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number")) {
            return vec(v as number[]);
        }
        if (flat(v)) {
            return `[${v.map(item).join(", ")}]`;
        }
        if (Array.isArray(v) && v.length && v.every(flat)) {
            return v.map((x) => `[${(x as unknown[]).map(item).join(", ")}]`).join(" ");
        }
        if (!Array.isArray(v) && typeof v === "object") {
            const entries = Object.entries(v as Record<string, unknown>);
            const parts = entries.map(([k, x]) => {
                const s = typeof x === "object" && x !== null && !Array.isArray(x) && !isStats(x) ? null : scalar(x);
                return s === null ? null : `${k} ${s}`;
            });
            if (parts.every((p) => p !== null) && parts.join(", ").length <= 100) {
                return parts.join(", ");
            }
        }
        return null;
    };
    const walk = (v: unknown, pad: string, label: string | null) => {
        const s = scalar(v);
        if (s !== null) {
            lines.push(label === null ? `${pad}${s}` : `${pad}${label}: ${s}`);
            return;
        }
        if (label !== null) {
            lines.push(`${pad}${label}:`);
        }
        const inner = label === null ? pad : pad + "  ";
        if (Array.isArray(v)) {
            for (const x of v) {
                const sx = scalar(x);
                if (sx !== null) {
                    lines.push(`${inner}- ${sx}`);
                } else {
                    walk(x, inner, null);
                }
            }
        } else {
            for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
                walk(x, inner, k);
            }
        }
    };
    walk(value, indent, null);
    return lines;
}

/** Evidence id range "E39–E52" (or one id). */
export function idRange(ids: string[]): string {
    if (!ids.length) {
        return "";
    }
    return ids.length === 1 ? ids[0] : `${ids[0]}–${ids[ids.length - 1]}`;
}
