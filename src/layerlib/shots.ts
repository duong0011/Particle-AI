// Still pictures from the layer library viewer (layerlib.html, still mode) with headless Chrome over CDP, no npm
// dependency (as src/harness/screenshot.ts). Needs the dev server (npm run dev) and the Particles Library app.
//   shots/layers/<layer id>.png        each drawable layer alone (tag step)
//   shots/assembled/<name>-t<t>.png    an assembled effect (assemble step)
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readCards } from "./split";
import { SHOTS } from "./paths";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

export interface Shot {
    /** Query of layerlib.html, without t. */
    query: string;
    t: number;
    file: string;
}

/** Takes the shots in one headless Chrome. Returns, per shot, what the page reported (alive, camera) or an error. */
export async function takeShots(o: { base: string; shots: Shot[]; size?: [number, number]; port?: number; say: (s: string) => void }) {
    const [W, H] = o.size ?? [640, 640];
    const port = o.port ?? 9400 + Math.floor(Math.random() * 500);
    const profile = mkdtempSync(join(tmpdir(), "layerlib-shot-"));
    const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--hide-scrollbars", "--mute-audio", `--window-size=${W},${H}`, "about:blank"], { stdio: "ignore" });
    const results: { file: string; ok: boolean; note: string }[] = [];
    try {
        let wsUrl: string | undefined;
        for (let i = 0; i < 100 && !wsUrl; i++) {
            try {
                wsUrl = ((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()) as { webSocketDebuggerUrl: string }).webSocketDebuggerUrl;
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
            const m = JSON.parse(String(e.data)) as { id: number; result?: unknown; error?: { message: string } };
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
        for (const shot of o.shots) {
            const url = `${o.base}/layerlib.html?${shot.query}&t=${shot.t}`;
            await s("Page.navigate", { url });
            type Status = { ready: boolean; errors: string[]; still: unknown };
            let st = null as Status | null;
            for (let i = 0; i < 400; i++) {
                st = (await evaluate("window.layerlib ? { ready: window.layerlib.ready, errors: window.layerlib.errors, still: window.layerlib.still } : null").catch(() => null)) as Status | null;
                if (st?.errors?.length || st?.ready) break;
                await new Promise((r) => setTimeout(r, 100));
            }
            // A page that is ready but reports errors (a shader that does not compile) still fails the shot.
            if (!st?.ready || st.errors?.length) {
                const note = st?.errors?.join("; ") || "page not ready";
                results.push({ file: shot.file, ok: false, note });
                o.say(`✗ ${shot.query}: ${note}`);
                continue;
            }
            const { data } = await s<{ data: string }>("Page.captureScreenshot", { format: "png" });
            mkdirSync(dirname(shot.file), { recursive: true });
            writeFileSync(shot.file, Buffer.from(data, "base64"));
            results.push({ file: shot.file, ok: true, note: JSON.stringify(st.still) });
            o.say(`${shot.file.replace(SHOTS + "/", "shots/")} ${JSON.stringify(st.still)}`);
        }
        sock.close();
    } finally {
        const exited = new Promise((r) => chrome.once("exit", r));
        chrome.kill();
        await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
        rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
    return results;
}

/** When to picture a layer: a loop once it has filled out, a burst at its fullest. */
export const shotTime = (m: { loop: boolean; peakSec: number }) => (m.loop ? 1.5 : Math.max(0.1, Math.min(m.peakSec, 3)));

export const layerShot = (id: string) => join(SHOTS, "layers", `${id}.png`);

export async function shootLayers(o: { base: string; only?: string[]; say: (s: string) => void }) {
    const cards = readCards().filter((c) => c.drawable && (!o.only || o.only.includes(c.id)));
    await takeShots({ base: o.base, say: o.say, shots: cards.map((c) => ({ query: `layer=${c.id}`, t: shotTime(c.measure), file: layerShot(c.id) })) });
}
