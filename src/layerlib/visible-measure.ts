// What a layer shows, as a measure (visible.ts takes the pictures and writes card.visible). Apart from visible.ts,
// which reads files, so the page can use it too: the preview's camera (play.ts placedBox) frames what shows.
import type { LayerCard, LayerMeasure } from "./types";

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
