// Renderer "babylon-unity": draws a ParticleRecipe with the Unity-style particle engine copied in ./engine
// (babylon-PS-test's babylon-unity-particles, see engine/SOURCE.md).
//
//   ParticleRecipe ──toUnityData() (./toUnityData.ts)──▶ IUnityParticleSystemData (one per emitter) ──▶ UnityParticleSystem ──▶ Babylon scene
//
// Camera fit and auto replay follow babylon-PS-test/demo/RENDER_PS.md section 6.
import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { UnityParticleSystem, UnityParticleMaterial, UnityParticleRandomReset } from "./engine/src/index";
import type { ParticleRecipe, TextureId } from "../../recipe";
import type { AdapterIssue, PreviewEffect, PreviewHost, RendererAdapter } from "../types";
import { toUnityData } from "./toUnityData";

const TEXTURE_URLS: Record<TextureId, string> = {
    soft: new URL("./engine/assets/Default-Particle.png", import.meta.url).href,
    default: new URL("./engine/assets/Default-ParticleSystem.png", import.meta.url).href,
};

/** Unity blend factors [src, dst]: SrcAlpha One / SrcAlpha OneMinusSrcAlpha. */
const BLEND = { additive: [5, 1], alpha: [5, 10] } as const;
const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------------------------- scene

function loadTexture(scene: Scene, url: string): Promise<Texture> {
    return new Promise((resolve, reject) => {
        const tex: Texture = new Texture(url, scene, false, true, Texture.LINEAR_LINEAR_MIPNEAREST, () => resolve(tex), (message) => reject(new Error(`texture ${url}: ${message}`)));
        tex.anisotropicFilteringLevel = 1;
    });
}

type Sample = [number, number, number, number];

class BabylonUnityEffect implements PreviewEffect {
    public readonly issues: AdapterIssue[];
    private _fit: { points: Sample[]; time: number } | null = null;
    private _seen = false;
    private _emptyFor = 0;
    private readonly _observer;

    constructor(
        private readonly _host: BabylonUnityHost,
        private readonly _recipe: ParticleRecipe,
        public readonly systems: UnityParticleSystem[],
        private readonly _root: TransformNode,
        private readonly _textures: Texture[],
        issues: AdapterIssue[]
    ) {
        this.issues = issues;
        this._observer = _host.scene.onAfterRenderObservable.add(() => this._afterRender());
        this._fit = _host.autoFit ? { points: [], time: 0 } : null;
        this.restart();
    }

    public restart(): void {
        for (const ps of this.systems) {
            ps.stop();
            ps.reset();
        }
        UnityParticleRandomReset(this._recipe.seed);
        for (const ps of this.systems) {
            ps.start();
        }
        this._seen = false;
        this._emptyFor = 0;
    }

    public stats() {
        return {
            alive: this.systems.reduce((a, ps) => a + ps.getActiveCount(), 0),
            finished: this.systems.every((ps) => !ps.isAlive()),
        };
    }

    public dispose(): void {
        this._host.scene.onAfterRenderObservable.remove(this._observer);
        for (const ps of this.systems) {
            ps.dispose();
        }
        for (const t of this._textures) {
            t.dispose();
        }
        this._root.dispose();
    }

    /** Stops the camera fit (the user took the camera). */
    public cancelFit(): void {
        this._fit = null;
    }

    private _afterRender() {
        const dt = this._host.engine.getDeltaTime() / 1000;
        const { alive, finished } = this.stats();
        if (this._fit) {
            this._sample(this._fit.points);
            this._fit.time += dt;
            if (this._fit.time >= 2 || (finished && this._fit.time > 0.3)) {
                this._host.frame(this._fit.points);
                this._fit = null;
            }
        }
        // Replay 0.4 s after nothing is left: finished, or no particle alive for that long after some were.
        this._seen ||= alive > 0;
        this._emptyFor = finished || (this._seen && alive === 0) ? this._emptyFor + dt : 0;
        if (this._emptyFor > 0.4) {
            this.restart();
        }
    }

    /** Centre and half size of the visible particles (RENDER_PS.md: fit). */
    private _sample(out: Sample[]) {
        const p = new Vector3();
        for (const ps of this.systems) {
            const sim = ps.simulation;
            if (!sim || !ps.visible) {
                continue;
            }
            const stride = Math.max(1, Math.floor(sim.count / 64));
            for (let u = 0; u < sim.count && out.length < 20000; u += stride) {
                const size = Math.max(Math.abs(sim.size[3 * u]), Math.abs(sim.size[3 * u + 1]), Math.abs(sim.size[3 * u + 2]));
                if (!(size > 0) || sim.color[4 * u + 3] <= 0) {
                    continue;
                }
                sim.particleWorldPosition(u, p);
                out.push([p.x, p.y, p.z, size / 2]);
            }
        }
    }
}

