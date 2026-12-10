// split.ts mergeSplit: splitting effects again keeps what later steps gave their layers and leaves other effects alone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeSplit } from "../layerlib/split";
import type { LayerCard } from "../layerlib/types";

function card(id: string, psId: string, meanSpeed = 1.5): LayerCard {
    const measure = { windowSec: 4, dt: 1 / 30, loop: true, prewarm: false, durationSec: 1, lifetimeSec: [1, 1.5] as [number, number], maxAlive: 10, peakSec: 1, meanAlive: 8, endSec: null, bounds: { x: [0, 1] as [number, number], y: [0, 1] as [number, number], z: [0, 1] as [number, number] }, width: 1, height: 1, meanSize: 0.06, meanSpeed, meanDirection: [0, 1, 0] as [number, number, number], meanColor: [1, 0.5, 0, 1] as [number, number, number, number], hue: "orange" };
    return {
        id, psId, objectId: "o1", sourceName: "Fire", objectName: "Sparks", path: "Sparks", prefabActive: true, blend: "additive", renderMode: "billboard",
        shader: "s", material: "m", keywords: [], textures: ["t.png"], sheet: null, simulationSpace: "world", emission: "rate 10/s", shape: "cone",
        drawable: true, notes: [], measure,
    };
}

const tags = { role: "embers", evidence: "e", element: [], style: "stylized", colors: [], shape: "", motion: "", keywords: [], description: "", standalone: "detail" } as LayerCard["tags"];

test("a layer split again keeps tags, roleHint, tagsFrom and a person's review, with fresh measurements", () => {
    const old = card("a-sparks", "a");
    old.tags = tags;
    old.roleHint = { role: "sparks", why: "fast" };
    old.tagsFrom = "b-sparks";
    old.review = { role: "embers", by: "person", status: "fixed", modelRole: "sparks", at: "t" };
    const { cards, dropped } = mergeSplit([old], ["a"], [card("a-sparks", "a", 2.5)]);
    assert.equal(cards.length, 1);
    assert.equal(cards[0].measure.meanSpeed, 2.5);
    assert.deepEqual(cards[0].tags, tags);
    assert.deepEqual(cards[0].roleHint, old.roleHint);
    assert.equal(cards[0].tagsFrom, "b-sparks");
    assert.deepEqual(cards[0].review, old.review);
    assert.deepEqual(dropped, []);
});

test("other effects stay in place, a re-split effect keeps its position, a new effect goes at the end", () => {
    const existing = [card("a-glow", "a"), card("b-smoke", "b"), card("b-fire", "b"), card("c-glow", "c")];
    const { cards } = mergeSplit(existing, ["b", "d"], [card("b-smoke", "b"), card("b-fire", "b"), card("d-fire", "d")]);
    assert.deepEqual(cards.map((c) => c.id), ["a-glow", "b-smoke", "b-fire", "c-glow", "d-fire"]);
    assert.equal(cards[0], existing[0], "a card of an effect not split is the same object");
});

test("a layer gone from its effect is dropped and reported", () => {
    const gone = card("a-old", "a");
    gone.review = { role: "glow", by: "person", status: "ok", modelRole: "glow", at: "t" };
    const { cards, dropped } = mergeSplit([card("a-glow", "a"), gone], ["a"], [card("a-glow", "a")]);
    assert.deepEqual(cards.map((c) => c.id), ["a-glow"]);
    assert.deepEqual(dropped.map((c) => c.id), ["a-old"]);
});
