// Client of the Particles Library app's local API (read only; 127.0.0.1:47900, no key; the app must be open and
// signed in to the cloud library). Nothing is saved: every effect, schema and texture is queried when needed and kept
// only in memory for the life of the process or page.
//   Node:    new Library("http://127.0.0.1:47900")
//   Browser: new Library("/pp")   (the dev server proxies /pp to the API: vite.config.ts)
// Routes (read from the app's code, docs in memory: particles-library-local-api):
//   GET  /v1/ps?limit&offset&kind&origin&pipeline&repo   catalogue rows with labels
//   POST /v1/search {query, filters, limit}             natural-language search (the app's AI model)
//   GET  /v1/ps/<psId>/luna                             the whole effect (pp-luna bundle)
//   GET  /v1/luna/schema                                field indices of the bundle's DTOs
//   GET  /v1/files/<oid>[?thumb=px]                     a texture (bundle.textures[k].url)
//   GET  /v1/previews/<psId>.jpg | .webp                the library's preview picture / clip
import type { LunaBundle } from "./types";

export const DEFAULT_API = "http://127.0.0.1:47900";

export interface CatalogueRow {
    psId: string;
    name: string;
    repo: string;
    kind: string;
    origin: string;
    pipeline: string;
    labels: { axis: string; id: string; confidence: number }[];
    keywords: string[];
    summary: { en?: string; vi?: string } | null;
}

export class Library {
    private readonly bundles = new Map<string, Promise<LunaBundle>>();
    private schemaP: Promise<unknown> | null = null;

    constructor(public readonly base: string = DEFAULT_API) {}

    private async get(path: string, init?: RequestInit): Promise<Response> {
        let r: Response;
        try {
            r = await fetch(this.base + path, init);
        } catch {
            throw new Error(`Particles Library API not reachable at ${this.base}: open the app and sign in`);
        }
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
        return r;
    }

    /** Field indices of the bundles' DTOs. */
    schema(): Promise<unknown> {
        this.schemaP ??= this.get("/v1/luna/schema").then((r) => r.json());
        return this.schemaP;
    }

    /** One effect as the library preview plays it. Each call returns a fresh copy (callers may change it). */
    async bundle(psId: string): Promise<LunaBundle> {
        if (!/^[0-9a-f]{12}$/.test(psId)) throw new Error(`bad ps id ${psId}`);
        let p = this.bundles.get(psId);
        if (!p) {
            p = this.get(`/v1/ps/${psId}/luna`).then((r) => r.json() as Promise<LunaBundle>);
            p.catch(() => this.bundles.delete(psId));
            this.bundles.set(psId, p);
        }
        return structuredClone(await p);
    }

    /** Catalogue rows (stored effects), filtered by kind / origin / pipeline / repo. */
    async list(o: { limit?: number; offset?: number; kind?: string; origin?: string; pipeline?: string; repo?: string } = {}) {
        const q = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]): [string, string] => [k, String(v)]));
        return (await this.get(`/v1/ps?${q}`)).json() as Promise<{ total: number; items: CatalogueRow[] }>;
    }

    /** Natural-language search with the app's AI model. */
    async search(query: string, o: { limit?: number; filters?: Record<string, string | string[]> } = {}) {
        const r = await this.get("/v1/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query, ...o }) });
        return r.json() as Promise<{ total: number; items: CatalogueRow[] }>;
    }

    /** URL of a bundle texture (its url is an API path such as /v1/files/<oid>). */
    fileUrl(apiPath: string): string {
        return this.base + apiPath;
    }

    previewUrl(psId: string, animated = false): string {
        return `${this.base}/v1/previews/${psId}.${animated ? "webp" : "jpg"}`;
    }
}
