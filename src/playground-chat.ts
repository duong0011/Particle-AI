// Chats of a prompt-playground session, shared by the panel (src/playground.ts) and the turn runner
// (src/harness/playground.ts). Pure: no Node or DOM imports.
//   effect chat: recipe, plan and build turns (the whole effect)
//   layer chat:  the layer turns of one emitter id
// A turn remembers its own chat only; a layer chat also gets the effect chat, which says what the effect is.
import type { PlaygroundTurn } from "./harness/playground-store";

export const EFFECT_CHAT = "effect";

/** "effect", or "layer:<id>". */
export function chatOf(t: Pick<PlaygroundTurn, "kind" | "layer">): string {
    return t.kind === "layer" ? `layer:${t.layer}` : EFFECT_CHAT;
}

/** The earlier turns a new turn of this kind (and layer) is sent with when it remembers history. */
export function chatHistory(turns: PlaygroundTurn[], t: Pick<PlaygroundTurn, "kind" | "layer">): PlaygroundTurn[] {
    const own = chatOf(t);
    return turns.filter((x) => chatOf(x) === EFFECT_CHAT || chatOf(x) === own);
}
