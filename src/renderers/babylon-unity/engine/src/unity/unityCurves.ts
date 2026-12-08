import { type IUnityAnimationCurve, type IUnityGradient, type IUnityMinMaxCurve, type IUnityMinMaxGradient } from "./unityParticleSystemData";

/** Unity's serialized curve wrap modes. */
const WRAP_PINGPONG = 0;
const WRAP_REPEAT = 1;

/** Luna's time tolerance in curve lookups. */
const KEY_EPSILON = 1e-5;

/**
 * An AnimationCurve evaluated like Luna's (pc.AnimationCurve.value): cubic Hermite between keys from their slopes, the
 * left key's value on a constant / stepped / missing tangent, clamped outside the keys. Repeat / PingPong outside the
 * keys only for the curves the Luna Particle Patch wraps ("curveWrap"): their wrap modes are not 2.
 */
export class UnityAnimationCurve {
    private readonly _times: Float64Array;
    private readonly _values: Float64Array;
    private readonly _in: Array<number | null>;
    private readonly _out: Array<number | null>;
    private readonly _leftConstant: boolean[];
    private readonly _rightConstant: boolean[];
    private readonly _pre: number;
    private readonly _post: number;

    /** Number of keys. */
    public readonly length: number;

    /**
     * @param data the serialized curve
     */
    constructor(data: IUnityAnimationCurve | undefined) {
        const keys = (data && data.keys) || [];
        const n = keys.length;
        this.length = n;
        this._times = new Float64Array(n);
        this._values = new Float64Array(n);
        this._in = [];
        this._out = [];
        this._leftConstant = [];
        this._rightConstant = [];
        for (let i = 0; i < n; i++) {
            this._times[i] = keys[i].time;
            this._values[i] = keys[i].value;
            this._in.push(keys[i].inSlope);
            this._out.push(keys[i].outSlope);
            this._leftConstant.push(!!keys[i].leftConstant);
            this._rightConstant.push(!!keys[i].rightConstant);
        }
        this._pre = data && data.preWrapMode !== undefined ? data.preWrapMode : 2;
        this._post = data && data.postWrapMode !== undefined ? data.postWrapMode : 2;
    }

    /** Luna's findKeyIndexAt. */
    private _findKeyIndexAt(t: number): number {
        const times = this._times;
        const n = this.length;
        if (t <= times[0]) {
            return 0;
        }
        if (t >= times[n - 1]) {
            return n - 2;
        }
        t += KEY_EPSILON;
        let low = 0;
        let high = n;
        while (low !== high) {
            const mid = Math.floor((low + high) / 2);
            if (times[mid] < t) {
                low = mid + 1;
            } else {
                high = mid;
            }
        }
        return low - 1;
    }

    /**
     * @param t the time
     * @returns the value at t
     */
    public evaluate(t: number): number {
        const n = this.length;
        if (n === 0) {
            return 0;
        }
        if (n === 1) {
            return this._values[0];
        }
        const times = this._times;
        const a = times[0];
        const b = times[n - 1];
        if (b > a && (t > b || t < a)) {
            const mode = t > b ? this._post : this._pre;
            if (mode === WRAP_REPEAT || mode === WRAP_PINGPONG) {
                let u = (t - a) / (b - a);
                if (mode === WRAP_REPEAT) {
                    u -= Math.floor(u);
                } else {
                    u -= 2 * Math.floor(u / 2);
                    if (u > 1) {
                        u = 2 - u;
                    }
                }
                t = a + u * (b - a);
            }
        }
        if (times[n - 1] - t <= KEY_EPSILON) {
            return this._values[n - 1];
        }
        const s = n === 2 ? 0 : this._findKeyIndexAt(t);
        const k1Time = times[s + 1];
        if (k1Time <= t + KEY_EPSILON) {
            return this._values[s + 1];
        }
        const outTangent = this._out[s];
        const inTangent = this._in[s + 1];
        if (outTangent === null || inTangent === null || times[s] > t) {
            return this._values[s];
        }
        if (this._rightConstant[s] || this._leftConstant[s + 1] || outTangent === Infinity || inTangent === Infinity) {
            return this._values[s];
        }
        const r = k1Time - times[s];
        const p = (t - times[s]) / r;
        const m0 = outTangent * r;
        const m1 = inTangent * r;
        const p2 = p * p;
        const p3 = p2 * p;
        return (2 * p3 - 3 * p2 + 1) * this._values[s] + (p3 - 2 * p2 + p) * m0 + (p3 - p2) * m1 + (-2 * p3 + 3 * p2) * this._values[s + 1];
    }
}

