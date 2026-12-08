/**
 * Unity particle simulation for Babylon's ThinParticleSystem.
 *
 * It does what the particle system of Luna 7.2 (Unity → web) does, with every fix of the Supercent Luna Particle
 * Patch 1.7.1 applied (frame timing in float32, rate grid, death edge, linked random, shape distributions, burst
 * spread, limit velocity dampen / drag, noise, sub emitters, ring buffer, max / min particle size, pivot, flip, …), so a
 * Unity effect plays here the way it plays in a Luna build. Where the patch leaves Luna's behaviour alone, Luna's own
 * behaviour is kept, quirks included (they are part of what a Luna build shows).
 *
 * Particles live in structure-of-arrays buffers like Luna's cache: index 3i for vectors, 4i for colours / quaternions.
 * Positions are in simulation space: World space in world units, Local space relative to the emitter, already scaled
 * by its scale (Luna's layout). The renderer turns them into world quads (see fillVertices).
 */

/* eslint-disable @typescript-eslint/naming-convention */

import { type Nullable } from "@babylonjs/core/types";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.pure";
import { type IUnityParticleSystemData, type IUnitySubEmitter } from "./unityParticleSystemData";
import { UnityMinMaxCurve, UnityMinMaxGradient } from "./unityCurves";
import { ParticleRandom, RandomSeedValue, UnityRandom } from "./unityRandom";
import { CurlOctaves, Fbm } from "./unityNoise";
import { UNITY_INSTANCE_FLOATS, WriteStreams } from "./unityStreams";

const DEG = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EPSILON = 1.1920929e-7;
const fround = Math.fround;

// Unity enums.
const LOCAL = 0;
const WORLD = 1;
const STRETCH = 1;
const BILLBOARD = 0;
const HORIZONTAL = 2;
const VERTICAL = 3;
const MESH = 4;
const SCALING_HIERARCHY = 0;
const SCALING_LOCAL = 1;
const ARC_RANDOM = 0;
const ARC_LOOP = 1;
const ARC_PINGPONG = 2;
const ARC_BURST = 3;
const SUB_BIRTH = 0;
const SUB_DEATH = 2;
const INHERIT_COLOR = 1;
const INHERIT_SIZE = 2;
const INHERIT_ROTATION = 4;
const RING_LOOP = 2;
const SHEET_SPEED = 1;
const SHEET_FPS = 2;
const SINGLE_ROW = 1;
const ALIGN_VIEW = 0;
const ALIGN_LOCAL = 2;
const SORT_DISTANCE = 1;
const SORT_OLDEST = 2;
const SORT_YOUNGEST = 3;

// Salts for per-particle random choices (Luna Particle Patch).
const SALT_FLIP_U = 0x3c6ef372;
const SALT_FLIP_V = 0xa54ff53a;
const SALT_FLIP_ROTATION = 0x510e527f;
const SALT_GRAVITY = 0x6a09e667;
const SALT_NOISE = 0x51ed27;

/** Unity links the randoms of this many particles of the first emission after Play. */
const LINKED_COUNT = 4;
/** Rate over distance: tolerance for the crossed whole units. */
const DISTANCE_EPS = 1e-4;

// Noise speed per quality at strength 1, frequency 1 (measured on Unity; High is curl noise).
const NOISE_SPEED_LOW = 1.58;
const NOISE_SPEED_MEDIUM = 1.0;
const NOISE_SPEED_HIGH = 0.81;

// Luna's module-wide generators: one for the particle seeds and the arc spawners, one for every start value. Both are
// seeded 1 once and shared by all systems.
const SeedRandom = new UnityRandom(1);
const StartRandom = new UnityRandom(1);
// Modules that reseed per particle (colour, rotation, force, velocity, inherit velocity, noise).
const ModuleRandom = new UnityRandom(1);

/**
 * Reseeds the module-wide generators (particle seeds, start values). They are shared by every system and never reseeded
 * by Play, as in Luna; this is for tests and measurements that need the same particles for the same seed.
 * @param seed the seed (1: as at load)
 */
export function UnityParticleRandomReset(seed = 1): void {
    SeedRandom.setSeed(seed);
    StartRandom.setSeed(seed);
}

const V1 = new Vector3();
const V2 = new Vector3();
const V3 = new Vector3();
const V4 = new Vector3();
const V5 = new Vector3();
const Q1 = new Quaternion();
const Q2 = new Quaternion();
const Q3 = new Quaternion();
const PIVOT_RIGHT = new Vector3();
// Luna's shape sample vectors are shared by every system of the page: a Mesh shape without geometry falls to its box
// spawner, which has no case for it and leaves them as the last particle emitted (by any system) left them.
const LAST_SHAPE_POSITION = new Vector3();
const LAST_SHAPE_DIRECTION = new Vector3(0, 0, 1);
const PIVOT_UP = new Vector3();
const PIVOT_BACK = new Vector3();
const M1 = new Matrix();
const NOISE_OUT = [0, 0, 0];

/** What the simulation needs from its Babylon system. */
export interface IUnitySimulationHost {
    /** The node the system sits on (Unity's transform). */
    getEmitterNode(): Nullable<{ getWorldMatrix(): Matrix; computeWorldMatrix(force?: boolean): Matrix; scaling: Vector3; parent: any }>;
    /** The other systems of the effect, for sub emitters (index = IUnitySubEmitter.system). */
    getSubSimulations(): Array<Nullable<UnityParticleSimulation>>;
    /** Physics.gravity. */
    gravity: Vector3;
    /** Time.timeScale. */
    timeScale: number;
}

/** The camera the renderer reads (Camera.main). */
export interface IUnityCameraInfo {
    position: Vector3;
    forward: Vector3;
    up: Vector3;
    right: Vector3;
    /** Vertical field of view, radians. */
    fov: number;
    aspect: number;
    orthographic: boolean;
}

interface IBurstState {
    next: number;
    left: number;
}

interface ISubLink {
    sim: UnityParticleSimulation;
    type: number;
    inherit: number;
    probability: number;
}

interface ISubInstance {
    position: Vector3;
    previous: Vector3;
    distance: number;
    velocity: Vector3;
    follow: Nullable<number>;
    time: number;
    accumulated: number;
    bursts: IBurstState[];
    color: Nullable<number[]>;
    size: Nullable<number[]>;
    rotation: Nullable<number[]>;
    death: boolean;
    frame: number;
}

/** The circular spawner of the Shape module (arc position or edge position). */
class ArcSpawner {
    private _current = 0;
    private _previous = 0;
    private readonly _sim: UnityParticleSimulation;
    private readonly _edge: boolean;
    constructor(sim: UnityParticleSimulation, edge: boolean) {
        this._sim = sim;
        this._edge = edge;
    }

    public reset() {
        this._current = 0;
        this._previous = 0;
    }

    /** @returns 0…1 along the arc (or edge) */
    public next(): number {
        const sim = this._sim;
        const shape = sim.data.shape;
        const mode = this._edge ? shape.radiusMode : shape.arcMode;
        const spread = this._edge ? shape.radiusSpread : shape.arcSpread;
        // Burst Spread: each burst evenly over the arc (Luna Particle Patch "burstSpread").
        const slot = sim._burstSlot;
        if (!this._edge && mode === ARC_BURST && slot) {
            const n = slot[1];
            let t = n <= 1 ? 0 : slot[0] / (shape.arc >= 360 ? n : n - 1);
            if (spread > 0) {
                t = Math.max(0, Math.floor(t / spread - 1e-5)) * spread;
            }
            return t;
        }
        if (mode === ARC_LOOP || mode === ARC_PINGPONG) {
            const rate = sim.emissionRate.evaluate(sim.lifePart, 0);
            const interval = rate > 0 ? 1 / rate : Infinity;
            let now = sim.lifetime;
            if (this._previous > now) {
                now += sim.data.main.duration;
            }
            let step = now - this._previous;
            let rest = 0;
            if (step > interval) {
                rest = step - interval;
                step = interval;
            }
            this._previous = sim.lifetime - rest;
            const speed = this._edge ? 1 : sim.arcSpeed.evaluate(sim.lifePart, 0);
            const arc = this._edge ? 360 : shape.arc;
            this._current += (step * speed * 360) / (arc || 360);
            if (mode === ARC_LOOP) {
                return RoundToSpread(this._current, spread);
            }
            const cycle = Math.floor(this._current);
            const frac = this._current - cycle;
            return RoundToSpread(cycle % 2 === 0 ? frac : 1 - frac, spread);
        }
        return RoundToSpread(SeedRandom.nextFloat(), spread);
    }
}

function RoundToSpread(v: number, spread: number) {
    return spread === 0 ? v % 1 : (Math.floor(v / spread) * spread) % 1;
}

function Damp(value: number, limit: number, amount: number) {
    const sign = Math.sign(value);
    let magnitude = Math.abs(value);
    if (magnitude > limit) {
        magnitude = magnitude + (limit - magnitude) * (amount < 0 ? 0 : amount > 1 ? 1 : amount);
    }
    return magnitude * sign;
}

/** Unity Euler angles (degrees, applied Z, X, Y) → quaternion. */
function EulerUnity(x: number, y: number, z: number, out: Quaternion) {
    return Quaternion.RotationYawPitchRollToRef(y * DEG, x * DEG, z * DEG, out);
}

/** Quaternion of the rotation whose columns are X, Y, Z. */
function BasisQuaternion(x: Vector3, y: Vector3, z: Vector3, out: Quaternion) {
    return Quaternion.RotationQuaternionFromAxisToRef(x, y, z, out);
}

/**
 * One Unity ParticleSystem simulated like Luna + Luna Particle Patch.
 */
export class UnityParticleSimulation {
    /** The settings. */
    public readonly data: IUnityParticleSystemData;

    // ---- curves
    private readonly _startDelay: UnityMinMaxCurve;
    private readonly _startLifetime: UnityMinMaxCurve;
    private readonly _startSpeed: UnityMinMaxCurve;
    private readonly _startSize: UnityMinMaxCurve;
    private readonly _startSizeY: UnityMinMaxCurve;
    private readonly _startSizeZ: UnityMinMaxCurve;
    private readonly _startRotationX: UnityMinMaxCurve;
    private readonly _startRotationY: UnityMinMaxCurve;
    private readonly _startRotation: UnityMinMaxCurve;
    private readonly _startColor: UnityMinMaxGradient;
    private readonly _gravityModifier: UnityMinMaxCurve;
    /** Emission rate over time (also read by the arc spawner). */
    public readonly emissionRate: UnityMinMaxCurve;
    private readonly _rateOverDistance: UnityMinMaxCurve;
    private readonly _burstCounts: UnityMinMaxCurve[];
    /** Shape arc speed. */
    public readonly arcSpeed: UnityMinMaxCurve;
    private readonly _vel: UnityMinMaxCurve[];
    private readonly _orbital: UnityMinMaxCurve[];
    private readonly _orbitalOffset: UnityMinMaxCurve[];
    private readonly _radial: UnityMinMaxCurve;
    private readonly _speedModifier: UnityMinMaxCurve;
    private readonly _limit: UnityMinMaxCurve;
    private readonly _limitAxes: UnityMinMaxCurve[];
    private readonly _drag: UnityMinMaxCurve;
    private readonly _inherit: UnityMinMaxCurve;
    private readonly _force: UnityMinMaxCurve[];
    private readonly _colorOverLifetime: UnityMinMaxGradient;
    private readonly _colorBySpeed: UnityMinMaxGradient;
    private readonly _sizeOverLifetime: UnityMinMaxCurve[];
    private readonly _sizeBySpeed: UnityMinMaxCurve[];
    private readonly _rotationOverLifetime: UnityMinMaxCurve[];
    private readonly _rotationBySpeed: UnityMinMaxCurve[];
    private readonly _noiseStrength: UnityMinMaxCurve[];
    private readonly _noiseScroll: UnityMinMaxCurve;
    private readonly _noiseRemap: UnityMinMaxCurve[];
    private readonly _noisePosition: UnityMinMaxCurve;
    private readonly _noiseRotation: UnityMinMaxCurve;
    private readonly _noiseSize: UnityMinMaxCurve;
    private readonly _frameOverTime: UnityMinMaxCurve;
    private readonly _startFrame: UnityMinMaxCurve;

    // ---- particle buffers
    private _capacity = 0;
    /** Number of live particles. */
    public count = 0;
    /** Position, simulation space. */
    public position = new Float32Array(0);
    /** Persistent velocity (start velocity + gravity, force, drag, limit). */
    public velocity = new Float32Array(0);
    /** Velocity added this frame (velocity over lifetime, noise, inherit current). */
    public animatedVelocity = new Float32Array(0);
    /** Velocity integrated this frame. */
    public totalVelocity = new Float32Array(0);
    /** Current size. */
    public size = new Float32Array(0);
    /** Start size. */
    public startSize = new Float32Array(0);
    /** Rotation, Euler degrees. */
    public rotation = new Float32Array(0);
    /** Degrees per second. */
    public angularVelocity = new Float32Array(0);
    /** Shape rotation axis. */
    public axis = new Float32Array(0);
    /** Current colour. */
    public color = new Float32Array(0);
    /** Start colour. */
    public startColor = new Float32Array(0);
    /** Age, seconds. */
    public elapsed = new Float32Array(0);
    /** Lifetime, seconds. */
    public lifetimes = new Float32Array(0);
    /** elapsed / lifetime. */
    public lifeParts = new Float32Array(0);
    /** This frame's step per particle. */
    public stepTime = new Float32Array(0);
    /** First step of a newborn particle (0: the frame time). */
    public birthTime = new Float32Array(0);
    /** Texture sheet start frame (bytes, like Luna). */
    public startFrame = new Uint8Array(0);
    /** Texture sheet tile. */
    public tileX = new Float32Array(0);
    /** Texture sheet tile row. */
    public tileY = new Float32Array(0);
    /** Per-particle seed. */
    public seed = new Uint32Array(0);
    /** Emission order (ring buffer: oldest first out). */
    public born = new Float64Array(0);

