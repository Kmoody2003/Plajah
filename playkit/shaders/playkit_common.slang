// playkit/shaders/playkit_common.slang
//
// Single-source Slang shader module shared across:
//   - Windows Desktop Ultra (D3D12 -> DXIL via dxcompiler.dll)
//   - Windows / Linux / Android Native (Vulkan -> SPIR-V)
//   - macOS / iOS Native (Metal 3 -> MSL)
//   - Browser / WebView2 (WebGPU -> WGSL)

module playkit_common;

public static const float PI = 3.14159265359;

public struct FrameUniforms
{
    public float4x4 viewProj;
    public float4x4 prevViewProj;
    public float4x4 invViewProj;
    public float3 cameraWorldPos;
    public float timeSec;
    public float3 sunDir;
    public float sunIntensity;
    public float3 sunColor;
    public float exposure;
    public float2 jitterOffset;      // Sub-pixel Halton 2,3 jitter in clip space (for DLSS / FSR3 / XeSS / MetalFX)
    public float2 prevJitterOffset;
    public float2 renderResolution;
    public float2 outputResolution;
    public float4 sh9Coeffs[9];     // L2 SH9 Irradiance Probe GI (matches playkit/render/probesGi.ts)
};

public struct MaterialParams
{
    public float4 baseColor;
    public float roughness;
    public float metalness;
    public float detailTiling;
    public float detailStrength;
    public float sssStrength;
    public float reactiveMask;       // >0 marks glass, rain spray, water wakes, emissive VFX for temporal upscalers
    public float2 _pad;
};

/// Compute per-pixel screen-space motion vector (current UV - previous UV) for DLSS / FSR3 / XeSS / MetalFX.
public float2 computeMotionVector(float4 curClipPos, float4 prevClipPos, float2 curJitter, float2 prevJitter)
{
    float2 curNdc = (curClipPos.xy / max(curClipPos.w, 1e-6)) - curJitter;
    float2 prevNdc = (prevClipPos.xy / max(prevClipPos.w, 1e-6)) - prevJitter;
    float2 curUv = curNdc * float2(0.5, -0.5) + 0.5;
    float2 prevUv = prevNdc * float2(0.5, -0.5) + 0.5;
    return prevUv - curUv;
}

/// Evaluate L2 Spherical Harmonics (9 bands) matching playkit/render/probesGi.ts.
public float3 evalSH9Irradiance(float3 n, float4 sh[9])
{
    float3 result = sh[0].rgb * 0.282095;
    result += sh[1].rgb * (0.488603 * n.y);
    result += sh[2].rgb * (0.488603 * n.z);
    result += sh[3].rgb * (0.488603 * n.x);
    result += sh[4].rgb * (1.092548 * n.x * n.y);
    result += sh[5].rgb * (1.092548 * n.y * n.z);
    result += sh[6].rgb * (0.315392 * (3.0 * n.z * n.z - 1.0));
    result += sh[7].rgb * (1.092548 * n.x * n.z);
    result += sh[8].rgb * (0.546274 * (n.x * n.x - n.y * n.y));
    return max(result, float3(0.0));
}

/// GGX Trowbridge-Reitz normal distribution function.
public float distributionGGX(float NdotH, float roughness)
{
    float a = max(roughness * roughness, 0.002);
    float a2 = a * a;
    float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
    return a2 / max(PI * denom * denom, 1e-6);
}

/// Schlick-GGX Fresnel term.
public float3 fresnelSchlick(float cosTheta, float3 F0)
{
    return F0 + (1.0 - F0) * pow(saturate(1.0 - cosTheta), 5.0);
}
