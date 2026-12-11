// Splits effects into layers and measures each layer by code: every ParticleSystem of each effect, cut out in memory
// (layers.ts) from the bundle queried from the Particles Library (library.ts), run alone in a headless run of the
// engine (seeded, fixed dt). Writes only cards.json: per layer a pointer { psId, objectId }, what it is made of
// (blend, shader, textures, emission, shape) and the measurements. No effect data is saved.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.pure";
import { lunaBundleSystems } from "../renderers/babylon-unity/engine/src/effect/pp-luna-data.js";
import { PROJECT_GRAVITY } from "../renderers/babylon-unity/engine/src/effect/preview-settings.js";
import { UnityParticleRandomReset, UnityParticleSimulation } from "../renderers/babylon-unity/engine/src/unity/unityParticleSimulation";
import type { IUnityMinMaxCurve, IUnityParticleSystemData } from "../renderers/babylon-unity/engine/src/unity/unityParticleSystemData";
import { UNITY_INSTANCE_FLOATS } from "../renderers/babylon-unity/engine/src/unity/unityStreams";
import { withSeededMathRandom } from "../inspector/capture/random";
import { layerIds, bakedMatrices, type LayerPack } from "./layers";
import { tuneDto, type Tune } from "./tune";
import type { Library } from "./library";
import { CARDS_FILE, ROOT } from "./paths";
import type { FlowLabel, LayerCard, LayerFlow, LayerMeasure, LunaBundle, LunaObject } from "./types";

const SEED = 7;
const DT = 1 / 30;
const RENDER_MODES = ["billboard", "stretched", "horizontal", "vertical", "mesh", "none"];
const SPACES = ["local", "world", "custom"] as const;
const SHAPES: Record<number, string> = {
    0: "sphere", 1: "sphere shell", 2: "hemisphere", 3: "hemisphere shell", 4: "cone", 5: "box", 6: "mesh", 7: "cone shell",
    8: "cone volume", 9: "cone volume shell", 10: "circle", 11: "circle edge", 12: "edge", 13: "mesh renderer",
    14: "skinned mesh", 15: "box shell", 16: "box edge", 17: "donut", 18: "rectangle", 19: "sprite", 20: "sprite renderer",
};
const r3 = (v: number) => Math.round(v * 1000) / 1000;

function blendOf(bundle: LunaBundle, matKey: string | null | undefined): LayerCard["blend"] {
    const m = matKey ? bundle.materials[matKey] : undefined;
    const p = m?.program ? bundle.programs[m.program] : undefined;
    if (!p) return "other";
    if ((Array.isArray(p.grabTextures) && p.grabTextures.length) || /grabpass/i.test(p.shaderName)) return "distortion";
    // A blend factor is a number, or the name of the material float that holds it (_SrcBlend, _SrcMode…).
    const factor = (v: unknown) => (typeof v === "string" ? m?.floats?.[v] : v);
    const [src, dst] = (p.state?.blend ?? []).map(factor);
    if (dst === 1) return "additive";
    if (src === 5 && dst === 10) return "alpha";
    if (src === 1 && dst === 10) return "premultiplied";
    return "other";
}

/** Material colour the shader multiplies particles by (Unity's legacy particle shaders: _TintColor × 2). */
function tintOf(bundle: LunaBundle, matKey: string | null | undefined): number[] {
    const c = matKey ? bundle.materials[matKey]?.colors : undefined;
    if (c?._TintColor) return c._TintColor.slice(0, 3).map((v) => v * 2).concat(c._TintColor[3] ?? 1);
    return c?._Color ?? c?._BaseColor ?? [1, 1, 1, 1];
}

