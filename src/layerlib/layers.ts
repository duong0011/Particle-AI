// Cutting an effect into layers and putting layers back together, in memory, on pp-luna bundles queried from the
// Particles Library (library.ts). No fs, no DOM: the same code runs in Node (split, assemble) and in the viewer.
//
// A layer is one ParticleSystem of a source effect, addressed by { psId, objectId } (the object's id in the prefab).
// cutLayer() makes a bundle the engine can build alone: the object, its renderer's materials with their programs,
// shaders, textures and meshes, and its patch.extra line. Every parent's position, rotation and scale is baked into
// the object's own transform, so the layer stands where it stood in the source. Its particleSystem.path becomes a key
// of its own and the extra line is re-keyed to it, so layers of different sources whose paths match never pick up each
// other's patch settings.
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector.pure";
import { extraFor, lunaBundleSystems, parseExtra } from "../renderers/babylon-unity/engine/src/effect/pp-luna-data.js";
import { recolourFragment, recolours, tuneDto, type Tune } from "./tune";
import type { LayerMeasure, LunaBundle, LunaObject } from "./types";

export interface LayerRef {
    psId: string;
    objectId: string;
}

/** A layer placed in an assembled effect: uniform scale about the source's origin, then moved by offset (metres). */
export interface Placement extends LayerRef {
    /** The layer's instance key in its effect (layerKeys), set once it is edited so the edit follows the layer. */
    key?: string;
    scale?: number;
    offset?: [number, number, number];
    /** Renderer sorting order: higher draws later (in front). */
    sortingOrder?: number;
    /** Changes to the layer's particle system (tune.ts); its look stays. Not applied to an edited layer (edit). */
    tune?: Tune;
    /**
     * The layer as a person had it edited (edit.ts): its pack replaces the library layer whole (particle system,
     * materials, shaders, textures); scale, offset and sortingOrder still apply.
     */
    edit?: LayerEdit;
}

/** An edit of one layer of an assembled effect: where its pack is, and what was asked for so far. */
export interface LayerEdit {
    rev: number;
    /** URL of the pack (layer-pack.json), root-relative: /recipes/playground/<session>/edits/<key>/r<rev>/layer-pack.json. */
    pack: string;
    /** The model's summary of the last edit (English). */
    summary: string;
    /** Every request on this layer so far, oldest first, with what was done. */
    history: { request: string; summary: string }[];
    /**
     * Set when the AI built this layer because the library had none for a slot (missing.ts): the slot. The pack is
     * then the AI's, not a person's edit; the library layer under it was only the frame it started from.
     */
    generatedFor?: string;
}

/**
 * A layer as a bundle fragment of its own (edit.ts writes it): the object with its transform baked as in the source and
 * its final DTO, the materials, programs, textures and meshes it uses under keys of its own, and its patch.extra
 * settings. Texture urls are relative to the pack's own URL until loadPack resolves them.
 */
export interface LayerPack {
    format: "layerlib/layer-pack";
    version: 1;
    layerId: string;
    from: LayerRef;
    rev: number;
    object: LunaObject;
    extra: Record<string, unknown> | null;
    materials: LunaBundle["materials"];
    programs: LunaBundle["programs"];
    /** Shader entries the materials name ({ name }): the engine reads a material's shader name from here. */
    shaders: LunaBundle["shaders"];
    textures: LunaBundle["textures"];
    meshes: LunaBundle["meshes"];
    freeform: string;
    /** What code measured on the layer as it is in the pack (split.ts measurePack), before placement. */
    measure?: LayerMeasure;
}

