// shaders.js — GLSL ES 3.00 Blinn-Phong shader with texture, emissive glow,
// a directional light + a point light, optional triplanar UVs and light fog.
(function () {
  'use strict';
  const POV = (window.POV = window.POV || {});

  POV.Shaders = {
    vs: `#version 300 es
in vec3 aPos;
in vec3 aNormal;
in vec2 aUV;
uniform mat4 uModel;
uniform mat4 uViewProj;
uniform mat3 uNormalMat;
out vec3 vWorld;
out vec3 vN;
out vec2 vUV;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vWorld = w.xyz;
  vN = uNormalMat * aNormal;
  vUV = aUV;
  gl_Position = uViewProj * w;
}`,

    fs: `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vN;
in vec2 vUV;

uniform vec3 uEye;
uniform vec3 uColor;
uniform vec3 uEmissive;
uniform float uAlpha;
uniform sampler2D uTex;
uniform float uTriplanar;
uniform float uTriScale;
uniform float uShininess;
uniform float uSpecStrength;

uniform vec3 uAmbient;
uniform vec3 uLightDir;      // direction TOWARD the light
uniform vec3 uLightColor;
uniform vec3 uPointPos;
uniform vec3 uPointColor;
uniform vec3 uFogColor;
uniform float uFogDensity;

out vec4 outColor;

vec3 blinnPhong(vec3 N, vec3 V, vec3 L, vec3 lightCol, vec3 albedo) {
  float nl = max(dot(N, L), 0.0);
  vec3 H = normalize(L + V);
  float spec = nl > 0.0 ? pow(max(dot(N, H), 0.0), uShininess) : 0.0;
  return lightCol * (albedo * nl + vec3(uSpecStrength * spec));
}

void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;

  vec2 uv = vUV;
  if (uTriplanar > 0.5) {
    vec3 a = abs(N);
    if (a.y >= a.x && a.y >= a.z) uv = vWorld.xz;
    else if (a.x >= a.z) uv = vWorld.zy;
    else uv = vWorld.xy;
    uv *= uTriScale;
  }

  vec3 albedo = uColor * texture(uTex, uv).rgb;
  vec3 V = normalize(uEye - vWorld);

  vec3 col = uAmbient * albedo;
  col += blinnPhong(N, V, normalize(uLightDir), uLightColor, albedo);

  vec3 Lp = uPointPos - vWorld;
  float d = length(Lp);
  float att = 1.0 / (1.0 + 0.015 * d * d);
  col += att * blinnPhong(N, V, Lp / d, uPointColor, albedo);

  col += uEmissive;

  float fog = 1.0 - exp(-uFogDensity * length(uEye - vWorld));
  col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));

  outColor = vec4(col, uAlpha);
}`,
  };
})();