    // ---- system state (Luna names)
    private readonly _random = new UnityRandom(1);
    private readonly _noiseRandom = new UnityRandom(1);
    private _noiseSeed = 0;
    private _noiseScrollValue = 0;
    /** Time since the start of the current loop. */
    public lifetime = 0;
    private _playTime = 0;
    private _delayTimer = 0;
    private _delay32: number | undefined = undefined;
    private _shouldEmit = false;
    private _paused = false;
    private _accumulator = 0;
    private _lastSpawnTimeRate = 0;
    private _play32 = 0;
    private _loop32 = 0;
    private _rateBase = 0;
    private _rateK = 0;
    private _rateStep = NaN;
    private _rateLast = NaN;
    private _bursts: Array<{ next: number | undefined; left: number }>;
    private _burstAges: number[] = [];
    /** Burst Spread slot of the particle being created: [index, count]. */
    public _burstSlot: Nullable<number[]> = null;
    private _distancePosition: Nullable<Vector3> = null;
    private _distance = 0;
    private _currentVelocity = new Vector3();
    private _velocityPrevious = new Vector3();
    private _linkLeft = 0;
    private _linkCall = -1;
    private _emitterCalls = 0;
    private _emitting = false;
    private _link: Nullable<Array<number | undefined>> = null;
    private _parentVelocity = false;
    private _bornCount = 0;
    private readonly _arc: ArcSpawner;
    private readonly _edge: ArcSpawner;

    // ---- transform of this frame
    private readonly _world = new Matrix();
    private readonly _worldInverse = new Matrix();
    private readonly _ft = new Matrix();
    /** Emitter world position. */
    public readonly worldPosition = new Vector3();
    /** Emitter world rotation. */
    public readonly worldRotation = new Quaternion();
    private readonly _worldRotationInverse = new Quaternion();
    private readonly _lossyScale = new Vector3(1, 1, 1);
    private readonly _scaleFactor = new Vector3(1, 1, 1);
    private readonly _spawnScale = new Vector3(1, 1, 1);
    /** Scale the renderer applies to the particle size. */
    public readonly systemScale = new Vector3(1, 1, 1);
    private readonly _parentScale = new Vector3(1, 1, 1);
    private readonly _shapeMatrix = new Matrix();
    private readonly _shapeMatrixInverse = new Matrix();

    // ---- sub emitters
    /** The system whose particles drive this one, if this is a sub emitter. */
    public driver: Nullable<UnityParticleSimulation> = null;
    private readonly _host: IUnitySimulationHost;
    private _subs: Nullable<ISubLink[]> = null;
    private readonly _instances: ISubInstance[] = [];
    private _frame = 0;

    /**
     * @param data the Unity settings
     * @param host the Babylon system
     */
    constructor(data: IUnityParticleSystemData, host: IUnitySimulationHost) {
        this._host = host;
        this.data = data;
        const m = data.main;
        this._startDelay = new UnityMinMaxCurve(m.startDelay);
        this._startLifetime = new UnityMinMaxCurve(m.startLifetime, 5);
        this._startSpeed = new UnityMinMaxCurve(m.startSpeed, 5);
        this._startSize = new UnityMinMaxCurve(m.startSize, 1);
        this._startSizeY = new UnityMinMaxCurve(m.startSizeY, 1);
        this._startSizeZ = new UnityMinMaxCurve(m.startSizeZ, 1);
        this._startRotationX = new UnityMinMaxCurve(m.startRotationX);
        this._startRotationY = new UnityMinMaxCurve(m.startRotationY);
        this._startRotation = new UnityMinMaxCurve(m.startRotation);
        this._startColor = new UnityMinMaxGradient(m.startColor);
        this._gravityModifier = new UnityMinMaxCurve(m.gravityModifier);
        const e = data.emission;
        this.emissionRate = new UnityMinMaxCurve(e.rateOverTime);
        this._rateOverDistance = new UnityMinMaxCurve(e.rateOverDistance);
        this._burstCounts = e.bursts.map((b) => new UnityMinMaxCurve(b.count));
        this._bursts = e.bursts.map(() => ({ next: undefined, left: 0 }));
        this.arcSpeed = new UnityMinMaxCurve(data.shape.arcSpeed, 1);
        const v = data.velocityOverLifetime;
        this._vel = [v.x, v.y, v.z].map((c) => new UnityMinMaxCurve(c));
        this._orbital = [v.orbitalX, v.orbitalY, v.orbitalZ].map((c) => new UnityMinMaxCurve(c));
        this._orbitalOffset = [v.orbitalOffsetX, v.orbitalOffsetY, v.orbitalOffsetZ].map((c) => new UnityMinMaxCurve(c));
        this._radial = new UnityMinMaxCurve(v.radial);
        this._speedModifier = new UnityMinMaxCurve(v.speedModifier, 1);
        const l = data.limitVelocityOverLifetime;
        this._limit = new UnityMinMaxCurve(l.limit, 1);
        this._limitAxes = [l.limitX, l.limitY, l.limitZ].map((c) => new UnityMinMaxCurve(c, 1));
        this._drag = new UnityMinMaxCurve(l.drag);
        this._inherit = new UnityMinMaxCurve(data.inheritVelocity.curve);
        const f = data.forceOverLifetime;
        this._force = [f.x, f.y, f.z].map((c) => new UnityMinMaxCurve(c));
        this._colorOverLifetime = new UnityMinMaxGradient(data.colorOverLifetime.color);
        this._colorBySpeed = new UnityMinMaxGradient(data.colorBySpeed.color);
        const so = data.sizeOverLifetime;
        this._sizeOverLifetime = [so.x, so.y, so.z].map((c) => new UnityMinMaxCurve(c, 1));
        const ss = data.sizeBySpeed;
        this._sizeBySpeed = [ss.x, ss.y, ss.z].map((c) => new UnityMinMaxCurve(c, 1));
        const ro = data.rotationOverLifetime;
        this._rotationOverLifetime = [ro.x, ro.y, ro.z].map((c) => new UnityMinMaxCurve(c));
        const rs = data.rotationBySpeed;
        this._rotationBySpeed = [rs.x, rs.y, rs.z].map((c) => new UnityMinMaxCurve(c));
        const n = data.noise;
        this._noiseStrength = [n.strengthX, n.strengthY, n.strengthZ].map((c) => new UnityMinMaxCurve(c, 1));
        this._noiseScroll = new UnityMinMaxCurve(n.scrollSpeed);
        this._noiseRemap = [n.remapX, n.remapY, n.remapZ].map((c) => new UnityMinMaxCurve(c, 1));
        this._noisePosition = new UnityMinMaxCurve(n.positionAmount, 1);
        this._noiseRotation = new UnityMinMaxCurve(n.rotationAmount);
        this._noiseSize = new UnityMinMaxCurve(n.sizeAmount);
        const t = data.textureSheetAnimation;
        this._frameOverTime = new UnityMinMaxCurve(t.frameOverTime);
        this._startFrame = new UnityMinMaxCurve(t.startFrame);
        this._arc = new ArcSpawner(this, false);
        this._edge = new ArcSpawner(this, true);
        if (!m.useAutoRandomSeed) {
            this._random.setSeed(m.randomSeed);
        }
        this._grow(Math.min(64, Math.max(1, m.maxParticles)));
    }

    // ------------------------------------------------------------------ state

    /** System normalized time (Luna's lifePart): time in the loop / duration. */
    public get lifePart(): number {
        const d = this.data.main.duration;
        return d > 0 ? this.lifetime / d : 0;
    }

    /** True while emitting or particles are alive (Luna's isActive). */
    public get isActive(): boolean {
        return this._shouldEmit || this.count > 0;
    }

    /** True while still waiting for the start delay. */
    public get isDelaying(): boolean {
        return this._shouldEmit && this._delayTimer < this._startDelay.evaluate(0, 0);
    }

    private get _maxParticles() {
        return Math.max(0, this.data.main.maxParticles | 0);
    }

    private _frameScale() {
        const main = this.data.main;
        return main.simulationSpeed * (main.useUnscaledTime ? 1 : this._host.timeScale);
    }

    /**
     * Links the sub emitters (call again when the other systems change).
     */
    public linkSubEmitters() {
        this._subs = null;
        const list = this.data.subEmitters;
        if (!list || !list.enabled || !list.list.length) {
            return;
        }
        const sims = this._host.getSubSimulations();
        const subs: ISubLink[] = [];
        for (const entry of list.list as IUnitySubEmitter[]) {
            const sim = sims[entry.system];
            if (!sim || sim === this) {
                continue;
            }
            sim.driver = this;
            subs.push({ sim, type: entry.type, inherit: entry.properties | 0, probability: entry.emitProbability === undefined ? 1 : entry.emitProbability });
        }
        this._subs = subs.length ? subs : null;
    }

    // ------------------------------------------------------------------ buffers

    private _grow(capacity: number) {
        capacity = Math.max(1, capacity);
        if (capacity <= this._capacity) {
            return;
        }
        const n = this.count;
        const f3 = (a: Float32Array) => {
            const b = new Float32Array(3 * capacity);
            b.set(a.subarray(0, 3 * n));
            return b;
        };
        const f4 = (a: Float32Array) => {
            const b = new Float32Array(4 * capacity);
            b.set(a.subarray(0, 4 * n));
            return b;
        };
        const f1 = (a: Float32Array) => {
            const b = new Float32Array(capacity);
            b.set(a.subarray(0, n));
            return b;
        };
        this.position = f3(this.position);
        this.velocity = f3(this.velocity);
        this.animatedVelocity = f3(this.animatedVelocity);
        this.totalVelocity = f3(this.totalVelocity);
        this.size = f3(this.size);
        this.startSize = f3(this.startSize);
        this.rotation = f3(this.rotation);
        this.angularVelocity = f3(this.angularVelocity);
        this.axis = f3(this.axis);
        this.color = f4(this.color);
        this.startColor = f4(this.startColor);
        this.elapsed = f1(this.elapsed);
        this.lifetimes = f1(this.lifetimes);
        this.lifeParts = f1(this.lifeParts);
        this.stepTime = f1(this.stepTime);
        this.birthTime = f1(this.birthTime);
        this.tileX = f1(this.tileX);
        this.tileY = f1(this.tileY);
        const sf = new Uint8Array(capacity);
        sf.set(this.startFrame.subarray(0, n));
        this.startFrame = sf;
        const sd = new Uint32Array(capacity);
        sd.set(this.seed.subarray(0, n));
        this.seed = sd;
        const bn = new Float64Array(capacity);
        bn.set(this.born.subarray(0, n));
        this.born = bn;
        this._capacity = capacity;
    }

    private _acquire(max: number): number {
        if (this.count >= max) {
            return -1;
        }
        if (this.count >= this._capacity) {
            this._grow(Math.min(Math.max(max, 1), Math.max(2 * this._capacity, 1)));
            if (this.count >= this._capacity) {
                return -1;
            }
        }
        return this.count++;
    }

    private _copy(from: number, to: number) {
        const v3 = [this.position, this.velocity, this.animatedVelocity, this.totalVelocity, this.size, this.startSize, this.rotation, this.angularVelocity, this.axis];
        for (const a of v3) {
            a[3 * to] = a[3 * from];
            a[3 * to + 1] = a[3 * from + 1];
            a[3 * to + 2] = a[3 * from + 2];
        }
        for (const a of [this.color, this.startColor]) {
            for (let k = 0; k < 4; k++) {
                a[4 * to + k] = a[4 * from + k];
            }
        }
        this.elapsed[to] = this.elapsed[from];
        this.lifetimes[to] = this.lifetimes[from];
        this.lifeParts[to] = this.lifeParts[from];
        this.stepTime[to] = this.stepTime[from];
        this.birthTime[to] = this.birthTime[from];
        this.startFrame[to] = this.startFrame[from];
        this.tileX[to] = this.tileX[from];
        this.tileY[to] = this.tileY[from];
        this.seed[to] = this.seed[from];
        this.born[to] = this.born[from];
    }

    /**
     * Swap-remove (Luna's release).
     * @param i the particle
     */
    private _release(i: number) {
        const last = this.count - 1;
        if (i !== last) {
            this._copy(last, i);
        }
        this.count = last;
    }

    /** Removes every particle. */
    public clear() {
        this.count = 0;
        this._instances.length = 0;
    }

    // ------------------------------------------------------------------ transform

    private _readTransform() {
        const node = this._host.getEmitterNode();
        const main = this.data.main;
        if (node) {
            node.computeWorldMatrix();
            this._world.copyFrom(node.getWorldMatrix());
            this._world.decompose(this._lossyScale, this.worldRotation, this.worldPosition);
            this._lossyScale.set(Math.abs(this._lossyScale.x), Math.abs(this._lossyScale.y), Math.abs(this._lossyScale.z));
            const local = node.scaling;
            if (main.scalingMode === SCALING_LOCAL) {
                this._spawnScale.copyFrom(local);
            } else {
                this._spawnScale.copyFrom(this._lossyScale);
            }
            if (main.scalingMode === SCALING_HIERARCHY) {
                this._scaleFactor.copyFrom(this._lossyScale);
            } else if (main.scalingMode === SCALING_LOCAL) {
                this._scaleFactor.copyFrom(local);
            } else {
                this._scaleFactor.set(1, 1, 1);
            }
            this.systemScale.copyFrom(this._scaleFactor);
            const parent = node.parent;
            if (parent && parent.getWorldMatrix) {
                parent.getWorldMatrix().decompose(this._parentScale);
            } else {
                this._parentScale.set(1, 1, 1);
            }
        } else {
            this._world.copyFrom(Matrix.IdentityReadOnly);
            this.worldPosition.setAll(0);
            this.worldRotation.set(0, 0, 0, 1);
            this._lossyScale.setAll(1);
            this._spawnScale.setAll(1);
            this._scaleFactor.setAll(1);
            this.systemScale.setAll(1);
            this._parentScale.setAll(1);
        }
        this._world.invertToRef(this._worldInverse);
        Quaternion.InverseToRef(this.worldRotation, this._worldRotationInverse);
        Matrix.ComposeToRef(Vector3.OneReadOnly, this.worldRotation, this.worldPosition, this._ft);
        const sh = this.data.shape;
        EulerUnity(sh.rotation[0], sh.rotation[1], sh.rotation[2], Q2);
        Matrix.ComposeToRef(V1.set(sh.scale[0], sh.scale[1], sh.scale[2]), Q2, V2.set(sh.position[0], sh.position[1], sh.position[2]), this._shapeMatrix);
        this._shapeMatrix.invertToRef(this._shapeMatrixInverse);
    }

