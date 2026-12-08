/** Rounds to 6 significant digits; -0 becomes 0. Keeps files small and identical across Node and browsers. */
export function round6(x: number): number {
    return x === 0 ? 0 : Number(x.toPrecision(6));
}
