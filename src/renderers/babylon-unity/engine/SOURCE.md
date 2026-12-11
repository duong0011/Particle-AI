# Source of the render engine

This folder is an unmodified copy of the `babylon-unity-particles` package:

- From: `/Volumes/Volumes/UnityProject/Supercent/babylon-PS-test/dist/babylon-unity-particles/` (`src/`, `assets/`)
- Copied on: 2026-12-08
- Build: see `BUILD.txt` (babylon-PS-test `b62ed97` + 2 uncommitted file changes)
- How it works: `babylon-PS-test/demo/RENDER_PS.md`
- Requires `@babylonjs/core` **9.38.0**

The engine simulates and draws Unity-style ParticleSystems (Luna 7.2 + Supercent Luna Particle Patch 1.7.1) with Babylon.js.
Particle AI uses `UnityParticleSystem` directly (through `../adapter.ts`), not the bundle exported from the library.

When you change a file in here, record the change at the end of this file so it can still be compared with the original.

## Changes from the original

(none yet)
