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
import { CreateLineSystem } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import type { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { UnityParticleSystem, UnityParticleMaterial, UnityParticleMaterialFromUnity, UnityParticleShader, UnityParticleRandomReset, UnityConstant } from "./engine/src/index";
import type { ParticleRecipe, TextureId } from "../../recipe";
import type { AdapterIssue, CameraView, FramePoint, MountOptions, PreviewEffect, PreviewHost, PreviewSkin, RendererAdapter, SkinLayer } from "../types";
import { toUnityData } from "./toUnityData";
import { PREVIEW_BACKGROUND, PREVIEW_GRID } from "../preview-settings";
import { isFireColoured, keepRecipeColour } from "../skin-recolour";

const TEXTURE_URLS: Record<TextureId, string> = {
    soft: new URL("./engine/assets/Default-Particle.png", import.meta.url).href,
    default: new URL("./engine/assets/Default-ParticleSystem.png", import.meta.url).href,
};

/** Unity blend factors [src, dst]: SrcAlpha One / SrcAlpha OneMinusSrcAlpha. */
const BLEND = { additive: [5, 1], alpha: [5, 10] } as const;
const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------------------------- scene

/** Floor grid on XZ at y = 0: minor and major lines, and the X and Z axes through the origin (PREVIEW_GRID). */
function createGrid(scene: Scene): LinesMesh {
    const g = PREVIEW_GRID;
    const color = (hex: string) => Color4.FromHexString(`${hex}FF`);
    const lines: Vector3[][] = [];
    const colors: Color4[][] = [];
    const add = (a: Vector3, b: Vector3, c: Color4) => (lines.push([a, b]), colors.push([c, c]));
    const n = Math.round(g.extentM / g.minorM);
    const perMajor = Math.round(g.majorM / g.minorM);
    for (let i = -n; i <= n; i++) {
        if (i === 0) continue; // the axes are drawn below
        const v = i * g.minorM;
        const c = color(i % perMajor === 0 ? g.major : g.minor);
        add(new Vector3(v, 0, -g.extentM), new Vector3(v, 0, g.extentM), c);
        add(new Vector3(-g.extentM, 0, v), new Vector3(g.extentM, 0, v), c);
    }
    add(new Vector3(-g.extentM, 0, 0), new Vector3(g.extentM, 0, 0), color(g.axisX));
    add(new Vector3(0, 0, -g.extentM), new Vector3(0, 0, g.extentM), color(g.axisZ));
    const mesh = CreateLineSystem("preview-grid", { lines, colors }, scene);
    mesh.isPickable = false;
    // No depth write: particles drawn later always cover the lines, so the floor never cuts into a particle.
    mesh.material!.disableDepthWrite = true;
    return mesh;
}

/**
 * A texture as Unity imported it: alpha from the file (1), from grey scale (2: mean of r, g, b, as the Particles
 * Library preview does) or none (0: opaque); mip maps only for power-of-two sizes.
 */
async function loadImportedTexture(scene: Scene, url: string, alphaUsage: 0 | 1 | 2, mipmaps: boolean, wrap: "repeat" | "clamp"): Promise<Texture> {
    const img = new Image();
    img.src = url;
    await img.decode();
    let src = url;
    if (alphaUsage !== 1) {
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, img.width, img.height);
        const d = data.data;
        for (let i = 0; i < d.length; i += 4) d[i + 3] = alphaUsage === 2 ? Math.round((d[i] + d[i + 1] + d[i + 2]) / 3) : 255;
        ctx.putImageData(data, 0, 0);
        src = canvas.toDataURL("image/png");
    }
    const pot = (n: number) => n > 0 && (n & (n - 1)) === 0;
    const mips = mipmaps && pot(img.width) && pot(img.height);
    return new Promise((resolve, reject) => {
        const tex: Texture = new Texture(src, scene, !mips, true, mips ? Texture.LINEAR_LINEAR_MIPNEAREST : Texture.LINEAR_LINEAR, () => resolve(tex), (message) => reject(new Error(`texture ${url}: ${message}`)));
        tex.wrapU = tex.wrapV = wrap === "clamp" ? Texture.CLAMP_ADDRESSMODE : Texture.WRAP_ADDRESSMODE;
    });
}

