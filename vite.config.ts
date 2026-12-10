import { defineConfig } from "vite";
import { playground } from "./src/harness/playground-plugin";
import { layerlibApi } from "./src/layerlib/vite-plugin";

export default defineConfig({
    // Prompt playground API (dev server only): src/harness/playground-plugin.ts. Layer library: src/layerlib/vite-plugin.ts.
    plugins: [playground(), layerlibApi()],
    server: {
        // Layer library viewer (layerlib.html): the Particles Library app's local API, read live (src/layerlib/library.ts).
        // The API accepts only its own host (Host: 127.0.0.1:…), as a request from this machine's tools: changeOrigin
        // sends that, and the page's Origin is dropped (the API answers browsers only from the origins set in the app).
        proxy: {
            "/pp": {
                target: process.env.PP_API ?? "http://127.0.0.1:47900",
                changeOrigin: true,
                rewrite: (p) => p.replace(/^\/pp/, ""),
                configure: (proxy) => proxy.on("proxyReq", (req) => req.removeHeader("origin")),
            },
        },
    },
    optimizeDeps: {
        // Do not pre-bundle Babylon. Otherwise the page's imports get Vite's bundled copy while other deep imports get
        // the plain files: two ShaderStores, the particle shaders are not found, and Babylon fetches
        // "unityParticleShader1.vertex.fx" and compiles index.html ("Offending line … <!DOCTYPE html>").
        exclude: ["@babylonjs/core"],
    },
});
