// The ShaderLab → GLSL port (unity-shader-glsl.ts) and the material reader of the skin builder (skin.ts). The steps
// that need the Particles Library toolchain run only on a machine that has it.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { inflateSync } from "node:zlib";
import { gradientPng, parseMat } from "../harness/skin";
import { DEFAULT_TOOLCHAIN, flattenUniformBlocks, mutableGlobals, parseShaderLab, passKeywords, renameCombinedSamplers, translateShader, variantSource } from "../harness/unity-shader-glsl";

const SHADER = `Shader "Test/Fx" {
    Properties {
        _MainTex("Main", 2D) = "white" {}
        [HDR] _Color("Tint", Color) = (1, 0.5, 0, 1)
        _Alpha("Alpha", Range(0, 1)) = 0.3 // comment
        [Enum(UnityEngine.Rendering.BlendMode)] _SrcMode("Src", Float) = 5
    }
    SubShader {
        Tags { "Queue"="Transparent+10" }
        Pass {
            Blend [_SrcMode] OneMinusSrcAlpha
            ZWrite Off
            Cull Off
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma shader_feature GLOW_ON
            #pragma multi_compile _ FOG_ON
            #include "UnityCG.cginc"
            sampler2D _MainTex;
            half4 _Color;
            half _Alpha;
            struct appdata { float4 vertex : POSITION; float2 uv : TEXCOORD0; fixed4 color : COLOR; };
            struct v2f { float4 vertex : SV_POSITION; float2 uv : TEXCOORD0; fixed4 color : COLOR; };
            v2f vert(appdata v) { v2f o; o.vertex = UnityObjectToClipPos(v.vertex); o.uv = v.uv; o.color = v.color; return o; }
            half4 frag(v2f i) : SV_Target {
                _Alpha = saturate(_Alpha * 2);
                half4 c = tex2D(_MainTex, i.uv) * _Color * i.color;
                #if GLOW_ON
                c.rgb *= 3;
                #endif
                c.a *= _Alpha;
                return c;
            }
            ENDCG
        }
    }
}`;

