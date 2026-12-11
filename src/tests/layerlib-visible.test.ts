// visible.ts visibleTimes: a loop is pictured in its steady state, a burst while its particles live.
import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleTimes } from "../layerlib/visible";

const dt = 1 / 30;

const w = { windowSec: 4, emptySec: 0 };

test("a steady looping layer is pictured in its steady state, as is a card measured before emptySec", () => {
    assert.deepEqual(visibleTimes({ ...w, loop: true, peakSec: 0.6, lifetimeSec: [0.4, 0.8], endSec: null, dt }), [1.0, 1.9, 2.8]);
    assert.deepEqual(visibleTimes({ windowSec: 4, loop: true, peakSec: 0.6, lifetimeSec: [0.4, 0.8], endSec: null, dt }), [1.0, 1.9, 2.8]);
    // Empty now and then (sparse sparks): still steady.
    assert.deepEqual(visibleTimes({ windowSec: 4, emptySec: 0.5, loop: true, peakSec: 0.6, lifetimeSec: [0.4, 0.8], endSec: null, dt }), [1.0, 1.9, 2.8]);
});

test("a loop that repeats a burst is pictured from its peak, as a burst", () => {
    // Explosion's shockwave: 0.2 s, once per 2 s cycle, empty 2.83 of 3 s.
    assert.deepEqual(visibleTimes({ windowSec: 4, emptySec: 2.833, loop: true, peakSec: 0.033, lifetimeSec: [0.2, 0.2], endSec: null, dt }), [0.033, 0.1, 0.167]);
});

test("a burst is pictured from its peak until its particles die, not until its duration ends", () => {
    // 0.35 s particles burst at the first step; the system stops at 1.033 s (its 1 s duration).
    assert.deepEqual(visibleTimes({ ...w, loop: false, peakSec: 0.033, lifetimeSec: [0.35, 0.35], endSec: 1.033, dt }), [0.033, 0.15, 0.267]);
    // A one-shot whose system stops before peak + lifetime: endSec bounds it.
    assert.deepEqual(visibleTimes({ ...w, loop: false, peakSec: 0.067, lifetimeSec: [0.25, 0.25], endSec: 0.3, dt }), [0.067, 0.145, 0.222]);
});

test("a burst's times stay at or after the first step and never repeat", () => {
    assert.deepEqual(visibleTimes({ ...w, loop: false, peakSec: 0, lifetimeSec: [0, 0], endSec: null, dt }), [0.033]);
});
