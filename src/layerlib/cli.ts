// Layer library prototype: effects the user likes, split into layers that a model tags and puts back together.
//   npm run layerlib -- split [--ids a,b,c]     one layer per ParticleSystem of each effect (default: the app's
//                                               favourites), measured by code → cards.json (pointers + numbers);
//                                               tags and reviews of a layer split again are kept, other effects' cards stay
//   npm run layerlib -- shots [--base url]      one picture per layer (dev server needed) → shots/layers/<id>.png
//                     [--assembled a,b]         or pictures of assembled effects → shots/assembled/
//   npm run layerlib -- visible [--only id,id]  where each layer shows in its pictures (dev server) → card.visible
//   npm run layerlib -- tag [--only id,id]      the model tags each layer from its card and picture
//   npm run layerlib -- resolve [--only id,id]  the AI settles roles where the tag and code's reading disagree
//   npm run layerlib -- assemble "<request>" [--rounds n]   the model picks layers for a request; code builds the effect
//   npm run layerlib -- refine <name> [--rounds 3] [--target 8]   review pictures → revise layers → shoot, until good
//   npm run layerlib -- edit-check <workspace>  checks a layer edit's workspace (edit.ts): OK, or what is wrong
// Effects are queried from the Particles Library app's local API when needed (library.ts); nothing of them is saved.
// What this makes: public/layerlib/ (git-ignored). Viewer: /layerlib.html on the dev server.
import { readFileSync } from "node:fs";
import { Library } from "./library";
import { API, SHELVES } from "./paths";
import { splitEffects } from "./split";

/** Effects marked favourite in the app (its shelves file). */
function favorites(): string[] {
    const shelves = JSON.parse(readFileSync(SHELVES, "utf8")) as { items: Record<string, { kind: string; id: string; favorite?: boolean }> };
    return Object.values(shelves.items).filter((i) => i.favorite && i.kind === "db").map((i) => i.id);
}

const [cmd, ...rest] = process.argv.slice(2);
const arg = (name: string) => {
    const i = rest.indexOf(`--${name}`);
    return i >= 0 ? rest[i + 1] : undefined;
};
const say = (s: string) => console.log(s);

async function main() {
    switch (cmd) {
        case "split": {
            const ids = arg("ids")?.split(",") ?? favorites();
            const cards = await splitEffects(new Library(API), ids, say);
            say(`${ids.length} effects split; cards.json has ${cards.length} layers of ${new Set(cards.map((c) => c.psId)).size} effects`);
            break;
        }
        case "shots": {
            const base = arg("base") ?? "http://localhost:5173";
            const assembled = arg("assembled");
            if (assembled) {
                const { shootAssembled } = await import("./assemble");
                for (const name of assembled.split(",")) await shootAssembled({ name, base, say });
            } else {
                const { shootLayers } = await import("./shots");
                await shootLayers({ base, only: arg("only")?.split(","), say });
            }
            break;
        }
        case "visible": {
            const { measureVisible } = await import("./visible");
            await measureVisible({ base: arg("base") ?? "http://localhost:5173", only: arg("only")?.split(","), say });
            break;
        }
        case "tag": {
            const { tagLayers } = await import("./tag");
            await tagLayers({ only: arg("only")?.split(","), say });
            break;
        }
        case "resolve": {
            const { resolveRoles } = await import("./resolve");
            await resolveRoles({ only: arg("only")?.split(","), say });
            break;
        }
        case "refine": {
            const name = process.argv[3];
            if (!name || name.startsWith("--")) throw new Error("usage: npm run layerlib -- refine <assembled name> [--rounds 3] [--target 8]");
            const { refine } = await import("./refine");
            await refine({ name, rounds: arg("rounds") ? Number(arg("rounds")) : undefined, target: arg("target") ? Number(arg("target")) : undefined, base: arg("base"), say });
            break;
        }
        case "assemble": {
            const request = rest.filter((a, i) => !a.startsWith("--") && !rest[i - 1]?.startsWith("--")).join(" ").trim();
            if (!request) throw new Error('usage: npm run layerlib -- assemble "<request>"');
            const { assemble } = await import("./assemble");
            const name = await assemble({ request, say, base: arg("base") });
            if (arg("rounds") && Number(arg("rounds")) > 0) {
                const { refine } = await import("./refine");
                await refine({ name, rounds: Number(arg("rounds")), target: arg("target") ? Number(arg("target")) : undefined, base: arg("base"), say });
            }
            break;
        }
        case "direction": {
            // Where each layer's particles travel (measure.flow): from cards.json, or measured now with --live.
            // --write (with --live) stores only measure.flow on each card, so a library split before flow existed gets
            // it without a new split (which would drop what later steps measured, such as visible).
            const { readCards, writeCards, measureTuned } = await import("./split");
            const { flowWords } = await import("./expect");
            const only = arg("only")?.split(",");
            const role = arg("role");
            const all = readCards();
            const cards = all.filter((c) => (!only || only.includes(c.id)) && (!role || c.tags?.role === role));
            if (!cards.length) throw new Error("usage: npm run layerlib -- direction [--only id,id] [--role sparks] [--live [--write]]: no layer matches");
            const lib = rest.includes("--live") ? new Library(API) : null;
            const schema = lib ? await lib.schema() : null;
            let unmeasured = 0;
            for (const c of cards) {
                const m = lib ? measureTuned(await lib.bundle(c.psId), schema, c.objectId, {}) : c.measure;
                const f = m.flow;
                if (!f) unmeasured++;
                if (lib && f && rest.includes("--write")) c.measure.flow = f;
                say(`${c.id.padEnd(44)} ${(c.tags?.role ?? "?").padEnd(12)} ${f ? `${flowWords(f)} dir [${f.dir.join(", ")}]` : "not measured (split again or --live)"}  speed ${m.meanSpeed} m/s`);
            }
            if (unmeasured) say(`${unmeasured} of ${cards.length} layers have no flow: add --live (and --write to keep it)`);
            if (lib && rest.includes("--write")) {
                writeCards(all);
                say(`flow written to ${cards.length} cards`);
            }
            break;
        }
        case "edit-check": {
            const ws = rest[0];
            if (!ws) throw new Error("usage: npm run layerlib -- edit-check <workspace>");
            const { checkWorkspace, measureWorkspace } = await import("./edit");
            const r = checkWorkspace(ws);
            for (const n of r.notes) say(`note: ${n}`);
            if (r.errors.length) {
                for (const e of r.errors) say(`error: ${e}`);
                process.exitCode = 1;
                break;
            }
            // The measuring tool: the layer run in the engine, before → after, as the effect draws it.
            try {
                const m = measureWorkspace(ws, r.pack);
                say(`measured (as drawn in the effect, scale ×${m.scale}; before → after):`);
                for (const row of m.rows) say(`  ${row}`);
            } catch (e) {
                say(`error: the engine cannot run the layer: ${(e as Error).message}`);
                process.exitCode = 1;
                break;
            }
            say("OK");
            break;
        }
        default:
            console.error("usage: npm run layerlib -- split | shots | tag | resolve | assemble \"<request>\" | refine <name>");
            process.exitCode = 2;
    }
}

main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
});
