// Do not edit.
import { ShaderStore } from "@babylonjs/core/Engines/shaderStore";
const name = "unityParticlePlacement";
const shader = `attribute vec3 position;attribute vec2 uv;
#ifdef UNITY_MESH_COLORS
attribute vec4 color;
#endif
#ifdef UNITY_MESH_NORMALS
attribute vec3 normal;
#endif
attribute vec3 unityTranslation;attribute vec4 unityRotation;attribute vec3 unityScale;attribute vec4 unityColor;attribute vec4 unitySheet;attribute vec4 unityStream0;attribute vec4 unityStream1;attribute vec4 unityStream2;uniform mat4 unityModelRotation;uniform vec3 unityModelTranslation;uniform vec3 unitySystemScale;uniform vec3 unityCameraRight;uniform vec3 unityCameraUp;uniform vec3 unityCameraForward;uniform vec3 unityEye;vec3 unityRotateByQuaternion(vec3 v,vec4 q) {return v+2.0*cross(q.xyz,cross(q.xyz,v)+q.w*v);}
mat3 unityTransposed(mat3 m) {return mat3(vec3(m[0].x,m[1].x,m[2].x),vec3(m[0].y,m[1].y,m[2].y),vec3(m[0].z,m[1].z,m[2].z));}
void unityParticlePlace(out vec3 worldPosition,out vec4 particleColor,out vec4 texcoord0,out vec4 texcoord1,out vec4 texcoord2,out vec3 worldNormal) {
#ifdef UNITY_WORLD_SPACE
mat3 simulationRotation=mat3(1.0);vec3 simulationTranslation=vec3(0.0);
#else
mat3 simulationRotation=mat3(unityModelRotation);vec3 simulationTranslation=unityModelTranslation;
#endif
#if defined(UNITY_HORIZONTAL)
mat3 alignment=mat3(vec3(1.0,0.0,0.0),vec3(0.0,0.0,1.0),vec3(0.0,-1.0,0.0));
#elif defined(UNITY_VERTICAL)
mat3 alignment=mat3(unityCameraRight,vec3(0.0,1.0,0.0),unityCameraForward);
#elif defined(UNITY_ALIGN_LOCAL)
mat3 alignment=mat3(unityModelRotation);
#elif defined(UNITY_ALIGN_WORLD)
mat3 alignment=mat3(1.0);
#else
mat3 alignment=mat3(unityCameraRight,unityCameraUp,unityCameraForward);
#endif
alignment=unityTransposed(simulationRotation)*alignment;vec3 scaled=unityScale*unitySystemScale*position;
#if defined(UNITY_HORIZONTAL) || defined(UNITY_VERTICAL)
vec3 local=alignment*scaled;
#else
#ifdef UNITY_FACING
vec3 pivot=simulationRotation*unityTranslation+simulationTranslation;vec3 zAxis=normalize(pivot-unityEye);vec3 xAxis=cross(unityCameraUp,zAxis);vec3 yAxis=cross(zAxis,xAxis);alignment=unityTransposed(simulationRotation)*mat3(xAxis,yAxis,zAxis);
#endif
vec3 local=alignment*unityRotateByQuaternion(scaled,unityRotation);
#endif
worldPosition=simulationRotation*(local+unityTranslation)+simulationTranslation;
#ifdef UNITY_MESH_NORMALS
vec3 meshNormal=normal;
#else
vec3 meshNormal=vec3(0.0,0.0,1.0);
#endif
worldNormal=simulationRotation*(alignment*unityRotateByQuaternion(meshNormal,unityRotation));
#ifdef UNITY_MESH_COLORS
particleColor=color*unityColor;
#else
particleColor=unityColor;
#endif
texcoord0=vec4((uv+unitySheet.zw)*unitySheet.xy,unityStream0.xy);texcoord1=unityStream1;texcoord2=unityStream2;}
`;
if (!ShaderStore.IncludesShadersStore[name]) {
    ShaderStore.IncludesShadersStore[name] = shader;
}
/** @internal */
export const unityParticlePlacement = { name, shader };
