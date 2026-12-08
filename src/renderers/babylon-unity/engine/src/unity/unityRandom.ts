/**
 * The particle system's random generator: xorshift32, a seed of 0 counts as 1 (as in Luna's particle system).
 */
export class UnityRandom {
    private _seed = 1;
    private _initialSeed = 1;

    /**
     * @param seed the first seed
     */
    constructor(seed = 1) {
        this.setSeed(seed);
    }

    /** The seed the sequence restarts from on reset(). */
    public get initialSeed() {
        return this._initialSeed;
    }

    /** The current state. */
    public get seed() {
        return this._seed;
    }

    public set seed(value: number) {
        this._seed = value >>> 0 || 1;
    }

    /**
     * Restarts the sequence from seed.
     * @param seed the new seed
     */
    public setSeed(seed: number) {
        this._seed = seed >>> 0 || 1;
        this._initialSeed = this._seed;
    }

    /** Back to the initial seed. */
    public reset() {
        this._seed = this._initialSeed;
    }

    /** @returns the next 32-bit unsigned integer */
    public nextInteger(): number {
        let x = this._seed;
        x ^= x << 13;
        x ^= x >>> 17;
        x = (x ^ (x << 5)) >>> 0;
        this._seed = x;
        return x;
    }

    /** @returns a float in [0, 1) */
    public nextFloat(): number {
        return 2.3283064370807974e-10 * this.nextInteger();
    }
}

/**
 * A seed for an automatic random seed: 1 … 2^31 - 2.
 * @returns the seed
 */
export function RandomSeedValue(): number {
    return 1 + Math.floor(Math.random() * 2147483646);
}

/**
 * Deterministic [0, 1) from a particle seed, so a per-particle random choice stays the same every frame.
 * @param seed the particle's seed
 * @param salt a constant per choice
 * @returns the value
 */
export function ParticleRandom(seed: number, salt: number): number {
    let x = (seed ^ salt) >>> 0 || 1;
    x ^= x << 13;
    x ^= x >>> 17;
    x = (x ^ (x << 5)) >>> 0;
    return x * 2.3283064370807974e-10;
}
