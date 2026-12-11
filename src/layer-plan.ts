// Kinds of layer. Each (but "other") has an entry layer.<id> in knowledge/layer-types.md that says how to build it;
// `npm run knowledge -- --check` keeps the two in step. The layer library's tag step names roles from it.
export const LAYER_TYPES = [
    { id: "flash", label: "flash / glow" },
    { id: "energy-core", label: "main bright mass (fire, energy)" },
    { id: "gas-puffs", label: "opaque gas mass (poison, dust, cloud)" },
    { id: "smoke", label: "smoke / trail" },
    { id: "sparks", label: "sparks / fast streaks" },
    { id: "embers", label: "embers / slow drifting dust" },
    { id: "debris", label: "debris / falling drops" },
    { id: "shockwave", label: "shockwave (approximate)" },
    { id: "glints", label: "glints / stars" },
    { id: "stream", label: "continuous emission (aura, jet, trail)" },
    { id: "other", label: "other" },
] as const;
export type LayerType = (typeof LAYER_TYPES)[number]["id"];
