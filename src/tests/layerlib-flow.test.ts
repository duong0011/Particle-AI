// split.ts flow: where a layer's particles travel (each one's net displacement), and expect.ts directionFits, which
// keeps a layer travelling the wrong way (rain that rises) out of a slot.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector.pure";
import { UnityConstant, UnityParticleSystemDataDefaults } from "../renderers/babylon-unity/engine/src/unity/unityParticleSystemData";
import { flowOf, measure, perUnitScale } from "../layerlib/split";
import { directionFits, directionFlags, type Blueprint } from "../layerlib/expect";
import type { LayerFlow } from "../layerlib/types";

/** A burst of 30 small particles living 1.5 s: no shape (Unity emits along +z), no gravity, no speed. */
function burst() {
    const d = UnityParticleSystemDataDefaults();
    d.main.loop = false;
    d.main.duration = 1;
    d.main.startLifetime = UnityConstant(1.5);
    d.main.startSpeed = UnityConstant(0);
    d.main.startSize = UnityConstant(0.1);
    d.emission.rateOverTime = UnityConstant(0);
    d.emission.bursts = [{ time: 0, count: UnityConstant(30), cycleCount: 1, repeatInterval: 0.01, probability: 1 } as never];
    d.shape.enabled = false;
    return d;
}
const run = (d: ReturnType<typeof burst>, world = Matrix.Identity()) => measure(d, world, [1, 1, 1, 1]).flow!;

test("flow: particles pulled by gravity fall; with gravity reversed they rise", () => {
    const fall = burst();
    fall.main.gravityModifier = UnityConstant(1);
    const f = run(fall);
    assert.equal(f.label, "falls", JSON.stringify(f));
    assert.ok(f.down > 0.9 && f.dir[1] < -0.9 && f.travelM > 1, JSON.stringify(f));

    const rise = burst();
    rise.main.gravityModifier = UnityConstant(-1);
    const r = run(rise);
    assert.equal(r.label, "rises", JSON.stringify(r));
    assert.ok(r.up > 0.9 && r.dir[1] > 0.9, JSON.stringify(r));
});

test("flow: a sphere burst without gravity spreads every way (coherence near 0, not its slight lean)", () => {
    const d = burst();
    d.shape.enabled = true;
    d.shape.shapeType = 0;
    d.shape.radius = 0.1;
    d.main.startSpeed = UnityConstant(3);
    d.emission.bursts = [{ time: 0, count: UnityConstant(200), cycleCount: 1, repeatInterval: 0.01, probability: 1 } as never];
    const f = run(d);
    assert.equal(f.label, "spreads", JSON.stringify(f));
    assert.ok(f.coherence < 0.2, JSON.stringify(f));
});

test("flow: a layer turned by its transform travels where the turn points it (local space)", () => {
    const d = burst();
    d.main.startSpeed = UnityConstant(2);
    // +z turned 90° about x: in Babylon's left-handed rotation, −90° takes +z to +y.
    const world = Matrix.RotationX(-Math.PI / 2);
    assert.ok(Vector3.TransformNormal(new Vector3(0, 0, 1), world).y > 0.99);
    const f = run(d, world);
    assert.equal(f.label, "rises", JSON.stringify(f));
    const flat = run(d);
    assert.equal(flat.label, "sideways", JSON.stringify(flat));
    assert.ok(flat.dir[2] > 0.99, JSON.stringify(flat));
});

test("flow: particles that barely move next to their size are still; travel is given per unit of scale", () => {
    const d = burst();
    d.main.startSize = UnityConstant(2);
    d.main.startSpeed = UnityConstant(0.1);
    assert.equal(run(d).label, "still");
    const m = measure(burst(), Matrix.Identity(), [1, 1, 1, 1]);
    const u = perUnitScale({ ...m, flow: { ...flowOf([[0, -4, 0]], 0.1) } }, 2);
    assert.equal(u.flow!.travelM, 2);
});

test("directionFits: a slot takes only layers that travel its way; any, no direction or no flow let it through", () => {
    const f = (label: LayerFlow["label"]): LayerFlow => ({ label, dir: [0, 0, 0], coherence: 1, down: 0, up: 0, level: 0, travelM: 1 });
    assert.ok(directionFits("down", f("falls")));
    assert.ok(!directionFits("down", f("rises")));
    assert.ok(!directionFits("up", f("falls")));
    assert.ok(directionFits("up", f("rises")));
    assert.ok(directionFits("outward", f("spreads")) && directionFits("outward", f("mixed")) && !directionFits("outward", f("falls")));
    assert.ok(directionFits("sideways", f("sideways")) && !directionFits("sideways", f("rises")));
    // A still layer goes no wrong way (its texture may draw the motion: most flame sprites do not travel).
    assert.ok(directionFits("down", f("still")) && directionFits("up", f("still")));
    assert.ok(directionFits("any", f("rises")) && directionFits(undefined, f("rises")) && directionFits("down", undefined));

    const bp = { slots: [{ role: "debris", job: "rain", direction: "down", required: true, why: "" }] } as unknown as Blueprint;
    const flags = directionFlags(bp, [{ layerId: "rain-up", slot: "debris", flow: f("rises") }, { layerId: "rain-down", slot: "debris", flow: f("falls") }]);
    assert.equal(flags.length, 1);
    assert.match(flags[0].what, /rain-up rises .*wants down/);
});
