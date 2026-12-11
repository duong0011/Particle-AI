// review.ts: a person's role wins, reaches every copy of the same layer, keeps the model's answer, and can be taken back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyReview } from "../layerlib/review";
import type { LayerCard } from "../layerlib/types";

function card(id: string, psId: string, role: string): LayerCard {
    const measure = { windowSec: 4, dt: 1 / 30, loop: true, prewarm: false, durationSec: 1, lifetimeSec: [1, 1.5] as [number, number], maxAlive: 10, peakSec: 1, meanAlive: 8, endSec: null, bounds: { x: [0, 1] as [number, number], y: [0, 1] as [number, number], z: [0, 1] as [number, number] }, width: 1, height: 1, meanSize: 0.06, meanSpeed: 1.5, meanDirection: [0, 1, 0] as [number, number, number], meanColor: [1, 0.5, 0, 1] as [number, number, number, number], hue: "orange" };
    return {
        id, psId, objectId: "o1", sourceName: "Fire", objectName: "Sparks", path: "Sparks", prefabActive: true, blend: "additive", renderMode: "billboard",
        shader: "s", material: "m", keywords: [], textures: ["t.png"], sheet: null, simulationSpace: "world", emission: "rate 10/s", shape: "cone",
        drawable: true, notes: [], measure,
        tags: { role, evidence: "", element: [], style: "stylized", colors: [], shape: "", motion: "", keywords: [], description: "", standalone: "detail" },
    };
}

test("a fix reaches the copies, keeps the model's role, and can be taken back", () => {
    const cards = [card("a-sparks", "a", "sparks"), card("b-sparks", "b", "sparks")];
    const changed = applyReview(cards, "a-sparks", { role: "embers", note: " slow, small " }, new Date("2026-12-09T00:00:00Z"));
    assert.equal(changed.length, 2);
    for (const c of cards) {
        assert.equal(c.tags!.role, "embers");
        assert.deepEqual(c.review, { role: "embers", by: "person", status: "fixed", modelRole: "sparks", at: "2026-12-09T00:00:00.000Z", note: "slow, small" });
    }
    applyReview(cards, "b-sparks", { role: "sparks" });
    assert.equal(cards[0].review!.status, "ok", "approving the model's role after a fix");
    applyReview(cards, "a-sparks", null);
    for (const c of cards) {
        assert.equal(c.tags!.role, "sparks");
        assert.equal(c.review, undefined);
    }
});

test("a person's review over the AI's settled role, taken back, restores the AI's", () => {
    const c = card("a-glow", "a", "energy-core");
    c.review = { role: "glow", by: "ai", status: "fixed", modelRole: "glow", at: "t", note: "soft halo" };
    c.tags!.role = "glow";
    applyReview([c], "a-glow", { role: "energy-core" });
    assert.equal(c.review!.by, "person");
    assert.equal(c.review!.prior!.role, "glow");
    applyReview([c], "a-glow", null);
    assert.equal(c.review!.by, "ai");
    assert.equal(c.tags!.role, "glow");
    applyReview([c], "a-glow", null);
    assert.equal(c.review!.by, "ai", "the AI's role is not a person's review to take back");
});

test("unknown roles and layers are refused", () => {
    const cards = [card("a-sparks", "a", "sparks")];
    assert.throws(() => applyReview(cards, "a-sparks", { role: "stream" }), /role must be/);
    assert.throws(() => applyReview(cards, "nope", { role: "glow" }), /no layer/);
});