function hueName([r, g, b]: number[]): string {
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const v = max, s = max > 0 ? (max - min) / max : 0;
    if (v < 0.15) return "black";
    if (s < 0.2) return v > 0.75 ? "white" : "grey";
    let h = 0;
    if (max === r) h = ((g - b) / (max - min)) % 6;
    else if (max === g) h = (b - r) / (max - min) + 2;
    else h = (r - g) / (max - min) + 4;
    h = (h * 60 + 360) % 360;
    const names: [number, string][] = [[15, "red"], [40, "orange"], [65, "yellow"], [160, "green"], [200, "cyan"], [255, "blue"], [290, "purple"], [335, "pink"], [360, "red"]];
    return names.find(([lim]) => h < lim)![1];
}

function curveText(c: IUnityMinMaxCurve): string {
    if (c.mode === 0) return String(r3(c.scalar));
    if (c.mode === 3) return `${r3(c.minScalar)}–${r3(c.scalar)}`;
    return `curve ×${r3(c.scalar)}`;
}

function emissionText(d: IUnityParticleSystemData): string {
    const parts: string[] = [];
    if (!d.emission.enabled) return "emission off";
    const rate = d.emission.rateOverTime;
    if (rate && (rate.scalar || rate.minScalar)) parts.push(`rate ${curveText(rate)}/s`);
    for (const b of d.emission.bursts ?? []) {
        parts.push(`burst ${curveText(b.count)} at ${r3(b.time)} s${b.cycleCount !== 1 ? ` ×${b.cycleCount || "∞"} every ${r3(b.repeatInterval)} s` : ""}`);
    }
    return parts.join(", ") || "no emission";
}

/** A mesh's box: [minX, minY, minZ, maxX, maxY, maxZ]. */
function meshBox(pos: ArrayLike<number>): number[] {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = 0; i + 2 < pos.length; i += 3) for (let a = 0; a < 3; a++) {
        b[a] = Math.min(b[a], pos[i + a]);
        b[a + 3] = Math.max(b[a + 3], pos[i + a]);
    }
    return b;
}

const pct = (a: number[], p: number) => {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y);
    return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))];
};

/** Unity's built-in meshes as Luna draws them (Quad 1 × 1 in XY, Sphere d 1, …): xyz per vertex. */
let primitives: Record<string, { positions: number[] }> | null = null;

/**
 * The vertices (xyz) of the mesh a Mesh-mode renderer draws each particle with: a built-in (Quad, Sphere…) or the
 * bundle's own geometry; null for other modes or a mesh the bundle lacks (the engine draws nothing then).
 */
export function particleMeshPositions(bundle: Pick<LunaBundle, "meshes">, object: LunaObject): number[] | null {
    if (object.renderer?.renderMode !== 4) return null;
    const key = object.renderer.meshes?.[0];
    const g = key ? (bundle.meshes?.[key] as { builtin?: string; vertices?: unknown[] } | undefined) : undefined;
    if (g?.builtin) {
        primitives ??= JSON.parse(readFileSync(resolve(ROOT, "src/renderers/babylon-unity/engine/src/effect/luna-primitives.json"), "utf8"));
        return primitives![g.builtin]?.positions ?? null;
    }
    if (!g?.vertices?.length) return null;
    return g.vertices.flatMap((v) => (typeof v === "number" ? [v] : Array.isArray(v) ? v.slice(0, 3) : [(v as V3o).x, (v as V3o).y, (v as V3o).z]));
}
type V3o = { x: number; y: number; z: number };

/**
 * Runs one layer alone (seeded, fixed dt) and measures what it draws, by its render mode as the engine draws it
 * (unityParticleSimulation fillInstances): a billboard or vertical billboard is a square of its size facing the
 * camera; a horizontal billboard lies flat (XZ); a stretched particle is a streak of its size wide, lengthScale ×
 * size + velocityScale × speed long, trailing behind it along its velocity; a mesh particle is its mesh, scaled by its
 * 3D size and turned by its rotation. meanSize is each particle's longest drawn side. Until 2026-12-11 every mode was
 * measured as a billboard: a flat ring 5 m wide counted 5 m tall, a 2 m streak counted as its 0.1 m width.
 */
