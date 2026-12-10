// Kinds of layer. Each (but "other") has an entry layer.<id> in knowledge/layer-types.md that says how to build it;
// `npm run knowledge -- --check` keeps the two in step. The layer library's tag step names roles from it.
export const LAYER_TYPES = [
    { id: "flash", label: "flash / glow" },
    { id: "energy-core", label: "khối sáng chính (lửa, năng lượng)" },
    { id: "gas-puffs", label: "khối khí đục (độc, bụi, mây)" },
    { id: "smoke", label: "khói / đuôi" },
    { id: "sparks", label: "tia lửa / vệt nhanh" },
    { id: "embers", label: "tàn lửa / bụi bay chậm" },
    { id: "debris", label: "mảnh vụn / giọt rơi" },
    { id: "shockwave", label: "sóng xung kích (xấp xỉ)" },
    { id: "glints", label: "lấp lánh / sao" },
    { id: "stream", label: "phát liên tục (aura, vòi, vệt)" },
    { id: "other", label: "khác" },
] as const;
export type LayerType = (typeof LAYER_TYPES)[number]["id"];