function loadTexture(scene: Scene, url: string): Promise<Texture> {
    return new Promise((resolve, reject) => {
        const tex: Texture = new Texture(url, scene, false, true, Texture.LINEAR_LINEAR_MIPNEAREST, () => resolve(tex), (message) => reject(new Error(`texture ${url}: ${message}`)));
        tex.anisotropicFilteringLevel = 1;
    });
}

class BabylonUnityEffect implements PreviewEffect {
    public readonly issues: AdapterIssue[];
    private _fit: { points: FramePoint[]; time: number } | null = null;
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

    public seek(tSec: number, dtSec: number): number {
        // UnityParticleSystem._tick steps updateSpeed × animation ratio / 60 s; still mode holds the ratio at 1.
        if (Math.abs(dtSec - 1 / 60) > 1e-9) {
            throw new Error(`babylon-unity steps 1/60 s only, got dt ${dtSec}`);
        }
        if (!this._host.still) {
            throw new Error("seek() needs a host mounted with { still: true }");
        }
        const steps = Math.max(0, Math.round(tSec / dtSec));
        this.restart();
        for (let k = 0; k < steps; k++) {
            this._host.scene.render();
        }
        if (steps === 0) {
            // Draw the start without advancing it.
            this.systems.forEach((ps) => (ps.updateSpeed = 0));
            this._host.scene.render();
            this.systems.forEach((ps) => (ps.updateSpeed = 1));
        }
        return steps;
    }

