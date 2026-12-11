// Recipe → Unity ParticleSystem settings, one emitter at a time. Pure: no scene, no GPU, no DOM, so the inspector
// (src/inspector) runs it in Node. Imports the engine's data module directly, not engine/src/index (which pulls in the
// effect loader and the Babylon renderer).
import {
    UnityParticleSystemDataDefaults,
    UnityConstant,
    type IUnityParticleSystemData,
    type IUnityMinMaxCurve,
    type IUnityAnimationCurve,
} from "./engine/src/unity/unityParticleSystemData";
import type { ColorKey, CurveKey, EmitterRecipe, ParticleRecipe, Range } from "../../recipe";
import type { AdapterIssue } from "../types";

/** Unity ParticleSystemShapeType. */
const SHAPE_TYPE = { point: 0, sphere: 0, hemisphere: 2, cone: 4 } as const;
const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------------------------- recipe → Unity data

/** [min, max] → MinMaxCurve: constant when equal, else Random Between Two Constants. */
function rangeCurve([min, max]: Range, scale = 1): IUnityMinMaxCurve {
    return min === max ? UnityConstant(min * scale) : { mode: 3, minScalar: min * scale, scalar: max * scale };
}

/** Piecewise linear AnimationCurve: each key's slopes point at its neighbours. */
function linearCurve(keys: CurveKey[]): IUnityAnimationCurve {
    const slope = (a: CurveKey, b: CurveKey) => (b[1] - a[1]) / (b[0] - a[0]);
    return {
        keys: keys.map((k, i) => ({
            time: k[0],
            value: k[1],
            inSlope: i > 0 ? slope(keys[i - 1], k) : 0,
            outSlope: i < keys.length - 1 ? slope(k, keys[i + 1]) : 0,
        })),
        preWrapMode: 2,
        postWrapMode: 2,
    };
}

function hexToRgb(hex: string): number[] {
    const n = parseInt(hex.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
}

function seedFor(recipeSeed: number, index: number): number {
    return ((recipeSeed + index * 7919) >>> 0) || 1;
}

/**
 * The Unity settings of one emitter. Pure: no scene, no GPU.
 * @returns the data and what could not be mapped exactly
 */
export function toUnityData(recipe: ParticleRecipe, index: number): { data: IUnityParticleSystemData; issues: AdapterIssue[] } {
    const e: EmitterRecipe = recipe.emitters[index];
    const issues: AdapterIssue[] = [];
    const d = UnityParticleSystemDataDefaults();

    const main = d.main;
    main.duration = e.durationSec ?? recipe.durationSec;
    main.loop = e.loop ?? false;
    // The engine's prewarm runs the longest start lifetime before the first frame, looping systems only (G6).
    main.prewarm = e.prewarm ?? false;
    main.startDelay = UnityConstant(e.startSec);
    main.startLifetime = rangeCurve(e.lifetimeSec);
    main.startSpeed = rangeCurve(e.speedMps);
    main.startSize = rangeCurve(e.startSize);
    // Unity serializes Z rotation in radians.
    main.startRotation = rangeCurve(e.startRotationDeg ?? [0, 0], DEG);
    main.startColor = { mode: 0, colorMin: [1, 1, 1, 1], colorMax: [1, 1, 1, 1] };
    main.gravityModifier = UnityConstant(1); // the gravity vector itself goes on the system (see buildSystem)
    main.simulationSpace = 1; // World
    main.scalingMode = 1; // Local
    main.maxParticles = e.maxParticles;
    main.randomSeed = seedFor(recipe.seed, index);
    main.useAutoRandomSeed = false;
    main.playOnAwake = true;

    d.emission.rateOverTime = UnityConstant(e.ratePerSec ?? 0);
    d.emission.bursts = e.burst ? [{ time: 0, count: rangeCurve(e.burst.count), cycleCount: 1, repeatInterval: 0.01, probability: 1 }] : [];

    const shape = d.shape;
    shape.enabled = true;
    shape.shapeType = SHAPE_TYPE[e.shape.type];
    shape.radius = e.shape.type === "point" ? 0 : e.shape.radius;
    shape.angle = e.shape.angleDeg ?? 25;
    // Unity shapes emit along +Z; the recipe's along +Y (up). Unity's (-90, 0, 0) turns +Z into +Y.
    shape.rotation = [-90, 0, 0];
    // The shape matrix is T(position) · R(rotation): the offset is not turned by the rotation, so it stays Y-up.
    shape.position = e.shape.offsetM ? [...e.shape.offsetM] : [0, 0, 0];
    if (e.shape.angleDeg !== undefined && e.shape.type !== "cone") {
        issues.push({ emitterId: e.id, field: "shape.angleDeg", severity: "unsupported", note: "only used by cone" });
    }

    if (e.drag) {
        const l = d.limitVelocityOverLifetime;
        l.enabled = true;
        l.limit = UnityConstant(1e9); // no speed limit, drag only
        l.dampen = 0;
        l.drag = UnityConstant(e.drag);
        l.multiplyDragByParticleSize = false;
        l.multiplyDragByParticleVelocity = false;
    }

    if (e.noise) {
        const n = d.noise;
        n.enabled = true;
        n.strengthX = n.strengthY = n.strengthZ = UnityConstant(e.noise.strength);
        n.frequency = e.noise.frequency;
    }

    d.sizeOverLifetime = { enabled: true, separateAxes: false, x: curveOf(e.sizeCurve), y: UnityConstant(1), z: UnityConstant(1) };

    if (e.angularVelocityDeg) {
        d.rotationOverLifetime = {
            enabled: true,
            separateAxes: false,
            x: UnityConstant(0),
            y: UnityConstant(0),
            z: rangeCurve(e.angularVelocityDeg, DEG),
        };
    }

    d.colorOverLifetime = { enabled: true, color: gradientOf(e.colorGradient, e.opacityCurve) };

    const r = d.renderer;
    r.enabled = true;
    r.renderMode = e.render.mode === "stretched" ? 1 : 0;
    if (e.render.mode === "stretched") {
        r.lengthScale = e.render.lengthScale ?? 2;
        r.velocityScale = 0;
    } else if (e.render.lengthScale !== undefined) {
        issues.push({ emitterId: e.id, field: "render.lengthScale", severity: "unsupported", note: "only used by stretched" });
    }

    return { data: d, issues };
}

function curveOf(keys: CurveKey[]): IUnityMinMaxCurve {
    const curve = linearCurve(keys);
    return { mode: 1, scalar: 1, minScalar: 0, curveMin: curve, curveMax: curve };
}

/** Colours stay sRGB 0–1, as a Unity gradient stores them. */
function gradientOf(colors: ColorKey[], opacity: CurveKey[]) {
    const gradient = {
        mode: 0,
        colorKeys: colors.map(([time, hex]) => ({ time, color: hexToRgb(hex) })),
        alphaKeys: opacity.map(([time, alpha]) => ({ time, alpha })),
    };
    return { mode: 1, colorMin: [1, 1, 1, 1], colorMax: [1, 1, 1, 1], gradientMin: gradient, gradientMax: gradient };
}
