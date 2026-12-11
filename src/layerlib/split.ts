// Splits effects into layers and measures each layer by code: every ParticleSystem of each effect, cut out in memory
// (layers.ts) from the bundle queried from the Particles Library (library.ts), run alone in a headless run of the
// engine (seeded, fixed dt). Writes only cards.json: per layer a pointer { psId, objectId }, what it is made of
// (blend, shader, textures, emission, shape) and the measurements. No effect data is saved.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.pure";
import { lunaBundleSystems } from "../renderers/babylon-unity/engine/src/effect/pp-luna-data.js";
import { PROJECT_GRAVITY } from "../renderers/babylon-unity/engine/src/effect/preview-settings.js";
import { UnityParticleRandomReset, UnityParticleSimulation } from "../renderers/babylon-unity/engine/src/unity/unityParticleSimulation";
import type { IUnityMinMaxCurve, IUnityParticleSystemData } from "../renderers/babylon-unity/engine/src/unity/unityParticleSystemData";
import { withSeededMathRandom } from "../inspector/capture/random";
import { layerIds, bakedMatrices, type LayerPack } from "./layers";
import { tuneDto, type Tune } from "./tune";
import type { Library } from "./library";
import { CARDS_FILE } from "./paths";
import type { LayerCard, LayerMeasure, LunaBundle, LunaObject } from "./types";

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

const pct = (a: number[], p: number) => {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y);
    return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))];
};

/** Runs one layer alone (seeded, fixed dt) and measures what it draws. */
function measure(data: IUnityParticleSystemData, world: Matrix, tint: number[]): LayerMeasure {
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
        const steps = Math.ceil(window / DT);
        for (let k = 1; k <= steps; k++) {
            sim.update(DT, k);
            const t = k * DT;
            if (sim.count > maxAlive) { maxAlive = sim.count; peakSec = t; }
            if (t >= 1) { steadySum += sim.count; steadyN++; if (!sim.count) emptyN++; }
            if (sim.count) seen = true;
            if (seen && !sim.isActive && endSec === null) endSec = r3(t);
            if (k % 2) continue;
            for (let u = 0; u < sim.count; u++) {
                sim.particleWorldPosition(u, p);
                const sys = sim.systemScale;
                const sx = sim.size[3 * u] * Math.abs(sys.x), sy = sim.size[3 * u + 1] * Math.abs(sys.y);
                const s = Math.max(sx, sy);
                if (pivot) {
                    // Turned by the particle's own rotation about the view axis (billboards; z for a mesh as well).
                    const a = -sim.rotation[3 * u + 2], c = Math.cos(a), n = Math.sin(a);
                    const px = pivot[0] * sx, py = pivot[1] * sy;
                    if (r!.renderMode === 2) p.addInPlaceFromFloats(px * c - py * n, pivot[2] * s, px * n + py * c);
                    else p.addInPlaceFromFloats(px * c - py * n, px * n + py * c, 0);
                }
                left.push(p.x - s / 2); right.push(p.x + s / 2); bottom.push(p.y - s / 2); top.push(p.y + s / 2); back.push(p.z - s / 2); front.push(p.z + s / 2);
                sizes.push(s);
                const vx = sim.totalVelocity[3 * u], vy = sim.totalVelocity[3 * u + 1], vz = sim.totalVelocity[3 * u + 2];
                const sp = Math.hypot(vx, vy, vz);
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
            meanColor: tinted.map(r3) as [number, number, number, number],
            hue: hueName(tinted),
        };
    });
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
            measure: measure(d, worlds.get(o.id) ?? Matrix.Identity(), tintOf(src, matKey)),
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
 * numbers can be told rather than guessed.
 */
export function measureTuned(src: LunaBundle, schema: unknown, objectId: string, tune: Tune): LayerMeasure {
    const o = src.objects.find((x) => x.id === objectId);
    if (!o?.particleSystem) throw new Error(`${src.psId}: no ParticleSystem object ${objectId}`);
    const tuned: LunaBundle = {
        ...src,
        objects: src.objects.map((x) => (x.id === objectId ? { ...x, particleSystem: { ...x.particleSystem!, dto: tuneDto(schema as Parameters<typeof tuneDto>[0], x.particleSystem!.dto, tune) } } : x)),
    };
    const systems = lunaBundleSystems(tuned, schema) as { object: LunaObject; data: IUnityParticleSystemData }[];
    const s = systems.find((x) => x.object.id === objectId)!;
    return measure(s.data, bakedMatrices(src, schema).get(objectId) ?? Matrix.Identity(), tintOf(src, o.renderer?.materials?.[0] ?? null));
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
    return measure(s.data, world, tintOf(bundle, object.renderer?.materials?.[0] ?? null));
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
