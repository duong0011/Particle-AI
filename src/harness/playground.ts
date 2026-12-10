// Prompt playground: one turn per request, kept per session so a follow-up changes the effect on screen. The dev
// server (playground-plugin.ts) starts one process per turn:
//   npm run playground -- turn --session <id> --turn <n>
// An assemble turn runs the Vibe pipeline (src/layerlib/assemble.ts pickLayers): the knowledge base's blueprint of the layers a
// good effect needs, a reference effect from the layer library as the expectation, library layers for every slot,
// tunes for what the request asks, then the result compared with the reference (numbers and pictures), the causes of
// each difference and one round of fixes. The model does not write a recipe. A layer-edit turn changes one layer of
// the effect on screen with a coding agent (src/layerlib/edit-turn.ts), the others locked; layer-revert takes a
// layer's edit back. Storage, under evals/playground/<session>/:
//   session.json          id, createdAt
//   turns/<nn>.json       request, history choice, status, result
//   turns/<nn>/           the model calls (blueprint/, pick/, tune/, compare/; layer/ and agent/ for an edit) and
//                         assembled.json (pointers to layers and placements)
// The effect is also copied to public/recipes/playground/<session>/t<nn>.json for the preview, an edited layer's pack
// to public/recipes/playground/<session>/edits/<layer>/t<nn>/.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pickLayers, vibeNotes } from "../layerlib/assemble";
import { editLayer, revertLayer } from "../layerlib/edit-turn";
import { VIBE_MODEL } from "../layerlib/model";
import { ASSEMBLED_FORMAT, type AssembledLayers } from "../layerlib/types";
import { ROOT, rel } from "./run";
import { EFFECT_KINDS, turnFile, turnsDir, type PlaygroundTurn } from "./playground-store";

function arg(args: string[], name: string): string {
    const i = args.indexOf(`--${name}`);
    const value = i >= 0 ? args[i + 1] : undefined;
    if (value === undefined) throw new Error(`missing --${name}`);
    return value;
}

const pad = (n: number) => String(n).padStart(2, "0");

function readTurn(session: string, n: number): PlaygroundTurn {
    return JSON.parse(readFileSync(turnFile(ROOT, session, n), "utf8"));
}

function writeTurn(session: string, turn: PlaygroundTurn) {
    // Keep fields the dev server wrote meanwhile (pid), and a stop the user made while the model ran.
    const current = existsSync(turnFile(ROOT, session, turn.n)) ? readTurn(session, turn.n) : ({} as Partial<PlaygroundTurn>);
    const status = current.status === "stopped" ? "stopped" : turn.status;
    writeFileSync(turnFile(ROOT, session, turn.n), JSON.stringify({ ...current, ...turn, status }, null, 2) + "\n");
}

function earlierTurns(session: string, n: number): PlaygroundTurn[] {
    return readdirSync(turnsDir(ROOT, session))
        .map((f) => /^(\d+)\.json$/.exec(f))
        .filter((m): m is RegExpExecArray => !!m && Number(m[1]) < n)
        .map((m) => readTurn(session, Number(m[1])))
        .sort((a, b) => a.n - b.n);
}

async function turn(args: string[]): Promise<number> {
    const session = arg(args, "session");
    const n = Number(arg(args, "turn"));
    const t = readTurn(session, n);
    try {
        if (t.kind === "assemble") return await assembleTurn(session, t);
        if (t.kind === "layer-edit" || t.kind === "layer-revert") return await layerTurn(session, t);
        throw new Error(`turn kind "${t.kind}" was removed: the playground assembles from the layer library and edits its layers`);
    } catch (e) {
        writeTurn(session, { ...t, status: "failed", finishedAt: new Date().toISOString(), error: (e as Error).message });
        throw e;
    }
}

/**
 * assemble: the request → layers picked from the layer library (src/layerlib: Particles Library favourites cut into
 * layers and tagged) and placed. With history, the conversation's current assembled effect goes along, so a follow-up
 * changes it. The answer is pointers to layers and their placement; the page queries the layers live and composes them.
 */