export function measure(data: IUnityParticleSystemData, world: Matrix, tint: number[], mesh: ArrayLike<number> | null = null): LayerMeasure {
    const scaling = new Vector3(), rotation = new Quaternion(), position = new Vector3();
    world.decompose(scaling, rotation, position);
    const node = { getWorldMatrix: () => world, computeWorldMatrix: () => world, scaling, parent: null };
    const delay = data.main.startDelay ? Math.max(data.main.startDelay.scalar, data.main.startDelay.minScalar ?? 0) : 0;
    const window = data.main.loop ? 4 : Math.min(8, delay + data.main.duration + 6);
    return withSeededMathRandom(SEED, () => {
        const sim = new UnityParticleSimulation(data, { getEmitterNode: () => node, getSubSimulations: () => [], gravity: new Vector3(...PROJECT_GRAVITY), timeScale: 1 });
        UnityParticleRandomReset(SEED);
        sim.play();
        const left: number[] = [], right: number[] = [], bottom: number[] = [], top: number[] = [], back: number[] = [], front: number[] = [];
        const sizes: number[] = [], speeds: number[] = [];
        const dir = new Vector3(), col = [0, 0, 0, 0];
        let colN = 0, maxAlive = 0, peakSec = 0, steadySum = 0, steadyN = 0, emptyN = 0, endSec: number | null = null, lifeMin = Infinity, lifeMax = 0, seen = false;
        const p = new Vector3(), v = new Vector3();
        // Where the engine draws a quad: its size times the system scale (a scaled parent), moved by the renderer's
        // pivot (pivot × drawn size, laid on the billboard's right and up; a stretched particle has none). A flame sprite
        // with pivot y 0.4 draws 0.4 of its size above its particle (Blue Fire's BackgroundFire: 0.42 m).
        const r = data.renderer;
        const pivot = r && r.renderMode !== 1 && r.pivot?.some((v) => v) ? r.pivot : null;
        const mode = r?.renderMode ?? 0;
        // The mesh's box (local), for Mesh mode; the engine draws nothing without one, nor in mode None.
        const box = mode === 4 && mesh && mesh.length >= 3 ? meshBox(mesh) : null;
        let inst = new Float32Array(0);
        const q = new Quaternion(), corner = new Vector3(), tail = new Vector3();
        const steps = Math.ceil(window / DT);
        // Each particle's first and last world position (by birth id), for flow: the centre, before the pivot.
        const travel = new Map<number, [number, number, number, number, number, number]>();
        for (let k = 1; k <= steps; k++) {
            sim.update(DT, k);
            const t = k * DT;
            for (let u = 0; u < sim.count; u++) {
                sim.particleWorldPosition(u, p);
                const id = sim.born[u];
                const tr = travel.get(id);
                if (tr) { tr[3] = p.x; tr[4] = p.y; tr[5] = p.z; }
                else travel.set(id, [p.x, p.y, p.z, p.x, p.y, p.z]);
            }
            if (sim.count > maxAlive) { maxAlive = sim.count; peakSec = t; }
            if (t >= 1) { steadySum += sim.count; steadyN++; if (!sim.count) emptyN++; }
            if (sim.count) seen = true;
            if (seen && !sim.isActive && endSec === null) endSec = r3(t);
            if (k % 2) continue;
            // What the engine hands the shader per particle: the stretched length, the mesh's rotation.
            if (mode === 1 || box) {
                if (inst.length < sim.count * UNITY_INSTANCE_FLOATS) inst = new Float32Array(sim.count * UNITY_INSTANCE_FLOATS * 2);
                sim.fillInstances(null, inst);
            }
            for (let u = 0; u < sim.count; u++) {
                sim.particleWorldPosition(u, p);
                const sys = sim.systemScale;
                const sx = sim.size[3 * u] * Math.abs(sys.x), sy = sim.size[3 * u + 1] * Math.abs(sys.y);
                let s = Math.max(sx, sy);
                if (pivot) {
                    // Turned by the particle's own rotation about the view axis (billboards; z for a mesh as well).
                    const a = -sim.rotation[3 * u + 2], c = Math.cos(a), n = Math.sin(a);
                    const px = pivot[0] * sx, py = pivot[1] * sy;
                    if (r!.renderMode === 2) p.addInPlaceFromFloats(px * c - py * n, pivot[2] * s, px * n + py * c);
                    else p.addInPlaceFromFloats(px * c - py * n, px * n + py * c, 0);
                }
                const vx = sim.totalVelocity[3 * u], vy = sim.totalVelocity[3 * u + 1], vz = sim.totalVelocity[3 * u + 2];
                const sp = Math.hypot(vx, vy, vz);
                let lo = [p.x - s / 2, p.y - s / 2, p.z - s / 2], hi = [p.x + s / 2, p.y + s / 2, p.z + s / 2];
                if (mode === 1) {
                    // A streak sx wide from the particle back along its velocity (STRETCH_POSITIONS: y −1…0).
                    const len = inst[u * UNITY_INSTANCE_FLOATS + 8] * Math.abs(sys.y);
                    tail.set(vx, vy, vz);
                    if (data.main.simulationSpace !== 1) tail.applyRotationQuaternionInPlace(sim.worldRotation);
                    if (sp > 1e-6) tail.scaleInPlace(-len / sp).addInPlace(p);
                    else tail.copyFrom(p);
                    lo = [Math.min(p.x, tail.x) - sx / 2, Math.min(p.y, tail.y) - sx / 2, Math.min(p.z, tail.z) - sx / 2];
                    hi = [Math.max(p.x, tail.x) + sx / 2, Math.max(p.y, tail.y) + sx / 2, Math.max(p.z, tail.z) + sx / 2];
                    s = Math.max(sx, len);
                } else if (mode === 2) {
                    // Flat on the ground: as wide and deep as its size, no height.
                    lo = [p.x - sx / 2, p.y, p.z - sy / 2];
                    hi = [p.x + sx / 2, p.y, p.z + sy / 2];
                } else if (box) {
                    // The ellipsoid inside the mesh's box (exact for a sphere; a ring or halo drawn on a quad fills about
                    // its inscribed disc, not its corners, which a turned square would push out by up to √2), scaled by
                    // the 3D size, turned by the instance rotation (and the system's, simulated locally).
                    const b = u * UNITY_INSTANCE_FLOATS;
                    q.set(inst[b + 3], inst[b + 4], inst[b + 5], inst[b + 6]);
                    if (data.main.simulationSpace !== 1) sim.worldRotation.multiplyToRef(q, q);
                    const k3 = [inst[b + 7] * Math.abs(sys.x), inst[b + 8] * Math.abs(sys.y), inst[b + 9] * Math.abs(sys.z)];
                    const half = [0, 1, 2].map((a) => ((box[a + 3] - box[a]) / 2) * k3[a]);
                    corner.set(((box[0] + box[3]) / 2) * k3[0], ((box[1] + box[4]) / 2) * k3[1], ((box[2] + box[5]) / 2) * k3[2]).applyRotationQuaternionInPlace(q).addInPlace(p);
                    const reach = [0, 0, 0];
                    for (let a = 0; a < 3; a++) {
                        tail.set(a === 0 ? half[0] : 0, a === 1 ? half[1] : 0, a === 2 ? half[2] : 0).applyRotationQuaternionInPlace(q);
                        reach[0] += tail.x * tail.x;
                        reach[1] += tail.y * tail.y;
                        reach[2] += tail.z * tail.z;
                    }
                    const [ex, ey, ez] = reach.map(Math.sqrt);
                    lo = [corner.x - ex, corner.y - ey, corner.z - ez];
                    hi = [corner.x + ex, corner.y + ey, corner.z + ez];
                    s = 2 * Math.max(...half);
                }
                left.push(lo[0]); right.push(hi[0]); bottom.push(lo[1]); top.push(hi[1]); back.push(lo[2]); front.push(hi[2]);
                sizes.push(s);
                speeds.push(sp);
                if (sp > 1e-6) {
                    v.set(vx / sp, vy / sp, vz / sp);
                    if (data.main.simulationSpace !== 1) v.applyRotationQuaternionInPlace(sim.worldRotation);
                    dir.addInPlace(v);
                }
                const a = sim.color[4 * u + 3];
                for (let c = 0; c < 3; c++) col[c] += sim.color[4 * u + c] * a;
                col[3] += a;
                colN++;
                lifeMin = Math.min(lifeMin, sim.lifetimes[u]);
                lifeMax = Math.max(lifeMax, sim.lifetimes[u]);
            }
        }
        const meanColor = col[3] > 0 ? [col[0] / col[3], col[1] / col[3], col[2] / col[3], col[3] / Math.max(1, colN)] : [0, 0, 0, 0];
        const tinted = meanColor.map((v, i) => Math.min(1, v * (tint[i] ?? 1)));
        const len = dir.length();
        const bounds = { x: [r3(pct(left, 0.05)), r3(pct(right, 0.95))], y: [r3(pct(bottom, 0.05)), r3(pct(top, 0.95))], z: [r3(pct(back, 0.05)), r3(pct(front, 0.95))] } as LayerMeasure["bounds"];
        return {
            windowSec: r3(window),
            dt: r3(DT),
            loop: data.main.loop,
            prewarm: data.main.prewarm,
            durationSec: r3(data.main.duration),
            lifetimeSec: [r3(Number.isFinite(lifeMin) ? lifeMin : 0), r3(lifeMax)],
            maxAlive,
            peakSec: r3(peakSec),
            meanAlive: r3(steadyN ? steadySum / steadyN : 0),
            emptySec: r3(emptyN * DT),
            endSec,
            bounds,
            width: r3(bounds.x[1] - bounds.x[0]),
            height: r3(bounds.y[1] - bounds.y[0]),
            meanSize: r3(sizes.length ? sizes.reduce((a, b) => a + b, 0) / sizes.length : 0),
            meanSpeed: r3(speeds.length ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0),
            meanDirection: len > 1e-6 ? [r3(dir.x / len), r3(dir.y / len), r3(dir.z / len)] : [0, 0, 0],
            flow: flowOf([...travel.values()].map((v) => [v[3] - v[0], v[4] - v[1], v[5] - v[2]]), sizes.length ? sizes.reduce((a, b) => a + b, 0) / sizes.length : 0),
            meanColor: tinted.map(r3) as [number, number, number, number],
            hue: hueName(tinted),
        };
    });
}

