// expect.ts: per-role numbers and the result's flags against the blueprint; assemble.ts holdLook (a picked layer
// keeps its look) and keepThroughCompare (what compare may not take away).
import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import { MAX_GENERATE, cleanTune, echoesLibraryColour, holdLook, keepThroughCompare, takeGenerate } from "../layerlib/assemble";
import { hexToRgb, pictureColour, recolourTo, shownColour } from "../layerlib/colour";
import { byRole, resultLines, slotFlags, type Blueprint, type Measured } from "../layerlib/expect";
import type { LayerMeasure } from "../layerlib/types";

function measure(size: number, speed: number, alive: number, y: [number, number]): LayerMeasure {
    return { windowSec: 4, dt: 1 / 30, loop: true, prewarm: false, durationSec: 1, lifetimeSec: [0.4, 0.5], maxAlive: alive, peakSec: 1, meanAlive: alive, endSec: null, bounds: { x: [-0.5, 0.5], y, z: [-0.5, 0.5] }, width: 1, height: y[1] - y[0], meanSize: size, meanSpeed: speed, meanDirection: [0, 1, 0], meanColor: [0.5, 0.7, 1, 0.5], hue: "blue" };
}
const layer = (layerId: string, role: string, m: LayerMeasure, scale = 1): Measured => ({ layerId, role, measure: m, scale, offset: [0, 0, 0] });

const bp = (slots: [string, boolean][]): Blueprint => ({ kind: "sustained", style: "stylized", colors: [], heightM: 2, note: "", slots: slots.map(([role, required]) => ({ role, job: `${role} job`, required, why: "" })) }) as Blueprint;

test("a required slot no layer serves is missing; a layer no slot asks for is extra; a close role serving a slot is neither", () => {
    const b = bp([["energy-core", true], ["glow", true], ["sparks", true], ["smoke", false]]);
    const d = slotFlags(b, [
        { role: "energy-core", slot: "energy-core" },
        { role: "glints", slot: "sparks" },
        { role: "debris", slot: "debris" },
    ]);
    assert.deepEqual(d.map((x) => `${x.role} ${x.what.split(":")[0]}`), ["glow missing", "debris extra"]);
});

test("result lines give each role's particle size in F, the main flame's", () => {
    const lines = resultLines(byRole([layer("p", "energy-core", measure(0.5, 3, 6, [0, 1.9])), layer("s", "smoke", measure(1.25, 2, 5, [0.3, 3]))]));
    assert.ok(lines[0].includes("particle 1 F, width 1 W, spans 0→1 H"), lines[0]);
    assert.ok(lines[1].includes("particle 2.5 F"), lines[1]);
});

test("two layers of one role add their particles and span both heights; scale multiplies sizes and speeds", () => {
    const [row] = byRole([layer("a", "energy-core", measure(0.6, 3, 6, [0, 1.9]), 2), layer("b", "energy-core", measure(1, 0, 1, [0, 1.2]), 2)]);
    assert.equal(row.layers, 2);
    assert.equal(row.alive, 7);
    assert.equal(row.particleM, 2);
    assert.equal(row.topM, 3.8);
    assert.equal(row.speedMps, Math.round(((6 * 3 * 2) / 7) * 100) / 100);
});

test("a picked layer's tune stays within ×0.5–2", () => {
    const h = holdLook({ speed: 0.04, rate: 0.55, opacity: 1.3 });
    assert.deepEqual(h.tune, { speed: 0.5, rate: 0.55, opacity: 1.3 });
    assert.deepEqual(h.held, ["speed ×0.04→×0.5"]);
});

