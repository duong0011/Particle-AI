/**
 * Settings of a Unity ParticleSystem (and its ParticleSystemRenderer), as Unity serializes them. A ThinParticleSystem
 * given these through `unityData` simulates and draws like Unity's (the Luna 7.2 particle system with the Supercent Luna
 * Particle Patch 1.7.1 applied) instead of Babylon's own simulation.
 *
 * Enum values are Unity's. Angles are in degrees, as in the Unity inspector / YAML.
 */

/** A key of an AnimationCurve. Slopes are Unity's (value per unit of time); Infinity means a stepped key. */
export interface IUnityKeyframe {
    time: number;
    value: number;
    /** null: no tangent (the segment holds the left key's value). */
    inSlope: number | null;
    outSlope: number | null;
    /** Left / right tangent mode Constant (Luna: left mode 3 or tangent mode 7, 71, 103; right mode 3 or 97, 101, 103). */
    leftConstant?: boolean;
    rightConstant?: boolean;
}

/**
 * AnimationCurve. Wrap modes: 0 PingPong, 1 Repeat, 2 Clamp. Luna clamps every curve; the Luna Particle Patch repeats /
 * ping-pongs only the curves its adapter lists ("cw"), so data from Luna sets them there and leaves the rest at 2.
 */
export interface IUnityAnimationCurve {
    keys: IUnityKeyframe[];
    preWrapMode: number;
    postWrapMode: number;
}

/** MinMaxCurve. mode: 0 Constant, 1 Curve, 2 Random Between Two Curves, 3 Random Between Two Constants. */
export interface IUnityMinMaxCurve {
    mode: number;
    /** Constant / the curves' multiplier ("scalar"). */
    scalar: number;
    /** Lower constant of mode 3 ("minScalar"). */
    minScalar: number;
    curveMin?: IUnityAnimationCurve;
    curveMax?: IUnityAnimationCurve;
}

/** Gradient. mode: 0 Blend, 1 Fixed, 2 PerceptualBlend. Times are 0…1. */
export interface IUnityGradient {
    mode: number;
    colorKeys: { time: number; color: number[] }[];
    alphaKeys: { time: number; alpha: number }[];
}

/** MinMaxGradient. mode: 0 Color, 1 Gradient, 2 Random Between Two Colors, 3 Random Between Two Gradients, 4 Random Color. */
export interface IUnityMinMaxGradient {
    mode: number;
    colorMin: number[];
    colorMax: number[];
    gradientMin?: IUnityGradient;
    gradientMax?: IUnityGradient;
}

/** A burst of the Emission module. */
export interface IUnityBurst {
    time: number;
    count: IUnityMinMaxCurve;
    /** 0: infinite. */
    cycleCount: number;
    repeatInterval: number;
    probability: number;
}

/** A sub emitter: the system it starts and when. type: 0 Birth, 1 Collision, 2 Death, 3 Trigger, 4 Manual. */
export interface IUnitySubEmitter {
    /** Index of the sub system in the list given to ThinParticleSystem.unitySubSystems. */
    system: number;
    type: number;
    /** Bits: 1 Color, 2 Size, 4 Rotation, 8 Lifetime, 16 Duration. */
    properties: number;
    emitProbability: number;
}

