// Types of effect-build.js (copied from review/src by package/build.mjs).
import type { Scene } from "@babylonjs/core/scene";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { UnityParticleSystem } from "../unity/unityParticleSystem";
import type { IUnityParticleSystemData } from "../unity/unityParticleSystemData";

/** A texture of a pp-luna bundle (bundle.textures[key]). */
export interface IUnityBundleTexture {
    name?: string;
    /** The API's /v1/files/… path, a path an export rewrote it to, or a data: URL (embedded texture). */
    url?: string | null;
    /** A Unity built-in texture (Default-Particle…). */
    builtin?: string | null;
    importer?: Record<string, unknown>;
}

/** Where an effect's textures are. */
export interface IUnityEffectTextures {
    /** URL of a bundle texture that is not embedded. */
    textureUrl(texture: IUnityBundleTexture): string;
    /** URL of a Unity built-in texture (Default-Particle, Default-ParticleSystem), or null. */
    builtinTextureUrl(name: string): Promise<string | null>;
}

/** One ParticleSystem of the effect. */
export interface IUnityEffectSystem {
    /** Hierarchy path in the prefab. */
    path: string;
    ps: UnityParticleSystem;
    data: IUnityParticleSystemData;
    /** Whether its GameObject is active (in the prefab, or every one once the effect was woken). */
    active: boolean;
    /** Whether it has something to draw (material, mesh). */
    drawable: boolean;
    sortingOrder: number;
}

/** What could not be built as the library preview builds it. status 'error': not drawn as the preview draws it. */
export interface IUnityEffectReport {
    path: string;
    features: { module: string; status: "native" | "approx" | "error" | "dropped"; note: string }[];
}

/** A Particles Library PS (pp-luna bundle) as Babylon UnityParticleSystems, played as the library preview plays it. */
export declare class UnityEffect {
    constructor(scene: Scene);
    readonly scene: Scene;
    /** The prefab's name. */
    name: string;
    /** The prefab's root: parent it, move it, scale it. Null before build. */
    root: TransformNode | null;
    /** Systems in draw order. */
    systems: IUnityEffectSystem[];
    report: IUnityEffectReport[];
    /** True when nothing showed as the prefab is and every object was switched on (as the library preview card does). */
    woken: boolean;
    /**
     * Builds the effect and plays it.
     * @param bundle pp-luna bundle (GET /v1/ps/<psId>/luna)
     * @param schema field indices of its DTOs (GET /v1/luna/schema)
     * @param textures where its textures are
     */
    build(bundle: unknown, schema: unknown, textures: IUnityEffectTextures): Promise<this>;
    /** Plays from the start (Unity Play on the prefab). */
    restart(): void;
    /** Unity Stop: no new particles, the live ones finish. */
    stop(): void;
    /** Stops and removes every particle. */
    clear(): void;
    /**
     * Drives the effect's clock from the caller's: dt seconds this frame for Babylon's animation ratio. Optional: each
     * system otherwise advances by the scene's frame time (scene.getAnimationRatio() / 60, at most 1/3 s).
     */
    step(dt: number, animationRatio: number): void;
    /** World positions of every live particle. */
    positions(): Vector3[];
    /** Live particles. */
    readonly alive: number;
    /** True once no system emits or has live particles (a looping effect never finishes before stop()). */
    readonly finished: boolean;
    dispose(): void;
}