async function assembleTurn(session: string, t: PlaygroundTurn): Promise<number> {
    const dir = join(turnsDir(ROOT, session), pad(t.n));
    const earlier = earlierTurns(session, t.n);
    const base = t.context.history ? baseOf(earlier, t.baseTurn) : undefined;
    const prev = base ? readAssembled(session, base.n) : undefined;
    const previous =
        base && prev
            ? { requests: effectRequests(earlier, base.n), layers: prev.layers, reference: prev.compared?.reference.psId, blueprint: prev.blueprint }
            : undefined;
    // The dev server's address (playground-plugin.ts): the compare step pictures the result beside its reference.
    const r = await pickLayers({ request: t.request, previous, dir, base: process.env.LAYERLIB_BASE, say: (s) => console.log(s) });
    const { answer, layers, problems, ms, tuneNote, tuned, blueprint, compared } = r;
    const recipe: AssembledLayers = { format: ASSEMBLED_FORMAT, name: answer.name, request: t.request, summary: answer.summary, layers, missing: answer.missing, problems, tuneNote, tuned, blueprint, compared };
    writeFileSync(join(dir, "assembled.json"), JSON.stringify(recipe, null, 2) + "\n");
    const previewName = `playground/${session}/t${pad(t.n)}`;
    mkdirSync(join(ROOT, "public/recipes/playground", session), { recursive: true });
    writeFileSync(join(ROOT, "public/recipes", `${previewName}.json`), JSON.stringify(recipe, null, 2) + "\n");
    writeTurn(session, {
        ...t,
        status: "done",
        finishedAt: new Date().toISOString(),
        result: {
            runDir: rel(dir),
            model: `${VIBE_MODEL.model} (${VIBE_MODEL.reasoningEffort})`,
            exitCode: 0,
            latencyMs: ms,
            usage: null,
            parseError: null,
            valid: true,
            errors: [],
            previewName,
            // What the user reads in the chat: the effect, and what the library could not give. Layers and placements
            // stay in assembled.json.
            notes: vibeNotes(r),
        },
    });
    return 0;
}

/** The turn a new one builds on: the one asked for, else the latest whose effect is valid. */
function baseOf(earlier: PlaygroundTurn[], wanted: number | undefined): PlaygroundTurn | undefined {
    return [...earlier].reverse().find((x) => EFFECT_KINDS.includes(x.kind) && x.status === "done" && x.result?.valid && (wanted === undefined || x.n === wanted));
}

function readAssembled(session: string, n: number): AssembledLayers {
    return JSON.parse(readFileSync(join(turnsDir(ROOT, session), pad(n), "assembled.json"), "utf8")) as AssembledLayers;
}

/** The effect-level requests up to a turn (layer edits are the layer's own history). */
const effectRequests = (earlier: PlaygroundTurn[], upTo: number) => earlier.filter((x) => x.kind === "assemble" && x.n <= upTo && x.status === "done").map((x) => x.request);

/**
 * layer-edit: one layer of the effect on screen (baseTurn) changed by an agent as asked, the other layers locked.
 * layer-revert: that layer's edit taken back. Both write a new effect, so Trước/Sau and later turns work as for assemble.
 */
async function layerTurn(session: string, t: PlaygroundTurn): Promise<number> {
    if (!t.layerKey) throw new Error("no layer given");
    const dir = join(turnsDir(ROOT, session), pad(t.n));
    mkdirSync(dir, { recursive: true });
    const earlier = earlierTurns(session, t.n);
    const base = baseOf(earlier, t.baseTurn);
    if (!base) throw new Error("no effect to change: assemble one first");
    const prev = readAssembled(session, base.n);
    const previewName = `playground/${session}/t${pad(t.n)}`;
    const outFile = `/recipes/${previewName}.json`;
    const progress: string[] = [];
    const say = (s: string) => {
        console.log(s);
        progress.push(s);
        writeTurn(session, { ...t, progress: [...progress] });
    };
    let recipe: AssembledLayers, notes: string[], ms = 0, model = "code";
    if (t.kind === "layer-revert") {
        recipe = revertLayer(prev, t.layerKey);
        notes = [`Lớp ${t.layerKey}: bỏ mọi chỉnh sửa, về lại lớp gốc trong thư viện.`];
    } else {
        const r = await editLayer({
            session,
            n: t.n,
            dir,
            base: prev,
            baseFile: `/recipes/${base.result!.previewName}.json`,
            requests: effectRequests(earlier, base.n),
            layerKey: t.layerKey,
            request: t.request,
            previewBase: process.env.LAYERLIB_BASE,
            outFile,
            say,
        });
        ({ recipe, notes, ms, model } = r);
    }
    writeFileSync(join(dir, "assembled.json"), JSON.stringify(recipe, null, 2) + "\n");
    mkdirSync(join(ROOT, "public/recipes/playground", session), { recursive: true });
    writeFileSync(join(ROOT, "public/recipes", `${previewName}.json`), JSON.stringify(recipe, null, 2) + "\n");
    writeTurn(session, {
        ...t,
        baseTurn: base.n,
        progress,
        status: "done",
        finishedAt: new Date().toISOString(),
        result: { runDir: rel(dir), model, exitCode: 0, latencyMs: ms, usage: null, parseError: null, valid: true, errors: [], previewName, notes },
    });
    return 0;
}

async function main(args: string[]): Promise<number> {
    if (args[0] === "turn") return turn(args.slice(1));
    console.error("usage: npm run playground -- turn --session <id> --turn <n>");
    return 2;
}

main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (e) => {
        console.error((e as Error).message);
        process.exitCode = 2;
    }
);
