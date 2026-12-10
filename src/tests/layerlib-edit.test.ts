// Layer edit (edit.ts, layer-doc.ts, layers.ts packs, edit-turn.ts revertLayer, addLayer, removeLayer): the named doc goes back to the same
// DTO, wrong fields are refused with their path, a workspace reads back as the layer it was written from, an edited
// layer's assets never leak into a layer that shares them, GLSL conventions are checked, and taking an edit back
// leaves every other layer as it was; an added layer goes last and keeps the others' keys. Tests that need the Particles Library app skip when it is not running.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { docToDto, dtoToDoc, type Schema } from "../layerlib/layer-doc";
import { lintProgram, pngSize, readWorkspace, textureHashes, writeWorkspace } from "../layerlib/edit";
import { composeLayers, layerIds, layerKeys, packLayer, type LayerPack } from "../layerlib/layers";
import { addLayer, removeLayer, revertLayer } from "../layerlib/edit-turn";
import { recolourFragment } from "../layerlib/tune";
import { readCards } from "../layerlib/split";
import { Library } from "../layerlib/library";
import { API } from "../layerlib/paths";
import { ASSEMBLED_FORMAT, type AssembledLayers, type LayerCard, type LunaBundle } from "../layerlib/types";

const T = "Luna.Unity.DTO.UnityEngine.";
const schema: { fields: Record<string, Record<string, number>> } = {
    fields: {
        [T + "Components.ParticleSystem"]: { main: 0, emission: 1 },
        [T + "ParticleSystemModules.MainModule"]: { duration: 0, loop: 1, startLifetime: 2, startColor: 3, customSimulationSpace: 4, maxParticles: 6 },
        [T + "ParticleSystemModules.EmissionModule"]: { enabled: 0, rateOverTime: 1, bursts: 2 },
        [T + "ParticleSystemTypes.MinMaxCurve"]: { mode: 0, curveMin: 1, curveMax: 2, curveMultiplier: 3, constantMin: 4, constantMax: 5 },
        [T + "ParticleSystemTypes.MinMaxGradient"]: { mode: 0, gradientMin: 1, gradientMax: 2, colorMin: 3, colorMax: 7 },
        [T + "ParticleSystemTypes.Gradient"]: { mode: 0, colorKeys: 1, alphaKeys: 2 },
        [T + "ParticleSystemTypes.Data.GradientColorKey"]: { color: 0, time: 4 },
        [T + "ParticleSystemTypes.Data.GradientAlphaKey"]: { alpha: 0, time: 1 },
        [T + "ParticleSystemTypes.Burst"]: { count: 0, cycleCount: 1, minCount: 2, maxCount: 3, repeatInterval: 4, time: 5 },
    },
};
const dto = () => [
    [2, 1, [1, null, [0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0], 2, 0, 0], [2, null, [0, [[1, 0.5, 0, 1, 0], [1, 1, 1, 1, 1]], [[1, 0], [0, 1]]], 1, 1, 1, 1, 1, 1, 1, 1], null, null, 1000],
    [1, [0, null, null, 1, 0, 20], [[[0, null, null, 1, 0, 5], 1, 0, 5, 0.01, 0]]],
];

test("doc: named fields go back to the same DTO", () => {
    const d = dto();
    const doc = dtoToDoc(schema, d);
    assert.deepEqual(docToDto(schema, JSON.parse(JSON.stringify(doc)), d), d);
    const main = doc.main as Record<string, any>;
    assert.equal(main.startLifetime.mode, "curve");
    assert.deepEqual(main.startLifetime.curveMax[1], { time: 1, value: 1, inSlope: 0, outSlope: 0, tangentMode: 0, leftMode: 0, rightMode: 0 });
    assert.deepEqual(main.startColor.gradientMax.colorKeys[0].color, [1, 0.5, 0, 1]);
    assert.deepEqual(main.customSimulationSpace, [null, null]);
});

