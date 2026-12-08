/**
 * Noise fields of the Noise module, matched to measurements of Unity (Luna Particle Patch 1.7.1):
 * - Low / Medium quality: octaves of improved Perlin noise per axis, mean magnitude 0.5;
 * - High quality: curl noise (divergence-free, like Unity's: particles never gather in sinks and keep their speed).
 */

/* eslint-disable @typescript-eslint/naming-convention */

const PERM = new Uint8Array(512);
(function () {
    const table: number[] = [];
    for (let i = 0; i < 256; i++) {
        table[i] = i;
    }
    let seed = 0x2545f491;
    for (let j = 255; j > 0; j--) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        const k = (seed >>> 0) % (j + 1);
        const swap = table[j];
        table[j] = table[k];
        table[k] = swap;
    }
    for (let n = 0; n < 512; n++) {
        PERM[n] = table[n & 255];
    }
})();

function Fade(t: number) {
    return t * t * t * (t * (t * 6 - 15) + 10);
}

function Mix(t: number, a: number, b: number) {
    return a + t * (b - a);
}

function Grad(hash: number, x: number, y: number, z: number) {
    const h = hash & 15;
    const u = h < 8 ? x : y;
    const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
    return (h & 1 ? -u : u) + (h & 2 ? -v : v);
}

/**
 * Improved Perlin noise (fixed permutation), about [-1, 1].
 * @param x x
 * @param y y
 * @param z z
 * @returns the noise value
 */
export function Perlin(x: number, y: number, z: number): number {
    let X = Math.floor(x);
    let Y = Math.floor(y);
    let Z = Math.floor(z);
    x -= X;
    y -= Y;
    z -= Z;
    X &= 255;
    Y &= 255;
    Z &= 255;
    const u = Fade(x);
    const v = Fade(y);
    const w = Fade(z);
    const A = PERM[X] + Y;
    const AA = PERM[A] + Z;
    const AB = PERM[A + 1] + Z;
    const B = PERM[X + 1] + Y;
    const BA = PERM[B] + Z;
    const BB = PERM[B + 1] + Z;
    return Mix(
        w,
        Mix(v, Mix(u, Grad(PERM[AA], x, y, z), Grad(PERM[BA], x - 1, y, z)), Mix(u, Grad(PERM[AB], x, y - 1, z), Grad(PERM[BB], x - 1, y - 1, z))),
        Mix(v, Mix(u, Grad(PERM[AA + 1], x, y, z - 1), Grad(PERM[BA + 1], x - 1, y, z - 1)), Mix(u, Grad(PERM[AB + 1], x, y - 1, z - 1), Grad(PERM[BB + 1], x - 1, y - 1, z - 1)))
    );
}

// Improved Perlin's 16 gradient vectors (the ones Grad() dots with), for the analytic derivative below.
const GRAD3 = new Float64Array(48);
(function () {
    for (let h = 0; h < 16; h++) {
        GRAD3[3 * h + (h < 8 ? 0 : 1)] += h & 1 ? -1 : 1;
        GRAD3[3 * h + (h < 4 ? 1 : h === 12 || h === 14 ? 0 : 2)] += h & 2 ? -1 : 1;
    }
})();

