// playkit/shaders/fabula_hyper_composite.slang
//
// Fabula HyperRender Wave 3 — Single-Pass Zero-Readback VRAM Video Compositor
// & Color Science Compute Shader (targets DXIL/D3D12, SPIR-V/Vulkan, MSL/Metal).
//
// Pipeline stays 100% inside GPU VRAM (zero PCIe copy to system RAM):
//   NVDEC / D3D12 Video Decode (NV12 / P010 Y+UV planes)
//     → Fused Transform + Homography + Resolve Primaries + 3D Cube LUT + Blend
//     → Direct Output NV12 / P010 VRAM Surface → NVENC / Intel OneVPL / AMD AMF

struct FabulaCompositeParams {
    uint2 outputSize;
    uint2 sourceSize;

    // Affine transform: scaleX, scaleY, tx, ty
    float4 xform;
    // cosRot, sinRot, opacity, blendMode (0=normal,1=screen,2=add,3=multiply,4=overlay)
    float4 rotOpMode;

    // Resolve-style primaries: lift, gamma, gain
    float4 lift;
    float4 gamma;
    float4 gain;
    // contrast, pivot, saturation, hueRadians
    float4 gradeScalar;
    // temp, tint, lutStrength, lutSize
    float4 tempTintLut;
    // homographyOn, inputIsNv12, outputIsP010, reserved
    uint4 flags;

    // Row-major 3x3 sampling homography (VectorTrack planar stabilize / corner pin)
    float4 hom0;
    float4 hom1;
    float4 hom2;
};

ConstantBuffer<FabulaCompositeParams> uParams : register(b0);

SamplerState gLinearClamp : register(s0);

// Hardware-decoded input planes (NV12 / P010: Y in t0, interleaved UV in t1; or RGBA in t0)
Texture2D<float>  gSrcY      : register(t0);
Texture2D<float2> gSrcUV     : register(t1);
Texture2D<float4> gSrcRGBA   : register(t2);
Texture2D<float4> gDstAccum  : register(t3);
Texture3D<float4> gCubeLut   : register(t4);

// Output VRAM surfaces: RGBA16F accumulator + direct NV12/P010 Y/UV planes for hardware encoder
RWTexture2D<float4> gOutRGBA : register(u0);
RWTexture2D<float>  gOutY    : register(u1);
RWTexture2D<float2> gOutUV   : register(u2);

float3 yuvRec709ToRgb(float y, float2 uv) {
    // Limited-range BT.709 YCbCr -> linear-ish Rec.709 RGB [0,1]
    float yy = (y - (16.0 / 255.0)) * (255.0 / 219.0);
    float cb = (uv.x - 0.5) * (255.0 / 224.0);
    float cr = (uv.y - 0.5) * (255.0 / 224.0);
    float r = yy + 1.5748 * cr;
    float g = yy - 0.1873 * cb - 0.4681 * cr;
    float b = yy + 1.8556 * cb;
    return saturate(float3(r, g, b));
}

float3 rgbToYuvRec709(float3 rgb) {
    float y  =  0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b;
    float cb = -0.1146 * rgb.r - 0.3854 * rgb.g + 0.5000 * rgb.b;
    float cr =  0.5000 * rgb.r - 0.4542 * rgb.g - 0.0458 * rgb.b;
    float yLim  = saturate(y  * (219.0 / 255.0) + (16.0 / 255.0));
    float cbLim = saturate(cb * (224.0 / 255.0) + 0.5);
    float crLim = saturate(cr * (224.0 / 255.0) + 0.5);
    return float3(yLim, cbLim, crLim);
}