test("compare may not drop an edited layer or empty a blueprint slot; other drops stand", () => {
    const roles: Record<string, string> = { core: "energy-core", smoke: "smoke", glow: "glow", spark: "sparks" };
    const before = [
        { psId: "a", objectId: "1", layerId: "core", why: "", scale: 2 },
        { psId: "b", objectId: "2", layerId: "smoke", why: "", scale: 1, edit: { rev: 1, pack: "/p.json", summary: "purple", history: [] } },
        { psId: "b", objectId: "3", layerId: "glow", why: "", scale: 0.5, tune: { size: 0.7 } },
        { psId: "c", objectId: "4", layerId: "spark", why: "", scale: 1 },
    ];
    const neutral = { lifetime: 1, duration: 1, speed: 1, size: 1, rate: 1, opacity: 1, tint: [1, 1, 1] as [number, number, number], gravityUp: 0, brightness: 1, recolorTo: "", loop: "keep" as const };
    const revised = [{ layerId: "core", scale: 2, offsetY: 0, tune: neutral, why: "" }];
    const slots = ["energy-core", "smoke", "glow"].map((role) => ({ role, job: "" }));
    const notes = keepThroughCompare(before, revised, slots, (id) => roles[id]);
    assert.deepEqual(revised.map((r) => r.layerId), ["core", "smoke", "glow"]);
    assert.equal(revised[2].scale, 0.5);
    assert.equal(revised[2].tune.size, 0.7);
    assert.equal(notes.length, 2);
    assert.ok(notes[0].includes("edited layer smoke"));
});

test("compare swapping an edited layer: the edited one comes back and the stand-in goes", () => {
    const roles: Record<string, string> = { core: "energy-core", mine: "smoke", grey: "smoke" };
    const before = [
        { psId: "a", objectId: "1", layerId: "core", why: "" },
        { psId: "b", objectId: "2", layerId: "mine", why: "", edit: { rev: 1, pack: "/p.json", summary: "purple", history: [] } },
    ];
    const neutral = { lifetime: 1, duration: 1, speed: 1, size: 1, rate: 1, opacity: 1, tint: [1, 1, 1] as [number, number, number], gravityUp: 0, brightness: 1, recolorTo: "", loop: "keep" as const };
    const revised = [{ layerId: "core", scale: 1, offsetY: 0, tune: neutral, why: "" }, { layerId: "grey", scale: 2, offsetY: 0, tune: neutral, why: "" }];
    const notes = keepThroughCompare(before, revised, [{ role: "smoke", job: "" }], (id) => roles[id]);
    assert.deepEqual(revised.map((r) => r.layerId), ["core", "mine"]);
    assert.ok(notes[0].includes("replace edited layer mine with grey"));
});

/** Hue (degrees) and value (0–1) of a hex colour. */
function hsvOf(hex: string) {
    const [r, g, b] = hexToRgb(hex)!;
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, v: max };
}

test("recolour: code works out the hue shift from the colour the layer shows; grey layers are tinted", () => {
    // A gold flame (42°) to pink (#ff4fb4, about 326°): −76°, never the long way round.
    const gold = { hex: "#fec52f", hue: 42, saturation: 0.82 };
    assert.deepEqual(recolourTo(gold, "#ff4fb4").tune.hue, -76);
    // Cyan (187°) to pink: +139°.
    assert.equal(recolourTo({ hex: "#5a6d6f", hue: 187, saturation: 0.5 }, "#ff4fb4").tune.hue, 139);
    // A grey target takes the colour out, at its lightness (mid grey: half the bright gold); a grey layer gets the
    // target as a tint, lifted to the target's lightness.
    assert.deepEqual(recolourTo(gold, "#808080").tune, { saturation: 0, brightness: 0.5 });
    assert.deepEqual(recolourTo({ hex: "#808080", hue: 0, saturation: 0.05 }, "#3366ff").tune, { tint: [0.2, 0.4, 1], brightness: 1.99 }); // 1 / (128 / 255)
    // A dark glow to a pastel: lifted, within ×2 (s-20261211-065303-be1a's glow showed a muddy #6f5d63 without it).
    const glow = { hex: "#5a6d6f", hue: 187, saturation: 0.19 };
    const lit = recolourTo(glow, "#ffd6e4").tune;
    assert.equal(lit.brightness, 2);
    const glowShown = hsvOf(shownColour(glow, lit)!);
    assert.ok(glowShown.v > 0.8 && glowShown.h > 300, `light pink, got ${shownColour(glow, lit)}`);
    // The model's brightness goes on top of the recolour's.
    const neutralTune = { lifetime: 1, duration: 1, speed: 1, size: 1, rate: 1, opacity: 1, tint: [1, 1, 1] as [number, number, number], gravityUp: 0, brightness: 1, recolorTo: "", loop: "keep" as const };
    assert.equal(cleanTune({ ...neutralTune, recolorTo: "#808080", brightness: 1.2 }, "no-such-layer").tune?.brightness, 1.2);
    assert.ok(recolourTo(gold, "pink").problems.length);
    // A pale target is a colour, not grey: gold to pastel pink #ffd9e4 turns the hue and lowers saturation, and the
    // layer shows a pale pink (s-20261211-065303-be1a's specks showed white with saturation 0).
    const pale = recolourTo(gold, "#ffd9e4").tune;
    assert.equal(pale.hue, -59); // 343° (#ffd9e4) − 42°
    assert.ok(pale.saturation! > 0.1 && pale.saturation! < 0.3, `saturation ${pale.saturation}`);
    const shown = hexToRgb(shownColour(gold, pale)!)!;
    assert.ok(shown[0] > shown[2] && shown[2] > shown[1], `pale pink, got ${shownColour(gold, pale)}`);
    assert.deepEqual(recolourTo(gold, "#ffffff").tune, { saturation: 0 });
    // "" keeps the recolour the layer already had.
    const neutral = { lifetime: 1, duration: 1, speed: 1, size: 1, rate: 1, opacity: 1, tint: [1, 1, 1] as [number, number, number], gravityUp: 0, brightness: 1, recolorTo: "", loop: "keep" as const };
    assert.deepEqual(cleanTune(neutral, "no-such-layer", { hue: -76, saturation: 0.84 }).tune, { hue: -76, saturation: 0.84 });
    assert.equal(cleanTune(neutral, "no-such-layer").tune, undefined);
    // A recolorTo that is no colour keeps the recolour too.
    assert.deepEqual(cleanTune({ ...neutral, recolorTo: "#" }, "no-such-layer", { saturation: 0 }).tune, { saturation: 0 });
});