/** An instance key for each layer of an assembled effect: its layerId, or layerId#n when the same layer comes again. */
export function layerKeys(layers: { layerId: string; key?: string }[]): string[] {
    const used = new Set<string>();
    return layers.map((l) => {
        let k = l.key ?? l.layerId;
        for (let n = 2; used.has(k); n++) k = `${l.layerId}#${n}`;
        used.add(k);
        return k;
    });
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "layer";

/** World matrix of every object (Babylon convention: world = local × parent world). */
export function worldMatrices(bundle: LunaBundle): Map<string, Matrix> {
    const byId = new Map(bundle.objects.map((o) => [o.id, o]));
    const out = new Map<string, Matrix>();
    const visit = (id: string, parent: Matrix) => {
        const o = byId.get(id);
        if (!o) return;
        const local = Matrix.Compose(new Vector3(...o.scale), new Quaternion(...o.rotation), new Vector3(...o.position));
        const world = local.multiply(parent);
        out.set(id, world);
        for (const c of o.children ?? []) visit(c, world);
    };
    for (const r of bundle.roots) visit(r, Matrix.Identity());
    return out;
}

/**
 * The transform each object is baked with when it is cut out of its source: its world matrix, except that a particle
 * system in Local scaling mode keeps only its own scale, as Unity draws it (Local ignores every parent's scale). Baking
 * the world scale instead would apply the parents' scale it ignored: a Local system under a parent at 0.4 came out
 * at 0.4 of its size in the source.
 */
export function bakedMatrices(bundle: LunaBundle, schema: unknown): Map<string, Matrix> {
    const out = worldMatrices(bundle);
    for (const s of lunaBundleSystems(bundle, schema) as { object: LunaObject; data: { main: { scalingMode: number } } }[]) {
        const world = out.get(s.object.id);
        if (!world || s.data.main.scalingMode !== 1) continue;
        const scaling = new Vector3(), rotation = new Quaternion(), position = new Vector3();
        world.decompose(scaling, rotation, position);
        out.set(s.object.id, Matrix.Compose(new Vector3(...s.object.scale), rotation, position));
    }
    return out;
}

/** Stable, readable id of a layer: <psId>-<object name>[-n] (n when names repeat in the prefab). */
export function layerIds(bundle: LunaBundle): Map<string, string> {
    const out = new Map<string, string>();
    const used = new Set<string>();
    for (const o of bundle.objects) {
        if (!o.particleSystem) continue;
        let id = `${bundle.psId}-${slug(o.name)}`;
        for (let n = 2; used.has(id); n++) id = `${bundle.psId}-${slug(o.name)}-${n}`;
        used.add(id);
        out.set(o.id, id);
    }
    return out;
}

/** What a layer needs from its source: materials (with programs, shaders, textures) and meshes. */
function dependencies(src: LunaBundle, o: LunaObject) {
    const materials: LunaBundle["materials"] = {}, programs: LunaBundle["programs"] = {}, shaders: LunaBundle["shaders"] = {};
    const textures: LunaBundle["textures"] = {}, meshes: LunaBundle["meshes"] = {};
    const addTexture = (k: string | null | undefined) => {
        if (k && src.textures[k]) textures[k] = src.textures[k];
    };
    for (const k of o.renderer?.materials ?? []) {
        const m = k ? src.materials[k] : undefined;
        if (!k || !m) continue;
        materials[k] = m;
        if (m.program && src.programs[m.program]) programs[m.program] = src.programs[m.program];
        if (m.shader && src.shaders[m.shader]) shaders[m.shader] = src.shaders[m.shader];
        for (const t of Object.values(m.textures ?? {})) addTexture(t.texture);
    }
    addTexture(o.particleSystem?.sprites?.texture);
    for (const k of o.renderer?.meshes ?? []) if (k && src.meshes?.[k]) meshes[k] = src.meshes[k];
    return { materials, programs, shaders, textures, meshes };
}

/**
 * A layer's assets with its tune's recolour applied: each of its materials and their programs copied under keys of
 * their own (prefix), the programs' fragment shaders wrapped by recolourFragment, and the object's renderer pointed at
 * the copies, so another layer sharing the source material keeps the original. Without a recolour, unchanged.
 */
function recolourDeps(object: LunaObject, deps: ReturnType<typeof dependencies>, tune: Tune | undefined, prefix: string): ReturnType<typeof dependencies> {
    if (!recolours(tune) || !object.renderer) return deps;
    const materials: LunaBundle["materials"] = {}, programs: LunaBundle["programs"] = {};
    for (const [k, m] of Object.entries(deps.materials)) {
        const program = m.program ? deps.programs[m.program] : undefined;
        if (!program) throw new Error(`${object.name}: material ${m.name} has no shader program to recolour`);
        materials[prefix + k] = { ...m, program: prefix + m.program };
        programs[prefix + m.program] = { ...program, fragment: recolourFragment(String(program.fragment ?? ""), tune!) };
    }
    object.renderer = { ...object.renderer, materials: (object.renderer.materials ?? []).map((k) => (k ? prefix + k : k)) };
    return { ...deps, materials, programs };
}

/** The layer's object with its baked transform, made a root with no children, its path set to key. */
function bakedObject(src: LunaBundle, objectId: string, key: string, world: Matrix | undefined): { object: LunaObject; extra: string } {
    const o = src.objects.find((x) => x.id === objectId);
    if (!o?.particleSystem) throw new Error(`${src.psId} (${src.name}): no ParticleSystem object ${objectId}`);
    const scaling = new Vector3(), rotation = new Quaternion(), position = new Vector3();
    (world ?? Matrix.Identity()).decompose(scaling, rotation, position);
    const extra = extraFor(parseExtra(src.patch?.extra), o.particleSystem.path);
    return {
        object: {
            ...o,
            parent: null,
            children: [],
            active: true,
            activeInPrefab: true,
            position: [position.x, position.y, position.z],
            rotation: [rotation.x, rotation.y, rotation.z, rotation.w],
            scale: [scaling.x, scaling.y, scaling.z],
            particleSystem: { ...o.particleSystem, path: key },
        },
        extra: extra ? `${key}\t${JSON.stringify(extra)}` : "",
    };
}

/** One layer of a source effect as a bundle of its own. */
export function cutLayer(src: LunaBundle, objectId: string, schema: unknown, worlds = bakedMatrices(src, schema)): LunaBundle {
    const key = layerIds(src).get(objectId) ?? `${src.psId}-${objectId}`;
    const { object, extra } = bakedObject(src, objectId, key, worlds.get(objectId));
    return {
        ...src,
        psId: src.psId,
        name: key,
        roots: [object.id],
        objects: [object],
        ...dependencies(src, object),
        patch: { ...src.patch, extra },
        warnings: (src.warnings ?? []).filter((w) => w.includes(object.name)),
    };
}

/**
 * A layer as a pack of its own (LayerPack): what an edit starts from. The object has its transform baked as in the
 * source, its tune applied to the DTO, and its materials, programs, textures and meshes keyed as in the source.
 */
export function packLayer(src: LunaBundle, placement: Placement, layerId: string, schema: unknown): LayerPack {
    const { object, extra } = bakedObject(src, placement.objectId, layerId, bakedMatrices(src, schema).get(placement.objectId));
    if (placement.tune && Object.keys(placement.tune).length) {
        object.particleSystem = { ...object.particleSystem!, dto: tuneDto(schema as Parameters<typeof tuneDto>[0], object.particleSystem!.dto, placement.tune) };
    }
    // A recolour is baked into the pack's shader copies, so an edit starts from the colours on screen.
    const deps = recolourDeps(object, dependencies(src, object), placement.tune, "R:");
    return {
        format: "layerlib/layer-pack",
        version: 1,
        layerId,
        from: { psId: placement.psId, objectId: placement.objectId },
        rev: 0,
        object,
        extra: extra ? (JSON.parse(extra.slice(extra.indexOf("\t") + 1)) as Record<string, unknown>) : null,
        materials: deps.materials,
        programs: deps.programs,
        shaders: deps.shaders,
        textures: deps.textures,
        meshes: deps.meshes,
        freeform: String(src.patch?.freeform ?? ""),
    };
}

/** A pack's object and assets with every asset key prefixed (so no other layer shares them) and its object re-keyed. */
function packParts(pack: LayerPack, prefix: string, key: string) {
    const re = (k: string | null | undefined) => (k ? prefix + k : k ?? null);
    const object: LunaObject = structuredClone(pack.object);
    object.particleSystem = { ...object.particleSystem!, path: key };
    if (object.renderer) object.renderer = { ...object.renderer, materials: (object.renderer.materials ?? []).map(re), meshes: (object.renderer.meshes ?? []).map(re) };
    if (object.particleSystem.sprites?.texture) object.particleSystem.sprites = { ...object.particleSystem.sprites, texture: re(object.particleSystem.sprites.texture) };
    const rekey = <V>(r: Record<string, V>) => Object.fromEntries(Object.entries(r ?? {}).map(([k, v]) => [prefix + k, v]));
    const materials = Object.fromEntries(
        Object.entries(pack.materials).map(([k, m]) => [
            prefix + k,
            { ...m, program: m.program ? prefix + m.program : m.program, shader: m.shader ? prefix + m.shader : m.shader, textures: Object.fromEntries(Object.entries(m.textures ?? {}).map(([slot, t]) => [slot, { ...t, texture: re(t.texture) }])) },
        ])
    );
    return { object, materials, programs: rekey(pack.programs), shaders: rekey(pack.shaders ?? {}), textures: rekey(pack.textures), meshes: rekey(pack.meshes) };
}

/**
 * Layers of one or more sources as one effect: an empty root, each layer a child with its baked transform scaled by
 * placement.scale about the origin and moved by placement.offset. Object ids are prefixed with the layer's index so
 * two layers of the same source (or sources with clashing ids) never collide. Materials, programs, shaders, textures
 * and meshes are merged by their keys (Unity GUIDs: the same key is the same asset). A placement's tune is applied to a
 * copy of the layer's particle system DTO (schema: GET /v1/luna/schema). An edited layer comes from its pack instead
 * (no tune), its assets under keys of its own (E<i>:…), so a layer that shares a source asset keeps the original.
 */
export function composeLayers(name: string, parts: { src?: LunaBundle; pack?: LayerPack; placement: Placement }[], schema: unknown): LunaBundle {
    if (!parts.length) throw new Error("composeLayers: no layers");
    const base = parts.find((p) => p.src)?.src;
    const rootId = "layerlib-root";
    const root: LunaObject = { id: rootId, name, active: true, activeInPrefab: true, parent: null, children: [], position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
    const out: LunaBundle = {
        ...(base ?? { format: "pp-luna", version: 1 }),
        psId: "000000000000",
        name,
        roots: [rootId],
        objects: [root],
        materials: {},
        programs: {},
        shaders: {},
        textures: {},
        meshes: {},
        patch: { ...base?.patch, extra: "", freeform: "" },
        warnings: [],
    };
    const extras: string[] = [];
    const freeform = new Set<string>();
    const worldsBySource = new Map<LunaBundle, Map<string, Matrix>>();
    parts.forEach(({ src, pack, placement }, i) => {
        let object: LunaObject, extra: string;
        let deps: ReturnType<typeof dependencies>;
        let lineSource: string;
        if (pack) {
            const key = `L${i}-${pack.layerId}`;
            const p = packParts(pack, `E${i}:`, key);
            object = p.object;
            extra = pack.extra ? `${key}\t${JSON.stringify(pack.extra)}` : "";
            deps = { materials: p.materials, programs: p.programs, shaders: p.shaders, textures: p.textures, meshes: p.meshes };
            lineSource = pack.freeform;
        } else {
            if (!src) throw new Error(`composeLayers: layer ${i} has neither a source nor a pack`);
            let worlds = worldsBySource.get(src);
            if (!worlds) worldsBySource.set(src, (worlds = bakedMatrices(src, schema)));
            const key = `L${i}-${layerIds(src).get(placement.objectId) ?? placement.objectId}`;
            ({ object, extra } = bakedObject(src, placement.objectId, key, worlds.get(placement.objectId)));
            if (placement.tune && Object.keys(placement.tune).length) {
                if (!object.particleSystem) throw new Error(`${key}: tune on an object without a particle system`);
                object.particleSystem = { ...object.particleSystem, dto: tuneDto(schema as Parameters<typeof tuneDto>[0], object.particleSystem.dto, placement.tune) };
            }
            deps = recolourDeps(object, dependencies(src, object), placement.tune, `R${i}:`);
            lineSource = String(src.patch?.freeform ?? "");
            out.warnings!.push(...(src.warnings ?? []).filter((w) => w.includes(object.name)));
        }
        const s = placement.scale ?? 1;
        const [ox, oy, oz] = placement.offset ?? [0, 0, 0];
        object.id = `L${i}:${object.id}`;
        object.parent = rootId;
        object.position = [object.position[0] * s + ox, object.position[1] * s + oy, object.position[2] * s + oz];
        object.scale = [object.scale[0] * s, object.scale[1] * s, object.scale[2] * s];
        if (placement.sortingOrder !== undefined && object.renderer) object.renderer = { ...object.renderer, sortingOrder: placement.sortingOrder };
        root.children.push(object.id);
        out.objects.push(object);
        Object.assign(out.materials, deps.materials);
        Object.assign(out.programs, deps.programs);
        Object.assign(out.shaders, deps.shaders);
        Object.assign(out.textures, deps.textures);
        Object.assign(out.meshes, deps.meshes);
        if (extra) extras.push(extra);
        for (const line of lineSource.split("\n")) if (line) freeform.add(line);
    });
    out.patch = { ...out.patch, extra: extras.join("\n"), freeform: [...freeform].join("\n") };
    return out;
}

/**
 * The layers of a composed effect (composeLayers) that loop, by their path (L<i>-<layerId>): as the engine reads the
 * bundle, so what the preview plays. An effect with one never finishes (every system dead), and the preview replays a
 * finished effect only: a one-shot with a looping layer bursts once on load and is never seen again.
 */
export function loopingLayers(bundle: LunaBundle, schema: unknown): string[] {
    return (lunaBundleSystems(bundle, schema) as { object: LunaObject; data: { main: { loop: boolean } } }[])
        .filter((s) => s.data.main.loop)
        .map((s) => s.object.particleSystem?.path ?? s.object.name);
}
