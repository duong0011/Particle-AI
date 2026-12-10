// expect.ts: the per-role comparison with the reference; assemble.ts holdReference (a reference layer keeps its look)
// and keepThroughCompare (what compare may not take away).
import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import { cleanTune, holdReference, keepThroughCompare } from "../layerlib/assemble";
import { pictureColour, recolourTo } from "../layerlib/colour";
import { byRole, differences, type Measured } from "../layerlib/expect";
import type { LayerMeasure } from "../layerlib/types";

function measure(size: number, speed: number, alive: number, y: [number, number]): LayerMeasure {
    return { windowSec: 4, dt: 1 / 30, loop: true, prewarm: false, durationSec: 1, lifetimeSec: [0.4, 0.5], maxAlive: alive, peakSec: 1, meanAlive: alive, endSec: null, bounds: { x: [-0.5, 0.5], y, z: [-0.5, 0.5] }, width: 1, height: y[1] - y[0], meanSize: size, meanSpeed: speed, meanDirection: [0, 1, 0], meanColor: [0.5, 0.7, 1, 0.5], hue: "blue" };
}
const layer = (layerId: string, role: string, m: LayerMeasure, scale = 1): Measured => ({ layerId, role, measure: m, scale, offset: [0, 0, 0] });

test("a crushed flame and a missing glow are flagged; an untouched layer is not", () => {
    const ref = byRole([layer("p", "energy-core", measure(0.6, 3, 6.5, [0, 1.9])), layer("g", "glow", measure(1.5, 0, 1, [0, 1.6])), layer("e", "embers", measure(0.06, 1.6, 17, [0, 2.1]))]);
    const got = byRole([layer("p", "energy-core", measure(0.6, 0.12, 3.7, [0, 0.8])), layer("e", "embers", measure(0.06, 1.6, 17, [0, 2.1]))]);
    const d = differences(ref, got);
    assert.ok(d.some((x) => x.role === "glow" && x.what.startsWith("missing")));
    assert.ok(d.some((x) => x.role === "energy-core" && x.what.startsWith("speed")));
    assert.ok(!d.some((x) => x.role === "embers"));
});

test("two layers of one role add their particles and span both heights; scale multiplies sizes and speeds", () => {
    const [row] = byRole([layer("a", "energy-core", measure(0.6, 3, 6, [0, 1.9]), 2), layer("b", "energy-core", measure(1, 0, 1, [0, 1.2]), 2)]);
    assert.equal(row.layers, 2);
    assert.equal(row.alive, 7);
    assert.equal(row.particleM, 2);
    assert.equal(row.topM, 3.8);
    assert.equal(row.speedMps, Math.round(((6 * 3 * 2) / 7) * 100) / 100);
});

test("a reference layer's tune stays within ×0.5–2", () => {
    const h = holdReference({ speed: 0.04, rate: 0.55, opacity: 1.3 });
    assert.deepEqual(h.tune, { speed: 0.5, rate: 0.55, opacity: 1.3 });
    assert.deepEqual(h.held, ["speed ×0.04→×0.5"]);
});

test("a role the blueprint asks for is not extra, even when the reference lacks it", () => {
    const ref = byRole([layer("p", "energy-core", measure(0.6, 3, 6.5, [0, 1.9]))]);
    const got = byRole([layer("p", "energy-core", measure(0.6, 3, 6.5, [0, 1.9])), layer("s", "smoke", measure(1, 2, 5, [0.3, 3])), layer("x", "sparks", measure(0.05, 4, 20, [0, 1]))]);
    const d = differences(ref, got, ["energy-core", "smoke"]);
    assert.ok(!d.some((x) => x.role === "smoke"));
    assert.ok(d.some((x) => x.role === "sparks" && x.what.startsWith("extra")));
    assert.ok(differences(ref, got).some((x) => x.role === "smoke"));
});

test("compare may not drop an edited layer or empty a blueprint slot; other drops stand", () => {
    const roles: Record<string, string> = { core: "energy-core", smoke: "smoke", glow: "glow", spark: "sparks" };
    const before = [
        { psId: "a", objectId: "1", layerId: "core", why: "", scale: 2 },
        { psId: "b", objectId: "2", layerId: "smoke", why: "", scale: 1, edit: { rev: 1, pack: "/p.json", summary: "tím", history: [] } },
        { psId: "b", objectId: "3", layerId: "glow", why: "", scale: 0.5, tune: { size: 0.7 } },
        { psId: "c", objectId: "4", layerId: "spark", why: "", scale: 1 },
    ];
    const neutral = { lifetime: 1, speed: 1, size: 1, rate: 1, opacity: 1, tint: [1, 1, 1] as [number, number, number], gravityUp: 0, brightness: 1, recolorTo: "" };
    const revised = [{ layerId: "core", scale: 2, tune: neutral, why: "" }];
    const slots = ["energy-core", "smoke", "glow"].map((role) => ({ role, job: "" }));
    const notes = keepThroughCompare(before, revised, slots, (id) => roles[id]);
    assert.deepEqual(revised.map((r) => r.layerId), ["core", "smoke", "glow"]);
    assert.equal(revised[2].scale, 0.5);
    assert.equal(revised[2].tune.size, 0.7);
    assert.equal(notes.length, 2);
    assert.ok(notes[0].includes("đã sửa smoke"));
});

