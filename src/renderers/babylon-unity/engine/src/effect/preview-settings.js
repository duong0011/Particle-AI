// The Particles Library preview's scene settings the effects are judged in. No Babylon import.

// Physics.gravity of the Unity project the Particles Library preview (and the samples) run in:
// Luna_Particle_System/ProjectSettings/DynamicsManager.asset m_Gravity. Not Unity's default -9.81.
export const PROJECT_GRAVITY = [0, -8.16, 0];

// The lighting of the Particles Library preview's scene (its Luna template): the main directional light (white,
// direction towards the light) and the ambient probe's spherical harmonics, as Luna hands them to a lit shader
// (_MainLightPosition, _MainLightColor, unity_SHAr … unity_SHC), read from its draw calls on 2026-12-01.
export const PREVIEW_LIGHTING = {
  mainLightDirection: [0.32139, 0.76604, -0.55667],
  mainLightColor: [1, 1, 1],
  sphericalHarmonics: [
    [0.00657, -0.01659, -0.01138, 0.15815], [0.0109, 0.02702, -0.01889, 0.19657], [0.02009, 0.10997, -0.03481, 0.2718],
    [0.00499, -0.00864, 0.0292, -0.0103], [0.00842, -0.01458, 0.04249, -0.01572], [0.0163, -0.02824, 0.05443, -0.02375],
    [0.02334, 0.03351, 0.0408, 1],
  ],
};