    private _scaleIsOne(s: Vector3) {
        return s.x === 1 && s.y === 1 && s.z === 1;
    }

    private _scaleUsable(s: Vector3) {
        return !this._scaleIsOne(s) && !!s.x && !!s.y && !!s.z;
    }

    // ------------------------------------------------------------------ play / stop

    /** Play (Unity ParticleSystem.Play on this system). */
    public play() {
        const restart = !this._paused;
        this._readTransform();
        if (restart) {
            // Luna Particle Patch "randomSeed": a new seed on every Play (auto seed) or the fixed one again.
            const main = this.data.main;
            this._noiseSeed = main.useAutoRandomSeed ? RandomSeedValue() : main.randomSeed;
            this._random.setSeed(this._noiseSeed);
            this._distancePosition = this.worldPosition.clone();
            this._distance = 0;
            this._velocityPrevious.copyFrom(this.worldPosition);
            this._currentVelocity.setAll(0);
            this._delay32 = undefined;
            this._resetClocks();
            this._linkLeft = LINKED_COUNT;
            this._linkCall = -1;
            this._noiseScrollValue = 0;
            this._instances.length = 0;
        }
        // Luna's play.
        if (this._paused) {
            this._paused = false;
        } else {
            this._shouldEmit = true;
            this.lifetime = 0;
            this._delayTimer = 0;
            this._playTime = 0;
            this.count = 0;
            this._lastSpawnTimeRate = 0;
            if (this.data.main.prewarm) {
                this._prewarm();
            }
        }
        if (restart) {
            // Luna waits for the minimum delay; start the timer so the wait is a random delay.
            const delay = this._startDelay;
            if (delay.isRandom) {
                this._delayTimer = delay.evaluate(0, 0) - delay.evaluate(0, Math.random());
            }
        }
    }

    /** Stop emitting (particles live on). */
    public stop() {
        this._shouldEmit = false;
    }

    private _resetClocks() {
        this._play32 = 0;
        this._loop32 = 0;
        for (const b of this._bursts) {
            b.next = undefined;
        }
    }

    /** Prewarm: the longest start lifetime in 1/30 s steps, looping systems only (Luna Particle Patch "prewarm"). */
    private _prewarm() {
        const main = this.data.main;
        if (!main.loop) {
            return;
        }
        const speed = main.simulationSpeed > 0 ? main.simulationSpeed : 1;
        const total = this._startLifetime.maximum();
        if (!(total > 0)) {
            return;
        }
        for (let done = 0; done < total - 1e-9; ) {
            const step = Math.min(total - done, 1 / 30);
            this.update(step / speed / (this._host.timeScale || 1), this._frame);
            done += step;
        }
        const e = this.data.emission;
        if (e.enabled && this._shouldEmit && this.count < this._maxParticles) {
            const rate = this.emissionRate.evaluate(this.lifePart, 0);
            if (rate > 0 && this._lastSpawnTimeRate + 1 / rate <= this._play32 + 1e-5) {
                this._lastSpawnTimeRate += 1 / rate;
                this._createParticle(1e-9);
            }
        }
    }

    // ------------------------------------------------------------------ update

    /**
     * One frame.
     * @param rawDt the unscaled frame time, seconds
     * @param frame the frame number
     */
    public update(rawDt: number, frame: number) {
        this._frame = frame;
        this._readTransform();
        if (this.driver && this.driver._subs) {
            this._driveSubEmitter(rawDt);
        }
        // Start delay in float32, strictly past it (Luna Particle Patch "startDelay" / "frameTiming").
        const delay = this._startDelay.evaluate(0, 0);
        if (this.isActive && !this._paused && this._delayTimer < delay) {
            const speed = this._frameScale();
            if (speed > 0) {
                const t32 = fround((this._delay32 === undefined ? fround(this._delayTimer) : this._delay32) + fround(rawDt * speed));
                this._delay32 = t32;
                if (!(t32 > fround(delay))) {
                    this._delayTimer = Math.min(t32, delay * (1 - 1e-12));
                    return;
                }
                this._delayTimer = delay;
                this._resetClocks();
                this._lunaUpdate(Math.max((t32 - fround(delay)) / speed, 1e-9));
                return;
            }
        }
        this._lunaUpdate(rawDt);
    }

    private _lunaUpdate(dt: number) {
        if (!this.isActive || this._paused) {
            return;
        }
        const main = this.data.main;
        const i = dt * this._frameScale();
        if (this._delayTimer < this._startDelay.evaluate(0, 0)) {
            this._delayTimer += i;
            return;
        }
        this.lifetime += i;
        this._playTime += i;
        if (this.lifetime > main.duration) {
            if (main.loop) {
                this.lifetime -= main.duration;
            } else {
                this._shouldEmit = false;
            }
        }
        // Emitter velocity: (position - previous) / raw dt.
        if (dt > 0) {
            this._currentVelocity.copyFrom(this.worldPosition).subtractInPlace(this._velocityPrevious).scaleInPlace(1 / dt);
        }
        this._velocityPrevious.copyFrom(this.worldPosition);
        this._cleanup(dt);
        if (this._shouldEmit && this.data.emission.enabled) {
            this._emissionUpdate(i);
        }
        this._updateParticles(i);
    }

    // ------------------------------------------------------------------ death

    private _diesThisFrame(age: number, dt: number, life: number) {
        // Luna Particle Patch "deathEdge": the float32 age reaches the lifetime.
        return fround(age + dt) >= life;
    }

    private _cleanup(rawDt: number) {
        // Luna Particle Patch "scaledTime": the scaled frame time.
        const dt = rawDt * this._frameScale();
        const main = this.data.main;
        const elapsed = this.elapsed;
        const lifetime = this.lifetimes;
        const ring = main.ringBufferMode;
        if (ring) {
            // Ring buffer: particles never die; Pause holds the end of their life, Loop repeats the loop range.
            const start = main.ringBufferLoopRange[0] || 0;
            const end = main.ringBufferLoopRange[1] === undefined ? 1 : main.ringBufferLoopRange[1];
            for (let u = 0; u < this.count; u++) {
                const life = lifetime[u];
                if (ring === RING_LOOP && end > start) {
                    while (elapsed[u] + dt > end * life) {
                        elapsed[u] -= (end - start) * life;
                    }
                } else if (elapsed[u] + dt >= life) {
                    elapsed[u] = Math.max(0, life - dt * 1.0001);
                }
            }
        }
        const subs = this._subs;
        if (subs && !ring) {
            for (const link of subs) {
                if (link.type !== SUB_DEATH) {
                    continue;
                }
                for (let u = 0; u < this.count; u++) {
                    if (this._diesThisFrame(elapsed[u], dt, lifetime[u])) {
                        this._startSubInstance(link, u, false, true);
                    }
                }
            }
        }
        for (let r = this.count - 1; r >= 0; --r) {
            if (this._diesThisFrame(elapsed[r], dt, lifetime[r])) {
                this._release(r);
            }
        }
    }

    // ------------------------------------------------------------------ emission

    private _emissionUpdate(dt: number) {
        // A sub emitter emits only from its parent's particles.
        if (this.driver && this.driver._subs) {
            return;
        }
        const ring = !!this.data.main.ringBufferMode;
        const max = ring ? this._maxParticles + 100000 : this._maxParticles;
        this._emitterCalls++;
        this._emitting = true;
        try {
            this._emit(dt, max);
        } finally {
            this._emitting = false;
        }
        if (ring) {
            this._ringOldest(this._maxParticles);
        }
    }

    private _emit(dt: number, max: number) {
        const life = this.lifePart;
        const main = this.data.main;
        const emission = this.data.emission;
        // Clocks in float32 (Luna Particle Patch "frameTiming").
        const step = fround(dt);
        this._play32 = fround(this._play32 + step);
        this._loop32 = fround(this._loop32 + step);
        const duration = fround(main.duration);
        if (main.loop && duration > 0 && this._loop32 > duration) {
            this._loop32 = fround(this._loop32 - duration);
            for (const b of this._bursts) {
                b.next = undefined;
            }
        }
        const ages = this._burstAges;
        ages.length = 0;
        let burstCount = 0;
        for (let b = 0; b < this._bursts.length; b++) {
            const state = this._bursts[b];
            const burst = emission.bursts[b];
            if (state.next === undefined) {
                state.next = burst.time;
                state.left = burst.cycleCount > 0 ? burst.cycleCount : Infinity;
            }
            // At most one cycle per frame; fires once the loop time reaches it.
            if (state.left > 0 && this._loop32 >= fround(state.next)) {
                if (!(burst.probability < 1) || Math.random() < burst.probability) {
                    const curve = this._burstCounts[b];
                    const n = curve.isRandom ? Math.round(curve.evaluate(life, Math.random())) : curve.evaluate(life, 0);
                    // Born at the burst time.
                    const age = this._loop32 - fround(state.next);
                    for (let k = 0; k < n; k++) {
                        ages.push(age);
                    }
                    burstCount += n;
                }
                state.next += burst.repeatInterval > 0 ? burst.repeatInterval : Infinity;
                state.left--;
            }
        }

        // Rate over distance: from where the system was at Play; particles where the emitter crossed each unit.
        let path: Nullable<{ from: Vector3; to: Vector3; before: number; added: number; dt: number }> = null;
        const position = this.worldPosition.clone();
        const from = this._distancePosition;
        const moved = from ? Vector3.Distance(position, from) : 0;
        this._distancePosition = position;
        if (moved > 0 && from) {
            const rod = this._rateOverDistance;
            const added = rod.evaluate(life, rod.isRandom ? Math.random() : 0) * moved;
            path = { from, to: position, before: this._distance, added, dt };
            this._distance = path.before + added;
        }

        this._accumulator += burstCount;
        const playTime = this._play32;
        if (max <= this.count) {
            this._lastSpawnTimeRate = playTime;
            return;
        }
        const spawn = Math.min(Math.floor(this._accumulator), max - this.count);
        if (spawn > 0) {
            this._accumulator -= spawn;
        }
        const slots = Math.min(Math.floor(burstCount), spawn);
        try {
            for (let i = 0; i < spawn; ++i) {
                this._burstSlot = i < slots ? [i, slots] : null;
                this._createParticle(i < ages.length ? Math.max(ages[i], 1e-9) : 0, max);
            }
        } finally {
            this._burstSlot = null;
        }
        if (path) {
            this._emitAlongPath(path, max);
        }

        // Rate over time: due on the grid base + k / rate in float32, strictly past (Luna Particle Patch "rateGrid").
        const rateCurve = this.emissionRate;
        const rate = rateCurve.evaluate(life, rateCurve.isRandom ? Math.random() : 0);
        const step32 = fround(1 / rate);
        if (this._rateLast !== this._lastSpawnTimeRate || this._rateStep !== step32) {
            this._rateBase = this._lastSpawnTimeRate;
            this._rateK = 0;
            this._rateStep = step32;
        }
        let due = fround(this._rateBase + fround((this._rateK + 1) * step32));
        while (due < playTime) {
            if (max <= this.count) {
                this._lastSpawnTimeRate += dt;
                return;
            }
            const offset = playTime - due;
            this._lastSpawnTimeRate = this._rateLast = due;
            this._rateK++;
            this._createParticle(offset, max);
            due = fround(this._rateBase + fround((this._rateK + 1) * step32));
        }
    }

    private _emitAlongPath(path: { from: Vector3; to: Vector3; before: number; added: number; dt: number }, max: number) {
        let whole = Math.floor(this._distance + DISTANCE_EPS) - Math.floor(path.before + DISTANCE_EPS);
        if (whole <= 0) {
            return;
        }
        whole = Math.min(whole, max - this.count);
        const world = this.data.main.simulationSpace === WORLD;
        for (let k = 1; k <= whole; k++) {
            const crossed = Math.floor(path.before + DISTANCE_EPS) + k;
            const f = Math.min(1, Math.max(0, (crossed - path.before) / path.added));
            const before = this.count;
            this._createParticle(Math.max((1 - f) * path.dt, 1e-9), max);
            if (this.count <= before) {
                break;
            }
            V1.copyFrom(path.from).subtractInPlace(path.to).scaleInPlace(1 - f);
            if (!world) {
                V1.applyRotationQuaternionInPlace(this._worldRotationInverse);
            }
            const h = 3 * (this.count - 1);
            this.position[h] += V1.x;
            this.position[h + 1] += V1.y;
            this.position[h + 2] += V1.z;
        }
        this._distance -= whole;
    }

    private _ringOldest(max: number) {
        while (this.count > max) {
            let oldest = 0;
            for (let u = 1; u < this.count; u++) {
                if (this.born[u] < this.born[oldest]) {
                    oldest = u;
                }
            }
            this._release(oldest);
        }
    }

    /**
     * Unity ParticleSystem.Emit(count).
     * @param count particles
     */
    public emit(count: number) {
        const max = this._maxParticles;
        count = Math.min(count, max - this.count);
        for (let i = 0; i < count; i++) {
            this._createParticle(0, max);
        }
    }

    // ------------------------------------------------------------------ spawn

    private _shapeDraw(k: number) {
        const link = this._link;
        const v = link ? link[k] : undefined;
        return v === undefined ? this._random.nextFloat() : v;
    }

    private _randomAxis(axis: Vector3) {
        const r = this._random;
        return axis.set(r.nextFloat() - 0.5, r.nextFloat() - 0.5, 0).normalize();
    }

