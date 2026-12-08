/**
 * Renderer Custom Vertex Streams and Custom Data, the way the Particles Library's "Luna + patch" view feeds them
 * (ParticlePower web/luna-host/lps-streams.js): after Luna's 18 instance floats come three vec4s (TEXCOORD0.zw in .xy,
 * TEXCOORD1, TEXCOORD2), filled from the renderer's stream list in Unity's packing order.
 */

/* eslint-disable @typescript-eslint/naming-convention */

import { type UnityParticleSimulation } from "./unityParticleSimulation";

/** Floats per particle in Luna's instance layout with the stream vec4s. */
export const UNITY_INSTANCE_FLOATS = 30;
const STREAM_BASE = 18;

// Floats of each ParticleSystemVertexStream (Unity enum) in the TEXCOORDs; Position, Normal, Tangent and Color have
// semantics of their own (0).
const STREAM_SIZE = [0, 0, 0, 0, 2, 2, 2, 2, 1, 1, 3, 1, 1, 2, 3, 1, 3, 1, 3, 3, 1, 1, 1, 1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 1, 2, 3, 1, 1, 2, 3, 3, 3, 1, 1];
const UV = 4;
const CENTER = 10;
const SIZE_X = 12;
const SIZE_XYZ = 14;
const VELOCITY = 19;
const SPEED = 20;
const AGE = 21;
const INV_LIFETIME = 22;
const STABLE_X = 23;
const STABLE_XYZW = 26;
const VARYING_X = 27;
const VARYING_XYZW = 30;
const CUSTOM1_X = 31;
const CUSTOM2_XYZW = 38;
// What Luna's quad gives the shader without streams: TEXCOORD0.zw = 0, 1; TEXCOORD1/2 = 0, 0, 0, 1.
const DEFAULTS = [0, 1, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
const SALT_STABLE = 0x510e527f;
const SALT_CUSTOM = 0x9b05688c;

function ParticleRandom(seed: number, salt: number) {
    let x = (seed ^ salt) >>> 0 || 1;
    x ^= x << 13;
    x ^= x >>> 17;
    x = (x ^ (x << 5)) >>> 0;
    return x * 2.3283064370807974e-10;
}

const Lerp = (a: number, b: number, t: number) => a + (b - a) * (t < 0 ? 0 : t > 1 ? 1 : t);

/** keys_flow (7 numbers per key) at t: Hermite, step on infinite tangents, clamped (lps-streams' evaluator). */
function EvaluateKeys(keys: number[] | null, t: number): number {
    const count = keys ? keys.length / 7 : 0;
    if (count === 0) {
        return 0;
    }
    if (count === 1 || t <= keys![0]) {
        return keys![1];
    }
    const k7 = keys!;
    const last = (count - 1) * 7;
    if (t >= k7[last]) {
        return k7[last + 1];
    }
    let k = 0;
    while (k + 7 < last && k7[k + 7] < t) {
        k += 7;
    }
    const t0 = k7[k],
        v0 = k7[k + 1],
        out0 = k7[k + 3],
        t1 = k7[k + 7],
        v1 = k7[k + 8],
        in1 = k7[k + 9];
    const dt = t1 - t0;
    if (!(dt > 0)) {
        return v1;
    }
    if (!isFinite(out0) || !isFinite(in1)) {
        return v0;
    }
    const s = (t - t0) / dt,
        s2 = s * s,
        s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * dt * out0 + (-2 * s3 + 3 * s2) * v1 + (s3 - s2) * dt * in1;
}

/** MinMaxCurve DTO [mode, min keys, max keys, multiplier, constant min, constant max]. */
function EvaluateMinMax(c: any[], t: number, random: number): number {
    switch (c[0]) {
        case 1:
            return c[3] * EvaluateKeys(c[2], t);
        case 2:
            return c[3] * Lerp(EvaluateKeys(c[1], t), EvaluateKeys(c[2], t), random);
        case 3:
            return Lerp(c[4], c[5], random);
        default:
            return c[5];
    }
}

function GradientChannel(keys: any[], at: number, channel: number, t: number, fixed: boolean): number {
    if (!keys || !keys.length) {
        return 1;
    }
    if (t <= keys[0][at]) {
        return keys[0][channel];
    }
    for (let i = 1; i < keys.length; i++) {
        if (t > keys[i][at]) {
            continue;
        }
        if (fixed) {
            return keys[i][channel];
        }
        const span = keys[i][at] - keys[i - 1][at];
        return Lerp(keys[i - 1][channel], keys[i][channel], span > 0 ? (t - keys[i - 1][at]) / span : 1);
    }
    return keys[keys.length - 1][channel];
}

function EvaluateGradient(g: any[], t: number, out: number[]): number[] {
    const fixed = g[0] === 1;
    for (let c = 0; c < 3; c++) {
        out[c] = GradientChannel(g[1], 4, c, t, fixed);
    }
    out[3] = GradientChannel(g[2], 1, 0, t, fixed);
    return out;
}

const A = [0, 0, 0, 0],
    B = [0, 0, 0, 0],
    COLOR = [0, 0, 0, 0];

/** MinMaxGradient DTO [mode, min gradient, max gradient, min rgba…, max rgba…]. */
function EvaluateMinMaxGradient(g: any[], t: number, random: number, out: number[]): number[] {
    const mode = g[0];
    if (mode === 1) {
        return EvaluateGradient(g[2], t, out);
    }
    if (mode === 4) {
        return EvaluateGradient(g[2], random, out);
    }
    if (mode === 3) {
        EvaluateGradient(g[1], t, A);
        EvaluateGradient(g[2], t, B);
    } else {
        for (let c = 0; c < 4; c++) {
            A[c] = g[3 + c];
            B[c] = g[7 + c];
        }
        if (mode !== 2) {
            random = 1;
        }
    }
    for (let i = 0; i < 4; i++) {
        out[i] = Lerp(A[i], B[i], random);
    }
    return out;
}

const layouts = new WeakMap<number[], number[]>();

/** [stream, packed offset from TEXCOORD0.x, size] of the streams after UV (UV on TEXCOORD0.xy is the quad's). */
function LayoutOf(list: number[]): number[] {
    let layout = layouts.get(list);
    if (layout) {
        return layout;
    }
    layout = [];
    let offset = 0;
    for (const id of list) {
        const size = STREAM_SIZE[id] || 0;
        if (size && !(id === UV && offset === 0)) {
            layout.push(id, offset, size);
        }
        offset += size;
    }
    layouts.set(list, layout);
    return layout;
}

/** Instance float of packed offset p, or -1 (inside the UV, or past TEXCOORD2). */
const SlotOf = (p: number) => (p < 2 ? -1 : p < 4 ? STREAM_BASE + p - 2 : p < 12 ? STREAM_BASE + p : -1);

function CustomValue(slot: any, index: number, c: number, t: number, seed: number): number {
    if (!slot) {
        return 0;
    }
    if (slot[0] === 2) {
        return EvaluateMinMaxGradient(slot[1], t, ParticleRandom(seed, SALT_CUSTOM + 8 * index), COLOR)[c];
    }
    if (slot[0] !== 1 || c >= slot[1]) {
        return 0;
    }
    return EvaluateMinMax(slot[2][c], t, ParticleRandom(seed, SALT_CUSTOM + 8 * index + 1 + c));
}

function StreamValue(stream: number, c: number, u: number, base: number, data: Float32Array, sim: UnityParticleSimulation, custom: any[] | undefined): number {
    const v = sim.velocity,
        w = sim.animatedVelocity;
    if (stream === CENTER) {
        return data[base + c];
    }
    if (stream >= SIZE_X && stream <= SIZE_XYZ) {
        return data[base + 7 + c];
    }
    if (stream === VELOCITY) {
        return v[3 * u + c] + w[3 * u + c];
    }
    if (stream === SPEED) {
        const x = v[3 * u] + w[3 * u],
            y = v[3 * u + 1] + w[3 * u + 1],
            z = v[3 * u + 2] + w[3 * u + 2];
        return Math.sqrt(x * x + y * y + z * z);
    }
    if (stream === AGE) {
        return sim.lifeParts[u];
    }
    if (stream === INV_LIFETIME) {
        return sim.lifetimes[u] > 0 ? 1 / sim.lifetimes[u] : 0;
    }
    if (stream >= STABLE_X && stream <= STABLE_XYZW) {
        return ParticleRandom(sim.seed[u], SALT_STABLE + c);
    }
    if (stream >= VARYING_X && stream <= VARYING_XYZW) {
        return Math.random();
    }
    if (stream >= CUSTOM1_X && stream <= CUSTOM2_XYZW) {
        const index = stream < CUSTOM1_X + 4 ? 0 : 1;
        return CustomValue(custom && custom[index], index, c, sim.lifeParts[u], sim.seed[u]);
    }
    return 0;
}

/**
 * The three stream vec4s of particle u, after its 18 Luna floats at data[base…].
 * @param data instance data
 * @param base first float of the particle
 * @param sim the simulation
 * @param u the particle
 */
export function WriteStreams(data: Float32Array, base: number, sim: UnityParticleSimulation, u: number): void {
    for (let d = 0; d < 12; d++) {
        data[base + STREAM_BASE + d] = DEFAULTS[d];
    }
    const list = sim.data.renderer.vertexStreams;
    if (!list || !list.length) {
        return;
    }
    const layout = LayoutOf(list);
    const custom = sim.data.customData;
    for (let l = 0; l < layout.length; l += 3) {
        for (let c = 0; c < layout[l + 2]; c++) {
            const slot = SlotOf(layout[l + 1] + c);
            if (slot >= 0) {
                data[base + slot] = StreamValue(layout[l], c, u, base, data, sim, custom);
            }
        }
    }
}