test("cleanTune in compare: neutral values keep the tune the layer has (s-20261211-065303-be1a snowflakes)", () => {
    const neutral = { lifetime: 1, duration: 1, speed: 1, size: 1, rate: 1, opacity: 1, tint: [1, 1, 1] as [number, number, number], gravityUp: 0, brightness: 1, recolorTo: "", loop: "keep" as const };
    const kept = { lifetime: 2, speed: 0.5, size: 1.3, opacity: 1.2, loop: true, tint: [1, 0.74, 0.81] as [number, number, number] };
    // Compare answered every value neutral for a layer it only rescaled: the layer keeps its tune and its pink tint.
    assert.deepEqual(cleanTune(neutral, "no-such-layer", kept, true).tune, kept);
    // A value compare does change replaces that one only.
    assert.deepEqual(cleanTune({ ...neutral, speed: 0.8 }, "no-such-layer", kept, true).tune, { ...kept, speed: 0.8 });
    // The tune step still reads 1 as ×1.
    assert.deepEqual(cleanTune(neutral, "no-such-layer", kept).tune, { loop: true });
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

test("the colour a recoloured layer shows; a recolorTo copying the library colour back keeps the recolour", () => {
    const blue = { hex: "#2860f9", hue: 230, saturation: 0.84 };
    assert.equal(shownColour(blue), "#2860f9");
    // +40° turns blue to violet: red and blue up, green down.
    const violet = shownColour(blue, { hue: 40 })!;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(violet.slice(i, i + 2), 16));
    assert.ok(r > 0x28 && g < 0x60 && b > 0xf0, violet);
    assert.equal(shownColour(blue, { saturation: 0 }), "#f9f9f9");
    assert.ok(echoesLibraryColour("#2860F9", blue.hex, { hue: 29, saturation: 0.91 }));
    assert.ok(!echoesLibraryColour("#2860F9", blue.hex, undefined));
    assert.ok(!echoesLibraryColour("#a34cff", blue.hex, { hue: 29 }));
});

test("layout: smoke that swamps the flame, a glow under its foot, embers that stay low are flagged; a fitting stack is not", async () => {
    const { layoutFlags } = await import("../layerlib/expect");
    const flame = layer("p", "energy-core", { ...measure(0.32, 1, 6, [-0.1, 0.9]), width: 0.52 });
    // The torch of 2026-12-10: smoke 2.2 W and 2.6 H, glow centred at 0.09 H; embers topping out at 0.55 H.
    const wide = { ...measure(0.75, 2, 5, [0.16, 2.5]), width: 1.12 };
    const glow = { ...measure(0.37, 0, 1, [-0.4, 0.2]), width: 0.6 };
    const low = layer("e", "embers", measure(0.03, 1, 10, [0, 0.45]));
    const flags = layoutFlags(byRole([flame, layer("s", "smoke", wide), layer("g", "glow", glow), low]));
    assert.deepEqual(flags.map((f) => `${f.role} ${f.what.split(":")[0]}`), ["smoke too wide", "smoke too tall", "smoke starts too low", "glow sits under the flame", "embers stays low"]);
    const floating = layoutFlags(byRole([flame, layer("s", "smoke", { ...measure(0.6, 2, 5, [1.0, 2.0]), width: 0.6 })]));
    assert.deepEqual(floating.map((f) => f.what.split(":")[0]), ["floats apart"]);
    const fit = layoutFlags(
        byRole([
            flame,
            layer("s", "smoke", { ...measure(0.6, 2, 5, [0.5, 1.8]), width: 0.6 }),
            layer("g", "glow", { ...measure(0.35, 0, 1, [-0.05, 0.6]), width: 0.5 }),
            layer("e", "embers", measure(0.03, 1, 10, [0, 1.2])),
        ])
    );
    assert.deepEqual(fit, []);
});

test("layers of one source and one role share the main flame's lifetime, speed, size, rate and recolour; their own opacity stays", async () => {
    const { shareSourceTune } = await import("../layerlib/assemble");
    const of = (id: string) => ({ psId: id.split("-")[0], role: id.endsWith("smoke") ? "smoke" : "energy-core" });
    const layers = [
        { layerId: "a-tongues", tune: { speed: 0.58, rate: 0.5, lifetime: 1.25, hue: 35, opacity: 0.9 } },
        { layerId: "a-sprite", tune: { size: 1.12, opacity: 0.68, hue: 33 } },
        { layerId: "a-smoke", tune: { speed: 2 } },
        { layerId: "b-core", tune: { speed: 1.5 } },
    ];
    const notes = shareSourceTune(layers, of, "a-tongues");
    assert.deepEqual(layers[1].tune, { speed: 0.58, rate: 0.5, lifetime: 1.25, hue: 35, opacity: 0.68 });
    assert.deepEqual(layers[2].tune, { speed: 2 });
    assert.equal(notes.length, 1);
    assert.deepEqual(shareSourceTune(layers, of, "a-tongues"), []);
});

test("a relay (one quad renewed each cycle) keeps its lifetime and rate: shared or tuned, they are held at 1", async () => {
    const { shareSourceTune, holdRelay } = await import("../layerlib/assemble");
    const { relaysCycle } = await import("../layerlib/roles");
    // Blue Fire: BackgroundFire bursts 1 quad per 1 s cycle that lives 1 s; Parent emits tongues at 15/s.
    const sprite = { emission: "burst 1 at 0 s", measure: { ...measure(1.04, 0, 1, [0.26, 1.49]), loop: true, lifetimeSec: [1, 1] as [number, number], maxAlive: 1, meanAlive: 1 } };
    const tongues = { emission: "rate 15/s", measure: { ...measure(0.6, 3, 6.5, [0.2, 2.1]), loop: true, lifetimeSec: [0.4, 0.5] as [number, number], maxAlive: 8, meanAlive: 6.48 } };
    const shortSprite = { ...sprite, measure: { ...sprite.measure, meanAlive: 0.5 } };
    assert.equal(relaysCycle(sprite), true);
    assert.equal(relaysCycle(tongues), false);
    assert.equal(relaysCycle(shortSprite), false);
    assert.equal(relaysCycle({ ...sprite, emission: "rate 1/s, burst 1 at 0 s" }), false);

    const relay = (id: string) => id === "a-sprite";
    const of = (id: string) => ({ psId: "a", role: "energy-core", relay: relay(id) });
    const layers = [
        { layerId: "a-tongues", tune: { lifetime: 1.8, speed: 0.5, size: 1.1, rate: 0.5, hue: 40 } },
        { layerId: "a-sprite", tune: { lifetime: 1.8, rate: 0.5, opacity: 0.72 } },
    ];
    const notes = [...shareSourceTune(layers, of, "a-tongues"), ...holdRelay(layers, relay)];
    assert.deepEqual(layers[1].tune, { speed: 0.5, size: 1.1, hue: 40, opacity: 0.72 });
    assert.deepEqual(layers[0].tune, { lifetime: 1.8, speed: 0.5, size: 1.1, rate: 0.5, hue: 40 });
    assert.equal(notes.length, 2);
    assert.deepEqual([...shareSourceTune(layers, of, "a-tongues"), ...holdRelay(layers, relay)], []);

    // Lead is the group's first layer that is not a relay when the main flame is not in the group.
    const g = [
        { layerId: "a-sprite", tune: { size: 1.2 } },
        { layerId: "a-tongues", tune: { rate: 0.6, lifetime: 1.4 } },
    ];
    shareSourceTune(g, of, "b-core");
    assert.deepEqual(g[1].tune, { rate: 0.6, lifetime: 1.4 });
    assert.equal(g[0].tune, undefined); // size is shared: the lead has none
    // A relay tuned only in what it must keep ends with no tune.
    const only = [{ layerId: "a-sprite", tune: { rate: 0.74, lifetime: 1 } as Record<string, number> | undefined }];
    assert.equal(holdRelay(only, relay).length, 1);
    assert.equal(only[0].tune, undefined);
});

test("loop gaps: a loop that never empties in its source but does once tuned is reported", async () => {
    const { loopGaps } = await import("../layerlib/assemble");
    const out = loopGaps([
        { layerId: "blinks", loop: true, sourceEmpty: 0, tunedEmpty: 0.6 },
        { layerId: "gappy-source", loop: true, sourceEmpty: 0.3, tunedEmpty: 0.6 },
        { layerId: "steady", loop: true, sourceEmpty: 0, tunedEmpty: 0 },
        { layerId: "one-shot", loop: false, sourceEmpty: 0, tunedEmpty: 2 },
    ]);
    assert.equal(out.length, 1);
    assert.match(out[0], /^blinks: /);
});

test("visible extent: a measure's bounds narrow to the part its pictures show, carried onto a tuned measure", async () => {
    const { visibleMeasure, pixelToWorld } = await import("../layerlib/visible");
    const card = { measure: { ...measure(1, 0, 1, [-0.5, 0.5]), width: 1 }, visible: { x: [-0.25, 0.25] as [number, number], y: [-0.25, 0.25] as [number, number], frames: 3 } };
    card.measure.bounds.x = [-0.5, 0.5];
    const tuned = { ...card.measure, bounds: { ...card.measure.bounds, x: [-1, 1] as [number, number], y: [0, 2] as [number, number] } };
    const v = visibleMeasure(tuned, card);
    assert.deepEqual([v.bounds.x, v.bounds.y, v.width, v.height], [[-0.5, 0.5], [0.5, 1.5], 1, 1]);
    // The picture's centre is the camera's target.
    const [x, y] = pixelToWorld(199.5, 199.5, 400, 400, { radius: 5, target: [0.3, 1.2, 0] });
    assert.ok(Math.abs(x - 0.3) < 1e-6 && Math.abs(y - 1.2) < 1e-6, `${x} ${y}`);
});

test("code places a glow under the foot, smoke over the body and embers below the foot on the flame; a fitting layer stays", async () => {
    const { placeLayers, layoutFlags } = await import("../layerlib/expect");
    const flame = layer("p", "energy-core", { ...measure(0.4, 1, 6, [0, 1]), width: 0.5 });
    const glow = layer("g", "glow", { ...measure(0.5, 0, 1, [-0.6, 0.2]), width: 0.5 });
    const smoke = layer("s", "smoke", { ...measure(0.6, 1, 5, [-0.2, 2.8]), width: 1.2 });
    const embers = layer("e", "embers", measure(0.03, 1, 10, [-0.4, 1.4]));
    const fit = layer("f", "sparks", measure(0.03, 1, 10, [0, 1.3]));
    const list = [flame, glow, smoke, embers, fit];
    const moves = placeLayers(list, new Set());
    assert.deepEqual(moves.map((m) => m.layerId), ["g", "s", "e"]);
    for (const mv of moves) {
        const l = list.find((x) => x.layerId === mv.layerId)!;
        l.scale = mv.scale;
        l.offset = [0, mv.offsetY, 0];
    }
    assert.deepEqual(layoutFlags(byRole(list)), []);
    // The main flame's own layers and kept ones are not moved.
    assert.deepEqual(placeLayers(list, new Set(["g", "s", "e"])), []);
});

test("calming a blown-out core: glow dims first, then the core dims and is tinted toward the flame's colour", async () => {
    const { calmStep, wantsWhite } = await import("../layerlib/light");
    const layers = [
        { layerId: "core", role: "energy-core", blend: "additive", tune: { brightness: 1.2 } },
        { layerId: "glow", role: "glow", blend: "additive" },
        { layerId: "smoke", role: "smoke", blend: "alpha" },
    ];
    const one = calmStep(layers, 1, "#ff8000");
    assert.deepEqual([...one.tunes.keys()], ["glow"]);
    assert.equal(one.tunes.get("glow")!.brightness, 0.75);
    const two = calmStep(layers, 2, "#ff8000");
    assert.deepEqual(two.tunes.get("core"), { brightness: 1.02, tint: [1, 0.826, 0.65] });
    assert.ok(!two.tunes.has("smoke"));
    assert.ok(wantsWhite("lửa trắng tinh", []) && wantsWhite("", ["white-hot core"]) && !wantsWhite("lửa cam", ["orange"]));
});

test("pick candidates: the same request gets the same order, another request another; every candidate stays", async () => {
    const { seededOrder } = await import("../layerlib/expect");
    const list = Array.from({ length: 18 }, (_, i) => `flame-${i}`);
    const a = seededOrder(list, "purple fire");
    assert.deepEqual(seededOrder(list, "purple fire"), a);
    assert.notDeepEqual(seededOrder(list, "green fire"), a);
    assert.deepEqual([...a].sort(), [...list].sort());
    const firsts = new Set(["a", "b", "c", "d", "e", "f", "g", "h"].map((s) => seededOrder(list, s)[0]));
    assert.ok(firsts.size > 3, "the first candidate changes with the request");
});

test("style: realistic does not sit with the drawn styles; the drawn styles sit together", async () => {
    const { styleFits } = await import("../layerlib/expect");
    assert.equal(styleFits("stylized", "realistic"), false);
    assert.equal(styleFits("realistic", "cartoon"), false);
    assert.equal(styleFits("stylized", "cartoon"), true);
    assert.equal(styleFits("stylized", "toon"), true);
    assert.equal(styleFits("realistic", "realistic"), true);
    assert.equal(styleFits("stylized", "other"), true);
    assert.equal(styleFits("semi-realistic", "stylized"), true);
});

test("layout: a flash and a shockwave are judged by how wide they show next to the flame, not by their quad", async () => {
    const { layoutFlags } = await import("../layerlib/expect");
    // e167 on Claude (2026-12-11): flame 2.65 m wide of 0.55 m puffs; a 0.83 m flash, a 2 m ring of 2.6 m quads.
    const flame = layer("p", "energy-core", { ...measure(0.55, 3, 9, [-1.4, 1.6]), width: 2.65 });
    const small = layoutFlags(byRole([flame, layer("f", "flash", { ...measure(0.77, 0, 1, [-0.46, 0.41]), width: 0.83 }), layer("n", "shockwave", { ...measure(2.6, 0, 2, [-0.56, 0.91]), width: 1.99 })]));
    assert.deepEqual(small.map((f) => `${f.role} ${f.what.split(":")[0]}`), ["flash too small", "shockwave too small"]);
    // The ring before the model shrank it (3.3 m, quads 4.3 m = 7.9 F): the old rule flagged it, now it fits.
    const fit = layoutFlags(byRole([flame, layer("f", "flash", { ...measure(2.6, 0, 1, [-1.3, 1.3]), width: 2.6 }), layer("n", "shockwave", { ...measure(4.3, 0, 2, [-0.9, 1.5]), width: 3.3 })]));
    assert.deepEqual(fit, []);
});

test("one-shot: a layer going on long after the blast's flame is flagged; a smoke tail within 1.5 s is not", async () => {
    const { longTailFlags } = await import("../layerlib/expect");
    const timed = (id: string, role: string, durationSec: number, endSec: number | null) =>
        ({ ...layer(id, role, measure(0.5, 1, 5, [0, 1])), measure: { ...measure(0.5, 1, 5, [0, 1]), durationSec, endSec } }) as Measured;
    const flame = timed("core", "energy-core", 1, 1.03);
    const flags = longTailFlags([flame, timed("smoke", "smoke", 1, 2.4), timed("puffs", "gas-puffs", 5, 5.73), timed("sparks", "sparks", 1, 1.03)]);
    assert.deepEqual(flags.map((f) => f.what.split(" ")[0]), ["puffs"]);
    assert.match(flags[0].what, /lasts until 5\.73 s \(it emits for 5 s\), 4\.7 s after the main flame ends at 1\.03 s/);
    // Nothing to judge by while the flame itself loops (endless is flagged apart).
    assert.deepEqual(longTailFlags([timed("core", "energy-core", 1, null), timed("puffs", "gas-puffs", 5, 5.73)]), []);
});

test("a blast drawn all round its source places and judges its layers on its centre, not on its bottom edge", async () => {
    const { placeLayers, layoutFlags, blastCentre, placeWords } = await import("../layerlib/expect");
    // s-20261211-041933-5d1c turn 1, as scaled: a blast spanning −1.42→1.57 m round its source at 0 m.
    const flame = layer("p", "energy-core", { ...measure(0.55, 3.2, 9, [-1.42, 1.57]), width: 2.65 });
    const glow = layer("g", "glow", { ...measure(4.46, 0, 1, [-1.49, 1.4]), width: 2.79 });
    const burst = layer("b", "sparks", { ...measure(0.04, 4.35, 25, [-2.33, 2.1]), width: 3.81 });
    const rising = layer("r", "sparks", { ...measure(0.5, 5.5, 6, [0.585, 1.665]), width: 0.43 });
    const embers = layer("e", "embers", { ...measure(0.1, 1.9, 17, [0.044, 1.71]), width: 0.48 });
    const sunk = layer("s", "sparks", { ...measure(0.04, 4.35, 25, [-2.33, 2.1]), width: 3.81 });
    sunk.offset = [0, -1.5, 0];
    assert.equal(blastCentre(-1.42, 1.57, "one-shot"), 0.47);
    assert.equal(blastCentre(-0.1, 0.9, "one-shot"), null);
    // A sustained effect stays on its foot, however its flame spreads (a fire trail, a flamethrower).
    assert.equal(blastCentre(-1.42, 1.57, "sustained"), null);
    // Its own centred glow and its outward sparks are where they belong: no flag (the old foot rule flagged both).
    assert.deepEqual(layoutFlags(byRole([flame, glow, burst, embers]), "one-shot"), []);
    const list = [flame, glow, burst, rising, embers, sunk];
    const moves = placeLayers(list, new Set(), "one-shot");
    assert.deepEqual(moves.map((m) => m.layerId), ["r", "s"]);
    // The rising streaks start at the centre (0 m), not 1.9 m down at the ball's bottom edge.
    const r = moves.find((m) => m.layerId === "r")!;
    assert.ok(Math.abs(0.585 + r.offsetY) < 0.05, `${r.offsetY}`);
    // A burst of sparks moved off the blast goes back with its source on the centre.
    assert.ok(Math.abs(moves.find((m) => m.layerId === "s")!.offsetY) < 0.05);
    assert.match(placeWords(0.47).where, /centre/);
    assert.match(placeWords(null).where, /foot/);
});

test("takeGenerate: only picked frames, each once, at most MAX_GENERATE (missing.ts builds them)", () => {
    const picked = [{ layerId: "a" }, { layerId: "b" }, { layerId: "c" }];
    const g = (slot: string, layerId: string) => ({ slot, layerId, look: "", why: "" });
    const r = takeGenerate([g("other", "a"), g("debris", "zz"), g("glints", "a"), g("embers", "b"), g("glow", "c")], picked);
    assert.deepEqual(r.generate.map((x) => x.layerId), ["a", "b"].slice(0, MAX_GENERATE));
    assert.equal(r.problems.length, 3);
    assert.deepEqual(takeGenerate(undefined, picked), { generate: [], problems: [] });
});