    /** Shape sample into position / direction / axis (shape space, +Z forward). */
    private _sampleShape(position: Vector3, direction: Vector3, axis: Vector3) {
        const shape = this.data.shape;
        const random = this._random;
        const type = shape.shapeType;
        const afterArc = shape.arcMode === ARC_RANDOM ? 1 : 0;
        switch (type) {
            case 4:
            case 8: {
                // Cone / cone volume: radius uniform over the area, tan(theta) = (r / R) tan(angle).
                const arc = this._arc.next() * shape.arc * DEG;
                position.set(Math.cos(arc), Math.sin(arc), 0);
                const th = shape.radiusThickness;
                const fraction = Math.sqrt(1 - th + th * this._shapeDraw(afterArc));
                const spread = fraction * Math.tan(shape.angle * DEG);
                if (spread === 0) {
                    direction.set(0, 0, 1);
                } else {
                    direction.set(position.x, position.y, 1 / spread).normalize();
                }
                position.scaleInPlace(fraction * shape.radius);
                if (type === 8) {
                    position.addInPlace(V5.copyFrom(direction).scaleInPlace(shape.length * random.nextFloat()));
                }
                this._randomAxis(axis);
                return;
            }
            case 0:
            case 2:
            case 10: {
                // Sphere / hemisphere: uniform direction, radius by cube root; circle: radius by square root.
                const arc = this._arc.next() * shape.arc * DEG;
                const th = shape.radiusThickness;
                let fraction: number;
                if (type === 10) {
                    position.set(Math.cos(arc), Math.sin(arc), 0);
                    fraction = Math.sqrt(1 - th + th * random.nextFloat());
                } else {
                    const v = this._shapeDraw(afterArc);
                    const z = type === 2 ? 1 - v : 1 - 2 * v;
                    const ring = Math.sqrt(Math.max(0, 1 - z * z));
                    position.set(ring * Math.cos(arc), ring * Math.sin(arc), z);
                    fraction = Math.cbrt(1 - th + th * this._shapeDraw(afterArc + 1));
                }
                direction.copyFrom(position);
                position.scaleInPlace(fraction * shape.radius);
                if (type === 10) {
                    axis.set(0, 1, 0);
                } else {
                    this._randomAxis(axis);
                }
                return;
            }
            case 17: {
                // Donut.
                const arc = this._arc.next() * shape.arc * DEG;
                const minor = 360 * random.nextFloat() * DEG;
                const th = shape.radiusThickness;
                const o = Math.sqrt(1 - th + th * random.nextFloat()) * shape.donutRadius;
                const R = shape.radius;
                const ring = R + o * Math.cos(minor);
                position.set(ring * Math.cos(arc), ring * Math.sin(arc), o * Math.sin(minor));
                direction.set(position.x - R * Math.cos(arc), position.y - R * Math.sin(arc), position.z);
                this._randomAxis(axis);
                return;
            }
            case 15:
            case 16: {
                position.set(random.nextFloat() - 0.5, random.nextFloat() - 0.5, random.nextFloat() - 0.5);
                if (type === 15) {
                    const c = random.nextInteger() % 3;
                    const value = Math.round(random.nextFloat()) - 0.5;
                    if (c === 0) {
                        position.x = value;
                    } else if (c === 1) {
                        position.y = value;
                    } else {
                        position.z = value;
                    }
                } else {
                    const keep = Math.floor(3 * random.nextFloat());
                    if (keep !== 0) {
                        position.x = Math.round(random.nextFloat()) - 0.5;
                    }
                    if (keep !== 1) {
                        position.y = Math.round(random.nextFloat()) - 0.5;
                    }
                    if (keep !== 2) {
                        position.z = Math.round(random.nextFloat()) - 0.5;
                    }
                }
                direction.set(0, 0, 1);
                this._randomAxis(axis);
                // Box Shell / Edge thickness: each axis pulled from the - corner (Luna Particle Patch "boxThickness").
                const t = shape.boxThickness;
                if (t && (t[0] || t[1] || t[2])) {
                    position.x = (position.x + 0.5) * (1 - t[0] * random.nextFloat()) - 0.5;
                    position.y = (position.y + 0.5) * (1 - t[1] * random.nextFloat()) - 0.5;
                    position.z = (position.z + 0.5) * (1 - t[2] * random.nextFloat()) - 0.5;
                }
                return;
            }
            case 18:
                position.set(random.nextFloat() - 0.5, random.nextFloat() - 0.5, 0);
                direction.set(0, 0, 1);
                axis.set(0, 0, 1);
                return;
            case 12:
                position.set(2 * (this._edge.next() - 0.5) * shape.radius, 0, 0);
                direction.set(0, 1, 0);
                axis.set(-1, 0, 0);
                return;
            case 6:
            case 13:
            case 14:
                if (shape.mesh && this._sampleMesh(position, direction, axis)) {
                    return;
                }
                // No readable mesh: Luna keeps the previous sample (see LAST_SHAPE_POSITION).
                position.copyFrom(LAST_SHAPE_POSITION);
                direction.copyFrom(LAST_SHAPE_DIRECTION);
                axis.set(0, 0, 1);
                return;
            default:
                break;
        }
        // Box (and the shapes Luna has no sampler for).
        position.set(random.nextFloat() - 0.5, random.nextFloat() - 0.5, random.nextFloat() - 0.5);
        direction.set(0, 0, 1);
        this._randomAxis(axis);
    }

    private _meshTables: Nullable<{ area: Float64Array; edge: Float64Array; triangles: number }> = null;

    /** Mesh shapes: vertex / edge / triangle, along the normal, plus normal offset (Luna Particle Patch "meshShape"). */
    private _sampleMesh(position: Vector3, direction: Vector3, axis: Vector3): boolean {
        const shape = this.data.shape;
        const mesh = shape.mesh!;
        const v = mesh.positions;
        const nrm = mesh.normals;
        const idx = mesh.indices;
        const vertexCount = Math.floor(v.length / 3);
        if (!vertexCount) {
            return false;
        }
        if (!this._meshTables) {
            const triangles = Math.floor(idx.length / 3);
            const area = new Float64Array(triangles);
            const edge = new Float64Array(3 * triangles);
            let totalArea = 0;
            let totalEdge = 0;
            for (let t = 0; t < triangles; t++) {
                const a = idx[3 * t],
                    b = idx[3 * t + 1],
                    c = idx[3 * t + 2];
                V1.set(v[3 * b] - v[3 * a], v[3 * b + 1] - v[3 * a + 1], v[3 * b + 2] - v[3 * a + 2]);
                V2.set(v[3 * c] - v[3 * a], v[3 * c + 1] - v[3 * a + 1], v[3 * c + 2] - v[3 * a + 2]);
                totalArea += Vector3.CrossToRef(V1, V2, V3).length() / 2;
                area[t] = totalArea;
                V3.set(v[3 * c] - v[3 * b], v[3 * c + 1] - v[3 * b + 1], v[3 * c + 2] - v[3 * b + 2]);
                totalEdge += V1.length();
                edge[3 * t] = totalEdge;
                totalEdge += V3.length();
                edge[3 * t + 1] = totalEdge;
                totalEdge += V2.length();
                edge[3 * t + 2] = totalEdge;
            }
            this._meshTables = { area, edge, triangles };
        }
        const tables = this._meshTables;
        const pick = (table: Float64Array, target: number) => {
            let low = 0;
            let high = table.length - 1;
            while (low < high) {
                const middle = (low + high) >> 1;
                if (table[middle] > target) {
                    high = middle;
                } else {
                    low = middle + 1;
                }
            }
            return low;
        };
        const random = this._random;
        let a: number, b: number, c: number, wa: number, wb: number, wc: number;
        if (shape.meshShapeType === 2 && tables.triangles) {
            const t = pick(tables.area, random.nextFloat() * tables.area[tables.area.length - 1]);
            a = idx[3 * t];
            b = idx[3 * t + 1];
            c = idx[3 * t + 2];
            const r1 = Math.sqrt(random.nextFloat());
            const r2 = random.nextFloat();
            wa = 1 - r1;
            wb = r1 * (1 - r2);
            wc = r1 * r2;
        } else if (shape.meshShapeType === 1 && tables.triangles) {
            const e = pick(tables.edge, random.nextFloat() * tables.edge[tables.edge.length - 1]);
            const corner = e % 3;
            const first = e - corner;
            a = idx[first + corner];
            b = idx[first + ((corner + 1) % 3)];
            c = a;
            wb = random.nextFloat();
            wa = 1 - wb;
            wc = 0;
        } else {
            a = b = c = Math.min(vertexCount - 1, Math.floor(random.nextFloat() * vertexCount));
            wa = 1;
            wb = wc = 0;
        }
        const n = (i: number, k: number) => (nrm && nrm.length > 3 * i + k ? nrm[3 * i + k] : k === 2 ? 1 : 0);
        direction.set(n(a, 0) * wa + n(b, 0) * wb + n(c, 0) * wc, n(a, 1) * wa + n(b, 1) * wb + n(c, 1) * wc, n(a, 2) * wa + n(b, 2) * wb + n(c, 2) * wc);
        if (direction.lengthSquared() > 0) {
            direction.normalize();
        } else {
            direction.set(0, 0, 1);
        }
        const offset = shape.meshNormalOffset || 0;
        position.set(
            v[3 * a] * wa + v[3 * b] * wb + v[3 * c] * wc + direction.x * offset,
            v[3 * a + 1] * wa + v[3 * b + 1] * wb + v[3 * c + 1] * wc + direction.y * offset,
            v[3 * a + 2] * wa + v[3 * b + 2] * wb + v[3 * c + 2] * wc + direction.z * offset
        );
        this._randomAxis(axis);
        return true;
    }

    private readonly _spawnPosition = new Vector3();
    private readonly _spawnDirection = new Vector3();
    private readonly _spawnAxis = new Vector3();
    private readonly _spawnRotation = new Vector3();
    private readonly _coneDirection = new Vector3();
    private readonly _conePosition = new Vector3();
    private readonly _coneAxis = new Vector3();

    /**
     * createParticle(offset) with every wrapper of the patch: linked random, emitter velocity, start frame, flip rotation,
     * ring buffer, birth sub emitters.
     * @param offset the particle's age within this frame (0: a full frame)
     * @param max the particle limit
     * @returns the new particle's index, or -1
     */
    private _createParticle(offset: number, max = this._maxParticles): number {
        // Linked random: the first emission after Play (up to 4 particles) reuses the start lifetime / size randoms.
        let linkLife = -1;
        let linkSize = -1;
        if (this._emitting && this._linkLeft > 0) {
            if (this._linkCall < 0) {
                this._linkCall = this._emitterCalls;
            } else if (this._linkCall !== this._emitterCalls) {
                this._linkLeft = 0;
            }
            if (this._linkLeft > 0) {
                linkLife = Math.random();
                linkSize = Math.random();
                this._link = [undefined, 1 - linkLife, 1 - linkSize];
            }
        }
        let u: number;
        try {
            u = this._lunaCreateParticle(offset, max);
        } finally {
            this._link = null;
        }
        if (u < 0) {
            return u;
        }
        const main = this.data.main;
        const lifePart = this.lifePart;
        if (linkLife >= 0) {
            this._linkLeft--;
            this.lifetimes[u] = this._startLifetime.evaluate(lifePart, linkLife);
            if (!main.startSize3D) {
                const value = this._startSize.evaluate(lifePart, linkSize);
                for (let k = 3 * u; k < 3 * u + 3; k++) {
                    this.size[k] = this.startSize[k] = value;
                }
            }
        }
        // Texture sheet start frame: a random value between the two constants.
        const sheet = this.data.textureSheetAnimation;
        if (sheet.enabled && this._startFrame.isRandom) {
            this.startFrame[u] = this._startFrame.evaluate(lifePart, Math.random()) * this._framesCount();
        }
        // Flip Rotation.
        if (main.flipRotation > 0 && ParticleRandom(this.seed[u], SALT_FLIP_ROTATION) < main.flipRotation) {
            const h = 3 * u;
            this.rotation[h] = -this.rotation[h];
            this.rotation[h + 1] = -this.rotation[h + 1];
            this.rotation[h + 2] = -this.rotation[h + 2];
        }
        this.born[u] = ++this._bornCount;
        if (this._subs) {
            for (const link of this._subs) {
                if (link.type === SUB_BIRTH) {
                    this._startSubInstance(link, u, true, false);
                }
            }
        }
        return u;
    }

    private _framesCount() {
        const sheet = this.data.textureSheetAnimation;
        return sheet.animation === SINGLE_ROW ? sheet.numTilesX : sheet.numTilesX * sheet.numTilesY;
    }

    /** Luna's createParticle with the emitter velocity / start speed fixes and the patched shape samplers. */
    private _lunaCreateParticle(offset: number, max: number): number {
        const main = this.data.main;
        const shape = this.data.shape;
        const world = main.simulationSpace === WORLD;
        // Emitter velocity fixes: no own velocity in Local space / for sub emitters, unscaled in World space.
        const scale = world && this._scaleUsable(this._scaleFactor) ? this._scaleFactor : null;
        const unscaleAll = !!scale && !shape.enabled;
        const inherit = this.data.inheritVelocity;
        const own = this._currentVelocity;
        const adjust = inherit.enabled && (main.simulationSpace === LOCAL || this._parentVelocity || (!!scale && !unscaleAll));
        const savedX = own.x,
            savedY = own.y,
            savedZ = own.z;
        if (adjust) {
            if (!world || this._parentVelocity) {
                own.setAll(0);
            } else {
                own.set(own.x / scale!.x, own.y / scale!.y, own.z / scale!.z);
            }
        }
        let u: number;
        try {
            u = this._spawn(offset, max);
        } finally {
            if (adjust) {
                own.set(savedX, savedY, savedZ);
            }
        }
        if (unscaleAll && u >= 0) {
            const h = 3 * u;
            this.velocity[h] /= scale!.x;
            this.velocity[h + 1] /= scale!.y;
            this.velocity[h + 2] /= scale!.z;
        }
        return u;
    }