/** Below this share of particles a direction is not "most of them". */
const FLOW_MOST = 0.6;
/**
 * Below this many particle sizes of travel a layer is still. 0.5 called still flames that plainly rise (48fe8bfcc535
 * fireblue: 0.44 m up, coherence 0.995; da6e78d9beb1 lingering-haze) on the 2026-12-11 library.
 */
const FLOW_STILL = 0.2;
/** Below this coherence the particles go every way (a burst, a fountain spreading out). */
const FLOW_SPREAD = 0.4;

/**
 * The flow label from flowOf's numbers: still when they move less than FLOW_STILL of their size (or 2 cm), then falls / rises when most
 * go down / up, spreads when they go every way, sideways when most go one level way, else mixed.
 */
export function flowLabel(f: Omit<LayerFlow, "label">, meanSize: number): FlowLabel {
    if (f.travelM < FLOW_STILL * meanSize || f.travelM < 0.02) return "still";
    if (f.down >= FLOW_MOST) return "falls";
    if (f.up >= FLOW_MOST) return "rises";
    if (f.coherence < FLOW_SPREAD) return "spreads";
    if (f.level >= FLOW_MOST && f.coherence >= FLOW_MOST) return "sideways";
    return "mixed";
}

/** Where particles travel, from each one's net displacement (m, world, Y up). */
export function flowOf(moves: [number, number, number][], meanSize: number): LayerFlow {
    const sum = [0, 0, 0];
    let down = 0, up = 0, n = 0;
    const lengths: number[] = [];
    for (const d of moves) {
        const l = Math.hypot(d[0], d[1], d[2]);
        lengths.push(l);
        if (l < 1e-6) continue;
        n++;
        for (let a = 0; a < 3; a++) sum[a] += d[a] / l;
        if (d[1] / l < -0.5) down++;
        else if (d[1] / l > 0.5) up++;
    }
    const s = Math.hypot(sum[0], sum[1], sum[2]);
    const travelM = lengths.length ? [...lengths].sort((a, b) => a - b)[Math.floor(lengths.length / 2)] : 0;
    const f = {
        dir: (s > 1e-6 ? sum.map((v) => r3(v / s)) : [0, 0, 0]) as [number, number, number],
        coherence: r3(n ? s / n : 0),
        down: r3(n ? down / n : 0),
        up: r3(n ? up / n : 0),
        level: r3(n ? (n - down - up) / n : 0),
        travelM: r3(travelM),
    };
    return { label: flowLabel(f, meanSize), ...f };
}

