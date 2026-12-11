// Material trial: a recoloured recipe (blue fire) keeps its hue under a skin whose materials grade or ramp to orange.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isFireColoured, keepRecipeColour } from "../renderers/skin-recolour";
import type { SkinLayer } from "../renderers/types";

test("isFireColoured: red, orange and yellow keys are fire; white and grey keys carry no hue", () => {
    assert.equal(isFireColoured([[0, "#FFC400"], [1, "#FF8B00"]]), true);
    assert.equal(isFireColoured([[0, "#B8320A"], [1, "#B8320A"]]), true);
    assert.equal(isFireColoured([[0, "#FFFFF0"], [0.5, "#FF5A10"], [1, "#2A2829"]]), true);
    assert.equal(isFireColoured([[0, "#35B6FF"], [0.61, "#2049F2"], [1, "#182586"]]), false);
    assert.equal(isFireColoured([[0, "#B3EEFF"], [1, "#2656ED"]]), false);
    assert.equal(isFireColoured([[0, "#FFA000"], [1, "#3B00AF"]]), false, "one purple key is not fire");
    assert.equal(isFireColoured([[0, "#3A3433"], [1, "#2A2829"]]), false, "grey has no hue to grade");
});

const material = (keywords: string[]): SkinLayer["material"] => ({
    name: "M",
    shaderName: "S",
    keywords,
    floats: { _ColorRampBlend: 1, _Glow: 0 },
    colors: { _ColorGradingDark: [0.78, 0.06, 0, 1], _ColorGradingMiddle: [0.75, 0.24, 0, 1], _ColorGradingLight: [1.5, 0.97, 0, 1], _Color: [1, 1, 1, 1] },
    textures: {},
});

test("keepRecipeColour greys the grading colours at the same value and turns the ramp off", () => {
    const graded = keepRecipeColour(material(["COLORGRADING_ON", "GLOW_ON"]));
    assert.deepEqual(graded.colors._ColorGradingDark, [0.78, 0.78, 0.78, 1]);
    assert.deepEqual(graded.colors._ColorGradingLight, [1.5, 1.5, 1.5, 1]);
    assert.equal(graded.floats._ColorRampBlend, 1, "no COLORRAMP_ON: blend untouched");
    assert.deepEqual(graded.changes, ["colour grading made grey"]);

    const ramped = keepRecipeColour(material(["COLORRAMP_ON", "COLORRAMPGRAD_ON"]));
    assert.equal(ramped.floats._ColorRampBlend, 0);
    assert.deepEqual(ramped.colors._ColorGradingDark, [0.78, 0.06, 0, 1], "no COLORGRADING_ON: colours untouched");
    assert.deepEqual(ramped.changes, ["colour ramp off"]);

    assert.deepEqual(keepRecipeColour(material(["GLOW_ON"])).changes, []);
});

test("keepRecipeColour does not change the material it reads", () => {
    const m = material(["COLORGRADING_ON", "COLORRAMP_ON"]);
    keepRecipeColour(m);
    assert.deepEqual(m.colors._ColorGradingMiddle, [0.75, 0.24, 0, 1]);
    assert.equal(m.floats._ColorRampBlend, 1);
});