    private _spawn(offset: number, max: number): number {
        const u = this._acquire(max);
        if (u < 0) {
            return -1;
        }
        const main = this.data.main;
        const shape = this.data.shape;
        const renderMode = this.data.renderer.renderMode;
        const lifePart = this.lifePart;
        const pos = this._spawnPosition.setAll(0);
        const dir = this._spawnDirection;
        const axis = this._spawnAxis;
        const rot = this._spawnRotation.setAll(0);
        if (shape.enabled) {
            this._sampleShape(pos, dir, axis);
            const random = this._random;
            if (shape.randomPositionAmount > 0) {
                const a = shape.randomPositionAmount;
                pos.x += (random.nextFloat() - 0.5) * a;
                pos.y += (random.nextFloat() - 0.5) * a;
                pos.z += (random.nextFloat() - 0.5) * a;
            }
            if (shape.shapeType === 4) {
                // Luna takes another cone sample as the random direction target.
                this._sampleShape(this._conePosition, this._coneDirection, this._coneAxis);
                this._randomizeDirection(dir, this._coneDirection);
            } else {
                this._randomizeDirection(dir, null);
            }
            LAST_SHAPE_POSITION.copyFrom(pos);
            LAST_SHAPE_DIRECTION.copyFrom(dir);
            Vector3.TransformCoordinatesToRef(pos, this._shapeMatrix, pos);
            Vector3.TransformNormalToRef(dir, this._shapeMatrix, dir);
            if (dir.lengthSquared() > 0) {
                dir.normalize();
            } else {
                dir.set(0, 0, 1);
            }
            const sign = Math.sign(this._startSpeed.evaluate(lifePart, random.nextFloat())) || 1;
            if (shape.sphericalDirectionAmount) {
                V1.set(pos.x - shape.position[0], pos.y - shape.position[1], pos.z - shape.position[2]);
                if (V1.lengthSquared() > 0) {
                    V1.normalize();
                }
                const t = Math.min(1, Math.max(0, shape.sphericalDirectionAmount));
                dir.set(dir.x + (V1.x - dir.x) * t, dir.y + (V1.y - dir.y) * t, dir.z + (V1.z - dir.z) * t);
                if (dir.lengthSquared() > 0) {
                    dir.normalize();
                }
            }
            dir.scaleInPlace(sign);
            if (renderMode !== STRETCH && shape.alignToDirection) {
                Vector3.TransformNormalToRef(V1.copyFrom(dir).scaleInPlace(-1), this._shapeMatrixInverse, V1);
                if (V1.lengthSquared() > 0) {
                    V1.normalize();
                    Quaternion.FromLookDirectionLHToRef(V1, V2.set(0, 1, 0), Q1);
                    Q1.toEulerAnglesToRef(V3);
                    rot.addInPlaceFromFloats(V3.x * RAD2DEG, V3.y * RAD2DEG, V3.z * RAD2DEG);
                }
            }
        } else {
            dir.set(0, 0, 1);
            axis.set(0, 0, 1);
        }
        pos.multiplyInPlace(this._spawnScale);
        if (main.simulationSpace === WORLD) {
            Vector3.TransformCoordinatesToRef(pos, this._ft, pos);
            Vector3.TransformNormalToRef(dir, this._ft, dir);
            if (dir.lengthSquared() > 0) {
                dir.normalize();
            }
        }
        // Start values (Luna's module-wide generator).
        const R = StartRandom;
        if (renderMode !== STRETCH) {
            if (main.startRotation3D) {
                rot.x += this._startRotationX.evaluate(lifePart, R.nextFloat()) * RAD2DEG;
                rot.y += this._startRotationY.evaluate(lifePart, R.nextFloat()) * RAD2DEG;
                rot.z += this._startRotation.evaluate(lifePart, R.nextFloat()) * RAD2DEG;
            } else {
                rot.z += this._startRotation.evaluate(lifePart, R.nextFloat()) * RAD2DEG;
            }
            if (axis.lengthSquared() > 0) {
                axis.normalize();
            }
        }
        let sx: number, sy: number, sz: number;
        if (main.startSize3D) {
            sx = this._startSize.evaluate(lifePart, R.nextFloat());
            sy = this._startSizeY.evaluate(lifePart, R.nextFloat());
            sz = this._startSizeZ.evaluate(lifePart, R.nextFloat());
        } else {
            sx = sy = sz = this._startSize.evaluate(lifePart, R.nextFloat());
        }
        const speed = Math.abs(this._startSpeed.evaluate(lifePart, R.nextFloat()));
        const h = 3 * u;
        const c = 4 * u;
        this.velocity[h] = dir.x * speed;
        this.velocity[h + 1] = dir.y * speed;
        this.velocity[h + 2] = dir.z * speed;
        const inherit = this.data.inheritVelocity;
        if (inherit.enabled && inherit.mode === 0) {
            const k = this._inherit.evaluate(0, R.nextFloat());
            this.velocity[h] += this._currentVelocity.x * k;
            this.velocity[h + 1] += this._currentVelocity.y * k;
            this.velocity[h + 2] += this._currentVelocity.z * k;
        }
        this._startColor.evaluate(lifePart, R.nextFloat(), this.startColor, c);
        this.lifetimes[u] = this._startLifetime.evaluate(lifePart, R.nextFloat());
        this.birthTime[u] = offset;
        const sheet = this.data.textureSheetAnimation;
        if (sheet.enabled) {
            this.startFrame[u] = this._startFrame.evaluate(lifePart, 0) * this._framesCount();
            if (sheet.animation === SINGLE_ROW) {
                this.tileY[u] = sheet.rowMode === 1 ? R.nextInteger() % sheet.numTilesY : sheet.rowIndex;
            } else {
                this.tileY[u] = 0;
            }
        } else {
            this.startFrame[u] = 0;
            this.tileY[u] = 0;
        }
        this.tileX[u] = 0;
        this.position[h] = pos.x;
        this.position[h + 1] = pos.y;
        this.position[h + 2] = pos.z;
        this.rotation[h] = rot.x;
        this.rotation[h + 1] = rot.y;
        this.rotation[h + 2] = rot.z;
        this.axis[h] = axis.x;
        this.axis[h + 1] = axis.y;
        this.axis[h + 2] = axis.z;
        this.size[h] = this.startSize[h] = sx;
        this.size[h + 1] = this.startSize[h + 1] = sy;
        this.size[h + 2] = this.startSize[h + 2] = sz;
        for (let k = 0; k < 4; k++) {
            this.color[c + k] = this.startColor[c + k];
        }
        this.angularVelocity[h] = this.angularVelocity[h + 1] = this.angularVelocity[h + 2] = 0;
        this.animatedVelocity[h] = this.animatedVelocity[h + 1] = this.animatedVelocity[h + 2] = 0;
        this.totalVelocity[h] = this.totalVelocity[h + 1] = this.totalVelocity[h + 2] = 0;
        this.elapsed[u] = 0;
        this.lifeParts[u] = 0;
        this.seed[u] = SeedRandom.nextInteger();
        return u;
    }

    private _randomizeDirection(dir: Vector3, target: Nullable<Vector3>) {
        const amount = this.data.shape.randomDirectionAmount;
        if (!target && !(amount > 0)) {
            return;
        }
        if (target) {
            V4.copyFrom(target);
        } else {
            const r = this._random;
            V4.set(r.nextFloat() - 0.5, r.nextFloat() - 0.5, r.nextFloat() - 0.5);
        }
        if (V4.lengthSquared() > 0) {
            V4.normalize();
        }
        const t = Math.min(1, Math.max(0, amount));
        dir.set(dir.x + (V4.x - dir.x) * t, dir.y + (V4.y - dir.y) * t, dir.z + (V4.z - dir.z) * t);
        if (dir.lengthSquared() > 0) {
            dir.normalize();
        }
    }

    // ------------------------------------------------------------------ per frame

    private _gravity(out: Vector3) {
        const main = this.data.main;
        if (main.gravitySource === 1) {
            // Physics2D.gravity as the adapter wrote it (patch "gravitySource"); Unity's default when missing.
            const g2 = main.gravity2D;
            return g2 ? out.set(+g2[0] || 0, +g2[1] || 0, 0) : out.set(0, -9.81, 0);
        }
        return out.copyFrom(this._host.gravity);
    }

    /** World-space gravity is not scaled by the system's scale (Luna Particle Patch "worldGravity"). */
    private _unscaleWorldGravity(v: Vector3) {
        if (this.data.main.simulationSpace !== WORLD || !this._scaleUsable(this._scaleFactor)) {
            return;
        }
        v.set(v.x / this._scaleFactor.x, v.y / this._scaleFactor.y, v.z / this._scaleFactor.z);
    }

    private _updateParticles(dt: number) {
        const count = this.count;
        if (count === 0) {
            return;
        }
        const data = this.data;
        const main = data.main;
        const local = main.simulationSpace === LOCAL;
        const lifePart = this.lifePart;
        const birth = this.birthTime;
        const elapsed = this.elapsed;
        const lifetime = this.lifetimes;
        const lifeParts = this.lifeParts;
        const velocity = this.velocity;
        const seed = this.seed;
        this._noiseDt = dt;

        // Over-lifetime modules see this frame's age (Luna Particle Patch "lifePart").
        for (let u = 0; u < count; u++) {
            lifeParts[u] = (elapsed[u] + (birth[u] !== 0 ? birth[u] : dt)) / lifetime[u];
        }
        // Gravity step (Luna), from the minimum of a random modifier; the rest per particle (patch "randomRanges").
        const gravity = this._gravity(V1).scaleInPlace(this._gravityModifier.evaluate(lifePart, 0) * dt);
        if (local) {
            Vector3.TransformNormalToRef(gravity, this._worldInverse, gravity);
            if (main.scalingMode === SCALING_LOCAL) {
                gravity.multiplyInPlace(this._parentScale);
            }
        }
        this._unscaleWorldGravity(gravity);
        if (this._gravityModifier.isRandom) {
            const base = this._gravityModifier.evaluate(lifePart, 0);
            const g = this._gravity(V2);
            if (local) {
                Vector3.TransformNormalToRef(g, this._worldInverse, g);
                if (main.scalingMode === SCALING_LOCAL) {
                    g.multiplyInPlace(this._parentScale);
                }
            }
            this._unscaleWorldGravity(g);
            for (let u = 0; u < count; u++) {
                const step = birth[u] !== 0 ? birth[u] : dt;
                const extra = (this._gravityModifier.evaluate(lifePart, ParticleRandom(seed[u], SALT_GRAVITY)) - base) * step;
                const h = 3 * u;
                velocity[h] += g.x * extra;
                velocity[h + 1] += g.y * extra;
                velocity[h + 2] += g.z * extra;
            }
        }

        const animated = this.animatedVelocity;
        const color = this.color;
        const startColor = this.startColor;
        const stepTime = this.stepTime;
        for (let u = 0; u < count; u++) {
            const h = 3 * u;
            animated[h] = animated[h + 1] = animated[h + 2] = 0;
            stepTime[u] = birth[u] || dt;
            birth[u] = 0;
            velocity[h] += gravity.x;
            velocity[h + 1] += gravity.y;
            velocity[h + 2] += gravity.z;
            for (let k = 4 * u; k < 4 * u + 4; k++) {
                color[k] = startColor[k];
            }
        }
        if (data.sizeBySpeed.enabled || data.sizeOverLifetime.enabled || data.noise.enabled) {
            this.size.set(this.startSize.subarray(0, 3 * count));
        }
        const rotationOn = data.rotationOverLifetime.enabled || data.rotationBySpeed.enabled;
        if (rotationOn) {
            this.angularVelocity.fill(0, 0, 3 * count);
        }

        if (data.inheritVelocity.enabled && data.inheritVelocity.mode === 1) {
            this._inheritCurrent();
        }
        if (data.forceOverLifetime.enabled) {
            this._forceOverLifetime();
        }
        if (data.velocityOverLifetime.enabled) {
            this._velocityOverLifetime();
        }
        if (data.colorOverLifetime.enabled) {
            this._colorOverLifetimeModule();
        }
        if (data.colorBySpeed.enabled) {
            this._colorBySpeedModule();
        }
        if (data.rotationOverLifetime.enabled) {
            this._flipAngular(() => this._rotationOverLifetimeModule());
        }
        if (data.rotationBySpeed.enabled) {
            this._flipAngular(() => this._rotationBySpeedModule());
        }
        if (data.sizeOverLifetime.enabled) {
            this._sizeOverLifetimeModule();
        }
        if (data.sizeBySpeed.enabled) {
            this._sizeBySpeedModule();
        }
        if (data.textureSheetAnimation.enabled) {
            this._textureSheetModule();
        }
        if (data.noise.enabled) {
            this._noiseModule(rotationOn);
        }
        if (data.limitVelocityOverLifetime.enabled) {
            this._limitVelocityModule();
        }

        // Integration.
        const position = this.position;
        const total = this.totalVelocity;
        const rotation = this.rotation;
        const angular = this.angularVelocity;
        const sf = this._scaleFactor;
        const velocityOn = data.velocityOverLifetime.enabled;
        for (let u = 0; u < count; u++) {
            const h = 3 * u;
            const sm = velocityOn ? this._speedModifier.evaluate(lifeParts[u], StartRandom.nextFloat()) : 1;
            total[h] = (velocity[h] + animated[h]) * sm * sf.x;
            total[h + 1] = (velocity[h + 1] + animated[h + 1]) * sm * sf.y;
            total[h + 2] = (velocity[h + 2] + animated[h + 2]) * sm * sf.z;
            const s = stepTime[u];
            position[h] += total[h] * s;
            position[h + 1] += total[h + 1] * s;
            position[h + 2] += total[h + 2] * s;
            rotation[h] += angular[h] * s;
            rotation[h + 1] += angular[h + 1] * s;
            rotation[h + 2] += angular[h + 2] * s;
            elapsed[u] += s;
            lifeParts[u] = elapsed[u] / lifetime[u];
        }
    }

    private _inheritCurrent() {
        if (this.data.main.simulationSpace !== WORLD) {
            return;
        }
        const v = this._currentVelocity;
        for (let u = 0; u < this.count; u++) {
            ModuleRandom.setSeed(this.seed[u]);
            const k = this._inherit.evaluate(this.lifeParts[u], ModuleRandom.nextFloat());
            const h = 3 * u;
            this.animatedVelocity[h] += v.x * k;
            this.animatedVelocity[h + 1] += v.y * k;
            this.animatedVelocity[h + 2] += v.z * k;
        }
    }