/** A texture's file name; a gradient the material bakes (name "_Prop{json}") reads as "gradient". */
function textureName(t: { name?: string; builtin?: string | null }): string {
    const n = t.name ?? t.builtin ?? "?";
    return n.includes("{") ? `${n.slice(0, n.indexOf("{")).replace(/Tex$/, "")} (gradient)` : n;
}

/** Cards of every layer of one effect. */
export async function cardsOf(lib: Library, psId: string): Promise<LayerCard[]> {
    const src = await lib.bundle(psId);
    const schema = await lib.schema();
    const worlds = bakedMatrices(src, schema);
    const ids = layerIds(src);
    const byId = new Map(src.objects.map((o) => [o.id, o]));
    const systems = lunaBundleSystems(src, schema) as { object: LunaObject; path: string; data: IUnityParticleSystemData }[];
    // Active in the prefab: the object and every parent on.
    const activeInPrefab = (o: LunaObject | undefined): boolean => !o || ((o.activeInPrefab ?? o.active ?? true) !== false && activeInPrefab(o.parent ? byId.get(o.parent) : undefined));
    return systems.map((s) => {
        const o = s.object;
        const d = s.data;
        const matKey = o.renderer?.materials?.[0] ?? null;
        const mat = matKey ? src.materials[matKey] : undefined;
        const program = mat?.program ? src.programs[mat.program] : undefined;
        const notes: string[] = [];
        if (d.subEmitters?.enabled && d.subEmitters.list?.length) notes.push(`has ${d.subEmitters.list.length} sub emitter(s): not carried into the layer`);
        if (!activeInPrefab(o)) notes.push("inactive in the prefab (switched on in the layer)");
        const rendererOff = o.renderer?.enabled === false || o.renderer?.enabledInPrefab === false;
        if (rendererOff) notes.push("renderer off in the prefab: draws nothing in the source effect");
        const blend = blendOf(src, matKey);
        if (blend === "distortion") notes.push("screen distortion (grab pass): the engine does not draw it");
        if (!program) notes.push("no GLSL program for its material: not drawn");
        const textures = new Set<string>();
        for (const k of o.renderer?.materials ?? []) for (const t of Object.values((k && src.materials[k]?.textures) || {})) if (t.texture && src.textures[t.texture]) textures.add(textureName(src.textures[t.texture]));
        const card: LayerCard = {
            id: ids.get(o.id)!,
            psId: src.psId,
            objectId: o.id,
            sourceName: src.name,
            objectName: o.name,
            path: s.path,
            prefabActive: activeInPrefab(o),
            blend,
            renderMode: RENDER_MODES[o.renderer?.renderMode ?? 0] ?? "?",
            shader: program?.shaderName ?? "(none)",
            material: mat?.name ?? "(none)",
            keywords: program?.keywords ?? [],
            textures: [...textures],
            sheet: d.textureSheetAnimation?.enabled ? `${d.textureSheetAnimation.numTilesX}×${d.textureSheetAnimation.numTilesY} sheet` : null,
            simulationSpace: SPACES[d.main.simulationSpace] ?? "local",
            emission: emissionText(d),
            shape: d.shape?.enabled ? `${SHAPES[d.shape.shapeType] ?? `shape ${d.shape.shapeType}`}${d.shape.angle ? ` ${r3(d.shape.angle)}°` : ""} r ${r3(d.shape.radius)}` : "point",
            drawable: !!program && !rendererOff && blend !== "distortion" && o.renderer?.renderMode !== 5,
            notes,
            measure: measure(d, worlds.get(o.id) ?? Matrix.Identity(), tintOf(src, matKey), particleMeshPositions(src, o)),
        };
        if (!card.measure.maxAlive) {
            notes.push("emits nothing on its own");
            card.drawable = false;
        }
        return card;
    });
}