/** Gradient of Perlin() at (x, y, z), written to out[k], out[k + 1], out[k + 2]. */
function PerlinGradient(x: number, y: number, z: number, out: Float64Array, k: number) {
    let X = Math.floor(x);
    let Y = Math.floor(y);
    let Z = Math.floor(z);
    x -= X;
    y -= Y;
    z -= Z;
    X &= 255;
    Y &= 255;
    Z &= 255;
    const u = Fade(x);
    const v = Fade(y);
    const w = Fade(z);
    const du = 30 * x * x * (x * (x - 2) + 1);
    const dv = 30 * y * y * (y * (y - 2) + 1);
    const dw = 30 * z * z * (z * (z - 2) + 1);
    const A = PERM[X] + Y;
    const AA = PERM[A] + Z;
    const AB = PERM[A + 1] + Z;
    const B = PERM[X + 1] + Y;
    const BA = PERM[B] + Z;
    const BB = PERM[B + 1] + Z;
    const ga = 3 * (PERM[AA] & 15);
    const gb = 3 * (PERM[BA] & 15);
    const gc = 3 * (PERM[AB] & 15);
    const gd = 3 * (PERM[BB] & 15);
    const ge = 3 * (PERM[AA + 1] & 15);
    const gf = 3 * (PERM[BA + 1] & 15);
    const gg = 3 * (PERM[AB + 1] & 15);
    const gh = 3 * (PERM[BB + 1] & 15);
    const G = GRAD3;
    const va = G[ga] * x + G[ga + 1] * y + G[ga + 2] * z;
    const vb = G[gb] * (x - 1) + G[gb + 1] * y + G[gb + 2] * z;
    const vc = G[gc] * x + G[gc + 1] * (y - 1) + G[gc + 2] * z;
    const vd = G[gd] * (x - 1) + G[gd + 1] * (y - 1) + G[gd + 2] * z;
    const ve = G[ge] * x + G[ge + 1] * y + G[ge + 2] * (z - 1);
    const vf = G[gf] * (x - 1) + G[gf + 1] * y + G[gf + 2] * (z - 1);
    const vg = G[gg] * x + G[gg + 1] * (y - 1) + G[gg + 2] * (z - 1);
    const vh = G[gh] * (x - 1) + G[gh + 1] * (y - 1) + G[gh + 2] * (z - 1);
    const k1 = vb - va;
    const k2 = vc - va;
    const k3 = ve - va;
    const k4 = va - vb - vc + vd;
    const k5 = va - vc - ve + vg;
    const k6 = va - vb - ve + vf;
    const k7 = -va + vb + vc - vd + ve - vf - vg + vh;
    for (let i = 0; i < 3; i++) {
        const a = G[ga + i];
        out[k + i] =
            a +
            u * (G[gb + i] - a) +
            v * (G[gc + i] - a) +
            w * (G[ge + i] - a) +
            u * v * (a - G[gb + i] - G[gc + i] + G[gd + i]) +
            v * w * (a - G[gc + i] - G[ge + i] + G[gg + i]) +
            w * u * (a - G[gb + i] - G[ge + i] + G[gf + i]) +
            u * v * w * (-a + G[gb + i] + G[gc + i] - G[gd + i] + G[ge + i] - G[gf + i] - G[gg + i] + G[gh + i]);
    }
    out[k] += du * (k1 + v * k4 + w * k6 + v * w * k7);
    out[k + 1] += dv * (k2 + u * k4 + w * k5 + u * w * k7);
    out[k + 2] += dw * (k3 + v * k5 + u * k6 + u * v * k7);
}

// Grain 0.95 reproduces the measured correlation of Unity's High-quality velocities d apart.
const CURL_GRAIN = 0.95;
const CURL_OFFSET = [0, 0, 0, 31.416, -17.3, 47.7, -71.123, 53.9, 13.1];
const CurlGradientTmp = new Float64Array(9);
let CurlUnit = 1;

/**
 * Curl noise at (x, y, z), each axis scaled to mean magnitude 0.5.
 * @param x x
 * @param y y
 * @param z z
 * @param out receives the three components
 * @returns out
 */
export function CurlNoise(x: number, y: number, z: number, out: number[]): number[] {
    const d = CurlGradientTmp;
    const o = CURL_OFFSET;
    x *= CURL_GRAIN;
    y *= CURL_GRAIN;
    z *= CURL_GRAIN;
    PerlinGradient(x + o[0], y + o[1], z + o[2], d, 0);
    PerlinGradient(x + o[3], y + o[4], z + o[5], d, 3);
    PerlinGradient(x + o[6], y + o[7], z + o[8], d, 6);
    out[0] = (d[7] - d[5]) * CurlUnit;
    out[1] = (d[2] - d[6]) * CurlUnit;
    out[2] = (d[3] - d[1]) * CurlUnit;
    return out;
}

