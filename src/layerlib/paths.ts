// Where the layer library prototype keeps what it makes. No effect data is saved: effects, schema and textures are
// queried from the Particles Library app when needed (library.ts). public/layerlib/ holds only pointers (psId +
// object id), measurements, tags, pictures of layers and assembled recipes; it is git-ignored while this is a prototype.
import { resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "../..");
export const OUT = resolve(ROOT, "public/layerlib");
export const SHOTS = resolve(OUT, "shots");
export const ASSEMBLED = resolve(OUT, "assembled");
export const RUNS = resolve(OUT, "runs");
/** Cards: one per layer, measured by code (split) and tagged by the model (tag). */
export const CARDS_FILE = resolve(OUT, "cards.json");

/** Local API of the Particles Library app (ParticlePower): read only, 127.0.0.1, no key. */
export const API = process.env.PP_API ?? "http://127.0.0.1:47900";
/** Path the dev server proxies to API (vite.config.ts), for the viewer. */
export const PROXY = "/pp";
export const SHELVES = resolve(process.env.HOME ?? "", "Library/Application Support/ParticlePower/shelves.json");