    private _forceOverLifetime() {
        const f = this.data.forceOverLifetime;
        for (let u = 0; u < this.count; u++) {
            ModuleRandom.setSeed(f.randomized ? this._random.nextInteger() : this.seed[u]);
            const life = this.lifeParts[u];
            V1.set(this._force[0].evaluate(life, ModuleRandom.nextFloat()), this._force[1].evaluate(life, ModuleRandom.nextFloat()), this._force[2].evaluate(life, ModuleRandom.nextFloat()));
            if (f.space === WORLD) {
                Vector3.TransformNormalToRef(V1, this._worldInverse, V1);
            }
            const h = 3 * u;
            const s = this.stepTime[u];
            this.velocity[h] += V1.x * s;
            this.velocity[h + 1] += V1.y * s;
            this.velocity[h + 2] += V1.z * s;
        }
    }

    private _velocityOverLifetime() {
        const v = this.data.velocityOverLifetime;
        const shape = this.data.shape;
        const cx = shape.enabled ? shape.position[0] : 0;
        const cy = shape.enabled ? shape.position[1] : 0;
        const cz = shape.enabled ? shape.position[2] : 0;
        // Orbits rotate the unscaled position in a scaled Local system (Luna Particle Patch "orbitalScale").
        const sf = this._scaleFactor;
        const unscale = this.data.main.simulationSpace === LOCAL && this._scaleUsable(sf);
        const position = this.position;
        const animated = this.animatedVelocity;
        for (let u = 0; u < this.count; u++) {
            const h = 3 * u;
            const life = this.lifeParts[u];
            const dt = this.stepTime[u];
            ModuleRandom.setSeed(this.seed[u]);
            const px = unscale ? position[h] / sf.x : position[h];
            const py = unscale ? position[h + 1] / sf.y : position[h + 1];
            const pz = unscale ? position[h + 2] / sf.z : position[h + 2];
            const ox = this._orbital[0].evaluate(life, ModuleRandom.nextFloat());
            const oy = this._orbital[1].evaluate(life, ModuleRandom.nextFloat());
            const oz = this._orbital[2].evaluate(life, ModuleRandom.nextFloat());
            if (ox || oy || oz) {
                const fx = this._orbitalOffset[0].evaluate(life, ModuleRandom.nextFloat());
                const fy = this._orbitalOffset[1].evaluate(life, ModuleRandom.nextFloat());
                const fz = this._orbitalOffset[2].evaluate(life, ModuleRandom.nextFloat());
                if (dt > EPSILON) {
                    V1.set(px - fx, py - fy, pz - fz);
                    // R = Rx · Ry · Rz.
                    Matrix.RotationXToRef(ox * dt, M1);
                    const ry = Matrix.RotationY(oy * dt);
                    const rz = Matrix.RotationZ(oz * dt);
                    // Babylon multiplies row vectors: v · Rz · Ry · Rx is Rx · Ry · Rz applied to a column vector.
                    rz.multiplyToRef(ry, ry);
                    ry.multiplyToRef(M1, M1);
                    Vector3.TransformNormalToRef(V1, M1, V2);
                    animated[h] += (V2.x - V1.x) / dt;
                    animated[h + 1] += (V2.y - V1.y) / dt;
                    animated[h + 2] += (V2.z - V1.z) / dt;
                }
            }
            V3.set(this._vel[0].evaluate(life, ModuleRandom.nextFloat()), this._vel[1].evaluate(life, ModuleRandom.nextFloat()), this._vel[2].evaluate(life, ModuleRandom.nextFloat()));
            if (v.space === WORLD) {
                Vector3.TransformNormalToRef(V3, this._worldInverse, V3);
            }
            const radial = this._radial.evaluate(life, ModuleRandom.nextFloat());
            if (radial) {
                V4.set(px - cx, py - cy, pz - cz);
                if (V4.lengthSquared() > 0) {
                    V4.normalize();
                }
                V3.addInPlace(V4.scaleInPlace(radial));
            }
            animated[h] += V3.x;
            animated[h + 1] += V3.y;
            animated[h + 2] += V3.z;
        }
    }

    private _colorOverLifetimeModule() {
        const g = this._colorOverLifetime;
        const tmp = [0, 0, 0, 0];
        for (let u = 0; u < this.count; u++) {
            ModuleRandom.setSeed(this.seed[u]);
            g.evaluate(this.lifeParts[u], g.isRandom ? ModuleRandom.nextFloat() : 0, tmp, 0);
            const c = 4 * u;
            for (let k = 0; k < 4; k++) {
                this.color[c + k] *= tmp[k];
            }
        }
    }

    private _speedOf(u: number) {
        const h = 3 * u;
        const x = this.velocity[h] + this.animatedVelocity[h];
        const y = this.velocity[h + 1] + this.animatedVelocity[h + 1];
        const z = this.velocity[h + 2] + this.animatedVelocity[h + 2];
        return Math.sqrt(x * x + y * y + z * z);
    }

    private _colorBySpeedModule() {
        const range = this.data.colorBySpeed.range;
        if (range[0] > range[1]) {
            const s = range[0];
            range[0] = range[1];
            range[1] = s;
        }
        const g = this._colorBySpeed;
        const tmp = [0, 0, 0, 0];
        for (let u = 0; u < this.count; u++) {
            const spd = this._speedOf(u);
            const t = spd > range[1] ? 1 : spd < range[0] ? 0 : (spd - range[0]) / (range[1] - range[0]);
            ModuleRandom.setSeed(this.seed[u]);
            g.evaluate(t, g.isRandom ? ModuleRandom.nextFloat() : 0, tmp, 0);
            const c = 4 * u;
            for (let k = 0; k < 4; k++) {
                this.color[c + k] *= tmp[k];
            }
        }
    }

    /** Flip Rotation: the share of particles that turn the other way, for an angular module (Luna Particle Patch). */
    private _flipAngular(run: () => void) {
        const share = this.data.main.flipRotation;
        if (!(share > 0)) {
            run();
            return;
        }
        const n = 3 * this.count;
        const before = this.angularVelocity.slice(0, n);
        run();
        for (let u = 0; u < this.count; u++) {
            if (!(ParticleRandom(this.seed[u], SALT_FLIP_ROTATION) < share)) {
                continue;
            }
            const h = 3 * u;
            for (let k = 0; k < 3; k++) {
                this.angularVelocity[h + k] = 2 * before[h + k] - this.angularVelocity[h + k];
            }
        }
    }

    private _rotationOverLifetimeModule() {
        const separate = this.data.rotationOverLifetime.separateAxes;
        const c = this._rotationOverLifetime;
        for (let u = 0; u < this.count; u++) {
            ModuleRandom.setSeed(this.seed[u]);
            const life = this.lifeParts[u];
            const h = 3 * u;
            if (separate) {
                this.angularVelocity[h] += c[0].evaluate(life, ModuleRandom.nextFloat()) * RAD2DEG;
                this.angularVelocity[h + 1] += c[1].evaluate(life, ModuleRandom.nextFloat()) * RAD2DEG;
            }
            this.angularVelocity[h + 2] += c[2].evaluate(life, ModuleRandom.nextFloat()) * RAD2DEG;
        }
    }

    private _rotationBySpeedModule() {
        const m = this.data.rotationBySpeed;
        const c = this._rotationBySpeed;
        const constant = c[0].mode === 0 || c[0].mode === 3;
        const range = m.range;
        for (let u = 0; u < this.count; u++) {
            ModuleRandom.setSeed(this.seed[u]);
            let t = 0;
            if (!constant) {
                const spd = this._speedOf(u);
                t = range[1] > range[0] ? Math.min(1, Math.max(0, (spd - range[0]) / (range[1] - range[0]))) : 0;
            }
            const h = 3 * u;
            if (m.separateAxes) {
                this.angularVelocity[h] += c[0].evaluate(t, ModuleRandom.nextFloat()) * RAD2DEG;
                this.angularVelocity[h + 1] += c[1].evaluate(t, ModuleRandom.nextFloat()) * RAD2DEG;
            }
            this.angularVelocity[h + 2] += c[2].evaluate(t, ModuleRandom.nextFloat()) * RAD2DEG;
        }
    }

    private _sizeOverLifetimeModule() {
        const separate = this.data.sizeOverLifetime.separateAxes;
        const c = this._sizeOverLifetime;
        const random = this._random;
        for (let u = 0; u < this.count; u++) {
            random.setSeed(this.seed[u]);
            const life = this.lifeParts[u];
            const h = 3 * u;
            if (separate) {
                this.size[h] *= c[0].evaluate(life, random.nextFloat());
                this.size[h + 1] *= c[1].evaluate(life, random.nextFloat());
                this.size[h + 2] *= c[2].evaluate(life, random.nextFloat());
            } else {
                const f = c[0].evaluate(life, random.nextFloat());
                this.size[h] *= f;
                this.size[h + 1] *= f;
                this.size[h + 2] *= f;
            }
        }
    }

    private _sizeBySpeedModule() {
        const m = this.data.sizeBySpeed;
        const range = m.range;
        if (range[0] > range[1]) {
            const s = range[0];
            range[0] = range[1];
            range[1] = s;
        }
        const c = this._sizeBySpeed;
        const random = this._random;
        for (let u = 0; u < this.count; u++) {
            random.setSeed(this.seed[u]);
            const spd = this._speedOf(u);
            const t = spd > range[1] ? 1 : spd < range[0] ? 0 : (spd - range[0]) / (range[1] - range[0]);
            const h = 3 * u;
            if (m.separateAxes) {
                this.size[h] *= c[0].evaluate(t, random.nextFloat());
                this.size[h + 1] *= c[1].evaluate(t, random.nextFloat());
                this.size[h + 2] *= c[2].evaluate(t, random.nextFloat());
            } else {
                const f = c[0].evaluate(t, random.nextFloat());
                this.size[h] *= f;
                this.size[h + 1] *= f;
                this.size[h + 2] *= f;
            }
        }
    }

    private _textureSheetModule() {
        const sheet = this.data.textureSheetAnimation;
        if (sheet.mode === 1 && sheet.sprites && sheet.sprites.length) {
            // Luna's processSpriteMode: frame over time picks one of the sprites.
            const n = sheet.sprites.length;
            const random = this._random;
            for (let u = 0; u < this.count; u++) {
                random.setSeed(this.seed[u]);
                const frame = Math.floor((this._frameOverTime.evaluate(this.lifeParts[u], random.nextFloat()) * n * sheet.cycleCount + this.startFrame[u]) % n);
                this.tileX[u] = frame < 0 ? 0 : frame >= n ? n - 1 : frame;
            }
            return;
        }
        if (sheet.mode !== 0) {
            return;
        }
        const nx = sheet.numTilesX;
        const tiles = nx * sheet.numTilesY;
        const frames = this._framesCount();
        const random = this._random;
        for (let u = 0; u < this.count; u++) {
            let frame: number;
            if (sheet.timeMode === SHEET_FPS) {
                frame = (Math.floor(this.elapsed[u] * sheet.fps) + this.startFrame[u]) % frames;
            } else if (sheet.timeMode === SHEET_SPEED) {
                const low = sheet.speedRange[0] || 0;
                const high = sheet.speedRange[1] || 1;
                const t = high > low ? (this._speedOf(u) - low) / (high - low) : 0;
                frame = (Math.floor((t < 0 ? 0 : t > 1 ? 1 : t) * frames * 0.9999) + this.startFrame[u]) % frames;
            } else {
                random.setSeed(this.seed[u]);
                frame = Math.floor(this._frameOverTime.evaluate(this.lifeParts[u], random.nextFloat()) * frames * sheet.cycleCount) + this.startFrame[u];
            }
            if (sheet.animation !== SINGLE_ROW) {
                frame %= tiles;
                this.tileY[u] = Math.floor(frame / nx);
            }
            this.tileX[u] = frame % nx;
        }
    }

    private _noiseDt = 0;

    /** 3D noise at the particle position, added as velocity (Luna Particle Patch "noise"). */
    private _noiseModule(rotationOn: boolean) {
        const n = this.data.noise;
        const random = this._noiseRandom;
        const frequency = n.frequency;
        const octaves = Math.max(1, n.octaveCount | 0);
        const separate = n.separateAxes;
        this._noiseScrollValue += this._noiseDt * this._noiseScroll.evaluate(this.lifePart, 0.5);
        const scroll = this._noiseScrollValue;
        const curl = n.quality !== 0 && n.quality !== 1;
        const speed = ((curl ? NOISE_SPEED_HIGH : n.quality === 0 ? NOISE_SPEED_LOW : NOISE_SPEED_MEDIUM) / 0.5) * (n.damping ? 1 : frequency);
        const offset = this._noiseSeed ? ParticleRandom(this._noiseSeed, SALT_NOISE) * 1000 : 0;
        const sf = this._scaleFactor;
        const scaled = this.data.main.simulationSpace !== WORLD;
        const sx = scaled && sf.x ? sf.x : 1;
        const sy = scaled && sf.y ? sf.y : 1;
        const sz = scaled && sf.z ? sf.z : 1;
        for (let u = 0; u < this.count; u++) {
            const h = 3 * u;
            const life = this.lifeParts[u];
            random.setSeed(this.seed[u]);
            const strengthX = this._noiseStrength[0].evaluate(life, random.nextFloat());
            const strengthY = separate ? this._noiseStrength[1].evaluate(life, random.nextFloat()) : strengthX;
            const strengthZ = separate ? this._noiseStrength[2].evaluate(life, random.nextFloat()) : strengthX;
            const amount = this._noisePosition.evaluate(life, random.nextFloat());
            const rotationAmount = this._noiseRotation.evaluate(life, random.nextFloat());
            const sizeAmount = this._noiseSize.evaluate(life, random.nextFloat());
            const x = (this.position[h] / sx) * frequency + scroll + offset;
            const y = (this.position[h + 1] / sy) * frequency + scroll + offset;
            const z = (this.position[h + 2] / sz) * frequency + scroll + offset;
            let nx: number, ny: number, nz: number;
            if (curl) {
                CurlOctaves(x, y, z, octaves, n.octaveMultiplier, n.octaveScale, NOISE_OUT);
                nx = NOISE_OUT[0];
                ny = NOISE_OUT[1];
                nz = NOISE_OUT[2];
            } else {
                nx = Fbm(x, y, z, 0, octaves, n.octaveMultiplier, n.octaveScale);
                ny = Fbm(x, y, z, 1, octaves, n.octaveMultiplier, n.octaveScale);
                nz = Fbm(x, y, z, 2, octaves, n.octaveMultiplier, n.octaveScale);
            }
            if (n.remapEnabled) {
                const remap = (curve: UnityMinMaxCurve, value: number) => {
                    const t = (value + 1) / 2;
                    return curve.evaluate(t < 0 ? 0 : t > 1 ? 1 : t, random.nextFloat());
                };
                nx = remap(this._noiseRemap[0], nx);
                ny = remap(separate ? this._noiseRemap[1] : this._noiseRemap[0], ny);
                nz = remap(separate ? this._noiseRemap[2] : this._noiseRemap[0], nz);
            }
            if (amount) {
                this.animatedVelocity[h] += nx * strengthX * speed * amount;
                this.animatedVelocity[h + 1] += ny * strengthY * speed * amount;
                this.animatedVelocity[h + 2] += nz * strengthZ * speed * amount;
            }
            if (rotationAmount) {
                const spin = nz * strengthZ * rotationAmount * 0.78;
                this.angularVelocity[h + 2] = rotationOn ? this.angularVelocity[h + 2] + spin : spin;
            }
            if (sizeAmount) {
                const factor = Math.max(0, 1 + nx * sizeAmount);
                this.size[h] *= factor;
                this.size[h + 1] *= factor;
                this.size[h + 2] *= factor;
            }
        }
    }