/** Everything the simulation reads. Modules that are off may be left out. */
export interface IUnityParticleSystemData {
    main: {
        duration: number;
        loop: boolean;
        prewarm: boolean;
        startDelay: IUnityMinMaxCurve;
        startLifetime: IUnityMinMaxCurve;
        startSpeed: IUnityMinMaxCurve;
        startSize3D: boolean;
        startSize: IUnityMinMaxCurve;
        startSizeY: IUnityMinMaxCurve;
        startSizeZ: IUnityMinMaxCurve;
        startRotation3D: boolean;
        startRotationX: IUnityMinMaxCurve;
        startRotationY: IUnityMinMaxCurve;
        /** Z rotation, in radians as Unity serializes it. */
        startRotation: IUnityMinMaxCurve;
        /** 0…1 share of particles that rotate the other way. */
        flipRotation: number;
        startColor: IUnityMinMaxGradient;
        gravityModifier: IUnityMinMaxCurve;
        /** 0 3D physics, 1 2D physics. */
        gravitySource: number;
        /** Physics2D.gravity for Gravity Source 2D (the patch's "g2"); missing: the 3D gravity's x, y. */
        gravity2D?: number[];
        /** Ignore Time.timeScale. */
        useUnscaledTime?: boolean;
        /** 0 Local, 1 World, 2 Custom. */
        simulationSpace: number;
        simulationSpeed: number;
        /** 0 Hierarchy, 1 Local, 2 Shape. */
        scalingMode: number;
        playOnAwake: boolean;
        maxParticles: number;
        /** 0 Transform, 1 Custom. */
        emitterVelocityMode: number;
        /** 0 Disabled, 1 Pause Until Replaced, 2 Loop Until Replaced. */
        ringBufferMode: number;
        ringBufferLoopRange: number[];
        /** 0 = automatic random seed. */
        randomSeed: number;
        useAutoRandomSeed: boolean;
    };
    emission: {
        enabled: boolean;
        rateOverTime: IUnityMinMaxCurve;
        rateOverDistance: IUnityMinMaxCurve;
        bursts: IUnityBurst[];
    };
    shape: {
        enabled: boolean;
        /** ParticleSystemShapeType. */
        shapeType: number;
        radius: number;
        radiusThickness: number;
        /** 0 Random, 1 Loop, 2 PingPong, 3 Burst Spread. */
        radiusMode: number;
        radiusSpread: number;
        angle: number;
        length: number;
        arc: number;
        arcMode: number;
        arcSpread: number;
        arcSpeed: IUnityMinMaxCurve;
        donutRadius: number;
        boxThickness: number[];
        position: number[];
        rotation: number[];
        scale: number[];
        alignToDirection: boolean;
        randomDirectionAmount: number;
        sphericalDirectionAmount: number;
        randomPositionAmount: number;
        /** 0 Vertex, 1 Edge, 2 Triangle. */
        meshShapeType: number;
        meshNormalOffset: number;
        /** Vertices (xyz), normals (xyz), triangle indices of the Mesh / MeshRenderer shape, if any. */
        mesh?: { positions: ArrayLike<number>; normals: ArrayLike<number>; indices: ArrayLike<number> };
    };
    velocityOverLifetime: {
        enabled: boolean;
        x: IUnityMinMaxCurve;
        y: IUnityMinMaxCurve;
        z: IUnityMinMaxCurve;
        orbitalX: IUnityMinMaxCurve;
        orbitalY: IUnityMinMaxCurve;
        orbitalZ: IUnityMinMaxCurve;
        orbitalOffsetX: IUnityMinMaxCurve;
        orbitalOffsetY: IUnityMinMaxCurve;
        orbitalOffsetZ: IUnityMinMaxCurve;
        radial: IUnityMinMaxCurve;
        speedModifier: IUnityMinMaxCurve;
        /** 0 Local, 1 World. */
        space: number;
    };
    limitVelocityOverLifetime: {
        enabled: boolean;
        separateAxes: boolean;
        limit: IUnityMinMaxCurve;
        limitX: IUnityMinMaxCurve;
        limitY: IUnityMinMaxCurve;
        limitZ: IUnityMinMaxCurve;
        dampen: number;
        drag: IUnityMinMaxCurve;
        multiplyDragByParticleSize: boolean;
        multiplyDragByParticleVelocity: boolean;
        space: number;
    };
    inheritVelocity: {
        enabled: boolean;
        /** 0 Initial, 1 Current. */
        mode: number;
        curve: IUnityMinMaxCurve;
    };
    forceOverLifetime: {
        enabled: boolean;
        x: IUnityMinMaxCurve;
        y: IUnityMinMaxCurve;
        z: IUnityMinMaxCurve;
        space: number;
        randomized: boolean;
    };
    colorOverLifetime: { enabled: boolean; color: IUnityMinMaxGradient };
    colorBySpeed: { enabled: boolean; color: IUnityMinMaxGradient; range: number[] };
    sizeOverLifetime: { enabled: boolean; separateAxes: boolean; x: IUnityMinMaxCurve; y: IUnityMinMaxCurve; z: IUnityMinMaxCurve };
    sizeBySpeed: { enabled: boolean; separateAxes: boolean; x: IUnityMinMaxCurve; y: IUnityMinMaxCurve; z: IUnityMinMaxCurve; range: number[] };
    /** Curves in radians per second, as Unity serializes them. */
    rotationOverLifetime: { enabled: boolean; separateAxes: boolean; x: IUnityMinMaxCurve; y: IUnityMinMaxCurve; z: IUnityMinMaxCurve };
    rotationBySpeed: { enabled: boolean; separateAxes: boolean; x: IUnityMinMaxCurve; y: IUnityMinMaxCurve; z: IUnityMinMaxCurve; range: number[] };
    noise: {
        enabled: boolean;
        separateAxes: boolean;
        strengthX: IUnityMinMaxCurve;
        strengthY: IUnityMinMaxCurve;
        strengthZ: IUnityMinMaxCurve;
        frequency: number;
        damping: boolean;
        octaveCount: number;
        octaveMultiplier: number;
        octaveScale: number;
        /** 0 Low, 1 Medium, 2 High. */
        quality: number;
        scrollSpeed: IUnityMinMaxCurve;
        remapEnabled: boolean;
        remapX: IUnityMinMaxCurve;
        remapY: IUnityMinMaxCurve;
        remapZ: IUnityMinMaxCurve;
        positionAmount: IUnityMinMaxCurve;
        rotationAmount: IUnityMinMaxCurve;
        sizeAmount: IUnityMinMaxCurve;
    };
    textureSheetAnimation: {
        enabled: boolean;
        /** 0 Grid, 1 Sprites. */
        mode: number;
        /** 0 Lifetime, 1 Speed, 2 FPS. */
        timeMode: number;
        fps: number;
        speedRange: number[];
        numTilesX: number;
        numTilesY: number;
        /** 0 Whole Sheet, 1 Single Row. */
        animation: number;
        /** 0 Custom, 1 Random, 2 Mesh Index (Single Row). */
        rowMode: number;
        rowIndex: number;
        frameOverTime: IUnityMinMaxCurve;
        startFrame: IUnityMinMaxCurve;
        cycleCount: number;
        flipU: number;
        flipV: number;
        /**
         * Sprites mode (mode 1): each sprite's UV transform [scaleX, scaleY, offsetX, offsetY] (uv = (uv + offset) × scale,
         * offset in units of the scale, as Luna's processSpriteMode writes it). Missing: the whole texture.
         */
        sprites?: number[][];
    };
    subEmitters: { enabled: boolean; list: IUnitySubEmitter[] };
    renderer: {
        enabled: boolean;
        /** 0 Billboard, 1 Stretch, 2 Horizontal Billboard, 3 Vertical Billboard, 4 Mesh, 5 None. */
        renderMode: number;
        lengthScale: number;
        velocityScale: number;
        cameraVelocityScale: number;
        freeformStretching: boolean;
        /** 0 View, 1 World, 2 Local, 3 Facing, 4 Velocity. */
        alignment: number;
        /** 0 None, 1 By Distance, 2 Oldest in Front, 3 Youngest in Front. */
        sortMode: number;
        minParticleSize: number;
        maxParticleSize: number;
        pivot: number[];
        flip: number[];
        /** Renderer custom vertex streams (Unity ParticleSystemVertexStream ids, in order; the patch's "vs"). */
        vertexStreams?: number[];
    };
    /** Custom Data module in Luna's DTO layout (the patch's "cd"): per slot [1, count, [MinMaxCurve DTO…]] or [2, MinMaxGradient DTO]. */
    customData?: any[];
}

