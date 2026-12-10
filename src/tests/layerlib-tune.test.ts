// tune.ts: multipliers land on the right DTO fields (by the library schema's field names), the source DTO is not
// changed, and out-of-range values are refused rather than clamped.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkTune, tuneDto } from "../layerlib/tune";

const T = "Luna.Unity.DTO.UnityEngine.";
const schema: { fields: Record<string, Record<string, number>> } = {
    fields: {
        [T + "Components.ParticleSystem"]: { main: 0, emission: 3 },
        [T + "ParticleSystemModules.MainModule"]: { startLifetime: 4, startSpeed: 5, startSizeX: 7, startSizeY: 8, startSizeZ: 9, startColor: 14, gravityModifier: 15, maxParticles: 23 },
        [T + "ParticleSystemModules.EmissionModule"]: { enabled: 0, rateOverTime: 1, bursts: 3 },
        [T + "ParticleSystemTypes.MinMaxCurve"]: { mode: 0, curveMin: 1, curveMax: 2, curveMultiplier: 3, constantMin: 4, constantMax: 5 },
        [T + "ParticleSystemTypes.MinMaxGradient"]: { mode: 0, gradientMin: 1, gradientMax: 2, colorMin: 3, colorMax: 7 },
        [T + "ParticleSystemTypes.Gradient"]: { mode: 0, colorKeys: 1, alphaKeys: 2 },
        [T + "ParticleSystemTypes.Data.GradientColorKey"]: { color: 0, time: 4 },
        [T + "ParticleSystemTypes.Data.GradientAlphaKey"]: { alpha: 0, time: 1 },
        [T + "ParticleSystemTypes.Burst"]: { count: 0, cycleCount: 1, minCount: 2, maxCount: 3, repeatInterval: 4, time: 5 },
    },
};
const curve = (min: number, max: number) => [3, null, null, 1, min, max];
function dto() {
    const main: unknown[] = new Array(24).fill(null);
    main[4] = curve(1, 2);
    main[5] = curve(2, 4);
    main[7] = curve(0.1, 0.2);
    main[8] = curve(0.1, 0.2);
    main[9] = curve(0.1, 0.2);
    main[14] = [0, null, null, 1, 0.5, 0, 1, 1, 0.5, 0, 1];
    main[15] = [0, null, null, 1, 0, 0];
    main[23] = 100;
    const emission = [1, curve(10, 10), null, [[curve(4, 4), 1, 4, 4, 0, 0]]];
    return [main, null, null, emission];
}

test("tune scales lifetime, speed, size, rate and colour, and grows maxParticles", () => {
    const src = dto();
    const d = tuneDto(schema, src, { lifetime: 1.5, speed: 0.5, size: 2, rate: 2, opacity: 0.5, tint: [0.5, 1, 1], gravityUp: 8.16 }) as any[];
    assert.deepEqual(d[0][4].slice(4), [1.5, 3]);
    assert.deepEqual(d[0][5].slice(4), [1, 2]);
    assert.deepEqual(d[0][7].slice(4), [0.2, 0.4]);
    assert.deepEqual(d[3][1].slice(4), [20, 20]);
    assert.deepEqual(d[3][3][0][0].slice(4), [8, 8]);
    assert.deepEqual(d[3][3][0].slice(2, 4), [8, 8]);
    assert.equal(d[0][23], 300);
    assert.deepEqual(d[0][14].slice(3, 7), [0.5, 0.5, 0, 0.5]);
    assert.deepEqual(d[0][15].slice(4), [-1, -1]);
    assert.deepEqual((src as any[])[0][4].slice(4), [1, 2], "the source DTO is not changed");
});

test("out-of-range values are refused, not clamped", () => {
    assert.deepEqual(checkTune({ speed: 2 }), []);
    assert.equal(checkTune({ speed: 9 }).length, 1);
    assert.equal(checkTune({ tint: [2, 1, 1] }).length, 1);
    assert.throws(() => tuneDto(schema, dto(), { rate: 0 }));
});