test("parseShaderLab reads properties, queue, render state and keyword sets", () => {
    const s = parseShaderLab(SHADER);
    assert.equal(s.name, "Test/Fx");
    assert.deepEqual(s.properties._Color, { type: "Color", value: [1, 0.5, 0, 1] });
    assert.deepEqual(s.properties._Alpha, { type: "Range", value: [0.3] });
    assert.deepEqual(s.properties._MainTex, { type: "2D", value: [], texture: "white" });
    assert.equal(s.queue, 3010);
    assert.deepEqual(s.pass!.state, { blend: ["_SrcMode", 10], zWrite: 0, zTest: 4, cull: 0 });
    assert.deepEqual(s.pass!.keywordSets, [["_", "GLOW_ON"], ["_", "FOG_ON"]]);
    assert.deepEqual(passKeywords(s.pass!, ["GLOW_ON", "UNUSED_ON"]), ["GLOW_ON"]);
    const src = variantSource(s.pass!, ["GLOW_ON"]);
    assert.match(src, /^#define UNITY_VERSION 202203\n#define SHADER_TARGET 30\n#define GLOW_ON 1\n/);
    assert.doesNotMatch(src, /#pragma/);
});

test("mutableGlobals gives a uniform assigned in a function its own static copy", () => {
    const out = mutableGlobals("half _Alpha;\nhalf _Keep;\nhalf4 frag() {\n    _Alpha = saturate(_Alpha * 2);\n    return _Alpha + _Keep;\n}\n");
    assert.match(out, /half _Alpha; static half _Alpha_mutable = _Alpha;/);
    assert.match(out, /_Alpha_mutable = saturate\(_Alpha_mutable \* 2\);/);
    assert.match(out, /return _Alpha_mutable \+ _Keep;/);
    assert.doesNotMatch(out, /_Keep_mutable/);
});

test("SPIRV-Cross output is flattened to plain uniforms and Unity sampler names", () => {
    const glsl = "struct type_Globals\n{\n    highp vec4 _Color;\n    highp float _Alpha;\n};\n\nuniform type_Globals _Globals;\nuniform highp sampler2D SPIRV_Cross_Combined_MainTex_sampler_MainTex;\nvoid main() { gl_FragColor = texture2D(SPIRV_Cross_Combined_MainTex_sampler_MainTex, vec2(0.0)) * _Globals._Color * _Globals._Alpha; }\n";
    const out = renameCombinedSamplers(flattenUniformBlocks(glsl), ["_MainTex"]);
    assert.match(out, /^uniform highp vec4 _Color;\nuniform highp float _Alpha;$/m);
    assert.match(out, /uniform highp sampler2D _MainTex;/);
    assert.match(out, /texture2D\(_MainTex, vec2\(0\.0\)\) \* _Color \* _Alpha/);
    assert.doesNotMatch(out, /_Globals|struct/);
});

const MAT = `%YAML 1.1
--- !u!21 &2100000
Material:
  m_Name: FireTest
  m_Shader: {fileID: 4800000, guid: 6eb86e4931b506a408fd1477edec61ea, type: 3}
  m_ShaderKeywords: ADDITIVECONFIG_ON ALPHAFADE_ON
    GLOW_ON SHAPE2_ON
  m_CustomRenderQueue: 3000
  m_SavedProperties:
    serializedVersion: 3
    m_TexEnvs:
    - _ColorRampTexGradient:
        m_Texture: {fileID: -8638488460860000577, guid: cb7a93b488543fe4589b6f482d6fe57e,
          type: 2}
        m_Scale: {x: 1, y: 1}
        m_Offset: {x: 0, y: 0}
    - _MainTex:
        m_Texture: {fileID: 2800000, guid: 91f2676eca9f3c1469f679600392bc51, type: 3}
        m_Scale: {x: 2, y: 1.19}
        m_Offset: {x: 0.5, y: 0}
    - _RampTex:
        m_Texture: {fileID: 2032711443470026574}
        m_Scale: {x: 1, y: 1}
        m_Offset: {x: 0, y: 0}
    m_Floats:
    - _Alpha: 0.3
    - _DstMode: 1
    m_Colors:
    - _ColorGradingLight: {r: 1.4980392, g: 0.972549, b: 0, a: 1}
--- !u!28 &2032711443470026574
Texture2D:
  m_Name: _RampTexGradientTex{"mode":0,"colorKeys":[{"color":{"r":1.0,"g":0.0,"b":0.0,"a":1.0},"time":0.0},{"color":{"r":0.0,"g":0.0,"b":1.0,"a":1.0},"time":1.0}],"alphaKeys":[{"alpha":1.0,"time":0.0},{"alpha":0.0,"time":1.0}]}
`;

test("parseMat reads wrapped keyword and texture lines, values and gradient sub-assets", () => {
    const m = parseMat(MAT);
    assert.equal(m.name, "FireTest");
    assert.equal(m.shaderGuid, "6eb86e4931b506a408fd1477edec61ea");
    assert.deepEqual(m.keywords, ["ADDITIVECONFIG_ON", "ALPHAFADE_ON", "GLOW_ON", "SHAPE2_ON"]);
    assert.deepEqual(m.textures._ColorRampTexGradient, { fileID: "-8638488460860000577", guid: "cb7a93b488543fe4589b6f482d6fe57e", st: [1, 1, 0, 0] });
    assert.deepEqual(m.textures._MainTex.st, [2, 1.19, 0.5, 0]);
    assert.equal(m.textures._RampTex.fileID, "2032711443470026574");
    assert.deepEqual(m.floats, { _Alpha: 0.3, _DstMode: 1 });
    assert.deepEqual(m.colors._ColorGradingLight, [1.4980392, 0.972549, 0, 1]);
    assert.deepEqual(Object.keys(m.gradients), ["2032711443470026574"]);
});

test("gradientPng bakes a 256 × 1 ramp: red at the left end, blue and transparent at the right", () => {
    const png = gradientPng(parseMat(MAT).gradients["2032711443470026574"]);
    assert.deepEqual([...png.subarray(1, 4)], [0x50, 0x4e, 0x47]);
    assert.equal(png.readUInt32BE(16), 256);
    assert.equal(png.readUInt32BE(20), 1);
    const idat = png.indexOf("IDAT");
    const raw = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
    assert.deepEqual([...raw.subarray(1, 5)], [255, 0, 0, 255]);
    assert.deepEqual([...raw.subarray(1 + 255 * 4, 1 + 256 * 4)], [0, 0, 255, 0]);
});

test("translateShader compiles a variant with the Particles Library toolchain", { skip: !existsSync(DEFAULT_TOOLCHAIN) && "Particles Library not installed" }, async () => {
    const p = await translateShader(SHADER, {}, ["GLOW_ON"]);
    assert.equal(p.shaderName, "Test/Fx");
    assert.deepEqual(p.keywords, ["GLOW_ON"]);
    assert.match(p.vertex, /attribute vec4 in_POSITION;/);
    assert.match(p.fragment, /uniform highp sampler2D _MainTex;/);
    assert.match(p.fragment, /\* 3\.0/);
    const off = await translateShader(SHADER, {}, []);
    assert.doesNotMatch(off.fragment, /\* 3\.0/);
});