function Xorshift(seed: number) {
    return () => {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return (seed >>> 0) * 2.3283064370807974e-10;
    };
}

/** Scales Perlin() so its mean magnitude is 0.5, the scale the measured Unity speeds are expressed in. */
const NOISE_UNIT = (function () {
    const next = Xorshift(0x9e3779b9);
    let sum = 0;
    for (let i = 0; i < 4096; i++) {
        sum += Math.abs(Perlin(next() * 64, next() * 64, next() * 64));
    }
    return 0.5 / (sum / 4096);
})();

CurlUnit = (function () {
    const next = Xorshift(0x7f4a7c15);
    const out = [0, 0, 0];
    let sum = 0;
    for (let i = 0; i < 4096; i++) {
        CurlNoise(next() * 64, next() * 64, next() * 64, out);
        sum += Math.abs(out[0]) + Math.abs(out[1]) + Math.abs(out[2]);
    }
    return (0.5 * 3 * 4096) / sum;
})();

// Different fields per axis, so X, Y and Z are not correlated (Unity's are not).
const AXIS_OFFSET = [0, 31.416, 71.123];
// Unity's noise grain at frequency 1 (measured: X velocities of particles 0.35 apart correlate 0.5).
const NOISE_GRAIN = 1.3;

/**
 * Octave sum of Perlin noise for one axis, normalised so adding octaves keeps the mean magnitude.
 * @param x x
 * @param y y
 * @param z z
 * @param axis 0, 1 or 2
 * @param octaves octave count
 * @param multiplier amplitude multiplier per octave
 * @param scale frequency multiplier per octave
 * @returns the value
 */
export function Fbm(x: number, y: number, z: number, axis: number, octaves: number, multiplier: number, scale: number): number {
    const offset = AXIS_OFFSET[axis];
    let sum = 0;
    let norm = 0;
    let amplitude = 1;
    let frequency = NOISE_GRAIN;
    for (let o = 0; o < octaves; o++) {
        sum += amplitude * Perlin(x * frequency + offset, y * frequency - offset, z * frequency + offset * 0.5);
        norm += amplitude * amplitude;
        amplitude *= multiplier;
        frequency *= scale;
    }
    return norm > 0 ? (sum / Math.sqrt(norm)) * NOISE_UNIT : 0;
}

const CURL_SUM = [0, 0, 0];

/**
 * Octaves of curl noise, normalised like Fbm().
 * @param x x
 * @param y y
 * @param z z
 * @param octaves octave count
 * @param multiplier amplitude multiplier per octave
 * @param scale frequency multiplier per octave
 * @param out receives the three components
 * @returns out
 */
export function CurlOctaves(x: number, y: number, z: number, octaves: number, multiplier: number, scale: number, out: number[]): number[] {
    if (octaves === 1) {
        return CurlNoise(x, y, z, out);
    }
    const sum = CURL_SUM;
    sum[0] = sum[1] = sum[2] = 0;
    let norm = 0;
    let amplitude = 1;
    let frequency = 1;
    for (let o = 0; o < octaves; o++) {
        CurlNoise(x * frequency + 17 * o, y * frequency - 29 * o, z * frequency + 11 * o, out);
        sum[0] += amplitude * out[0];
        sum[1] += amplitude * out[1];
        sum[2] += amplitude * out[2];
        norm += amplitude * amplitude;
        amplitude *= multiplier;
        frequency *= scale;
    }
    norm = norm > 0 ? 1 / Math.sqrt(norm) : 0;
    out[0] = sum[0] * norm;
    out[1] = sum[1] * norm;
    out[2] = sum[2] * norm;
    return out;
}