class BabylonUnityHost implements PreviewHost {
    public readonly engine: Engine;
    public readonly scene: Scene;
    public readonly camera: ArcRotateCamera;
    public autoFit = true;
    private _effect: BabylonUnityEffect | null = null;
    private readonly _onResize = () => this.engine.resize();

    constructor(private readonly _canvas: HTMLCanvasElement) {
        // adaptToDeviceRatio (last argument): draw at the screen's pixel ratio, as the library preview does.
        this.engine = new Engine(_canvas, true, { stencil: true }, true);
        this.scene = new Scene(this.engine);
        this.scene.clearColor = new Color4(0, 0, 0, 1);
        // Unity's default view: from −Z looking along +Z, FOV 40°, looking down 15°.
        this.camera = new ArcRotateCamera("cam", -Math.PI / 2, Math.PI / 2 - 15 * DEG, 10, Vector3.Zero(), this.scene);
        this.camera.fov = 40 * DEG;
        this.camera.minZ = 0.01;
        this.camera.lowerRadiusLimit = 0.05;
        this.camera.wheelDeltaPercentage = 0.02;
        this.camera.attachControl(_canvas, true);
        // Taking the camera by hand stops the fit.
        _canvas.addEventListener("pointerdown", this._cancelFit);
        _canvas.addEventListener("wheel", this._cancelFit, { passive: true });
        this.engine.runRenderLoop(() => this.scene.render());
        window.addEventListener("resize", this._onResize);
    }

    private readonly _cancelFit = () => this._effect?.cancelFit();

    public async load(recipe: ParticleRecipe): Promise<BabylonUnityEffect> {
        this._effect?.dispose();
        this._effect = null;
        const root = new TransformNode(recipe.name, this.scene);
        const issues: AdapterIssue[] = [];
        const textures = new Map<TextureId, Texture>();
        for (const e of recipe.emitters) {
            if (!textures.has(e.render.texture)) {
                textures.set(e.render.texture, await loadTexture(this.scene, TEXTURE_URLS[e.render.texture]));
            }
        }
        const systems = recipe.emitters.map((e, i) => {
            const { data, issues: found } = toUnityData(recipe, i);
            issues.push(...found);
            const emitter = new TransformNode(e.id, this.scene);
            emitter.parent = root;
            const ps = new UnityParticleSystem(e.id, e.maxParticles, this.scene, data);
            ps.emitter = emitter;
            ps.gravity.set(e.gravityMps2[0], e.gravityMps2[1], e.gravityMps2[2]);
            ps.sortingOrder = e.render.sortOrder ?? 0;
            ps.drawOrder = i;
            const look = new UnityParticleMaterial(`${e.id}-material`);
            look.mainTexture = textures.get(e.render.texture)!;
            look.blend = [...BLEND[e.render.blend]];
            ps.particleMaterial = look; // set again after changing a field
            return ps;
        });
        this._effect = new BabylonUnityEffect(this, recipe, systems, root, [...textures.values()], issues);
        return this._effect;
    }

    /** Camera on the sampled particles: centre = mean, radius = 92nd percentile of distance + half size. */
    public frame(points: Sample[]) {
        if (!points.length) {
            return;
        }
        const c = [0, 1, 2].map((k) => points.reduce((a, p) => a + p[k], 0) / points.length);
        const d = points.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) + p[3]).sort((a, b) => a - b);
        const r = Math.max(0.05, d[Math.min(d.length - 1, Math.floor(d.length * 0.92))]);
        const aspect = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight());
        const half = Math.atan(Math.tan(this.camera.fov / 2) * Math.min(1, aspect));
        this.camera.target.set(c[0], c[1], c[2]);
        this.camera.radius = (r / Math.sin(half)) * 1.1;
    }

    public dispose(): void {
        this._effect?.dispose();
        this._canvas.removeEventListener("pointerdown", this._cancelFit);
        this._canvas.removeEventListener("wheel", this._cancelFit);
        window.removeEventListener("resize", this._onResize);
        this.engine.dispose();
    }
}

export const babylonUnityAdapter: RendererAdapter = {
    id: "babylon-unity",
    label: "Babylon.js + Unity-style particle engine (babylon-PS-test)",
    mount: async (canvas) => new BabylonUnityHost(canvas),
};