test("doc: an edit lands on the field, the source DTO is untouched", () => {
    const d = dto();
    const doc = dtoToDoc(schema, d) as Record<string, any>;
    doc.emission.rateOverTime = { mode: "constant", constantMin: 0, constantMax: 50, curveMultiplier: 1, curveMin: null, curveMax: null };
    doc.main.maxParticles = 300;
    const out = docToDto(schema, doc, d);
    assert.equal((out[1] as any[])[1][5], 50);
    assert.equal((out[0] as any[])[6], 300);
    assert.equal((d[1] as any[])[1][5], 20);
});

test("doc: unknown fields, wrong types and added modules are refused with their path", () => {
    const d = dto();
    const bad = (patch: (doc: Record<string, any>) => void, match: RegExp) => {
        const doc = dtoToDoc(schema, d) as Record<string, any>;
        patch(doc);
        assert.throws(() => docToDto(schema, doc, d), match);
    };
    bad((doc) => (doc.main.speed = 3), /particleSystem\.main\.speed: no such field/);
    bad((doc) => (doc.main.maxParticles = "lots"), /particleSystem\.main\.maxParticles: expected number/);
    bad((doc) => (doc.main.startLifetime.mode = "random"), /startLifetime\.mode: one of/);
    bad((doc) => (doc.sparkles = {}), /particleSystem\.sparkles: no such module/);
    const noEmission = [dto()[0], null];
    const doc = dtoToDoc(schema, noEmission) as Record<string, any>;
    doc.emission = { enabled: 1 };
    assert.throws(() => docToDto(schema, doc, noEmission), /cannot be added/);
});

test("pngSize reads the IHDR", () => {
    const b = Buffer.alloc(24);
    b.writeUInt32BE(0x89504e47, 0);
    b.write("IHDR", 12, "ascii");
    b.writeUInt32BE(512, 16);
    b.writeUInt32BE(256, 20);
    assert.deepEqual(pngSize(b), [512, 256]);
    assert.equal(pngSize(Buffer.from("not a png at all, really not")), null);
});

test("GLSL lint: the engine's conventions", () => {
    const vertex = "uniform mat4 unity_MatrixVP;\nattribute vec4 in_POSITION;\nattribute vec4 in_COLOR;\nvarying vec4 xlv_COLOR;\nvoid main() { gl_Position = unity_MatrixVP * in_POSITION; xlv_COLOR = in_COLOR; }";
    const fragment = "uniform sampler2D _MainTex;\nuniform vec4 _Glow;\nvarying vec4 xlv_COLOR;\nvoid main() { gl_FragColor = texture2D(_MainTex, vec2(0.5)) * xlv_COLOR * _Glow; }";
    const material = { textures: { _MainTex: {} }, floats: {}, colors: { _Glow: [1, 1, 1, 1] } };
    assert.deepEqual(lintProgram({ vertex, fragment, properties: {} }, material, "s"), { errors: [], notes: [] });
    const r = lintProgram({ vertex: vertex.replace("in_COLOR;", "in_COLOUR;").replace("= in_COLOR", "= in_COLOUR"), fragment: fragment.replace("varying vec4 xlv_COLOR", "varying vec3 xlv_COLOR").replace("texture2D", "texture"), properties: {} }, { ...material, colors: {} }, "s");
    assert.ok(r.errors.some((e) => /attribute in_COLOUR/.test(e)));
    assert.ok(r.errors.some((e) => /varying xlv_COLOR is vec4 in vertex.glsl, vec3/.test(e)));
    assert.ok(r.errors.some((e) => /texture2D/.test(e)));
    assert.ok(r.notes.some((n) => /_Glow .* reads 0/.test(n)));
});

