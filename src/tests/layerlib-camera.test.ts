// The preview's camera (play.ts placedBox, cameraFor) frames what layers show (visible-measure.ts), as layout judges
// them, not their whole quads: s-20261211-031026-ac80, an explosion about 4 m tall framed from 24 m because a ring's
// and a smoke sprite's see-through rims counted.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cameraFor, placedBox } from "../layerlib/play";
import { visibleMeasure } from "../layerlib/visible-measure";
import { ROOT } from "../layerlib/paths";
import type { AssembledLayers, LayerCard, LayerMeasure } from "../layerlib/types";

const measure = (b: LayerMeasure["bounds"]) => ({ maxAlive: 1, bounds: b }) as LayerMeasure;

test("placedBox: a layer's visible part, placed, sets the box; a card without pictures keeps its quads", () => {
    const card = { measure: measure({ x: [-4, 4], y: [-4, 4], z: [-1, 1] }), visible: { x: [-1, 1] as [number, number], y: [0, 2] as [number, number], frames: 3 } } as LayerCard;
    assert.deepEqual(placedBox([{ measure: visibleMeasure(card.measure, card), scale: 2, offset: [0, 1, 0] }]), { lo: [-2, 1, -2], hi: [2, 5, 2] });
    const bare = { measure: card.measure } as LayerCard;
    assert.deepEqual(placedBox([{ measure: visibleMeasure(bare.measure, bare) }]), { lo: [-4, -4, -1], hi: [4, 4, 1] });
});

test("camera: the ac80 explosion is framed by what shows, from closer than its quads", () => {
    const r = JSON.parse(readFileSync(join(ROOT, "public/recipes/playground/s-20261211-031026-ac80/t01.json"), "utf8")) as AssembledLayers;
    const cards = JSON.parse(readFileSync(join(ROOT, "public/layerlib/cards.json"), "utf8")) as LayerCard[];
    const radius = (shows: boolean) => {
        const items = r.layers.map((l) => {
            const c = cards.find((x) => x.psId === l.psId && x.objectId === l.objectId)!;
            return { measure: shows ? visibleMeasure(c.measure, c) : c.measure, scale: l.scale, offset: l.offset };
        });
        return cameraFor(placedBox(items)!, (40 * Math.PI) / 180, 1248 / 1536).radius;
    };
    // Quads framed it from 24 m while flat rings counted as tall squares; measured flat (split.ts, 2026-12-11) about 20 m.
    assert.ok(radius(false) > 19 && radius(true) < 17, `${radius(false)} → ${radius(true)}`);
});
