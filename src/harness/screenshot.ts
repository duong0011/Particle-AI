// Still screenshots of the preview at fixed effect times, with headless Chrome over CDP (no npm dependency).
// Each shot loads the page in still mode (?t=…, see src/main.ts): fixed 1/60 s steps and the inspector's seeded
// Math.random, so the same recipe, times, camera and size give the same frames, and each frame holds the particles
// the inspector recorded at that step.
//   npm run screenshot -- --recipe fire-explosion --out <dir> [--times 0.05,0.15,0.3,0.6,1] [--camera radius,x,y,z]
//                         [--size 800x600] [--base http://localhost:5173] [--chrome <path>] [--port 9334]
//                         [--skin <name>]   (material trial, public/skins/<name>; see src/main.ts)
// Needs the dev server (npm run dev). Writes t<time>.png and render-settings.json (per shot: steps, camera, live
// particles per emitter). Without --camera every shot uses the same fit (capture 0–2 s, this size).
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PREVIEW_BACKGROUND } from "../renderers/preview-settings";

function arg(name: string, fallback?: string): string | undefined {
    const i = process.argv.indexOf(`--${name}`);
    return i >= 0 ? process.argv[i + 1] : fallback;
}

const recipe = arg("recipe");
const outArg = arg("out");
if (!recipe || !outArg || !/^[a-z0-9][a-z0-9_/-]*$/.test(recipe)) {
    console.error("usage: npm run screenshot -- --recipe <name under public/recipes> --out <dir> [--times …] [--camera r,x,y,z]");
    process.exit(2);
}
const OUT = resolve(outArg);
const TIMES = (arg("times", "0.05,0.15,0.3,0.6,1") as string).split(",").map(Number);
const [W, H] = (arg("size", "800x600") as string).split("x").map(Number);
const BASE = arg("base", "http://localhost:5173") as string;
const CHROME = arg("chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome") as string;
const PORT = Number(arg("port", "9334"));
const CAMERA = arg("camera");
const SKIN = arg("skin");
if (SKIN !== undefined && !/^[a-z0-9][a-z0-9_-]*$/.test(SKIN)) {
    console.error("bad --skin");
    process.exit(2);
}
if (TIMES.some((t) => !(t >= 0)) || !(W > 0 && H > 0)) {
    console.error("bad --times or --size");
    process.exit(2);
}

type Reply = { id: number; result?: unknown; error?: { message: string } };

async function main() {
    mkdirSync(OUT, { recursive: true });
    const profile = mkdtempSync(join(tmpdir(), "pai-shot-"));
    const chrome = spawn(
        CHROME,
        [
            "--headless=new",
            `--remote-debugging-port=${PORT}`,
            `--user-data-dir=${profile}`,
            "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader",
            "--hide-scrollbars",
            "--mute-audio",
            `--window-size=${W},${H}`,
            "about:blank",
        ],
        { stdio: "ignore" }
    );
    try {
        let wsUrl: string | undefined;
        for (let i = 0; i < 100 && !wsUrl; i++) {
            try {
                wsUrl = ((await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()) as { webSocketDebuggerUrl: string }).webSocketDebuggerUrl;
            } catch {
                await new Promise((r) => setTimeout(r, 100));
            }
        }
        if (!wsUrl) throw new Error("Chrome did not start");
        const sock = new WebSocket(wsUrl);
        await new Promise((r) => sock.addEventListener("open", r, { once: true }));
        let seq = 0;
        const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
        sock.addEventListener("message", (e) => {
            const m = JSON.parse(String(e.data)) as Reply;
            const p = pending.get(m.id);
            if (!p) return;
            pending.delete(m.id);
            if (m.error) p.reject(new Error(m.error.message));
            else p.resolve(m.result);
        });
        const send = <T>(method: string, params: object = {}, sessionId?: string) =>
            new Promise<T>((resolve, reject) => {
                const id = ++seq;
                pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
                sock.send(JSON.stringify({ id, method, params, sessionId }));
            });
        const { targetId } = await send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
        const { sessionId } = await send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
        const s = <T>(method: string, params: object = {}) => send<T>(method, params, sessionId);
        const evaluate = async (expression: string) => {
            const r = await s<{ result: { value: unknown }; exceptionDetails?: { text: string } }>("Runtime.evaluate", { expression, returnByValue: true });
            if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
            return r.result.value;
        };
        await s("Page.enable");
        await s("Runtime.enable");
        await s("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });

        const shots = [];
        for (const t of TIMES) {
            const url = `${BASE}/?recipe=${recipe}&t=${t}${CAMERA ? `&camera=${CAMERA}` : ""}${SKIN ? `&skin=${SKIN}` : ""}`;
            await s("Page.navigate", { url });
            let still: unknown = null;
            for (let i = 0; i < 300 && !still; i++) {
                const st = (await evaluate("window.preview ? { ready: window.preview.ready, errors: window.preview.errors, still: window.preview.still } : null").catch(() => null)) as {
                    ready: boolean;
                    errors: string[];
                    still: unknown;
                } | null;
                if (st?.errors?.length) throw new Error(`page errors: ${st.errors.join("; ")}`);
                if (st?.ready) still = st.still;
                else await new Promise((r) => setTimeout(r, 100));
            }
            if (!still) throw new Error(`page not ready: ${url}`);
            const { data } = await s<{ data: string }>("Page.captureScreenshot", { format: "png" });
            const file = join(OUT, `t${t.toFixed(3)}.png`);
            writeFileSync(file, Buffer.from(data, "base64"));
            shots.push({ file: `t${t.toFixed(3)}.png`, url, ...(still as object) });
            console.log(file, JSON.stringify(still));
        }
        const settings = {
            recipe,
            size: [W, H],
            renderer: "babylon-unity",
            chrome: "headless, SwiftShader",
            mode: "still: 1/60 s steps, Math.random seeded like the inspector capture",
            camera: CAMERA ?? "fit to capture 0–2 s",
            background: PREVIEW_BACKGROUND,
            shots,
        };
        writeFileSync(join(OUT, "render-settings.json"), JSON.stringify(settings, null, 2) + "\n");
        sock.close();
    } finally {
        // Wait for Chrome to exit before removing its profile (it writes there while shutting down).
        const exited = new Promise((r) => chrome.once("exit", r));
        chrome.kill();
        await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
        rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
}

main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
});