float3 applyResolveGrade(float3 c) {
    // Lift / Gamma / Gain primaries
    float3 invGamma = 1.0 / max(uParams.gamma.xyz, float3(0.05, 0.05, 0.05));
    c = uParams.gain.xyz * pow(max(c + uParams.lift.xyz, float3(0.0, 0.0, 0.0)), invGamma);
    // Contrast around pivot
    float pivot = uParams.gradeScalar.y;
    c = (c - pivot) * uParams.gradeScalar.x + pivot;
    // Temp / Tint
    c *= float3(1.0 + uParams.tempTintLut.x, 1.0 + uParams.tempTintLut.y, 1.0 - uParams.tempTintLut.x);
    // Saturation around BT.709 luma
    float luma = dot(c, float3(0.2126, 0.7152, 0.0722));
    c = lerp(float3(luma, luma, luma), c, uParams.gradeScalar.z);
    // Luma-preserving hue rotation
    float hue = uParams.gradeScalar.w;
    if (abs(hue) > 1e-4) {
        float ch = cos(hue);
        float sh = sin(hue);
        float3x3 m = float3x3(
            0.299 + 0.701 * ch + 0.168 * sh, 0.587 - 0.587 * ch + 0.330 * sh, 0.114 - 0.114 * ch - 0.497 * sh,
            0.299 - 0.299 * ch - 0.328 * sh, 0.587 + 0.413 * ch + 0.035 * sh, 0.114 - 0.114 * ch + 0.292 * sh,
            0.299 - 0.300 * ch + 1.250 * sh, 0.587 - 0.588 * ch - 1.050 * sh, 0.114 + 0.886 * ch - 0.203 * sh
        );
        c = mul(m, c);
    }
    c = saturate(c);
    // Optional 3D Cube LUT
    float lutStr = uParams.tempTintLut.z;
    float lutN = uParams.tempTintLut.w;
    if (lutStr > 1e-4 && lutN >= 2.0) {
        float scale = (lutN - 1.0) / lutN;
        float off = 0.5 / lutN;
        float3 graded = gCubeLut.SampleLevel(gLinearClamp, c * scale + off, 0).rgb;
        c = lerp(c, graded, saturate(lutStr));
    }
    return saturate(c);
}

float3 blendRgb(int mode, float3 d, float3 s) {
    if (mode == 1) return d + s - d * s; // screen
    if (mode == 2) return min(d + s, float3(1.0, 1.0, 1.0)); // add
    if (mode == 3) return d * s; // multiply
    if (mode == 4) return lerp(2.0 * d * s, 1.0 - 2.0 * (1.0 - d) * (1.0 - s), step(0.5, d)); // overlay
    return s; // normal
}

[shader("compute")]
[numthreads(16, 16, 1)]
void csCompositeAndPackNV12(uint3 tid : SV_DispatchThreadID) {
    if (tid.x >= uParams.outputSize.x || tid.y >= uParams.outputSize.y) return;

    float2 uv = (float2(tid.xy) + 0.5) / float2(uParams.outputSize);

    // Inverse affine transform around frame center
    float2 p = uv - 0.5;
    float c = uParams.rotOpMode.x;
    float s = uParams.rotOpMode.y;
    p = float2(c * p.x + s * p.y, -s * p.x + c * p.y);
    p /= max(uParams.xform.xy, float2(1e-3, 1e-3));
    float2 suv = p + 0.5 - uParams.xform.zw;

    float inBounds = 1.0;
    if (uParams.flags.x != 0) {
        float hz = uParams.hom2.x * suv.x + uParams.hom2.y * suv.y + uParams.hom2.z;
        float hx = uParams.hom0.x * suv.x + uParams.hom0.y * suv.y + uParams.hom0.z;
        float hy = uParams.hom1.x * suv.x + uParams.hom1.y * suv.y + uParams.hom1.z;
        if (hz > 1e-6) suv = float2(hx / hz, hy / hz);
        else inBounds = 0.0;
    }
    if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) inBounds = 0.0;

    float4 src;
    if (uParams.flags.y != 0) {
        float y = gSrcY.SampleLevel(gLinearClamp, saturate(suv), 0);
        float2 chroma = gSrcUV.SampleLevel(gLinearClamp, saturate(suv), 0);
        src = float4(yuvRec709ToRgb(y, chroma), 1.0) * inBounds;
    } else {
        src = gSrcRGBA.SampleLevel(gLinearClamp, saturate(suv), 0) * inBounds;
    }

    src.rgb = applyResolveGrade(src.rgb);

    float4 dst = gDstAccum.Load(int3(tid.xy, 0));
    float a = saturate(src.a * uParams.rotOpMode.z);
    int mode = int(uParams.rotOpMode.w + 0.5);
    float3 blended = blendRgb(mode, dst.rgb, src.rgb);
    float4 outRgba = float4(lerp(dst.rgb, blended, a), saturate(dst.a + a));
    gOutRGBA[tid.xy] = outRgba;

    // Direct zero-readback YUV NV12/P010 write for hardware NVENC / Intel OneVPL / AMD AMF
    float3 yuv = rgbToYuvRec709(outRgba.rgb);
    gOutY[tid.xy] = yuv.x;
    if ((tid.x & 1u) == 0u && (tid.y & 1u) == 0u) {
        gOutUV[tid.xy >> 1] = yuv.yz;
    }
}