test("compare swapping an edited layer: the edited one comes back and the stand-in goes", () => {
    const roles: Record<string, string> = { core: "energy-core", mine: "smoke", grey: "smoke" };
    const before = [
        { psId: "a", objectId: "1", layerId: "core", why: "" },
        { psId: "b", objectId: "2", layerId: "mine", why: "", edit: { rev: 1, pack: "/p.json", summary: "tím", history: [] } },
    ];
    const neutral = { lifetime: 1, speed: 1, size: 1, rate: 1, opacity: 1, tint: [1, 1, 1] as [number, number, number], gravityUp: 0, brightness: 1, recolorTo: "" };
    const revised = [{ layerId: "core", scale: 1, tune: neutral, why: "" }, { layerId: "grey", scale: 2, tune: neutral, why: "" }];
    const notes = keepThroughCompare(before, revised, [{ role: "smoke", job: "" }], (id) => roles[id]);
    assert.deepEqual(revised.map((r) => r.layerId), ["core", "mine"]);
    assert.ok(notes[0].includes("thay lớp đã sửa mine bằng grey"));
});

test("recolour: code works out the hue shift from the colour the layer shows; grey layers are tinted", () => {
    // A gold flame (42°) to pink (#ff4fb4, about 326°): −76°, never the long way round.
    const gold = { hex: "#fec52f", hue: 42, saturation: 0.82 };
    assert.deepEqual(recolourTo(gold, "#ff4fb4").tune.hue, -76);
    // Cyan (187°) to pink: +139°.
    assert.equal(recolourTo({ hex: "#5a6d6f", hue: 187, saturation: 0.5 }, "#ff4fb4").tune.hue, 139);
    // A grey target takes the colour out; a grey layer gets the target as a tint.
    assert.deepEqual(recolourTo(gold, "#808080").tune, { saturation: 0 });
    assert.deepEqual(recolourTo({ hex: "#808080", hue: 0, saturation: 0.05 }, "#3366ff").tune, { tint: [0.2, 0.4, 1] });
    assert.ok(recolourTo(gold, "pink").problems.length);
    // "" keeps the recolour the layer already had.
    const neutral = { lifetime: 1, speed: 1, size: 1, rate: 1, opacity: 1, tint: [1, 1, 1] as [number, number, number], gravityUp: 0, brightness: 1, recolorTo: "" };
    assert.deepEqual(cleanTune(neutral, "no-such-layer", { hue: -76, saturation: 0.84 }).tune, { hue: -76, saturation: 0.84 });
    assert.equal(cleanTune(neutral, "no-such-layer").tune, undefined);
});

test("pictureColour: hue of what differs from the grey background", () => {
    const w = 4, h = 4;
    const raw = Buffer.alloc(h * (w * 3 + 1));
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            const i = y * (w * 3 + 1) + 1 + x * 3;
            const lit = x < 2;
            raw[i] = lit ? 40 : 71;
            raw[i + 1] = lit ? 90 : 71;
            raw[i + 2] = lit ? 230 : 71;
        }
    const chunk = (type: string, body: Buffer) => {
        const b = Buffer.alloc(12 + body.length);
        b.writeUInt32BE(body.length, 0);
        b.write(type, 4, "ascii");
        body.copy(b, 8);
        return b;
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
    const c = pictureColour(png)!;
    assert.ok(Math.abs(c.hue - 224) <= 1, `hue ${c.hue}`);
    assert.equal(c.hex, "#285ae6");
});

test("colour variants of one effect are one look; another fire is not", async () => {
    const { looks, sameLook } = await import("../layerlib/expect");
    type Card = import("../layerlib/types").LayerCard;
    const card = (psId: string, objectName: string, size: number, speed: number, top: number): Card =>
        ({ id: `${psId}-${objectName}`, psId, objectName, sourceName: psId, renderMode: "billboard", measure: measure(size, speed, 5, [0, top]) }) as unknown as Card;
    const blue = [card("blue", "SpikyFireBlue", 0.47, 1.25, 1.04), card("blue", "Glow", 1.17, 1, 1.65)];
    const red = [card("red", "SpikyFireRed", 0.5, 1.3, 1.1), card("red", "Glow", 1.2, 1, 1.6)];
    const soft = [card("soft", "SoftFireBlue", 0.9, 0.6, 2.4), card("soft", "Glow", 1.17, 1, 1.65)];
    assert.ok(sameLook(blue, red));
    assert.ok(!sameLook(blue, soft));
    assert.deepEqual(looks([...blue, ...soft, ...red]).map((g) => g.map((v) => v[0].psId)), [["blue", "red"], ["soft"]]);
});