/**
 * MinMaxCurve: evaluate(t, r) with t the normalized time the module reads it at and r the random value of the particle.
 */
export class UnityMinMaxCurve {
    /** 0 Constant, 1 Curve, 2 Random Between Two Curves, 3 Random Between Two Constants. */
    public readonly mode: number;
    /** Constant / multiplier. */
    public readonly scalar: number;
    /** Lower constant. */
    public readonly minScalar: number;
    private readonly _min: UnityAnimationCurve;
    private readonly _max: UnityAnimationCurve;

    /**
     * @param data the serialized curve
     * @param defaultValue the constant when data is missing
     */
    constructor(data: IUnityMinMaxCurve | undefined, defaultValue = 0) {
        this.mode = data ? data.mode : 0;
        this.scalar = data ? data.scalar : defaultValue;
        this.minScalar = data ? data.minScalar : defaultValue;
        this._min = new UnityAnimationCurve(data && data.curveMin);
        this._max = new UnityAnimationCurve(data && data.curveMax);
    }

    /** True when the value depends on the random value. */
    public get isRandom(): boolean {
        return this.mode === 2 || (this.mode === 3 && this.minScalar !== this.scalar);
    }

    /** True for the constant mode. */
    public get isConstant(): boolean {
        return this.mode === 0 || (this.mode === 3 && this.minScalar === this.scalar);
    }

    /**
     * @param t normalized time
     * @param r random value, 0…1
     * @returns the value
     */
    public evaluate(t: number, r: number): number {
        switch (this.mode) {
            case 0:
                return this.scalar;
            case 1:
                return this.scalar * this._max.evaluate(t);
            case 2: {
                const a = this._min.evaluate(t) * this.scalar;
                return a + (this._max.evaluate(t) * this.scalar - a) * (r < 0 ? 0 : r > 1 ? 1 : r);
            }
            default:
                return this.minScalar + (this.scalar - this.minScalar) * (r < 0 ? 0 : r > 1 ? 1 : r);
        }
    }

    /**
     * Largest value it can return (either random end, curves sampled at 1 %).
     * @returns the maximum
     */
    public maximum(): number {
        let max = -Infinity;
        for (let i = 0; i <= 100; i++) {
            max = Math.max(max, this.evaluate(i / 100, 0), this.evaluate(i / 100, 1));
        }
        return max;
    }
}

/**
 * Gradient sampled like Luna's (pc Gradient.sampleInplace): for colour and alpha keys alike, the lower key is the last
 * one before t (else the first), the upper the first at or after t (else the last); Blend lerps, Fixed takes the lower
 * key only when t is exactly on it. When only one of the two key groups has a single bracketing key Luna divides 0 by 0
 * (NaN); that is kept.
 */
export class UnityGradient {
    private readonly _mode: number;
    private readonly _colors: { time: number; color: number[] }[];
    private readonly _alphas: { time: number; alpha: number }[];

    /**
     * @param data the serialized gradient
     */
    constructor(data: IUnityGradient | undefined) {
        this._mode = data ? data.mode : 0;
        this._colors = data ? data.colorKeys.slice() : [];
        this._alphas = data ? data.alphaKeys.slice() : [];
    }

