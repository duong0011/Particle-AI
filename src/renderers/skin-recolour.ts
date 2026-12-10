// Material trial (?skin=): some library materials recolour what they draw. Real Fire's flame grades the particle's
// luminance into red → orange → yellow (COLORGRADING_ON) and its glow replaces the colour with a red ramp
// (COLORRAMP_ON). On an orange recipe that is the look being trialled; on a recoloured one (blue fire, green magic) it
// throws the recipe's hue away. So an emitter whose colour gradient is not fire-coloured keeps its own hue: the
// grading colours become greys of the same value (the material's light/dark shaping stays, its hue goes) and the ramp
// blend drops to 0. Pure functions, no Babylon: the adapter and the tests share them.
import type { ParticleRecipe } from "../recipe";
import type { SkinLayer } from "./types";

type ColorKey = ParticleRecipe["emitters"][number]["colorGradient"][number];

/** Keys below this HSV saturation are white, grey or black: they carry no hue and are ignored. */
const MIN_SATURATION = 0.25;

/** Fire hues in degrees: red (wrapping below 0) through orange to yellow. */
const isFireHue = (h: number) => h >= 345 || h <= 60;

function hsv(hex: string): { h: number; s: number } {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    const s = max === 0 ? 0 : d / max;
    if (d === 0) return { h: 0, s };
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, s };
}

/** True when the gradient has a hue and every hued key is red, orange or yellow. */
export function isFireColoured(gradient: ColorKey[]): boolean {
    const hued = gradient.map(([, c]) => hsv(c)).filter((c) => c.s >= MIN_SATURATION);
    return hued.length > 0 && hued.every((c) => isFireHue(c.h));
}

const GRADING = ["_ColorGradingDark", "_ColorGradingMiddle", "_ColorGradingLight"] as const;

/**
 * The skin material's property values with its recolouring turned off, and what was changed (empty: the material does
 * not recolour, use it as it is).
 */
export function keepRecipeColour(material: SkinLayer["material"]): { floats: Record<string, number>; colors: Record<string, number[]>; changes: string[] } {
    const floats = { ...material.floats };
    const colors = { ...material.colors };
    const changes: string[] = [];
    if (material.keywords.includes("COLORGRADING_ON")) {
        for (const k of GRADING) {
            const c = colors[k];
            if (!c) throw new Error(`skin material ${material.name}: COLORGRADING_ON without ${k}`);
            const v = Math.max(c[0], c[1], c[2]);
            colors[k] = [v, v, v, c[3] ?? 1];
        }
        changes.push("colour grading made grey");
    }
    if (material.keywords.includes("COLORRAMP_ON") && (floats._ColorRampBlend ?? 0) !== 0) {
        floats._ColorRampBlend = 0;
        changes.push("colour ramp off");
    }
    return { floats, colors, changes };
}