/**
 * A constant MinMaxCurve.
 * @param value the constant
 * @returns the curve
 */
export function UnityConstant(value: number): IUnityMinMaxCurve {
    return { mode: 0, scalar: value, minScalar: value };
}

/**
 * A constant MinMaxGradient.
 * @param color rgba
 * @returns the gradient
 */
export function UnityConstantColor(color: number[]): IUnityMinMaxGradient {
    return { mode: 0, colorMin: color.slice(), colorMax: color.slice() };
}

/**
 * The settings of a ParticleSystem freshly added in Unity (Cone shape, 10 particles a second, 5 s lifetime, speed 5,
 * size 1, white, view billboards): the starting point for a new effect built in Babylon.
 * @returns new settings, free to edit
 */
export function UnityParticleSystemDataDefaults(): IUnityParticleSystemData {
    const zero = () => UnityConstant(0);
    const one = () => UnityConstant(1);
    const axes = () => ({ enabled: false, separateAxes: false, x: one(), y: one(), z: one() });
    const rotation = () => ({ enabled: false, separateAxes: false, x: zero(), y: zero(), z: zero() });
    return {
        main: {
            duration: 5,
            loop: true,
            prewarm: false,
            startDelay: zero(),
            startLifetime: UnityConstant(5),
            startSpeed: UnityConstant(5),
            startSize3D: false,
            startSize: one(),
            startSizeY: one(),
            startSizeZ: one(),
            startRotation3D: false,
            startRotationX: zero(),
            startRotationY: zero(),
            startRotation: zero(),
            flipRotation: 0,
            startColor: UnityConstantColor([1, 1, 1, 1]),
            gravityModifier: zero(),
            gravitySource: 0,
            simulationSpace: 0,
            simulationSpeed: 1,
            scalingMode: 1,
            playOnAwake: true,
            maxParticles: 1000,
            emitterVelocityMode: 1,
            ringBufferMode: 0,
            ringBufferLoopRange: [0, 1],
            randomSeed: 0,
            useAutoRandomSeed: true,
        },
        emission: { enabled: true, rateOverTime: UnityConstant(10), rateOverDistance: zero(), bursts: [] },
        shape: {
            enabled: true,
            shapeType: 4,
            radius: 1,
            radiusThickness: 1,
            radiusMode: 0,
            radiusSpread: 0,
            angle: 25,
            length: 5,
            arc: 360,
            arcMode: 0,
            arcSpread: 0,
            arcSpeed: one(),
            donutRadius: 0.2,
            boxThickness: [0, 0, 0],
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            alignToDirection: false,
            randomDirectionAmount: 0,
            sphericalDirectionAmount: 0,
            randomPositionAmount: 0,
            meshShapeType: 0,
            meshNormalOffset: 0,
        },
        velocityOverLifetime: {
            enabled: false,
            x: zero(),
            y: zero(),
            z: zero(),
            orbitalX: zero(),
            orbitalY: zero(),
            orbitalZ: zero(),
            orbitalOffsetX: zero(),
            orbitalOffsetY: zero(),
            orbitalOffsetZ: zero(),
            radial: zero(),
            speedModifier: one(),
            space: 0,
        },
        limitVelocityOverLifetime: {
            enabled: false,
            separateAxes: false,
            limit: one(),
            limitX: one(),
            limitY: one(),
            limitZ: one(),
            dampen: 1,
            drag: zero(),
            multiplyDragByParticleSize: true,
            multiplyDragByParticleVelocity: true,
            space: 0,
        },
        inheritVelocity: { enabled: false, mode: 0, curve: zero() },
        forceOverLifetime: { enabled: false, x: zero(), y: zero(), z: zero(), space: 0, randomized: false },
        colorOverLifetime: { enabled: false, color: UnityConstantColor([1, 1, 1, 1]) },
        colorBySpeed: { enabled: false, color: UnityConstantColor([1, 1, 1, 1]), range: [0, 1] },
        sizeOverLifetime: axes(),
        sizeBySpeed: { ...axes(), range: [0, 1] },
        rotationOverLifetime: rotation(),
        rotationBySpeed: { ...rotation(), range: [0, 1] },
        noise: {
            enabled: false,
            separateAxes: false,
            strengthX: one(),
            strengthY: one(),
            strengthZ: one(),
            frequency: 0.5,
            damping: true,
            octaveCount: 1,
            octaveMultiplier: 0.5,
            octaveScale: 2,
            quality: 2,
            scrollSpeed: zero(),
            remapEnabled: false,
            remapX: one(),
            remapY: one(),
            remapZ: one(),
            positionAmount: one(),
            rotationAmount: zero(),
            sizeAmount: zero(),
        },
        textureSheetAnimation: {
            enabled: false,
            mode: 0,
            timeMode: 0,
            fps: 30,
            speedRange: [0, 1],
            numTilesX: 1,
            numTilesY: 1,
            animation: 0,
            rowMode: 1,
            rowIndex: 0,
            frameOverTime: UnityConstant(0),
            startFrame: zero(),
            cycleCount: 1,
            flipU: 0,
            flipV: 0,
        },
        subEmitters: { enabled: false, list: [] },
        renderer: {
            enabled: true,
            renderMode: 0,
            lengthScale: 2,
            velocityScale: 0,
            cameraVelocityScale: 0,
            freeformStretching: false,
            alignment: 0,
            sortMode: 0,
            minParticleSize: 0,
            maxParticleSize: 0.5,
            pivot: [0, 0, 0],
            flip: [0, 0, 0],
        },
    };
}