    public stats() {
        const emitters = this.systems.map((ps, i) => ({ id: this._recipe.emitters[i].id, alive: ps.getActiveCount() }));
        return {
            alive: emitters.reduce((a, e) => a + e.alive, 0),
            finished: this.systems.every((ps) => !ps.isAlive()),
            emitters,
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
        if (this._host.still) {
            return;
        }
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
    private _sample(out: FramePoint[]) {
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
    private readonly _orbit: ArcRotateCamera;
    private readonly _grid: LinesMesh;
    public readonly autoFit: boolean;
    /** Frozen-frame review (MountOptions.still): frames are drawn only by BabylonUnityEffect.seek(). */
    public readonly still: boolean;
    private readonly _skin: PreviewSkin | null;
    private readonly _skinShaders = new Map<string, UnityParticleShader>();
    private _effect: BabylonUnityEffect | null = null;
    private readonly _onResize = () => this.engine.resize();

    constructor(
        private readonly _canvas: HTMLCanvasElement,
        options: MountOptions
    ) {
        this.still = options.still ?? false;
        this._skin = options.skin ?? null;
        this.autoFit = !this.still;
        // adaptToDeviceRatio (last argument): draw at the screen's pixel ratio, as the library preview does. Still
        // mode keeps the drawn frame in the buffer so a screenshot always sees it.
        this.engine = new Engine(_canvas, true, { stencil: true, preserveDrawingBuffer: this.still }, true);
        this.scene = new Scene(this.engine);
        this.scene.clearColor = Color4.FromHexString(`${PREVIEW_BACKGROUND}FF`);
        this._grid = createGrid(this.scene);
        this._grid.setEnabled(options.grid ?? false);
        // Unity's default view: from −Z looking along +Z, FOV 40°, looking down 15°.
        this._orbit = new ArcRotateCamera("cam", -Math.PI / 2, Math.PI / 2 - 15 * DEG, 10, Vector3.Zero(), this.scene);
        this._orbit.fov = 40 * DEG;
        this._orbit.minZ = 0.01;
        this._orbit.lowerRadiusLimit = 0.05;
        this._orbit.wheelDeltaPercentage = 0.02;
        this._orbit.attachControl(_canvas, true);
        // Taking the camera by hand stops the fit.
        _canvas.addEventListener("pointerdown", this._cancelFit);
        _canvas.addEventListener("wheel", this._cancelFit, { passive: true });
        if (this.still) {
            // Every frame advances 1/60 s of simulation, whatever the real frame time.
            this.scene.getAnimationRatio = () => 1;
        } else {
            this.engine.runRenderLoop(() => this.scene.render());
        }
        window.addEventListener("resize", this._onResize);
    }

    private readonly _cancelFit = () => this._effect?.cancelFit();

    /**
     * A skin layer's library material: its translated shader (made once per role), property values and textures, the
     * textures loaded as Unity imported them (alpha source, mip maps, wrap). `values` replaces the material's own
     * floats and colours (keepRecipeColour for an emitter that is not fire-coloured).
     */
    private async _skinMaterial(skin: SkinLayer, textures: Map<string, Texture>, values: { floats: Record<string, number>; colors: Record<string, number[]> }): Promise<UnityParticleMaterial> {
        let shader = this._skinShaders.get(skin.role);
        if (!shader) {
            shader = new UnityParticleShader(skin.program);
            this._skinShaders.set(skin.role, shader);
        }
        const slots: Record<string, { texture: Texture | null; st: number[] }> = {};
        for (const [slot, t] of Object.entries(skin.material.textures)) {
            const url = t.file ?? (t.builtin === "Default-Particle" ? TEXTURE_URLS.soft : t.builtin === "Default-ParticleSystem" ? TEXTURE_URLS.default : null);
            if (t.builtin && !url) throw new Error(`skin ${skin.role}: built-in texture ${t.builtin} is not shipped`);
            let tex: Texture | null = null;
            if (url) {
                const key = `${url}|${t.alphaUsage ?? 1}|${t.mipmaps ?? true}|${t.wrap ?? "repeat"}`;
                if (!textures.has(key)) textures.set(key, await loadImportedTexture(this.scene, url, t.alphaUsage ?? 1, t.mipmaps ?? true, t.wrap ?? "repeat"));
                tex = textures.get(key)!;
            }
            slots[slot] = { texture: tex, st: t.st };
        }
        return UnityParticleMaterialFromUnity({ name: skin.material.name, shaderName: skin.material.shaderName, floats: values.floats, colors: values.colors, textures: slots, renderQueue: 3000 }, shader);
    }

    public async load(recipe: ParticleRecipe): Promise<BabylonUnityEffect> {
        this._effect?.dispose();
        this._effect = null;
        const root = new TransformNode(recipe.name, this.scene);
        const issues: AdapterIssue[] = [];
        // Texture per emitter: the recipe's allowlisted id; in a material trial, the skin layer's material instead.
        const textures = new Map<string, Texture>();
        const skinOf = (id: string): SkinLayer | undefined => this._skin?.layers.find((l) => l.keywords.some((k) => id.toLowerCase().includes(k)));
        // A material recolours only fire-coloured emitters; any other keeps the recipe's hue (skin-recolour.ts).
        const recolourOf = (e: ParticleRecipe["emitters"][number], skin: SkinLayer) =>
            isFireColoured(e.colorGradient) ? { floats: skin.material.floats, colors: skin.material.colors, changes: [] as string[] } : keepRecipeColour(skin.material);
        const skinKey = (skin: SkinLayer, changes: string[]) => `${skin.role}|${changes.length > 0}`;
        const skinMaterials = new Map<string, UnityParticleMaterial>();
        for (const e of recipe.emitters) {
            const skin = skinOf(e.id);
            if (skin) {
                const values = recolourOf(e, skin);
                const key = skinKey(skin, values.changes);
                if (!skinMaterials.has(key)) skinMaterials.set(key, await this._skinMaterial(skin, textures, values));
                continue;
            }
            const url = TEXTURE_URLS[e.render.texture];
            if (!textures.has(url)) {
                textures.set(url, await loadTexture(this.scene, url));
            }
        }
        const systems = recipe.emitters.map((e, i) => {
            const { data, issues: found } = toUnityData(recipe, i);
            issues.push(...found);
            const skin = skinOf(e.id);
            const skinChanges = skin ? recolourOf(e, skin).changes : [];
            if (skin) {
                const m = skin.material;
                const main = m.textures._MainTex?.file?.split("/").pop() ?? m.textures._MainTex?.builtin ?? "";
                issues.push({
                    emitterId: e.id,
                    field: "render",
                    severity: "approximated",
                    note: `preview skin "${this._skin!.name}" (${skin.role}): material ${m.name}, shader ${m.shaderName} [${m.keywords.join(" ")}], ${main}${skin.tiles ? `, ${skin.tiles[0]}×${skin.tiles[1]} sheet, random tile` : ""}; replaces texture "${e.render.texture}" and blend "${e.render.blend}"${skinChanges.length ? `; colour not fire-coloured, recipe hue kept (${skinChanges.join(", ")})` : ""}`,
                });
                if (skin.vertexStreams) data.renderer.vertexStreams = [...skin.vertexStreams];
                if (skin.tiles) {
                    const t = data.textureSheetAnimation;
                    t.enabled = true;
                    t.mode = 0; // Grid
                    t.timeMode = 0; // Lifetime
                    t.numTilesX = skin.tiles[0];
                    t.numTilesY = skin.tiles[1];
                    t.animation = 0; // Whole sheet
                    t.frameOverTime = UnityConstant(0);
                    // Normalized start frame (× tile count in the engine): one random tile per particle, as Real Fire.
                    t.startFrame = { mode: 3, minScalar: 0, scalar: 0.9999 };
                    t.cycleCount = 1;
                }
            }
            const emitter = new TransformNode(e.id, this.scene);
            emitter.parent = root;
            const ps = new UnityParticleSystem(e.id, e.maxParticles, this.scene, data);
            ps.emitter = emitter;
            ps.gravity.set(e.gravityMps2[0], e.gravityMps2[1], e.gravityMps2[2]);
            ps.sortingOrder = e.render.sortOrder ?? 0;
            ps.drawOrder = i;
            if (skin) {
                ps.particleMaterial = skinMaterials.get(skinKey(skin, skinChanges))!;
            } else {
                const look = new UnityParticleMaterial(`${e.id}-material`);
                look.mainTexture = textures.get(TEXTURE_URLS[e.render.texture])!;
                look.blend = [...BLEND[e.render.blend]];
                ps.particleMaterial = look; // set again after changing a field
            }
            return ps;
        });
        this._effect = new BabylonUnityEffect(this, recipe, systems, root, [...textures.values()], issues);
        return this._effect;
    }

    /** Camera on the sampled particles: centre = mean, radius = 92nd percentile of distance + half size. */
    public camera(): CameraView {
        const t = this._orbit.target;
        return { radius: this._orbit.radius, target: [t.x, t.y, t.z] };
    }

    public setCamera(view: CameraView): void {
        this._orbit.target.set(view.target[0], view.target[1], view.target[2]);
        this._orbit.radius = view.radius;
    }

    public setGrid(visible: boolean): void {
        this._grid.setEnabled(visible);
    }

    public whenReady(): Promise<void> {
        return this.scene.whenReadyAsync();
    }

    public frame(points: FramePoint[]) {
        if (!points.length) {
            return;
        }
        const c = [0, 1, 2].map((k) => points.reduce((a, p) => a + p[k], 0) / points.length);
        const d = points.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) + p[3]).sort((a, b) => a - b);
        const r = Math.max(0.05, d[Math.min(d.length - 1, Math.floor(d.length * 0.92))]);
        const aspect = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight());
        const half = Math.atan(Math.tan(this._orbit.fov / 2) * Math.min(1, aspect));
        this._orbit.target.set(c[0], c[1], c[2]);
        this._orbit.radius = (r / Math.sin(half)) * 1.1;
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
    mount: async (canvas, options = {}) => new BabylonUnityHost(canvas, options),
};