function fakeBundle(): LunaBundle {
    const glsl = { vertex: "attribute vec4 in_POSITION;\nvoid main() { gl_Position = in_POSITION; }", fragment: "uniform sampler2D _MainTex;\nvoid main() { gl_FragColor = texture2D(_MainTex, vec2(0.0)); }" };
    const object = (id: string, name: string) => ({
        id,
        name,
        parent: "root",
        children: [],
        position: [0, 0, 0] as [number, number, number],
        rotation: [0, 0, 0, 1] as [number, number, number, number],
        scale: [1, 1, 1] as [number, number, number],
        particleSystem: { dto: dto(), path: `Root/${name}` },
        renderer: { materials: ["mat"], meshes: [] },
    });
    return {
        format: "pp-luna",
        version: 1,
        psId: "aaaaaaaaaaaa",
        name: "fake",
        roots: ["root"],
        objects: [{ id: "root", name: "Root", parent: null, children: ["a", "b"], position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] }, object("a", "Flame"), object("b", "Smoke")],
        materials: { mat: { name: "Mat", shader: "sh", program: "prog", textures: { _MainTex: { texture: "tex", st: [1, 1, 0, 0] } }, floats: {}, colors: {} } },
        programs: { prog: { shaderName: "Fake/Additive", keywords: [], properties: {}, state: { blend: [5, 1] }, ...glsl } },
        shaders: { sh: { name: "Fake/Additive" } },
        textures: { tex: { name: "Flame.png", url: "/v1/files/abc" } },
        meshes: {},
        patch: { extra: "", freeform: "" },
    };
}

/** A 4×4 PNG header with no image data: enough for the size check. */
const png = (w: number, h: number) => {
    const b = Buffer.alloc(33);
    b.writeUInt32BE(0x89504e47, 0);
    b.writeUInt32BE(0x0d0a1a0a, 4);
    b.writeUInt32BE(13, 8);
    b.write("IHDR", 12, "ascii");
    b.writeUInt32BE(w, 16);
    b.writeUInt32BE(h, 20);
    return b;
};

test("workspace: reads back as the layer it was written from; a new texture must be a power of two", async () => {
    const src = fakeBundle();
    const pack = packLayer(src, { psId: src.psId, objectId: "a" }, "fake-flame", schema);
    const ws = mkdtempSync(join(tmpdir(), "edit-test-"));
    try {
        await writeWorkspace(ws, pack, schema, async () => png(64, 64));
        const hashes = textureHashes(ws);
        const back = readWorkspace(ws, pack, schema, hashes);
        assert.deepEqual(back.errors, []);
        assert.deepEqual(back.pack.object.particleSystem!.dto, pack.object.particleSystem!.dto);
        assert.equal(Object.values(back.pack.materials)[0].program, "p:additive");
        writeFileSync(join(ws, "textures", "flame.png"), png(300, 200));
        assert.ok(readWorkspace(ws, pack, schema, hashes).errors.some((e) => /300×200/.test(e)));
        writeFileSync(join(ws, "textures", "flame.png"), png(512, 512));
        assert.deepEqual(readWorkspace(ws, pack, schema, hashes).errors, []);
    } finally {
        rmSync(ws, { recursive: true, force: true });
    }
});

test("compose: an edited layer's assets are its own; the layer that shares them keeps the original", () => {
    const src = fakeBundle();
    const pack: LayerPack = packLayer(src, { psId: src.psId, objectId: "a" }, "fake-flame", schema);
    pack.materials = { m0: { ...pack.materials.mat, program: "p", textures: { _MainTex: { texture: "t", st: [1, 1, 0, 0] } } } };
    pack.programs = { p: { ...pack.programs.prog, shaderName: "Edit/Glow" } };
    pack.textures = { t: { name: "new.png", url: "http://x/new.png" } };
    pack.object = { ...pack.object, renderer: { ...pack.object.renderer, materials: ["m0"] } };
    const out = composeLayers("e", [{ pack, placement: { psId: src.psId, objectId: "a", scale: 2 } }, { src, placement: { psId: src.psId, objectId: "b" } }], schema);
    assert.deepEqual(Object.keys(out.materials).sort(), ["E0:m0", "mat"]);
    assert.equal(out.materials["E0:m0"].program, "E0:p");
    assert.equal(out.materials.mat.program, "prog");
    assert.equal(out.textures["E0:t"].url, "http://x/new.png");
    const [edited, other] = out.objects.slice(1);
    assert.deepEqual(edited.renderer!.materials, ["E0:m0"]);
    assert.deepEqual(other.renderer!.materials, ["mat"]);
    assert.deepEqual(edited.scale, [2, 2, 2]);
});

