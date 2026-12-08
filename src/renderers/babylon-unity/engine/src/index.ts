// babylon-unity-particles: Unity ParticleSystems (Particles Library effects) simulated and drawn by Babylon.js.

// Effects exported from the Particles Library (tools/export-effects.mjs).
export { loadUnityEffect, fetchUnityEffectFile, unityEffectTextures } from "./loadUnityEffect";
export type { IUnityEffectFile, ILoadUnityEffectOptions } from "./loadUnityEffect";
export { UnityEffect } from "./effect/effect-build";
export type { IUnityEffectTextures, IUnityEffectSystem, IUnityEffectReport, IUnityBundleTexture } from "./effect/effect-build";

// The particle system itself, for settings made some other way.
export { UnityParticleSystem } from "./unity/unityParticleSystem";
export type { IUnityParticleMesh, IUnityLighting } from "./unity/unityParticleSystem";
export { UnityParticleMaterial, UnityParticleMaterialFromUnity, UnityBlendToAlphaMode } from "./unity/unityParticleMaterial";
export type { IUnityMaterialDescription } from "./unity/unityParticleMaterial";
export { UnityParticleShader } from "./unity/unityParticleShader";
export type { IUnityShaderProgram } from "./unity/unityParticleShader";
export { UnityParticleSystemDataDefaults, UnityConstant, UnityConstantColor } from "./unity/unityParticleSystemData";
export type { IUnityParticleSystemData, IUnityMinMaxCurve, IUnityMinMaxGradient, IUnityAnimationCurve, IUnityGradient, IUnityBurst } from "./unity/unityParticleSystemData";
export { UnityParticleRandomReset } from "./unity/unityParticleSimulation";
