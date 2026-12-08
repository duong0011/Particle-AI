// Captures the live particle preview as PNG frames with headless Google Chrome over the DevTools protocol.
// No packages needed (Node 22+ WebSocket). The preview replays the effect by itself, so a few seconds cover a cycle.
//
//   node capture.mjs <recipe e.g. bench/v1> <out dir> [seconds=3] [width=960] [height=540]
//
// Writes <out dir>/frame_0001.png … and <out dir>/frames.json (time of each frame since load, in ms).
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [recipe, out, seconds = "3", width = "960", height = "540"] = process.argv.slice(2);
if (!recipe || !out) {
    console.error("usage: node capture.mjs <recipe> <out dir> [seconds] [width] [height]");
    process.exit(2);
}
const url = `http://localhost:5174/?recipe=${encodeURIComponent(recipe).replace(/%2F/g, "/")}`;
const port = 9300 + Math.floor(Math.random() * 500);
mkdirSync(out, { recursive: true });
const profile = join(out, ".chrome-profile");
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--no-first-run",
    "--no-default-browser-check",
    "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
try {
    let targets;
    for (let k = 0; k < 50 && !targets; k++) {
        await sleep(200);
        try {
            targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        } catch {}
    }
    const page = targets.find((t) => t.type === "page");
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener("open", r, { once: true }));
    let id = 0;
    const pending = new Map();
    ws.addEventListener("message", (m) => {
        const msg = JSON.parse(m.data);
        if (msg.id && pending.has(msg.id)) {
            pending.get(msg.id)(msg);
            pending.delete(msg.id);
        }
    });
    const send = (method, params = {}) =>
        new Promise((resolve, reject) => {
            const n = ++id;
            pending.set(n, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)));
            ws.send(JSON.stringify({ id: n, method, params }));
        });
    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: Number(width), height: Number(height), deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url });
    // Wait until the preview says it is ready.
    let ready = false;
    for (let k = 0; k < 100 && !ready; k++) {
        await sleep(100);
        const r = await send("Runtime.evaluate", { expression: "!!(window.preview && window.preview.ready)", returnByValue: true });
        ready = r.result.value === true;
    }
    if (!ready) {
        const r = await send("Runtime.evaluate", { expression: "JSON.stringify(window.preview && window.preview.errors)", returnByValue: true });
        throw new Error(`preview not ready: ${r.result.value}`);
    }
    // Restart the effect so frame 1 is near t = 0, then grab frames as fast as Chrome gives them.
    await send("Runtime.evaluate", { expression: "window.preview.effect.restart && window.preview.effect.restart()" });
    const t0 = Date.now();
    const times = [];
    let k = 0;
    while (Date.now() - t0 < Number(seconds) * 1000) {
        const shot = await send("Page.captureScreenshot", { format: "png" });
        k++;
        times.push(Date.now() - t0);
        writeFileSync(join(out, `frame_${String(k).padStart(4, "0")}.png`), Buffer.from(shot.data, "base64"));
    }
    writeFileSync(join(out, "frames.json"), JSON.stringify({ url, width: Number(width), height: Number(height), frames: k, times_ms: times }, null, 1));
    console.log(`${k} frames, ${width}x${height}, ${seconds} s → ${out}`);
} finally {
    ws?.close();
    chrome.kill();
}