    /** Limit Velocity: the limit first, then drag (Luna Particle Patch "dampen" / "drag" / "limitVelocityAxes"). */
    private _limitVelocityModule() {
        const m = this.data.limitVelocityOverLifetime;
        const random = this._random;
        const animated = this.animatedVelocity;
        const velocity = this.velocity;
        for (let u = 0; u < this.count; u++) {
            const h = 3 * u;
            const life = this.lifeParts[u];
            random.setSeed(this.seed[u]);
            V1.set(animated[h] + velocity[h], animated[h + 1] + velocity[h + 1], animated[h + 2] + velocity[h + 2]);
            if (m.separateAxes) {
                V2.set(this._limitAxes[0].evaluate(life, random.nextFloat()), this._limitAxes[1].evaluate(life, random.nextFloat()), this._limitAxes[2].evaluate(life, random.nextFloat()));
            } else {
                const limit = this._limit.evaluate(life, random.nextFloat());
                V2.set(limit, limit, limit);
            }
            if (m.space === WORLD) {
                Vector3.TransformNormalToRef(V2, this._worldInverse, V2);
            }
            const amount = 1 - Math.pow(1 - m.dampen, 30 * this.stepTime[u]);
            if (m.separateAxes) {
                V1.set(Damp(V1.x, V2.x, amount), Damp(V1.y, V2.y, amount), Damp(V1.z, V2.z, amount));
            } else {
                const speed = V1.length();
                if (speed > 0) {
                    V1.scaleInPlace(Damp(speed, V2.z, amount) / speed);
                }
            }
            velocity[h] = V1.x - animated[h];
            velocity[h + 1] = V1.y - animated[h + 1];
            velocity[h + 2] = V1.z - animated[h + 2];
        }
        // Drag along the whole velocity.
        if (this._drag.mode === 0 && this._drag.scalar === 0) {
            return;
        }
        for (let u = 0; u < this.count; u++) {
            const h = 3 * u;
            random.setSeed(this.seed[u]);
            const x = animated[h] + velocity[h];
            const y = animated[h + 1] + velocity[h + 1];
            const z = animated[h + 2] + velocity[h + 2];
            const speed = Math.sqrt(x * x + y * y + z * z);
            let drag = this._drag.evaluate(this.lifeParts[u], random.nextFloat());
            if (m.multiplyDragByParticleSize) {
                const s = Math.max(this.size[h], this.size[h + 1], this.size[h + 2]);
                drag *= (Math.PI * s * s) / 4;
            }
            if (speed > 0) {
                const dt = this.stepTime[u];
                const keep = m.multiplyDragByParticleVelocity ? Math.max(1 - drag * speed * dt, 0) : Math.max(speed - drag * dt, 0) / speed;
                velocity[h] = x * keep - animated[h];
                velocity[h + 1] = y * keep - animated[h + 1];
                velocity[h + 2] = z * keep - animated[h + 2];
            }
        }
    }

    // ------------------------------------------------------------------ sub emitters

    /**
     * World position of particle u.
     * @param u particle
     * @param out result
     * @returns out
     */
    public particleWorldPosition(u: number, out: Vector3): Vector3 {
        out.set(this.position[3 * u], this.position[3 * u + 1], this.position[3 * u + 2]);
        if (this.data.main.simulationSpace !== WORLD) {
            out.applyRotationQuaternionInPlace(this.worldRotation).addInPlace(this.worldPosition);
        }
        return out;
    }

    private _particleWorldVelocity(u: number, born: boolean, out: Vector3): Vector3 {
        const h = 3 * u;
        if (born) {
            const s = this._scaleFactor;
            out.set(this.velocity[h] * s.x, this.velocity[h + 1] * s.y, this.velocity[h + 2] * s.z);
        } else {
            out.set(this.totalVelocity[h], this.totalVelocity[h + 1], this.totalVelocity[h + 2]);
        }
        if (this.data.main.simulationSpace !== WORLD) {
            out.applyRotationQuaternionInPlace(this.worldRotation);
        }
        return out;
    }

    private _startSubInstance(link: ISubLink, u: number, follow: boolean, death: boolean) {
        if (link.probability < 1 && !(Math.random() < link.probability)) {
            return;
        }
        const sub = link.sim;
        const position = this.particleWorldPosition(u, new Vector3());
        const h = 3 * u;
        const c = 4 * u;
        sub._instances.push({
            position,
            previous: position.clone(),
            distance: 0,
            velocity: this._particleWorldVelocity(u, follow, new Vector3()),
            follow: follow ? this.seed[u] : null,
            time: 0,
            accumulated: 0,
            bursts: sub.data.emission.bursts.map((b) => ({ next: b.time, left: b.cycleCount > 0 ? b.cycleCount : Infinity })),
            color: link.inherit & INHERIT_COLOR ? [this.color[c], this.color[c + 1], this.color[c + 2], this.color[c + 3]] : null,
            size: link.inherit & INHERIT_SIZE ? [this.size[h], this.size[h + 1], this.size[h + 2]] : null,
            rotation: link.inherit & INHERIT_ROTATION ? [this.rotation[h], this.rotation[h + 1], this.rotation[h + 2]] : null,
            death,
            frame: this._frame,
        });
    }

    private _emitAt(count: number, position: Vector3, instance: ISubInstance, dt: number, age = 0) {
        const before = this.count;
        this._parentVelocity = true;
        try {
            this.emit(count);
        } finally {
            this._parentVelocity = false;
        }
        const after = this.count;
        if (after <= before) {
            return;
        }
        let firstStep = age > 0 ? age : 0;
        if (instance.death) {
            firstStep = this._frame !== instance.frame ? dt : 1e-5;
            instance.death = false;
        }
        const main = this.data.main;
        const world = main.simulationSpace === WORLD;
        const inherit = this.data.inheritVelocity;
        const inheritOn = inherit.enabled && inherit.mode === 0;
        if (inheritOn) {
            V2.copyFrom(instance.velocity);
            if (!world) {
                V2.applyRotationQuaternionInPlace(this._worldRotationInverse);
            }
            const s = this._scaleFactor;
            if (s.x && s.y && s.z) {
                V2.set(V2.x / s.x, V2.y / s.y, V2.z / s.z);
            }
        }
        // The shape turns to the parent particle's direction of travel.
        const turn = this._alongVelocity(instance.velocity, world);
        V1.copyFrom(position).subtractInPlace(this.worldPosition);
        if (!world) {
            V1.applyRotationQuaternionInPlace(this._worldRotationInverse);
        }
        for (let u = before; u < after; u++) {
            const h = 3 * u;
            const c = 4 * u;
            if (turn) {
                V5.set(this.position[h], this.position[h + 1], this.position[h + 2]);
                if (world) {
                    V5.subtractInPlace(this.worldPosition);
                }
                V5.applyRotationQuaternionInPlace(turn);
                if (world) {
                    V5.addInPlace(this.worldPosition);
                }
                this.position[h] = V5.x;
                this.position[h + 1] = V5.y;
                this.position[h + 2] = V5.z;
                V5.set(this.velocity[h], this.velocity[h + 1], this.velocity[h + 2]).applyRotationQuaternionInPlace(turn);
                this.velocity[h] = V5.x;
                this.velocity[h + 1] = V5.y;
                this.velocity[h + 2] = V5.z;
            }
            this.position[h] += V1.x;
            this.position[h + 1] += V1.y;
            this.position[h + 2] += V1.z;
            if (instance.color) {
                for (let k = 0; k < 4; k++) {
                    this.startColor[c + k] *= instance.color[k];
                    this.color[c + k] *= instance.color[k];
                }
            }
            if (instance.size) {
                for (let k = 0; k < 3; k++) {
                    this.startSize[h + k] *= instance.size[k];
                    this.size[h + k] *= instance.size[k];
                }
            }
            if (instance.rotation) {
                for (let k = 0; k < 3; k++) {
                    this.rotation[h + k] += instance.rotation[k];
                }
            }
            if (inheritOn) {
                const k = this._inherit.evaluate(0, Math.random());
                this.velocity[h] += V2.x * k;
                this.velocity[h + 1] += V2.y * k;
                this.velocity[h + 2] += V2.z * k;
            }
            if (firstStep > 0) {
                this.birthTime[u] = firstStep;
            }
        }
    }

    private readonly _turn = new Quaternion();

    /** LookRotation(velocity, up Y) taken from the sub system's own frame, in the space its particles are stored in. */
    private _alongVelocity(direction: Vector3, world: boolean): Nullable<Quaternion> {
        const length = direction.length();
        if (!(length > 1e-6)) {
            return null;
        }
        V3.copyFrom(direction).scaleInPlace(1 / length);
        V4.set(0, 1, 0);
        if (Math.abs(V3.y) > 0.9999) {
            V4.set(1, 0, 0);
        }
        const right = Vector3.CrossToRef(V4, V3, new Vector3()).normalize();
        const up = Vector3.CrossToRef(V3, right, new Vector3());
        BasisQuaternion(right, up, V3, Q1);
        Q1.normalize();
        if (world) {
            Q1.multiplyToRef(this._worldRotationInverse, this._turn);
        } else {
            this._worldRotationInverse.multiplyToRef(Q1, this._turn);
        }
        return this._turn;
    }

    private _emitAlongParent(instance: ISubInstance, dt: number, duration: number) {
        const moved = Vector3.Distance(instance.position, instance.previous);
        if (!(moved > 0)) {
            return;
        }
        const added = this._rateOverDistance.evaluate(Math.min(instance.time / duration, 1), Math.random()) * moved;
        if (!(added > 0)) {
            return;
        }
        const before = instance.distance;
        instance.distance += added;
        const whole = Math.floor(instance.distance + DISTANCE_EPS) - Math.floor(before + DISTANCE_EPS);
        for (let k = 1; k <= whole; k++) {
            const f = Math.min(1, Math.max(0, (Math.floor(before + DISTANCE_EPS) + k - before) / added));
            const point = Vector3.Lerp(instance.previous, instance.position, f);
            this._emitAt(1, point, instance, dt, Math.max((1 - f) * dt, 1e-9));
        }
        instance.distance -= whole;
    }

    /** Runs this sub system's instances for one frame: bursts and rate at their own position. */
    private _driveSubEmitter(rawDt: number) {
        const instances = this._instances;
        if (!instances.length) {
            return;
        }
        // Keep alive while it has instances (its own emission stays off).
        this._shouldEmit = true;
        const main = this.data.main;
        const dt = rawDt * this._frameScale();
        if (!(dt > 0)) {
            return;
        }
        const duration = main.duration > 0 ? main.duration : 1;
        const emission = this.data.emission;
        const parent = this.driver!;
        let index: Nullable<Map<number, number>> = null;
        for (let i = instances.length - 1; i >= 0; i--) {
            const instance = instances[i];
            if (instance.follow !== null) {
                if (!index) {
                    index = new Map();
                    for (let p = 0; p < parent.count; p++) {
                        index.set(parent.seed[p], p);
                    }
                }
                const u = index.get(instance.follow);
                if (u === undefined) {
                    instances.splice(i, 1);
                    continue;
                }
                instance.previous.copyFrom(instance.position);
                parent.particleWorldPosition(u, instance.position);
                parent._particleWorldVelocity(u, false, instance.velocity);
                if (emission.enabled) {
                    this._emitAlongParent(instance, dt, duration);
                }
            }
            instance.time += dt;
            let count = 0;
            for (let b = 0; b < emission.bursts.length; b++) {
                const state = instance.bursts[b];
                const burst = emission.bursts[b];
                while (state && state.left > 0 && instance.time >= state.next) {
                    count += Math.round(this._burstCounts[b].evaluate(0, Math.random()));
                    state.next += burst.repeatInterval > 0 ? burst.repeatInterval : Infinity;
                    state.left--;
                }
            }
            if (emission.enabled) {
                const rate = this.emissionRate.evaluate(Math.min(instance.time / duration, 1), Math.random());
                instance.accumulated += rate * dt;
                const whole = Math.floor(instance.accumulated);
                instance.accumulated -= whole;
                count += whole;
            }
            if (count > 0) {
                this._emitAt(count, instance.position, instance, dt);
            }
            if (instance.time >= duration) {
                if (instance.follow !== null && main.loop) {
                    instance.time -= duration;
                    instance.bursts.forEach((s, k) => {
                        s.next = emission.bursts[k].time;
                        s.left = emission.bursts[k].cycleCount > 0 ? emission.bursts[k].cycleCount : Infinity;
                    });
                } else {
                    instances.splice(i, 1);
                }
            }
        }
    }

