// playkit/shaders/playkit_pbr_gbuffer.slang
//
// Desktop Ultra / Cross-Platform PBR + Motion Vector + Denoiser Guide Pass.
// Outputs the exact multi-render-target contract required by:
//   - NVIDIA Streamline (DLSS Super Resolution, DLSS Ray Reconstruction, DLSS Frame Gen)
//   - AMD FidelityFX FSR 3.1 / 4
//   - Intel XeSS 2
//   - Apple MetalFX Temporal Upscaling

import playkit_common;

ConstantBuffer<FrameUniforms> gFrame : register(b0, space0);
ConstantBuffer<MaterialParams> gMat  : register(b1, space0);

struct InstanceData
{
    float4x4 world;
    float4x4 prevWorld;
};
ConstantBuffer<InstanceData> gInst : register(b2, space0);

struct VertexInput
{
    float3 position : POSITION;
    float3 normal   : NORMAL;
    float2 uv       : TEXCOORD0;
};

struct VertexOutput
{
    float4 clipPos     : SV_Position;
    float4 curClip     : TEXCOORD0;
    float4 prevClip    : TEXCOORD1;
    float3 worldPos    : TEXCOORD2;
    float3 worldNormal : TEXCOORD3;
    float2 uv          : TEXCOORD4;
};

struct GBufferOutput
{
    float4 colorHdr         : SV_Target0; // R16G16B16A16_FLOAT (jittered linear HDR)
    float2 motionVectors    : SV_Target1; // R16G16_FLOAT (screen-space velocity for DLSS/FSR3/XeSS)
    float4 normalsRoughness : SV_Target2; // R16G16B16A16_FLOAT (xyz=worldNormal, w=linearRoughness)
    float4 diffuseAlbedo    : SV_Target3; // R8G8B8A8_UNORM (denoiser guide for DLSS Ray Reconstruction / NRD)
    float4 specularAlbedo   : SV_Target4; // R8G8B8A8_UNORM (F0 guide)
    float  reactiveMask     : SV_Target5; // R8_UNORM (glass / water wake / rain spray anti-ghosting)
};

[shader("vertex")]
VertexOutput vsMain(VertexInput input)
{
    VertexOutput o;
    float4 worldPos = mul(gInst.world, float4(input.position, 1.0));
    float4 prevWorldPos = mul(gInst.prevWorld, float4(input.position, 1.0));

    float4 curClip = mul(gFrame.viewProj, worldPos);
    float4 prevClip = mul(gFrame.prevViewProj, prevWorldPos);

    o.clipPos = curClip;
    o.curClip = curClip;
    o.prevClip = prevClip;
    o.worldPos = worldPos.xyz;
    o.worldNormal = normalize(mul((float3x3)gInst.world, input.normal));
    o.uv = input.uv;
    return o;
}

[shader("fragment")]
GBufferOutput fsMain(VertexOutput i)
{
    float3 N = normalize(i.worldNormal);
    float3 V = normalize(gFrame.cameraWorldPos - i.worldPos);
    float3 L = normalize(-gFrame.sunDir);
    float3 H = normalize(V + L);

    float rough = clamp(gMat.roughness, 0.04, 1.0);
    float metal = saturate(gMat.metalness);
    float3 albedo = gMat.baseColor.rgb;

    float3 F0 = lerp(float3(0.04, 0.04, 0.04), albedo, metal);
    float NdotL = max(dot(N, L), 0.0);
    float NdotV = max(dot(N, V), 1e-4);
    float NdotH = max(dot(N, H), 0.0);
    float HdotV = max(dot(H, V), 0.0);

    float D = distributionGGX(NdotH, rough);
    float3 F = fresnelSchlick(HdotV, F0);
    float k = (rough + 1.0);
    float gK = (k * k) / 8.0;
    float G = (NdotV / (NdotV * (1.0 - gK) + gK)) * (NdotL / (NdotL * (1.0 - gK) + gK));

    float3 spec = (D * G * F) / max(4.0 * NdotV * NdotL, 1e-4);
    float3 kD = (1.0 - F) * (1.0 - metal);
    float3 direct = (kD * albedo / PI + spec) * gFrame.sunColor * gFrame.sunIntensity * NdotL;

    // Wrap subsurface scattering for foliage & character skin (parity with playkit/render/threeBridge.ts)
    float wrapNdotL = saturate((dot(N, L) + 0.4) / 1.4);
    float3 sss = albedo * gFrame.sunColor * (wrapNdotL * gMat.sssStrength * 0.25);

    // L2 SH9 irradiance ambient GI
    float3 gi = evalSH9Irradiance(N, gFrame.sh9Coeffs) * kD * albedo;

    GBufferOutput outG;
    outG.colorHdr = float4((direct + gi + sss) * gFrame.exposure, gMat.baseColor.a);
    outG.motionVectors = computeMotionVector(i.curClip, i.prevClip, gFrame.jitterOffset, gFrame.prevJitterOffset);
    outG.normalsRoughness = float4(N, rough);
    outG.diffuseAlbedo = float4(albedo * (1.0 - metal), 1.0);
    outG.specularAlbedo = float4(F0, 1.0);
    outG.reactiveMask = saturate(gMat.reactiveMask);
    return outG;
}