test("recolour: a layer's tune recolours copies of its material and shader; the layer sharing them keeps the original", () => {
    const src = fakeBundle();
    src.programs.prog = { ...src.programs.prog, fragment: "varying vec4 xlv_COLOR;\nvoid main() { gl_FragData[0] = xlv_COLOR; }" };
    const out = composeLayers("e", [{ src, placement: { psId: src.psId, objectId: "a", tune: { hue: -160, saturation: 1.2 } } }, { src, placement: { psId: src.psId, objectId: "b" } }], schema);
    const [recoloured, other] = out.objects.slice(1);
    assert.deepEqual(recoloured.renderer!.materials, ["R0:mat"]);
    assert.deepEqual(other.renderer!.materials, ["mat"]);
    assert.equal(out.materials["R0:mat"].program, "R0:prog");
    const frag = String(out.programs["R0:prog"].fragment);
    assert.match(frag, /void layerlib_main\(\)/);
    assert.equal(frag.match(/\bvoid\s+main\s*\(/g)?.length, 1);
    assert.match(frag, /fract\(layerlib_h\.x \+ -0\.4444/);
    assert.match(frag, /gl_FragColor = vec4\(layerlib_hsv2rgb/);
    assert.match(frag, /vec4 layerlib_out = vec4\(0\.0\);\nvoid layerlib_main\(\) \{ layerlib_out = xlv_COLOR; \}/);
    assert.ok(!/gl_FragData/.test(frag));
    assert.equal(String(out.programs.prog.fragment), "varying vec4 xlv_COLOR;\nvoid main() { gl_FragData[0] = xlv_COLOR; }");
    // A pack bakes the recolour in, so an edit starts from the colours on screen.
    const pack = packLayer(src, { psId: src.psId, objectId: "a", tune: { hue: -30 } }, "fake-flame", schema);
    assert.match(String(Object.values(pack.programs)[0].fragment), /layerlib_main/);
    // No recolour: the layer's assets as they are.
    assert.equal(recolourFragment("void main(void) { gl_FragColor = vec4(1.0); }", { hue: 90 }).includes("gl_FragColor = vec4(layerlib_hsv2rgb"), true);
    assert.throws(() => recolourFragment("void helper() {}", { hue: 90 }), /0 main functions/);
});

test("layer keys: the same layer twice gets #2", () => {
    assert.deepEqual(layerKeys([{ layerId: "a" }, { layerId: "b" }, { layerId: "a" }]), ["a", "b", "a#2"]);
    assert.deepEqual(layerKeys([{ layerId: "a", key: "a" }, { layerId: "a" }]), ["a", "a#2"]);
});

test("revert: only that layer loses its edit", () => {
    const recipe: AssembledLayers = {
        format: ASSEMBLED_FORMAT,
        name: "x",
        request: "r",
        summary: "",
        missing: "",
        problems: [],
        layers: [
            { psId: "p", objectId: "1", layerId: "a", why: "", key: "a", edit: { rev: 1, pack: "/x.json", summary: "s", history: [] }, tune: { speed: 0.5 } },
            { psId: "p", objectId: "2", layerId: "b", why: "", key: "b", edit: { rev: 2, pack: "/y.json", summary: "t", history: [] } },
        ],
    };
    const out = revertLayer(recipe, "a");
    assert.equal(out.layers[0].edit, undefined);
    assert.deepEqual(out.layers[0].tune, { speed: 0.5 });
    assert.deepEqual(out.layers[1], recipe.layers[1]);
    assert.throws(() => revertLayer(out, "a"), /no edit/);
});

test("add: a library layer goes last, scaled like its source, ordered by role", () => {
    const recipe: AssembledLayers = {
        format: ASSEMBLED_FORMAT,
        name: "x",
        request: "r",
        summary: "",
        missing: "",
        problems: [],
        layers: [
            { psId: "p", objectId: "1", layerId: "a", why: "", scale: 2, key: "a", edit: { rev: 1, pack: "/x.json", summary: "s", history: [] } },
            { psId: "q", objectId: "2", layerId: "b", why: "", scale: 0.5 },
            { psId: "r", objectId: "3", layerId: "c", why: "", scale: 1 },
        ],
    };
    const card = (id: string, psId: string, role: string) => ({ id, psId, objectId: "9", drawable: true, tags: { role } }) as unknown as LayerCard;
    const same = addLayer(recipe, card("d", "q", "smoke"));
    assert.equal(same.recipe.layers.length, 4);
    assert.deepEqual(same.recipe.layers.slice(0, 3), recipe.layers);
    assert.equal(same.key, "d");
    assert.equal(same.recipe.layers[3].scale, 0.5);
    assert.equal(same.recipe.layers[3].sortingOrder, -2);
    const other = addLayer(recipe, card("e", "z", "energy-core"));
    assert.equal(other.recipe.layers[3].scale, 1); // the median
    assert.equal(other.recipe.layers[3].sortingOrder, undefined);
    assert.equal(addLayer(recipe, card("a", "p", "sparks"), 3).key, "a#2");
    assert.equal(addLayer(recipe, card("a", "p", "sparks"), 3).recipe.layers[3].scale, 3);
    assert.throws(() => addLayer(recipe, card("f", "z", "glow"), 40), /out of/);
    assert.throws(() => addLayer(recipe, { ...card("g", "z", "glow"), drawable: false }), /not drawable/);
});

test("remove: the layer leaves, the others keep their keys", () => {
    const recipe: AssembledLayers = {
        format: ASSEMBLED_FORMAT,
        name: "x",
        request: "r",
        summary: "",
        missing: "",
        problems: [],
        layers: [
            { psId: "p", objectId: "1", layerId: "a", why: "" },
            { psId: "p", objectId: "2", layerId: "b", why: "" },
            { psId: "p", objectId: "1", layerId: "a", why: "", scale: 2 },
        ],
    };
    assert.deepEqual(layerKeys(recipe.layers), ["a", "b", "a#2"]);
    const out = removeLayer(recipe, "a");
    assert.deepEqual(layerKeys(out.layers), ["b", "a#2"]);
    assert.equal(out.layers[1].scale, 2);
    assert.deepEqual(out.layers[0], recipe.layers[1]);
    assert.deepEqual(layerKeys(removeLayer(recipe, "b").layers), ["a", "a#2"]);
    assert.throws(() => removeLayer(recipe, "c"), /no layer c/);
    assert.throws(() => removeLayer({ ...recipe, layers: [recipe.layers[0]] }, "a"), /at least one/);
});

test("library layers: every favourite layer survives a workspace round trip", async (t) => {
    const lib = new Library(API);
    const s = await lib.schema().catch(() => null);
    const cards = readCards();
    if (!s || !cards.length) return t.skip("Particles Library app not running, or no cards.json");
    for (const psId of [...new Set(cards.map((c) => c.psId))]) {
        const b = await lib.bundle(psId);
        for (const [objectId, id] of layerIds(b)) {
            const pack = packLayer(b, { psId, objectId }, id, s);
            const ws = mkdtempSync(join(tmpdir(), "edit-lib-"));
            try {
                await writeWorkspace(ws, pack, s as Schema, async (u) => Buffer.from(await (await fetch(lib.fileUrl(u))).arrayBuffer()));
                const back = readWorkspace(ws, pack, s as Schema, textureHashes(ws));
                assert.deepEqual(back.errors, [], id);
                assert.deepEqual(back.pack.object.particleSystem!.dto, pack.object.particleSystem!.dto, id);
            } finally {
                rmSync(ws, { recursive: true, force: true });
            }
        }
    }
});
