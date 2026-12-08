/**
 * UnityParticleSystem: a Unity ParticleSystem played in a Babylon scene the way the Particles Library preview plays it
 * (the Luna 7.2 particle system with the Supercent Luna Particle Patch 1.7.1), from the same settings (IUnityParticleSystemData:
 * the library's pp-luna DTO, or Unity YAML).
 *
 * A separate module: it changes no other Babylon class. It draws through public API only (one particle Mesh with thin
 * instances and a ShaderMaterial, on WebGL and WebGPU), steps its simulation in scene.onBeforeRenderObservable, and
 * does not join scene.particleSystems, so nothing that works on Babylon's own particle systems sees it.
 */

import { type Nullable } from "@babylonjs/core/types";
import { type Observer } from "@babylonjs/core/Misc/observable.pure";
import { Matrix, Vector2, Vector3, Vector4, TmpVectors } from "@babylonjs/core/Maths/math.vector.pure";
import { Constants } from "@babylonjs/core/Engines/constants";
import { type Scene } from "@babylonjs/core/scene";
import { type Camera } from "@babylonjs/core/Cameras/camera";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { RenderTargetTexture } from "@babylonjs/core/Materials/Textures/renderTargetTexture";
import { type AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { Buffer, VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { type TransformNode } from "@babylonjs/core/Meshes/transformNode";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import "../shaders/unityParticles.vertex";
import "../shaders/unityParticles.fragment";
import { type IUnityParticleSystemData } from "./unityParticleSystemData";
import { type IUnityCameraInfo, UnityParticleSimulation } from "./unityParticleSimulation";
import { UNITY_INSTANCE_FLOATS } from "./unityStreams";
import { UnityBlendToAlphaMode, UnityCullMode, UnityParticleMaterial } from "./unityParticleMaterial";
import { type UnityParticleShader } from "./unityParticleShader";

/** Per-particle attributes of the instance buffer (UnityParticleSimulation.fillInstances): name, floats, offset. */
const INSTANCE_ATTRIBUTES: Array<[string, number, number]> = [
    ["unityTranslation", 3, 0],
    ["unityRotation", 4, 3],
    ["unityScale", 3, 7],
    ["unityColor", 4, 10],
    ["unitySheet", 4, 14],
    ["unityStream0", 4, 18],
    ["unityStream1", 4, 22],
    ["unityStream2", 4, 26],
];
const PLACEMENT_UNIFORMS = ["unityModelRotation", "unityModelTranslation", "unitySystemScale", "unityCameraRight", "unityCameraUp", "unityCameraForward", "unityEye"];
// Unity's view space looks down -Z: its view matrix is Babylon's with z flipped (the view-projection is the same).
const FLIP_Z = Matrix.Scaling(1, 1, -1);
// Default textures of ShaderLab texture properties (rgba bytes).
const DEFAULT_TEXTURES: Record<string, number[]> = {
    white: [255, 255, 255, 255],
    black: [0, 0, 0, 0],
    gray: [128, 128, 128, 255],
    grey: [128, 128, 128, 255],
    bump: [128, 128, 255, 128],
    red: [255, 0, 0, 255],
    "": [128, 128, 128, 255],
};

// The preview's particle quads (Luna): corners and uv; the stretched quad has its head at the particle.
const QUAD_POSITIONS = [-0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0, 0.5, -0.5, 0];
const QUAD_UVS = [0, 0, 0, 1, 1, 1, 1, 0];
const STRETCH_POSITIONS = [-0.5, -1, 0, -0.5, 0, 0, 0.5, 0, 0, 0.5, -1, 0];
const STRETCH_UVS = [1, 0, 0, 0, 0, 1, 1, 1];
const QUAD_INDICES = [0, 1, 2, 2, 3, 0];

const BILLBOARD = 0;
const STRETCH = 1;
const HORIZONTAL = 2;
const VERTICAL = 3;
const MESH = 4;
const NONE = 5;

// Unity ParticleSystemRenderSpace.
const ALIGN_VIEW = 0;
const ALIGN_WORLD = 1;
const ALIGN_LOCAL = 2;
const ALIGN_VELOCITY = 4;

/** A particle mesh for render mode Mesh, in Unity's coordinates and winding. */
export interface IUnityParticleMesh {
    /** xyz per vertex. */
    positions: ArrayLike<number>;
    /** xyz per vertex. */
    normals?: Nullable<ArrayLike<number>>;
    /** uv per vertex. */
    uvs?: Nullable<ArrayLike<number>>;
    /** rgba per vertex. */
    colors?: Nullable<ArrayLike<number>>;
    /** Triangles. */
    indices: ArrayLike<number>;
}

/**
 * The scene lighting a lit Unity shader reads (Toony Colors Pro 2, URP Lit…): the main directional light and the
 * ambient probe as Unity's 7 spherical harmonics vectors (unity_SHAr … unity_SHC), all in Unity's world space.
 */
export interface IUnityLighting {
    /** Direction towards the main light (Unity: -light.forward), normalized. */
    mainLightDirection: Vector3;
    /** Main light colour × intensity (linear rgb); black: no main light. */
    mainLightColor: Vector3;
    /** unity_SHAr, unity_SHAg, unity_SHAb, unity_SHBr, unity_SHBg, unity_SHBb, unity_SHC. */
    sphericalHarmonics: [Vector4, Vector4, Vector4, Vector4, Vector4, Vector4, Vector4];
}

/** A mesh channel with values (an empty list counts as none). */
function HasData(list: Nullable<ArrayLike<number>> | undefined): list is ArrayLike<number> {
    return !!list && list.length > 0;
}

const SYSTEMS = new WeakMap<
    Scene,
    { systems: Set<UnityParticleSystem>; observer: Nullable<Observer<Camera>>; textures: Map<string, RawTexture>; opaque: Nullable<RenderTargetTexture> }
>();
/** The meshes Unity particle systems draw with (left out of the opaque scene texture). */
const PARTICLE_MESHES = new WeakSet<AbstractMesh>();

/**
 * Orders the scene's Unity particle systems the way the preview draws them (Luna's genericSortTransparent): render
 * queue; sorting order; distance of the particles' centre along the camera (back to front; a zero distance does not
 * count); quad before stretched quad before mesh; then the effect's object order. Babylon draws transparent meshes by
 * alphaIndex first, so each system gets its rank there.
 * @param scene the scene
 * @param camera the camera about to render
 */
// The camera's view direction in world space (camera.getForwardRay's, without needing Ray registered).
const SORT_FORWARD = new Vector3();

function SortSystems(scene: Scene, camera: Camera) {
    const entry = SYSTEMS.get(scene);
    if (!entry) {
        return;
    }
    const eye = camera.globalPosition;
    const forward = SORT_FORWARD.set(0, 0, scene.useRightHandedSystem ? -1 : 1);
    Vector3.TransformNormalToRef(forward, camera.getWorldMatrix(), forward);
    forward.normalize();
    const list: Array<{ system: UnityParticleSystem; queue: number; depth: number; rank: number }> = [];
    for (const system of entry.systems) {
        const c = system.drawCenter;
        const depth = (c.x - eye.x) * forward.x + (c.y - eye.y) * forward.y + (c.z - eye.z) * forward.z;
        const mode = system.renderMode;
        list.push({ system, queue: system.particleMaterial.renderQueue, depth, rank: mode === STRETCH ? 1 : mode === MESH ? 2 : 0 });
    }
    list.sort((a, b) => {
        if (a.queue !== b.queue) {
            return a.queue - b.queue;
        }
        if (a.system.sortingOrder !== b.system.sortingOrder) {
            return a.system.sortingOrder - b.system.sortingOrder;
        }
        if (a.depth && b.depth && a.depth !== b.depth) {
            return a.queue > 2500 ? b.depth - a.depth : a.depth - b.depth;
        }
        if (a.rank !== b.rank) {
            return a.rank - b.rank;
        }
        return a.system.drawOrder - b.system.drawOrder;
    });
    for (let i = 0; i < list.length; i++) {
        list[i].system.mesh.alphaIndex = i;
    }
}

/**
 * A Unity particle system (Particles Library logic) in a Babylon scene.
 */
export class UnityParticleSystem {
    /** Name. */
    public name: string;
    /** The transform the system sits on (Unity's GameObject transform). */
    public emitter: Nullable<TransformNode> = null;
    /** Physics.gravity. */
    public gravity = new Vector3(0, -9.81, 0);
    /** Time.timeScale. */
    public timeScale = 1;
    /** Scales the frame time this system advances by: seconds = updateSpeed × animation ratio / 60. */
    public updateSpeed = 1;
    /** Longest frame simulated in one step (Time.maximumDeltaTime), seconds. */
    public maximumDeltaTime = 1 / 3;
    /** False: simulated but not drawn (renderer disabled). */
    public visible = true;
    /** Renderer sorting order: drawn after systems with a lower value. */
    public sortingOrder = 0;
    /** Position in the effect's object order (depth first through the hierarchy): the last draw-order key. */
    public drawOrder = 0;
    /** Shader time in seconds (Unity's _Time.y) for a material's own shader; advanced by the frame time. */
    public shaderTime = 0;
    /** Lighting for lit shaders; the default has no main light and a black ambient probe. */
    public lighting: IUnityLighting = {
        mainLightDirection: new Vector3(0, 1, 0),
        mainLightColor: new Vector3(0, 0, 0),
        sphericalHarmonics: [new Vector4(), new Vector4(), new Vector4(), new Vector4(), new Vector4(), new Vector4(), new Vector4()],
    };

    /** The particle mesh, drawn once per particle (thin instances). */
    public readonly mesh: Mesh;
    /** Its material (Shaders/unityParticles). */
    public readonly material: ShaderMaterial;
    /** World centre of the particles' bounds, the draw-order distance (updated by refresh). */
    public readonly drawCenter = new Vector3();

    private readonly _scene: Scene;
    private readonly _capacity: number;
    private readonly _instances: Float32Array;
    private readonly _instanceBuffer: Buffer;
    private _simulation: Nullable<UnityParticleSimulation> = null;
    private _subSystems: UnityParticleSystem[] = [];
    private _started = false;
    private _particleMaterial = new UnityParticleMaterial();
    private _particleMesh: Nullable<IUnityParticleMesh> = null;
    private _observer: Nullable<Observer<Scene>>;
    private readonly _modelRotation = new Matrix();
    private _lastDeltaTime = 0;
    private readonly _unityGlobals = {
        view: new Matrix(),
        viewProjection: new Matrix(),
        time: new Vector4(),
        sinTime: new Vector4(),
        cosTime: new Vector4(),
        deltaTime: new Vector4(),
        projectionParams: new Vector4(),
        screenParams: new Vector4(),
        zBufferParams: new Vector4(),
        lightPosition: new Vector4(),
        lightColor: new Vector4(),
        lightData: new Vector4(),
    };
    private readonly _camera: IUnityCameraInfo = {
        position: new Vector3(),
        forward: new Vector3(0, 0, 1),
        up: new Vector3(0, 1, 0),
        right: new Vector3(1, 0, 0),
        fov: 0.8,
        aspect: 1,
        orthographic: false,
    };

    /**
     * @param name name of the system
     * @param capacity most particles drawn at once (Unity max particles)
     * @param scene the scene
     * @param data Unity settings (can be set later)
     */
    constructor(name: string, capacity: number, scene: Scene, data?: Nullable<IUnityParticleSystemData>) {
        this.name = name;
        this._scene = scene;
        this._capacity = Math.max(1, capacity | 0);

        this.mesh = new Mesh(name, scene);
        PARTICLE_MESHES.add(this.mesh);
        this.mesh.isPickable = false;
        this.mesh.alwaysSelectAsActiveMesh = true;
        this.mesh.doNotSyncBoundingInfo = true;

        this.material = new ShaderMaterial(
            name,
            scene,
            { vertex: "unityParticles", fragment: "unityParticles" },
            {
                attributes: ["position", "uv", "color", "normal", ...INSTANCE_ATTRIBUTES.map((a) => a[0])],
                uniforms: ["viewProjection", ...PLACEMENT_UNIFORMS, "mainST", "tint"],
                samplers: ["mainSampler"],
                defines: [],
                needAlphaBlending: true,
            }
        );
        this.mesh.material = this.material;

        // Thin instances: identity world matrices (the shader places the particles) and one interleaved buffer of the
        // particle attributes.
        const matrices = new Float32Array(16 * this._capacity);
        for (let i = 0; i < this._capacity; i++) {
            matrices[16 * i] = matrices[16 * i + 5] = matrices[16 * i + 10] = matrices[16 * i + 15] = 1;
        }
        this.mesh.thinInstanceSetBuffer("matrix", matrices, 16, true);
        this._instances = new Float32Array(UNITY_INSTANCE_FLOATS * this._capacity);
        this._instanceBuffer = new Buffer(scene.getEngine(), this._instances, true, UNITY_INSTANCE_FLOATS, false, true);
        for (const [kind, size, offset] of INSTANCE_ATTRIBUTES) {
            this.mesh.setVerticesBuffer(this._instanceBuffer.createVertexBuffer(kind, offset, size));
        }
        this.mesh.thinInstanceCount = 0;
        this.mesh.isVisible = false;

        let entry = SYSTEMS.get(scene);
        if (!entry) {
            entry = { systems: new Set(), observer: scene.onBeforeCameraRenderObservable.add((camera) => SortSystems(scene, camera)), textures: new Map(), opaque: null };
            SYSTEMS.set(scene, entry);
        }
        entry.systems.add(this);

        this._observer = scene.onBeforeRenderObservable.add(() => this._tick());
        this._updateGeometry();
        this.particleMaterial = this._particleMaterial;
        if (data) {
            this.data = data;
        }
    }

    /** @returns "UnityParticleSystem" */
    public getClassName(): string {
        return "UnityParticleSystem";
    }

    /** The Unity settings it simulates. */
    public get data(): Nullable<IUnityParticleSystemData> {
        return this._simulation ? this._simulation.data : null;
    }

    public set data(data: Nullable<IUnityParticleSystemData>) {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const system = this;
        this._simulation = data
            ? new UnityParticleSimulation(data, {
                  getEmitterNode: () => system.emitter,
                  getSubSimulations: () => system._subSystems.map((s) => s._simulation),
                  get gravity() {
                      return system.gravity;
                  },
                  get timeScale() {
                      return system.timeScale;
                  },
              })
            : null;
        this._simulation?.linkSubEmitters();
        for (const s of this._subSystems) {
            s._simulation?.linkSubEmitters();
        }
        this._updateGeometry();
        this._updateDefines();
    }

    /** The simulation (particle buffers, Unity state). */
    public get simulation(): Nullable<UnityParticleSimulation> {
        return this._simulation;
    }

    /** The systems of the same effect; IUnitySubEmitter.system indexes this list. */
    public get subSystems(): UnityParticleSystem[] {
        return this._subSystems;
    }

    public set subSystems(systems: UnityParticleSystem[]) {
        this._subSystems = systems;
        this._simulation?.linkSubEmitters();
    }

    /** The material's look (Unity shader state and colour model); set it again after changing its fields. */
    public get particleMaterial(): UnityParticleMaterial {
        return this._particleMaterial;
    }

    public set particleMaterial(value: UnityParticleMaterial) {
        this._particleMaterial = value;
        const material = this.material;
        material.alphaMode = UnityBlendToAlphaMode(value.blend[0], value.blend[1]);
        material.needAlphaBlending = () => value.transparent;
        material.disableDepthWrite = !value.zWrite;
        // Unity's front faces are clockwise on screen (the preview draws with frontFace CW); a Babylon mesh's default
        // side orientation is counter-clockwise.
        material.sideOrientation = Constants.MATERIAL_ClockWiseSideOrientation;
        material.backFaceCulling = value.cull !== UnityCullMode.Off;
        material.cullBackFaces = value.cull === UnityCullMode.Back;
        if (value.shader) {
            this._applyShader(value, value.shader);
        } else {
            material.shaderPath = { vertex: "unityParticles", fragment: "unityParticles" };
            material.options.uniforms = ["viewProjection", ...PLACEMENT_UNIFORMS, "mainST", "tint"];
            material.options.samplers = ["mainSampler"];
            material.setTexture("mainSampler", value.mainTexture || this._white());
            material.setVector4("mainST", Vector4.FromArray(value.mainTextureST));
            material.setVector4("tint", Vector4.FromArray(value.tint));
        }
        this._updateDefines();
    }

    /** Binds a translated Unity shader and the material's property values to its uniforms. */
    private _applyShader(value: UnityParticleMaterial, shader: UnityParticleShader) {
        const material = this.material;
        material.shaderPath = { vertex: shader.shaderName, fragment: shader.shaderName };
        material.options.uniforms = [...PLACEMENT_UNIFORMS, ...shader.uniforms.map((u) => u.name)];
        material.options.samplers = shader.samplers.map((u) => u.name);
        for (const sampler of shader.samplers) {
            const slot = value.textures[sampler.name];
            const property = shader.properties[sampler.name];
            // A Built-in GrabPass texture is the screen behind the particle too: the opaque texture stands in for it.
            // Close, not exact: a real GrabPass also holds the transparents drawn before it. Without it the sampler
            // gets the white default, and a distortion that blends fully to the grab (AllIn1VfxGrabPass) draws white.
            const texture =
                sampler.name === "_CameraOpaqueTexture" || shader.grabTextures.includes(sampler.name)
                    ? this._opaqueTexture()
                    : slot && slot.texture
                      ? slot.texture
                      : this._defaultTexture(sampler.name === "_CameraDepthTexture" ? "white" : property ? property.texture || "" : "white");
            material.setTexture(sampler.name, texture);
        }
        for (const u of shader.uniforms) {
            if (u.name.startsWith("unity_") || u.name.startsWith("_Time") || /^(_SinTime|_CosTime|_WorldSpaceCameraPos|_ProjectionParams|_ScreenParams|_ZBufferParams|_MainLightPosition|_MainLightColor|_WorldSpaceLightPos0|_LightColor0)$/.test(u.name)) {
                continue; // per frame (refresh)
            }
            const st = /^(\w+)_ST$/.exec(u.name);
            const texel = /^(\w+)_TexelSize$/.exec(u.name);
            const property = shader.properties[u.name];
            let v: number[];
            if (st) {
                v = value.textures[st[1]] ? value.textures[st[1]].st : [1, 1, 0, 0];
            } else if (texel) {
                const t = value.textures[texel[1]] && value.textures[texel[1]].texture;
                const size = t ? t.getSize() : { width: 1, height: 1 };
                v = [1 / size.width, 1 / size.height, size.width, size.height];
            } else if (value.vectors[u.name]) {
                v = value.vectors[u.name];
            } else if (value.floats[u.name] !== undefined) {
                v = [value.floats[u.name]];
            } else {
                v = property ? property.value : [0];
            }
            if (u.type === "float") {
                material.setFloat(u.name, v[0] ?? 0);
            } else if (u.type === "vec2") {
                material.setVector2(u.name, new Vector2(v[0] ?? 0, v[1] ?? 0));
            } else if (u.type === "vec3") {
                material.setVector3(u.name, new Vector3(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0));
            } else if (u.type === "vec4") {
                material.setVector4(u.name, new Vector4(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0));
            } else if (u.type === "int") {
                material.setInt(u.name, v[0] ?? 0);
            }
        }
    }

    /** Unity's built-in shader variables from the camera, for a translated Unity shader. */
    private _setUnityGlobals(shader: UnityParticleShader) {
        const camera = this._scene.activeCamera;
        if (!camera) {
            return;
        }
        const material = this.material;
        const engine = this._scene.getEngine();
        const g = this._unityGlobals;
        const t = this.shaderTime;
        const dt = this._lastDeltaTime;
        const near = camera.minZ;
        const far = camera.maxZ || 10000;
        const w = engine.getRenderWidth();
        const h = engine.getRenderHeight();
        camera.getViewMatrix().multiplyToRef(FLIP_Z, g.view);
        g.viewProjection.copyFrom(camera.getTransformationMatrix());
        g.time.set(t / 20, t, t * 2, t * 3);
        g.sinTime.set(Math.sin(t / 8), Math.sin(t / 4), Math.sin(t / 2), Math.sin(t));
        g.cosTime.set(Math.cos(t / 8), Math.cos(t / 4), Math.cos(t / 2), Math.cos(t));
        g.deltaTime.set(dt, dt > 0 ? 1 / dt : 0, dt, dt > 0 ? 1 / dt : 0);
        g.projectionParams.set(1, near, far, 1 / far);
        g.screenParams.set(w, h, 1 + 1 / w, 1 + 1 / h);
        g.zBufferParams.set(1 - far / near, far / near, (1 - far / near) / far, 1 / near);
        const light = this.lighting;
        const lit = light.mainLightColor.x > 0 || light.mainLightColor.y > 0 || light.mainLightColor.z > 0;
        g.lightPosition.set(light.mainLightDirection.x, light.mainLightDirection.y, light.mainLightDirection.z, 0);
        g.lightColor.set(light.mainLightColor.x, light.mainLightColor.y, light.mainLightColor.z, 1);
        // URP: y = light count, z = 1 when the main light is not culled by the renderer's layer.
        g.lightData.set(0, lit ? 1 : 0, lit ? 1 : 0, 0);
        const sh = light.sphericalHarmonics;
        const values: Record<string, Matrix | Vector3 | Vector4> = {
            unity_MatrixVP: g.viewProjection,
            unity_MatrixV: g.view,
            unity_ObjectToWorld: Matrix.IdentityReadOnly as Matrix,
            unity_WorldToObject: Matrix.IdentityReadOnly as Matrix,
            _Time: g.time,
            _SinTime: g.sinTime,
            _CosTime: g.cosTime,
            unity_DeltaTime: g.deltaTime,
            _WorldSpaceCameraPos: this._camera.position,
            _ProjectionParams: g.projectionParams,
            _ScreenParams: g.screenParams,
            _ZBufferParams: g.zBufferParams,
            // Main light: URP names and Built-in names.
            _MainLightPosition: g.lightPosition,
            _MainLightColor: g.lightColor,
            unity_LightData: g.lightData,
            _WorldSpaceLightPos0: g.lightPosition,
            _LightColor0: g.lightColor,
            unity_SHAr: sh[0],
            unity_SHAg: sh[1],
            unity_SHAb: sh[2],
            unity_SHBr: sh[3],
            unity_SHBg: sh[4],
            unity_SHBb: sh[5],
            unity_SHC: sh[6],
        };
        for (const u of shader.uniforms) {
            const v = values[u.name];
            if (!v) {
                continue;
            }
            if (v instanceof Matrix) {
                material.setMatrix(u.name, v);
            } else if (v instanceof Vector4) {
                material.setVector4(u.name, v);
            } else {
                material.setVector3(u.name, v);
            }
        }
    }

    /** The mesh drawn per particle in render mode Mesh (Unity's coordinates and winding); null draws nothing there. */
    public get particleMesh(): Nullable<IUnityParticleMesh> {
        return this._particleMesh;
    }

    public set particleMesh(value: Nullable<IUnityParticleMesh>) {
        this._particleMesh = value;
        this._updateGeometry();
        this._updateDefines();
    }

    /** Renderer mode (Unity ParticleSystemRenderMode). */
    public get renderMode(): number {
        return this.data ? this.data.renderer.renderMode : BILLBOARD;
    }

    /** @returns the most particles drawn at once */
    public getCapacity(): number {
        return this._capacity;
    }

    /** @returns the live particle count (drawn up to the capacity) */
    public getActiveCount(): number {
        return this._simulation ? Math.min(this._simulation.count, this._capacity) : 0;
    }

    /** @returns true once started (Play) */
    public isStarted(): boolean {
        return this._started;
    }

    /** @returns true while emitting or particles are alive */
    public isAlive(): boolean {
        return !!this._simulation && this._simulation.isActive;
    }

    /** Unity Play. */
    public start(): void {
        this._started = true;
        this._simulation?.play();
    }

    /** Unity Stop (stop emitting; live particles finish). */
    public stop(): void {
        this._simulation?.stop();
    }

    /** Removes every particle. */
    public reset(): void {
        this._simulation?.clear();
        this.mesh.thinInstanceCount = 0;
        this.mesh.isVisible = false;
    }

    /**
     * World positions of the live particles.
     * @returns one vector per particle
     */
    public getWorldPositions(): Vector3[] {
        const sim = this._simulation;
        const out: Vector3[] = [];
        if (sim) {
            for (let u = 0; u < sim.count; u++) {
                out.push(sim.particleWorldPosition(u, new Vector3()));
            }
        }
        return out;
    }

    /** @internal The active camera as the renderer reads it. */
    public _readCamera(): Nullable<IUnityCameraInfo> {
        const camera = this._scene.activeCamera;
        if (!camera) {
            return null;
        }
        const info = this._camera;
        camera.getViewMatrix().invertToRef(TmpVectors.Matrix[1]);
        const m = TmpVectors.Matrix[1].m;
        info.right.set(m[0], m[1], m[2]).normalize();
        info.up.set(m[4], m[5], m[6]).normalize();
        info.forward.set(m[8], m[9], m[10]).normalize();
        // From the view matrix just read (globalPosition can lag one render behind a camera that was just moved).
        info.position.set(m[12], m[13], m[14]);
        info.fov = camera.fov;
        info.aspect = this._scene.getEngine().getAspectRatio(camera);
        info.orthographic = camera.mode === Constants.ORTHOGRAPHIC_CAMERA;
        return info;
    }

    /** One frame: simulation step, sort, instance data. */
    private _tick() {
        const sim = this._simulation;
        if (!this._started || !sim) {
            return;
        }
        const dt = Math.min((this.updateSpeed * (this._scene.getAnimationRatio() || 1)) / 60, this.maximumDeltaTime);
        this._lastDeltaTime = dt;
        this.shaderTime += dt * this.timeScale;
        if (dt > 0) {
            sim.update(dt, this._scene.getFrameId());
        }
        this.refresh();
    }

    /** Rewrites the instance data from the simulation's current state (sort, camera-facing rotations). */
    public refresh(): void {
        const sim = this._simulation;
        if (!sim) {
            return;
        }
        const camera = this._readCamera();
        sim.sort(camera);
        const count = this.getActiveCount();
        const mode = this.renderMode;
        // Velocity alignment: the preview's particle shader has no rotation for it (alignment_rotation stays zero), so
        // every vertex of a billboard or mesh particle lands on one point and nothing is drawn.
        const unplaced = (mode === BILLBOARD || mode === MESH) && this._alignment() === ALIGN_VELOCITY;
        const drawn =
            this.visible && count > 0 && sim.data.renderer.enabled !== false && mode !== NONE && (mode !== MESH || !!this._particleMesh) && !unplaced;
        this.mesh.thinInstanceCount = drawn ? count : 0;
        this.mesh.isVisible = drawn;
        if (!drawn) {
            return;
        }
        sim.fillInstances(camera, this._instances);
        this._instanceBuffer.update(this._instances);
        this._updateDrawCenter(sim, count);

        const material = this.material;
        Matrix.FromQuaternionToRef(sim.worldRotation, this._modelRotation);
        material.setMatrix("unityModelRotation", this._modelRotation);
        material.setVector3("unityModelTranslation", sim.worldPosition);
        material.setVector3("unitySystemScale", sim.systemScale);
        const c = this._camera;
        material.setVector3("unityCameraRight", c.right);
        material.setVector3("unityCameraUp", c.up);
        material.setVector3("unityCameraForward", c.forward);
        material.setVector3("unityEye", c.position);
        if (this._particleMaterial.shader) {
            this._setUnityGlobals(this._particleMaterial.shader);
        }
    }

    /** The preview's draw-order point: the centre of the box of particle position ± |size|, in world space. */
    private _updateDrawCenter(sim: UnityParticleSimulation, count: number) {
        let x0 = Infinity,
            y0 = Infinity,
            z0 = Infinity,
            x1 = -Infinity,
            y1 = -Infinity,
            z1 = -Infinity;
        const pos = sim.position;
        const size = sim.size;
        for (let u = 0; u < count; u++) {
            const h = 3 * u;
            const r = Math.sqrt(size[h] * size[h] + size[h + 1] * size[h + 1] + size[h + 2] * size[h + 2]);
            x0 = Math.min(x0, pos[h] - r);
            y0 = Math.min(y0, pos[h + 1] - r);
            z0 = Math.min(z0, pos[h + 2] - r);
            x1 = Math.max(x1, pos[h] + r);
            y1 = Math.max(y1, pos[h + 1] + r);
            z1 = Math.max(z1, pos[h + 2] + r);
        }
        this.drawCenter.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
        if (sim.data.main.simulationSpace !== 1) {
            this.drawCenter.applyRotationQuaternionInPlace(sim.worldRotation).addInPlace(sim.worldPosition);
        }
    }

    /** A 1 × 1 white texture shared by the scene's systems (an empty texture slot). */
    private _white(): RawTexture {
        return this._defaultTexture("white");
    }

    /**
     * URP's _CameraOpaqueTexture (Shader Graph's Scene Color): the scene drawn without the Unity particle systems, with
     * its clear colour, before each frame. Made on first use and shared by the scene's systems.
     * @returns the texture
     */
    private _opaqueTexture(): RenderTargetTexture {
        const entry = SYSTEMS.get(this._scene)!;
        if (!entry.opaque) {
            const scene = this._scene;
            const rtt = new RenderTargetTexture("unityCameraOpaque", { ratio: 1 }, scene, false);
            rtt.renderListPredicate = (mesh) => !PARTICLE_MESHES.has(mesh);
            rtt.clearColor = scene.clearColor;
            rtt.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
            rtt.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
            scene.customRenderTargets.push(rtt);
            entry.opaque = rtt;
        }
        return entry.opaque;
    }

    /** A 1 × 1 texture of a ShaderLab default ("white", "black", "gray", "bump"…), shared by the scene's systems. */
    private _defaultTexture(name: string): RawTexture {
        const entry = SYSTEMS.get(this._scene)!;
        const key = DEFAULT_TEXTURES[name] ? name : "";
        let texture = entry.textures.get(key);
        if (!texture) {
            texture = RawTexture.CreateRGBATexture(new Uint8Array(DEFAULT_TEXTURES[key]), 1, 1, this._scene, false, false, Constants.TEXTURE_NEAREST_SAMPLINGMODE);
            entry.textures.set(key, texture);
        }
        return texture;
    }

    private _updateGeometry() {
        const data = new VertexData();
        const mode = this.renderMode;
        const mesh = this._particleMesh;
        if (mode === MESH && mesh) {
            data.positions = Array.from(mesh.positions);
            data.indices = Array.from(mesh.indices);
            // A mesh without UVs (the bundle sends an empty array) reads (0, 0): an empty UV buffer makes WebGL drop the draw.
            data.uvs = HasData(mesh.uvs) ? Array.from(mesh.uvs) : new Array((mesh.positions.length / 3) * 2).fill(0);
            if (HasData(mesh.normals)) {
                data.normals = Array.from(mesh.normals);
            }
            if (HasData(mesh.colors)) {
                data.colors = Array.from(mesh.colors);
            }
        } else {
            data.positions = mode === STRETCH ? STRETCH_POSITIONS : QUAD_POSITIONS;
            data.uvs = mode === STRETCH ? STRETCH_UVS : QUAD_UVS;
            data.indices = QUAD_INDICES;
        }
        for (const kind of [VertexBuffer.NormalKind, VertexBuffer.ColorKind]) {
            if (this.mesh.isVerticesDataPresent(kind)) {
                this.mesh.removeVerticesData(kind);
            }
        }
        data.applyToMesh(this.mesh, false);
    }

    /**
     * The preview's alignment (Unity ParticleSystemRenderSpace): World for stretched particles, Local when the shape
     * aligns to direction, otherwise the renderer's own.
     * @returns the alignment
     */
    private _alignment(): number {
        const data = this.data;
        if (!data) {
            return ALIGN_VIEW;
        }
        return this.renderMode === STRETCH ? ALIGN_WORLD : data.shape.enabled && data.shape.alignToDirection ? ALIGN_LOCAL : data.renderer.alignment;
    }

    private _updateDefines() {
        const defines: string[] = [];
        const data = this.data;
        const mode = this.renderMode;
        if (data) {
            if (data.main.simulationSpace === 1) {
                defines.push("#define UNITY_WORLD_SPACE");
            }
            if (mode === HORIZONTAL) {
                defines.push("#define UNITY_HORIZONTAL");
            } else if (mode === VERTICAL) {
                defines.push("#define UNITY_VERTICAL");
            } else {
                defines.push(["#define UNITY_ALIGN_VIEW", "#define UNITY_ALIGN_WORLD", "#define UNITY_ALIGN_LOCAL", "#define UNITY_FACING"][this._alignment()] || "#define UNITY_ALIGN_VIEW");
            }
        }
        if (mode === MESH && this._particleMesh) {
            if (HasData(this._particleMesh.normals)) {
                defines.push("#define UNITY_MESH_NORMALS");
            }
            if (HasData(this._particleMesh.colors)) {
                defines.push("#define UNITY_MESH_COLORS");
            }
        }
        if (!this._particleMaterial.shader && this.material.alphaMode === Constants.ALPHA_MULTIPLY) {
            defines.push("#define UNITY_MULTIPLY");
        }
        this.material.options.defines = defines;
    }

    /**
     * Releases the system.
     * @param disposeTexture also dispose the material's main texture
     */
    public dispose(disposeTexture = false): void {
        this._scene.onBeforeRenderObservable.remove(this._observer);
        this._observer = null;
        const entry = SYSTEMS.get(this._scene);
        if (entry) {
            entry.systems.delete(this);
            if (!entry.systems.size) {
                this._scene.onBeforeCameraRenderObservable.remove(entry.observer);
                for (const t of entry.textures.values()) {
                    t.dispose();
                }
                if (entry.opaque) {
                    const i = this._scene.customRenderTargets.indexOf(entry.opaque);
                    if (i >= 0) {
                        this._scene.customRenderTargets.splice(i, 1);
                    }
                    entry.opaque.dispose();
                }
                SYSTEMS.delete(this._scene);
            }
        }
        if (disposeTexture) {
            this._particleMaterial.mainTexture?.dispose();
        }
        this._instanceBuffer.dispose();
        this.mesh.dispose(false, false);
        this.material.dispose(false, false);
        this._simulation = null;
        this._started = false;
    }
}
