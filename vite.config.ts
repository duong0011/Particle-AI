import { defineConfig } from "vite";

export default defineConfig({
    optimizeDeps: {
        // Do not pre-bundle Babylon. Otherwise the page's imports get Vite's bundled copy while other deep imports get
        // the plain files: two ShaderStores, the particle shaders are not found, and Babylon fetches
        // "unityParticleShader1.vertex.fx" and compiles index.html ("Offending line … <!DOCTYPE html>").
        exclude: ["@babylonjs/core"],
    },
});
