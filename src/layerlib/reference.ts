// References the user attaches in the playground chat (pictures, frames of a video): a model with pictures reads
// them once, as a particle effect (its kind, style, colours, shape, motion, parts), and the request goes on to the
// Vibe pipeline with that description, so the blueprint, the pick and the tune follow the reference as they follow
// words. A layer edit does not use this step: its agent gets the reference pictures themselves (edit-turn.ts).
import { join } from "node:path";
import { SETTINGS } from "../harness/run";
import { refDir, type RefMeta, type RefNote } from "../harness/playground-store";
import { callModel, modelLabel } from "./model";
import { ROOT } from "./paths";

const SCHEMA = "schemas/layerlib-reference.schema.json";

interface Reading {
    summary: string;
    effect: string;
    kind: "sustained" | "one-shot" | "unclear";
    style: string;
    colors: string[];
    shape: string;
    motion: string;
    layers: { role: string; look: string }[];
    ignore: string;
}

/** The references' picture files, in the order the prompt lists them. */
export function refPictures(session: string, refs: RefMeta[]): string[] {
    return refs.flatMap((r) => r.files.map((f) => join(refDir(ROOT, session, r.id), f)));
}

/** One line per attached picture, so the model (or an agent) knows which is which. */
export function refListing(refs: RefMeta[]): string {
    let n = 0;
    return refs
        .map((r, i) => {
            if (r.kind === "image") return `- picture ${++n}: reference ${i + 1}, a still picture ("${r.name}")`;
            const from = n + 1;
            n += r.files.length;
            const times = r.frameTimes ? ` at ${r.frameTimes.map((t) => `${t} s`).join(", ")}` : "";
            return `- pictures ${from}–${n}: reference ${i + 1}, frames of a ${r.durationSec ?? "?"} s video ("${r.name}") in time order${times}`;
        })
        .join("\n");
}

function prompt(request: string, refs: RefMeta[]): string {
    return `The user wants a particle effect (a game VFX, built from Unity particle layers) and attached references.
Read them as a VFX artist would before building it: what effect they show and how it is made of particles.

The user's request:
${request}

Attached pictures:
${refListing(refs)}

Describe the effect the references show, as it should be built: its kind, style, colours (hex values from the
pictures), shape and size, motion and timing, and its parts (the particle layers you would make, main part first).
Follow the request: if it says to take only part of a reference ("only the smoke", "colours like picture 2"), describe that
part, and say in ignore what to leave out. Leave out what is not the effect (UI, background, characters). Write what
the pictures show; where you guess (motion from a still picture), say so. Write every field in English, summary
included (the user reads summary; the next steps read the rest).`;
}

/** The request as the pipeline's steps read it: the words, then what the references show. */
export function withReference(request: string, note: RefNote | undefined): string {
    return note ? `${request}\n\nReference the user attached (read from the pictures):\n${note.description}` : request;
}

function describe(r: Reading): string {
    return [
        `Effect: ${r.effect} (${r.kind}), style ${r.style.replace(/\.+$/, "")}.`,
        r.colors.length ? `Colours: ${r.colors.join("; ")}.` : "",
        `Shape and size: ${r.shape}`,
        `Motion: ${r.motion}`,
        r.layers.length ? `Parts: ${r.layers.map((l) => `${l.role}: ${l.look}`).join(" | ")}` : "",
        r.ignore ? `Leave out: ${r.ignore}` : "",
    ]
        .filter(Boolean)
        .join("\n");
}

export async function readReference(o: { session: string; request: string; refs: RefMeta[]; dir: string }): Promise<{ note: RefNote; ms: number; model: string }> {
    const r = await callModel({ prompt: prompt(o.request, o.refs), schema: SCHEMA, images: refPictures(o.session, o.refs), dir: join(o.dir, "reference") });
    if (r.error) throw new Error(`reading the reference: ${r.error}`);
    const reading = r.value as Reading;
    return { note: { summary: reading.summary, description: describe(reading) }, ms: r.ms, model: modelLabel(SETTINGS) };
}