/**
 * Measures one layer of a source with a tune applied (same run as split: seeded, fixed dt), so a tuned layer's
 * numbers can be told rather than guessed. With a scale, it runs where composeLayers puts the layer (its baked
 * transform scaled about the origin) and gives the numbers back per unit of scale, so numbers(m, scale) is what the
 * preview shows: gravity is not scaled with the layer (m/s²), so a falling or rising layer's travel and speed do not
 * grow with its scale (at ×2: 1.4–1.9× as tall, 1.5–1.8× as fast; scale-check 2026-12-11), and m × scale was wrong.
 */
export function measureTuned(src: LunaBundle, schema: unknown, objectId: string, tune: Tune, scale = 1): LayerMeasure {
    const o = src.objects.find((x) => x.id === objectId);
    if (!o?.particleSystem) throw new Error(`${src.psId}: no ParticleSystem object ${objectId}`);
    const tuned: LunaBundle = {
        ...src,
        objects: src.objects.map((x) => (x.id === objectId ? { ...x, particleSystem: { ...x.particleSystem!, dto: tuneDto(schema as Parameters<typeof tuneDto>[0], x.particleSystem!.dto, tune) } } : x)),
    };
    const systems = lunaBundleSystems(tuned, schema) as { object: LunaObject; data: IUnityParticleSystemData }[];
    const s = systems.find((x) => x.object.id === objectId)!;
    const baked = bakedMatrices(src, schema).get(objectId) ?? Matrix.Identity();
    const world = Math.abs(scale - 1) > 1e-6 ? baked.multiply(Matrix.Scaling(scale, scale, scale)) : baked;
    const m = measure(s.data, world, tintOf(src, o.renderer?.materials?.[0] ?? null), particleMeshPositions(src, o));
    return Math.abs(scale - 1) > 1e-6 ? perUnitScale(m, scale) : m;
}