    // ------------------------------------------------------------------ sorting

    /**
     * Unity sort modes (Distance: farthest first, Luna Particle Patch "distanceSort"). Reorders the buffers, as Luna does.
     * @param camera the camera
     */
    public sort(camera: Nullable<IUnityCameraInfo>) {
        const mode = this.data.renderer.sortMode;
        const n = this.count;
        if (!mode || n < 2) {
            return;
        }
        const keys = new Float64Array(n);
        if (mode === SORT_DISTANCE) {
            const eye = camera ? camera.position : Vector3.ZeroReadOnly;
            for (let u = 0; u < n; u++) {
                keys[u] = -Vector3.DistanceSquared(this.particleWorldPosition(u, V1), eye);
            }
        } else {
            for (let u = 0; u < n; u++) {
                keys[u] = mode === SORT_OLDEST ? this.elapsed[u] : mode === SORT_YOUNGEST ? -this.elapsed[u] : 0;
            }
        }
        const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => keys[a] - keys[b] || a - b);
        let sorted = true;
        for (let i = 0; i < n && sorted; i++) {
            sorted = order[i] === i;
        }
        if (sorted) {
            return;
        }
        this._permute(order);
    }

    private _permute(order: number[]) {
        const n = order.length;
        const p3 = (a: Float32Array) => {
            const c = a.slice(0, 3 * n);
            for (let i = 0; i < n; i++) {
                a[3 * i] = c[3 * order[i]];
                a[3 * i + 1] = c[3 * order[i] + 1];
                a[3 * i + 2] = c[3 * order[i] + 2];
            }
        };
        const p4 = (a: Float32Array) => {
            const c = a.slice(0, 4 * n);
            for (let i = 0; i < n; i++) {
                for (let k = 0; k < 4; k++) {
                    a[4 * i + k] = c[4 * order[i] + k];
                }
            }
        };
        const p1 = (a: Float32Array | Uint8Array | Uint32Array | Float64Array) => {
            const c = a.slice(0, n);
            for (let i = 0; i < n; i++) {
                a[i] = c[order[i]];
            }
        };
        [this.position, this.velocity, this.animatedVelocity, this.totalVelocity, this.size, this.startSize, this.rotation, this.angularVelocity, this.axis].forEach(p3);
        [this.color, this.startColor].forEach(p4);
        [this.elapsed, this.lifetimes, this.lifeParts, this.stepTime, this.birthTime, this.startFrame, this.tileX, this.tileY, this.seed, this.born].forEach(p1);
    }

    // ------------------------------------------------------------------ rendering

    /**
     * Writes one instance per particle (UNITY_INSTANCE_FLOATS each), the preview's instance data with the patch's
     * renderer edits (stretch along the 3D velocity, freeform stretching, max / min particle size, pivot, flip U / V):
     * translation in simulation space (pivot included), rotation, scale before the system scale, colour, uv transform
     * ((uv + zw) × xy), then the three custom stream vec4s (TEXCOORD0.zw, TEXCOORD1, TEXCOORD2).
     * @param camera the camera
     * @param out the instance data (at least count instances)
     */
    public fillInstances(camera: Nullable<IUnityCameraInfo>, out: Float32Array) {
        const r = this.data.renderer;
        const main = this.data.main;
        const mode = r.renderMode;
        const n = this.count;
        const world = main.simulationSpace === WORLD;
        const sys = this.systemScale;
        const sheet = this.data.textureSheetAnimation;
        const sheetOn = sheet.enabled && sheet.mode === 0;
        const sprites = sheet.enabled && sheet.mode === 1 && sheet.sprites && sheet.sprites.length ? sheet.sprites : null;
        const nx = sheetOn ? sheet.numTilesX : 1;
        const ny = sheetOn ? sheet.numTilesY : 1;
        const flipU = sheetOn || sprites ? sheet.flipU : 0;
        const flipV = sheetOn || sprites ? sheet.flipV : 0;
        const alignmentMode = this.data.shape.enabled && this.data.shape.alignToDirection ? ALIGN_LOCAL : r.alignment;
        const billboardSign = alignmentMode === ALIGN_VIEW ? 1 : -1;
        const fixedRotation = mode === HORIZONTAL || mode === VERTICAL;
        // Luna's mesh particles use their 3D rotation only with a 3D rotation source; otherwise the birth axis.
        const d = this.data;
        const meshEuler =
            (d.rotationBySpeed.enabled && d.rotationBySpeed.separateAxes) ||
            (d.rotationOverLifetime.enabled && d.rotationOverLifetime.separateAxes) ||
            d.main.startRotation3D ||
            d.shape.alignToDirection;
        // Freeform Stretching: Unity scales the stretch length by the system scale twice.
        const freeform = mode === STRETCH && r.freeformStretching ? this._scaleFactor.y : 1;
        const lengthScale = r.lengthScale * freeform;
        const velocityScale = r.velocityScale * freeform;
        // Max / min particle size: a fraction of the viewport width at the particle's depth.
        let perDepth = Infinity;
        let minPerDepth = 0;
        if (camera && !camera.orthographic && (r.maxParticleSize > 0 || r.minParticleSize > 0) && mode !== MESH) {
            let viewport = 2 * Math.tan(camera.fov / 2) * camera.aspect;
            if (fixedRotation) {
                viewport /= Math.SQRT2;
            }
            perDepth = r.maxParticleSize > 0 ? r.maxParticleSize * viewport : Infinity;
            minPerDepth = r.minParticleSize > 0 ? Math.min(r.minParticleSize, r.maxParticleSize > 0 ? r.maxParticleSize : r.minParticleSize) * viewport : 0;
        }
        const clampScale = world ? 1 : Math.max(Math.abs(sys.x), Math.abs(sys.y), Math.abs(sys.z)) || 1;
        const pivot = mode !== STRETCH && (r.pivot[0] || r.pivot[1] || r.pivot[2]) ? r.pivot : null;
        let pivotBasis = false;
        if (pivot && mode === HORIZONTAL) {
            PIVOT_RIGHT.set(1, 0, 0);
            PIVOT_UP.set(0, 0, 1);
            PIVOT_BACK.set(0, 1, 0);
            pivotBasis = true;
        } else if (pivot && mode === VERTICAL) {
            PIVOT_RIGHT.copyFrom(camera ? camera.right : Vector3.RightReadOnly);
            PIVOT_RIGHT.y = 0;
            if (PIVOT_RIGHT.lengthSquared() > 0) {
                PIVOT_RIGHT.normalize();
            } else {
                PIVOT_RIGHT.set(1, 0, 0);
            }
            PIVOT_UP.set(0, 1, 0);
            Vector3.CrossToRef(PIVOT_RIGHT, PIVOT_UP, PIVOT_BACK);
            pivotBasis = true;
        } else if (pivot && mode === BILLBOARD && camera) {
            PIVOT_RIGHT.copyFrom(camera.right);
            PIVOT_UP.copyFrom(camera.up);
            PIVOT_BACK.copyFrom(camera.forward).scaleInPlace(-1);
            pivotBasis = true;
        }
        const q = Q1;
        const p = V1;
        for (let u = 0; u < n; u++) {
            const h = 3 * u;
            const c = 4 * u;
            this.particleWorldPosition(u, p);
            let sx = this.size[h];
            let sy = this.size[h + 1];
            const sz = this.size[h + 2];
            // Rotation.
            if (mode === STRETCH) {
                V2.set(this.totalVelocity[h], this.totalVelocity[h + 1], this.totalVelocity[h + 2]);
                if (!world) {
                    V2.applyRotationQuaternionInPlace(this.worldRotation);
                }
                const speed = V2.length();
                if (speed > 0) {
                    V2.scaleInPlace(1 / speed);
                }
                // The quad lies along the 3D velocity, its width along velocity × view (Luna Particle Patch "stretchView").
                V3.copyFrom(p).subtractInPlace(camera ? camera.position : Vector3.ZeroReadOnly);
                Vector3.CrossToRef(V2, V3, V4);
                const width = V4.length();
                if (speed > 0 && width > 1e-6) {
                    V4.scaleInPlace(1 / width);
                    Vector3.CrossToRef(V4, V2, V5);
                    BasisQuaternion(V4, V2, V5, q);
                } else if (camera) {
                    Quaternion.FromUnitVectorsToRef(Vector3.Forward(false), camera.forward, q);
                } else {
                    q.set(0, 0, 0, 1);
                }
                const h3 = this.velocity;
                const a = this.animatedVelocity;
                const vx = h3[h] + a[h],
                    vy = h3[h + 1] + a[h + 1],
                    vz = h3[h + 2] + a[h + 2];
                sy = sy * lengthScale + Math.sqrt(vx * vx + vy * vy + vz * vz) * velocityScale;
            } else if (fixedRotation) {
                // Luna's horizontal / vertical billboards never rotate (its shader ignores the rotation it writes).
                q.set(0, 0, 0, 1);
            } else if (mode === BILLBOARD) {
                EulerUnity(this.rotation[h] * billboardSign, this.rotation[h + 1] * billboardSign, -this.rotation[h + 2], q);
            } else if (mode === MESH) {
                if (meshEuler) {
                    EulerUnity(this.rotation[h], this.rotation[h + 1], this.rotation[h + 2], q);
                } else {
                    // Luna: a 2D-rotated mesh particle turns about the axis its shape gave it at birth.
                    V2.set(this.axis[h], this.axis[h + 1], this.axis[h + 2]);
                    if (V2.lengthSquared() > 0) {
                        Quaternion.RotationAxisToRef(V2, (this.rotation[h + 2] * Math.PI) / 180, q);
                    } else {
                        q.set(0, 0, 0, 1);
                    }
                }
            } else {
                EulerUnity(this.rotation[h], this.rotation[h + 1], this.rotation[h + 2], q);
            }
            // Max / min particle size (width only for a stretched particle).
            if (perDepth !== Infinity || minPerDepth > 0) {
                const depth = Vector3.Dot(V3.copyFrom(p).subtractInPlace(camera!.position), camera!.forward);
                if (depth > 0) {
                    const widest = (mode === STRETCH ? sx : Math.max(sx, sy)) * clampScale;
                    let limit = depth * perDepth;
                    let clamp = false;
                    if (widest > 0 && widest < depth * minPerDepth) {
                        limit = depth * minPerDepth;
                        clamp = true;
                    } else if (widest > limit) {
                        clamp = true;
                    }
                    if (clamp) {
                        if (mode === STRETCH) {
                            sx = limit / clampScale;
                        } else {
                            const k = limit / widest;
                            sx *= k;
                            sy *= k;
                        }
                    }
                }
            }
            const scaleX = sx * sys.x;
            const scaleY = sy * sys.y;
            const scaleZ = sz * sys.z;
            // The rotation written to the instance data (horizontal / vertical billboards: the Euler rotation, unused by the shader).
            const instanceQ = fixedRotation ? EulerUnity(this.rotation[h], this.rotation[h + 1], this.rotation[h + 2], Q3) : q;
            // Pivot (Luna Particle Patch "pivot"): pivot × size × system scale, turned by the instance rotation, then
            // laid on the billboard's axes (horizontal / vertical: their fixed basis; billboard: the camera's right,
            // up, back; mesh: none).
            V2.setAll(0);
            if (pivot) {
                V2.set(pivot[0] * scaleX, pivot[1] * scaleY, pivot[2] * scaleZ).applyRotationQuaternionInPlace(instanceQ);
                if (pivotBasis) {
                    const x = V2.x,
                        y = V2.y,
                        z = V2.z;
                    V2.set(
                        PIVOT_RIGHT.x * x + PIVOT_UP.x * y + PIVOT_BACK.x * z,
                        PIVOT_RIGHT.y * x + PIVOT_UP.y * y + PIVOT_BACK.y * z,
                        PIVOT_RIGHT.z * x + PIVOT_UP.z * y + PIVOT_BACK.z * z
                    );
                }
                p.addInPlace(V2);
            }
            // UV: (uv + st.zw) * st.xy; flip mirrors that share of the particles.
            let stx = 1 / nx,
                sty = 1 / ny,
                stz = sheetOn ? this.tileX[u] : 0,
                stw = sheetOn ? ny - this.tileY[u] - 1 : 0;
            if (sprites) {
                const sprite = sprites[this.tileX[u]] || sprites[0];
                stx = sprite[0];
                sty = sprite[1];
                stz = sprite[2];
                stw = sprite[3];
            }
            if (flipU > 0 && ParticleRandom(this.seed[u], SALT_FLIP_U) < flipU) {
                stx = -stx;
                stz = -(1 + stz);
            }
            if (flipV > 0 && ParticleRandom(this.seed[u], SALT_FLIP_V) < flipV) {
                sty = -sty;
                stw = -(1 + stw);
            }
            // The shader applies the simulation space and the system scale itself.
            const b = UNITY_INSTANCE_FLOATS * u;
            if (!world && pivot) {
                V2.applyRotationQuaternionInPlace(this._worldRotationInverse);
            }
            out[b] = this.position[h] + V2.x;
            out[b + 1] = this.position[h + 1] + V2.y;
            out[b + 2] = this.position[h + 2] + V2.z;
            out[b + 3] = instanceQ.x;
            out[b + 4] = instanceQ.y;
            out[b + 5] = instanceQ.z;
            out[b + 6] = instanceQ.w;
            out[b + 7] = sx;
            out[b + 8] = sy;
            out[b + 9] = sz;
            out[b + 10] = this.color[c];
            out[b + 11] = this.color[c + 1];
            out[b + 12] = this.color[c + 2];
            out[b + 13] = this.color[c + 3];
            out[b + 14] = stx;
            out[b + 15] = sty;
            out[b + 16] = stz;
            out[b + 17] = stw;
            WriteStreams(out, b, this, u);
        }
    }
}
