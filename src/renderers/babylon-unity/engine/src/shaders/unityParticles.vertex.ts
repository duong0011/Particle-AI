// Do not edit.
import { ShaderStore } from "@babylonjs/core/Engines/shaderStore";
import { unityParticlePlacement } from "./ShadersInclude/unityParticlePlacement";

const name = "unityParticlesVertexShader";
const shader = `#include<unityParticlePlacement>
uniform mat4 viewProjection;varying vec4 vUV;varying vec4 vColor;
#define CUSTOM_VERTEX_DEFINITIONS
void main(void) {
#define CUSTOM_VERTEX_MAIN_BEGIN
vec3 worldPosition;vec4 texcoord1;vec4 texcoord2;vec3 worldNormal;unityParticlePlace(worldPosition,vColor,vUV,texcoord1,texcoord2,worldNormal);gl_Position=viewProjection*vec4(worldPosition,1.0);
#define CUSTOM_VERTEX_MAIN_END
}
`;
if (!ShaderStore.ShadersStore[name]) {
    ShaderStore.ShadersStore[name] = shader;
}
const includes = [unityParticlePlacement];
for (const inc of includes) {
    if (!ShaderStore.IncludesShadersStore[inc.name]) {
        ShaderStore.IncludesShadersStore[inc.name] = inc.shader;
    }
}

/** @internal */
export const unityParticlesVertexShader = { name, shader };
