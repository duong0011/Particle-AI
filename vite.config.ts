import { defineConfig } from "vite";
import { playground } from "./src/harness/playground-plugin";

export default defineConfig({
    // Prompt playground API (dev server only): src/harness/playground-plugin.ts.
    plugins: [playground()],
    optimizeDeps: {
        // Do not pre-bundle Babylon. Otherwise the page's imports get Vite's bundled copy while other deep imports get
        // the plain files: two ShaderStores, the particle shaders are not found, and Babylon fetches
        // "unityParticleShader1.vertex.fx" and compiles index.html ("Offending line … <!DOCTYPE html>").
        exclude: ["@babylonjs/core"],
    },
});
