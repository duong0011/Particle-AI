// Preview conditions shared by the page and the screenshot harness. Changing one is a new review condition (D11).

/** Clear colour of the preview: mid grey, so additive fire and dark smoke both read. Same for every review group. */
export const PREVIEW_BACKGROUND = "#474747";

/**
 * Floor grid on the XZ plane at y = 0 (metres), so scale, height and direction read at a glance. On in the live
 * preview (`?grid=0` turns it off); off in still mode unless `?grid=1`, so review frames keep the D11 condition.
 * Colours are opaque blends over the background: the lines draw before the particles and never cover them.
 */
export const PREVIEW_GRID = {
    extentM: 5,
    minorM: 0.25,
    majorM: 1,
    minor: "#505050",
    major: "#606060",
    /** +X axis (red) and +Z axis (blue) through the origin. */
    axisX: "#9a5050",
    axisZ: "#50669a",
};
