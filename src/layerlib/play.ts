// Plays an assembled effect (AssembledLayers: pointers to library layers and their placement) in a Babylon scene: the
// source effects are queried live from the Particles Library through the dev server's /pp proxy, the layers cut out
// and composed (layers.ts), built with the engine (UnityEffect) and replayed when they finish. An edited layer comes
// from its pack (edit.ts), served next to the playground turn. Used by the preview page (src/main.ts) for the
// playground's Vibe turns and by the viewer (viewer.ts).
import type { Scene } from "@babylonjs/core/scene";
import { UnityEffect } from "../renderers/babylon-unity/engine/src/index";
import { composeLayers, layerKeys, type LayerPack, type Placement } from "./layers";
import { Library } from "./library";
import { visibleMeasure } from "./visible-measure";
import type { AssembledLayers, LayerCard, LayerMeasure, LunaBundle } from "./types";

const BUILTIN: Record<string, string> = {
    "Default-Particle": new URL("../renderers/babylon-unity/engine/assets/Default-Particle.png", import.meta.url).href,
    "Default-ParticleSystem": new URL("../renderers/babylon-unity/engine/assets/Default-ParticleSystem.png", import.meta.url).href,
};

/** Texture urls for the engine: library paths (/v1/files/…) through the proxy; a pack's (absolute) and data: as they are. */
export function texturesFor(lib: Library) {
    return {
        textureUrl: (t: { url?: string | null }) => (/^(https?:|data:|blob:)/.test(t.url ?? "") ? t.url! : lib.fileUrl(t.url ?? "")),
        builtinTextureUrl: async (name: string) => BUILTIN[name] ?? null,
    };
}

/** A pack with its texture urls made absolute (they are relative to the pack's own url). */
export async function loadPack(url: string): Promise<LayerPack> {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    const pack = (await r.json()) as LayerPack;
    const base = new URL(url, location.href);
    for (const t of Object.values(pack.textures)) if (t.url && !/^(https?:|data:|blob:)/.test(t.url)) t.url = new URL(t.url, base).href;
    return pack;
}

/** The parts composeLayers needs: library sources (fetched once each) and packs of edited layers. */
export async function assembledParts(lib: Library, layers: Placement[]) {
    const sources = new Map<string, Promise<LunaBundle>>();
    return Promise.all(
        layers.map(async (placement) => {
            if (placement.edit) return { placement, pack: await loadPack(placement.edit.pack) };
            if (!sources.has(placement.psId)) sources.set(placement.psId, lib.bundle(placement.psId));
            return { placement, src: await sources.get(placement.psId)! };
        })
    );
}

/**
 * Measured bounds of what layers draw, placed (scale, offset), merged into one box; null when none was measured. A
 * library layer gives what it shows (visibleMeasure), as layout judges it: its whole quads frame the soft, see-through
 * rims of a ring or a smoke sprite too, and an effect 4 m tall was framed from 24 m.
 */
export function placedBox(items: { measure: LayerMeasure | undefined; scale?: number; offset?: number[] }[]) {
    let box: { lo: number[]; hi: number[] } | null = null;
    for (const { measure: m, scale: s = 1, offset: o = [0, 0, 0] } of items) {
        if (!m?.maxAlive) continue;
        const b = m.bounds;
        const lo = [b.x[0], b.y[0], b.z[0]].map((v, i) => v * s + o[i]);
        const hi = [b.x[1], b.y[1], b.z[1]].map((v, i) => v * s + o[i]);
        box = box ? { lo: box.lo.map((v, i) => Math.min(v, lo[i])), hi: box.hi.map((v, i) => Math.max(v, hi[i])) } : { lo, hi };
    }
    return box;
}

export interface PlayedLayers {
    effect: UnityEffect;
    /** What the layers draw, placed (their measured bounds), in metres; null when no layer was measured. */
    box: { lo: number[]; hi: number[] } | null;
    /** Engine features of the layers it could not draw. */
    problems: string[];
    dispose(): void;
}

/**
 * Builds the effect (or only the layers whose key or layerId is listed) in a scene. With restart "auto" a finished
 * effect replays every 0.5 s; with "manual" the caller replays it (two views kept in step: syncRestart).
 */
export async function playAssembled(scene: Scene, recipe: AssembledLayers, only?: string[], o: { restart?: "auto" | "manual" } = {}): Promise<PlayedLayers> {
    const lib = new Library("/pp");
    const keys = layerKeys(recipe.layers);
    const layers = recipe.layers.filter((l, i) => !only || only.includes(keys[i]) || only.includes(l.layerId));
    if (!layers.length) throw new Error(`no layer ${only?.join(", ")} in ${recipe.name}`);
    const parts = await assembledParts(lib, layers);
    const schema = await lib.schema();
    const bundle = composeLayers(recipe.name, parts, schema);
    const effect = new UnityEffect(scene);
    await effect.build(bundle, schema, texturesFor(lib));
    const problems = effect.report.flatMap((r) => r.features.filter((f) => f.status === "error" || f.status === "dropped").map((f) => `${r.path}: ${f.note}`));
    const timer =
        o.restart === "manual"
            ? undefined
            : setInterval(() => {
                  if (effect.finished) effect.restart();
              }, 500);
    const cards = await fetch("/layerlib/cards.json").then((r) => (r.ok ? (r.json() as Promise<LayerCard[]>) : []), () => [] as LayerCard[]);
    const box = placedBox(
        parts.map(({ placement: l, pack }) => {
            const c = cards.find((x) => x.psId === l.psId && x.objectId === l.objectId);
            return { measure: pack ? pack.measure : c?.drawable ? visibleMeasure(c.measure, c) : undefined, scale: l.scale, offset: l.offset };
        })
    );
    return {
        effect,
        box,
        problems,
        dispose() {
            if (timer) clearInterval(timer);
            effect.dispose();
        },
    };
}

/** Replays several effects together: when every one has finished, all restart at once (so two views stay in step). */
export function syncRestart(effects: () => UnityEffect[]): () => void {
    const timer = setInterval(() => {
        const list = effects();
        if (list.length && list.every((e) => e.finished)) for (const e of list) e.restart();
    }, 250);
    return () => clearInterval(timer);
}

/** A camera (radius, target) that shows a box whole from the front, for a vertical field of view and an aspect. */
export function cameraFor(box: { lo: number[]; hi: number[] }, fov: number, aspect: number) {
    const { lo, hi } = box;
    const h = Math.max(hi[1] - lo[1], (hi[0] - lo[0]) / aspect, 0.3) * 1.35;
    return { radius: h / 2 / Math.tan(fov / 2) + (hi[2] - lo[2]) / 2, target: [0, 1, 2].map((i) => (lo[i] + hi[i]) / 2) as [number, number, number] };
}