    private static _Bracket<T extends { time: number }>(keys: T[], t: number): [T, T] {
        let lower: T | null = null;
        let upper: T | null = null;
        for (const k of keys) {
            if (k.time < t) {
                lower = k;
            }
            if (!upper && k.time >= t) {
                upper = k;
            }
        }
        const last = keys[keys.length - 1];
        if (!upper) {
            upper = last;
            lower = lower || last;
        }
        return [lower || keys[0], upper];
    }

    /**
     * @param t normalized time
     * @param out receives r, g, b, a
     * @param k index in out
     */
    public evaluate(t: number, out: Float32Array | number[], k: number) {
        if (!this._colors.length || !this._alphas.length) {
            out[k] = out[k + 1] = out[k + 2] = out[k + 3] = 1;
            return;
        }
        const [cl, cu] = UnityGradient._Bracket(this._colors, t);
        const [al, au] = UnityGradient._Bracket(this._alphas, t);
        if (cl === cu && al === au) {
            out[k] = cl.color[0];
            out[k + 1] = cl.color[1];
            out[k + 2] = cl.color[2];
            out[k + 3] = al.alpha;
            return;
        }
        if (this._mode === 1) {
            const c = cl.time === t ? cl : cu;
            const a = al.time === t ? al : au;
            out[k] = c.color[0];
            out[k + 1] = c.color[1];
            out[k + 2] = c.color[2];
            out[k + 3] = a.alpha;
            return;
        }
        const clamp = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
        const fc = clamp((t - cl.time) / (cu.time - cl.time));
        const fa = clamp((t - al.time) / (au.time - al.time));
        out[k] = cl.color[0] + (cu.color[0] - cl.color[0]) * fc;
        out[k + 1] = cl.color[1] + (cu.color[1] - cl.color[1]) * fc;
        out[k + 2] = cl.color[2] + (cu.color[2] - cl.color[2]) * fc;
        out[k + 3] = al.alpha + (au.alpha - al.alpha) * fa;
    }
}

const TmpColor = [0, 0, 0, 0];

/** MinMaxGradient: evaluate(t, r) like MinMaxCurve. */
export class UnityMinMaxGradient {
    /** 0 Color, 1 Gradient, 2 Random Between Two Colors, 3 Random Between Two Gradients, 4 Random Color. */
    public readonly mode: number;
    private readonly _colorMin: number[];
    private readonly _colorMax: number[];
    private readonly _min: UnityGradient;
    private readonly _max: UnityGradient;

    /**
     * @param data the serialized gradient
     */
    constructor(data: IUnityMinMaxGradient | undefined) {
        this.mode = data ? data.mode : 0;
        this._colorMin = data ? data.colorMin : [1, 1, 1, 1];
        this._colorMax = data ? data.colorMax : [1, 1, 1, 1];
        this._min = new UnityGradient(data && data.gradientMin);
        this._max = new UnityGradient(data && data.gradientMax);
    }

    /** True when the value depends on the random value. */
    public get isRandom(): boolean {
        return this.mode >= 2;
    }

    /**
     * @param t normalized time
     * @param r random value, 0…1
     * @param out receives r, g, b, a
     * @param k index in out
     */
    public evaluate(t: number, r: number, out: Float32Array | number[], k: number) {
        switch (this.mode) {
            case 0:
                for (let i = 0; i < 4; i++) {
                    out[k + i] = this._colorMax[i];
                }
                return;
            case 1:
                this._max.evaluate(t, out, k);
                return;
            case 2:
                for (let i = 0; i < 4; i++) {
                    out[k + i] = this._colorMin[i] + (this._colorMax[i] - this._colorMin[i]) * r;
                }
                return;
            case 3:
                this._min.evaluate(t, TmpColor, 0);
                this._max.evaluate(t, out, k);
                for (let i = 0; i < 4; i++) {
                    out[k + i] = TmpColor[i] + (out[k + i] - TmpColor[i]) * r;
                }
                return;
            default:
                this._max.evaluate(r, out, k);
        }
    }
}
