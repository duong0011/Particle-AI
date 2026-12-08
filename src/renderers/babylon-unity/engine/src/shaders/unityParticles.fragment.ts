// Do not edit.
import { ShaderStore } from "@babylonjs/core/Engines/shaderStore";

const name = "unityParticlesPixelShader";
const shader = `varying vec4 vUV;varying vec4 vColor;uniform sampler2D mainSampler;uniform vec4 mainST;uniform vec4 tint;
#define CUSTOM_FRAGMENT_DEFINITIONS
void main(void) {
#define CUSTOM_FRAGMENT_MAIN_BEGIN
vec4 color=texture2D(mainSampler,vUV.xy*mainST.xy+mainST.zw)*tint*vColor;
#ifdef UNITY_MULTIPLY
color.rgb=mix(vec3(1.0),color.rgb,color.a);
#endif
gl_FragColor=color;
#define CUSTOM_FRAGMENT_MAIN_END
}
`;
if (!ShaderStore.ShadersStore[name]) {
    ShaderStore.ShadersStore[name] = shader;
}

/** @internal */
export const unityParticlesPixelShader = { name, shader };