/** A measure taken at a scale, given per unit of it (lengths and speeds ÷ scale), as numbers(m, scale) reads it. */
export function perUnitScale(m: LayerMeasure, scale: number): LayerMeasure {
    const k = (v: number) => r3(v / scale);
    const b = m.bounds;
    return {
        ...m,
        bounds: { x: [k(b.x[0]), k(b.x[1])], y: [k(b.y[0]), k(b.y[1])], z: [k(b.z[0]), k(b.z[1])] },
        width: k(m.width),
        height: k(m.height),
        meanSize: k(m.meanSize),
        meanSpeed: k(m.meanSpeed),
        ...(m.flow ? { flow: { ...m.flow, travelM: k(m.flow.travelM) } } : {}),
    };
}

/** Measures a layer pack (an edited layer) alone, where its baked transform puts it, as split measures a library layer. */
export function measurePack(pack: LayerPack, schema: unknown): LayerMeasure {
    const object = { ...pack.object, parent: null, children: [] };
    const bundle: LunaBundle = {
        format: "pp-luna",
        version: 1,
        psId: pack.from.psId,
        name: pack.layerId,
        roots: [object.id],
        objects: [object],
        materials: pack.materials,
        programs: pack.programs,
        shaders: pack.shaders ?? {},
        textures: pack.textures,
        meshes: pack.meshes,
        patch: { extra: pack.extra ? `${object.particleSystem!.path}\t${JSON.stringify(pack.extra)}` : "", freeform: pack.freeform },
    };
    const systems = lunaBundleSystems(bundle, schema) as { object: LunaObject; data: IUnityParticleSystemData }[];
    const s = systems.find((x) => x.object.id === object.id);
    if (!s) throw new Error(`${pack.layerId}: the engine found no particle system in the pack`);
    const world = Matrix.Compose(new Vector3(...object.scale), new Quaternion(...object.rotation), new Vector3(...object.position));
    return measure(s.data, world, tintOf(bundle, object.renderer?.materials?.[0] ?? null), particleMeshPositions(bundle, object));
}

