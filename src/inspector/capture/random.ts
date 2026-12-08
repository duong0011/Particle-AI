// Seeded stand-in for Math.random during a capture. The engine calls Math.random() for burst counts, burst
// probability, random start delays and linked random values, so the recipe seed alone does not make runs repeat
// (docs/particle-inspector-spec.md, section 5).

/** mulberry32: small, fast, good enough for test draws. */
export function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** The Math.random seed derived from a capture seed (kept apart from the engine's own xorshift seeds). */
export function mathRandomSeed(seed: number): number {
    return (seed ^ 0x9e3779b9) >>> 0;
}

/**
 * Runs fn with Math.random replaced by a seeded generator, and puts the real one back afterwards (also on error).
 * Not re-entrant: captures run one at a time.
 */
export function withSeededMathRandom<T>(seed: number, fn: () => T): T {
    const original = Math.random;
    Math.random = mulberry32(mathRandomSeed(seed));
    try {
        return fn();
    } finally {
        Math.random = original;
    }
}
