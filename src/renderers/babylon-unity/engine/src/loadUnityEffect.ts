import { type Scene } from "@babylonjs/core/scene";
import { UnityEffect, type IUnityEffectTextures } from "./effect/effect-build";

/** An effect file written by tools/export-effects.mjs. */
export interface IUnityEffectFile {
    format: "babylon-unity-particles/effect";
    version: 1;
    psId: string;
    name: string;
    /** Field indices of the bundle's DTOs (GET /v1/luna/schema). */
    schema: unknown;
    /** The pp-luna bundle (GET /v1/ps/<psId>/luna), its texture urls relative to the file. */
    bundle: { name: string; [key: string]: unknown };
}

/** Options of loadUnityEffect. */
export interface ILoadUnityEffectOptions {
    /** Play once built (default true). False: built and stopped; call restart() to play. */
    autoplay?: boolean;
}

// Unity's built-in textures, as the library preview ships them (its Luna template's $Builtin bundle).
const BUILTIN_TEXTURES: Record<string, string> = {
    "Default-Particle": new URL("../assets/Default-Particle.png", import.meta.url).href,
    "Default-ParticleSystem": new URL("../assets/Default-ParticleSystem.png", import.meta.url).href,
};

const files = new Map<string, Promise<IUnityEffectFile>>();

/**
 * Reads an effect file (fetched once per url, then kept).
 * @param url the file's url
 * @returns the file
 */
export function fetchUnityEffectFile(url: string): Promise<IUnityEffectFile> {
    const abs = new URL(url, document.baseURI).href;
    let p = files.get(abs);
    if (!p) {
        p = fetch(abs).then(async (r) => {
            if (!r.ok) {
                throw new Error(`${url}: HTTP ${r.status}`);
            }
            const file = (await r.json()) as IUnityEffectFile;
            if (file.format !== "babylon-unity-particles/effect") {
                throw new Error(`${url}: not an effect file (format ${String(file.format)})`);
            }
            return file;
        });
        p.catch(() => files.delete(abs));
        files.set(abs, p);
    }
    return p;
}

/**
 * Textures of an effect file at url: its own next to it, Unity's built-ins from this package.
 * @param url the effect file's url
 * @returns where its textures are
 */
export function unityEffectTextures(url: string): IUnityEffectTextures {
    const base = new URL(url, document.baseURI);
    return {
        textureUrl: (t) => new URL(t.url as string, base).href,
        builtinTextureUrl: async (name) => BUILTIN_TEXTURES[name] ?? null,
    };
}

/**
 * Builds a Particles Library effect exported by tools/export-effects.mjs. Each call builds a new instance (the file is
 * fetched once); dispose() it when done.
 * @param url the effect file (e.g. "/effects/850982d1fde2.json")
 * @param scene the scene
 * @param options options
 * @returns the effect, playing unless options.autoplay is false
 */
export async function loadUnityEffect(url: string, scene: Scene, options: ILoadUnityEffectOptions = {}): Promise<UnityEffect> {
    const file = await fetchUnityEffectFile(url);
    // The systems' settings are made from the bundle and may share its arrays: each instance gets its own copy.
    const bundle = structuredClone(file.bundle);
    const effect = new UnityEffect(scene);
    await effect.build(bundle, file.schema, unityEffectTextures(url));
    if (options.autoplay === false) {
        effect.clear();
    }
    return effect;
}