export function readCards(): LayerCard[] {
    try {
        return JSON.parse(readFileSync(CARDS_FILE, "utf8")) as LayerCard[];
    } catch {
        return [];
    }
}

export function writeCards(cards: LayerCard[]): void {
    mkdirSync(dirname(CARDS_FILE), { recursive: true });
    writeFileSync(CARDS_FILE, JSON.stringify(cards, null, 2) + "\n");
}

/** What later steps add to a card (tag, resolve, a person's review): carried over when the layer is split again. */
const LATER_FIELDS = ["tags", "roleHint", "tagsFrom", "review"] as const;

/**
 * Puts freshly split cards of the effects `psIds` into the existing cards. A layer split again keeps what later steps
 * gave it; the cards of these effects take the place of their old ones (a new effect goes at the end); cards of other
 * effects stay as they are. Returns the merged list and the old layers of these effects that are gone.
 */
export function mergeSplit(existing: LayerCard[], psIds: string[], fresh: LayerCard[]): { cards: LayerCard[]; dropped: LayerCard[] } {
    const old = new Map(existing.map((c) => [c.id, c]));
    for (const card of fresh) {
        const prev = old.get(card.id);
        if (!prev) continue;
        for (const k of LATER_FIELDS) if (prev[k] !== undefined) (card as unknown as Record<string, unknown>)[k] = prev[k];
    }
    const split = new Set(psIds);
    const freshIds = new Set(fresh.map((c) => c.id));
    const byEffect = new Map<string, LayerCard[]>();
    for (const c of fresh) byEffect.set(c.psId, [...(byEffect.get(c.psId) ?? []), c]);
    const cards: LayerCard[] = [];
    for (const c of existing) {
        if (!split.has(c.psId)) cards.push(c);
        else if (byEffect.has(c.psId)) {
            cards.push(...byEffect.get(c.psId)!);
            byEffect.delete(c.psId);
        }
    }
    for (const list of byEffect.values()) cards.push(...list);
    return { cards, dropped: existing.filter((c) => split.has(c.psId) && !freshIds.has(c.id)) };
}

/**
 * Cards of every layer of these effects, put into cards.json (mergeSplit): what later steps gave a layer is kept, and
 * cards of effects not listed are left alone.
 */
export async function splitEffects(lib: Library, psIds: string[], say: (s: string) => void): Promise<LayerCard[]> {
    const fresh: LayerCard[] = [];
    for (const psId of psIds) {
        for (const card of await cardsOf(lib, psId)) {
            fresh.push(card);
            const m = card.measure;
            say(`${card.id.padEnd(40)} ${card.blend.padEnd(13)} ${m.width.toFixed(2)}×${m.height.toFixed(2)} m  alive ${m.meanAlive}  ${m.hue}${card.notes.length ? "  ! " + card.notes.join("; ") : ""}`);
        }
    }
    const { cards, dropped } = mergeSplit(readCards(), psIds, fresh);
    for (const c of dropped) say(`! ${c.id}: no longer in its effect, card removed${c.review?.by === "person" ? " (it had a person's review)" : ""}`);
    writeCards(cards);
    return cards;
}
