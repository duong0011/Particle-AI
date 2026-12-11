// A person's review of layer roles (/layerlib.html, "✓ Correct" and the role menu): approve the role or choose another; it wins over the
// role the AI settled (resolve.ts). The review
// goes on the card and on every copy of the same layer (roles.ts sameLayerKey), tags.role carries it (so assemble and
// tune read it like any role) and the model's answer stays in review.modelRole. A later tag run keeps it (tag.ts).
import { ROLES, sameLayerKey } from "./roles";
import type { LayerCard, Role } from "./types";

/**
 * Applies a review to cards in place and returns the cards it changed. role: approve or fix;
 * null: take a person's review back: the AI's settled role returns if there was one, else the tag model's.
 */
export function applyReview(cards: LayerCard[], id: string, review: { role: string; note?: string } | null, now = new Date()): LayerCard[] {
    const card = cards.find((c) => c.id === id);
    if (!card) throw new Error(`no layer ${id}`);
    if (!card.tags) throw new Error(`${id} has no tags yet: run the tag step first`);
    if (review && !ROLES.includes(review.role as Role)) throw new Error(`role must be ${ROLES.join(" | ")}`);
    const key = sameLayerKey(card);
    const group = cards.filter((c) => c.tags && sameLayerKey(c) === key);
    for (const c of group) {
        const modelRole = c.review?.modelRole ?? c.tags!.role;
        // The AI's settled role under a person's review: kept, so taking the person's review back restores it.
        const ai = c.review?.by === "ai" ? c.review : c.review?.prior;
        if (!review) {
            if (c.review?.by !== "person") continue;
            if (ai) c.review = ai;
            else delete c.review;
            c.tags!.role = ai?.role ?? modelRole;
            continue;
        }
        const note = review.note?.trim().slice(0, 500);
        c.review = { role: review.role as Role, by: "person", status: review.role === modelRole ? "ok" : "fixed", modelRole, at: now.toISOString(), ...(note ? { note } : {}), ...(ai ? { prior: ai } : {}) };
        c.tags!.role = review.role;
    }
    return group;
}
