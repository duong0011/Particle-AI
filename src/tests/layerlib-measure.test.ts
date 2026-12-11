// split.ts measure: what a layer draws, by its render mode, as the engine draws it (not every mode as a billboard).
import assert from "node:assert/strict";
import { test } from "node:test";
import { Matrix } from "@babylonjs/core/Maths/math.vector.pure";
import { UnityConstant, UnityParticleSystemDataDefaults } from "../renderers/babylon-unity/engine/src/unity/unityParticleSystemData";
import { measure, perUnitScale } from "../layerlib/split";

/** One still particle 2 m in size at the origin (point shape), or moving up at speed. */
function one(mode: number, speed = 0) {
    const d = UnityParticleSystemDataDefaults();
    d.main.loop = false;
    d.main.duration = 1;
    d.main.startLifetime = UnityConstant(1);
    d.main.startSpeed = UnityConstant(speed);
    d.main.startSize = UnityConstant(2);
    d.emission.rateOverTime = UnityConstant(0);
    d.emission.bursts = [{ time: 0, count: UnityConstant(1), cycleCount: 1, repeatInterval: 0.01, probability: 1 } as never];
    d.shape.enabled = false;
    d.renderer.renderMode = mode;
    d.renderer.maxParticleSize = 0;
    return d;
}

test("measure: a billboard is a square, a horizontal billboard lies flat, a mesh quad is its turned disc", () => {
    const bill = measure(one(0), Matrix.Identity(), [1, 1, 1, 1]);
    assert.deepEqual([bill.width, bill.height, bill.meanSize], [2, 2, 2]);
    const flat = measure(one(2), Matrix.Identity(), [1, 1, 1, 1]);
    assert.deepEqual([flat.width, flat.height, flat.meanSize], [2, 0, 2]);
    // Unity's Quad mesh: 1 × 1 in XY, unturned: as wide and tall as its size, no depth.
    const quad = measure(one(4), Matrix.Identity(), [1, 1, 1, 1], [-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0]);
    assert.deepEqual([quad.width, quad.height, quad.bounds.z[1] - quad.bounds.z[0]], [2, 2, 0]);
});

test("measure: a stretched particle is a streak lengthScale × size long behind it, as wide as its size", () => {
    const d = one(1, 3);
    d.renderer.lengthScale = 4;
    const m = measure(d, Matrix.Identity(), [1, 1, 1, 1]);
    // 8 m long (4 × 2 m), trailing behind a particle that flies along z (no shape: Unity emits along +z); 2 m wide.
    const depth = m.bounds.z[1] - m.bounds.z[0];
    assert.equal(m.meanSize, 8);
    assert.ok(depth > 8 && m.width === 2 && m.height === 2, `${m.width}×${m.height}×${depth}`);
});

test("a measure taken at a scale is given per unit of it", () => {
    const m = measure(one(0), Matrix.Identity(), [1, 1, 1, 1]);
    const u = perUnitScale({ ...m, meanSize: 4, width: 4, height: 6, meanSpeed: 2 }, 2);
    assert.deepEqual([u.meanSize, u.width, u.height, u.meanSpeed], [2, 2, 3, 1]);
});
