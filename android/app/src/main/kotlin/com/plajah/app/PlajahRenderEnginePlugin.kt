package com.plajah.app

import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.MediaCodecList
import android.media.MediaFormat
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File

/**
 * PlajahRenderEnginePlugin — Native Android Silicon Probe & Render Farm Node Bridge
 * tuned specifically for Qualcomm Snapdragon (Adreno GPU + Hexagon HTP NPU + Oryon/Kryo ARM64
 * + hardware MediaCodec HEVC 10-bit / AV1) and ARM Mali / Immortalis / Exynos SoCs.
 *
 * Consumed by `services/render/androidSiliconBridge.ts` to configure `Plajah Render Cinema`
 * (`playkit/render/cinema/`) and safely join the user's Multi-Device Plajah Render Farm with
 * live battery and thermal protection.
 */
@CapacitorPlugin(name = "PlajahRenderEngine")
class PlajahRenderEnginePlugin : Plugin() {

    @PluginMethod
    fun probeCinemaSilicon(call: PluginCall) {
        val socManufacturer = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Build.SOC_MANUFACTURER ?: ""
        } else {
            Build.HARDWARE ?: ""
        }
        val socModel = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Build.SOC_MODEL ?: Build.BOARD
        } else {
            Build.HARDWARE ?: Build.BOARD
        }
        val combinedSoc = "$socManufacturer $socModel ${Build.HARDWARE} ${Build.BOARD}".lowercase()
        val isQualcomm = combinedSoc.contains("qualcomm") || combinedSoc.contains("qcom") ||
            combinedSoc.contains("snapdragon") || combinedSoc.contains("sm8") ||
            combinedSoc.contains("sm7") || combinedSoc.contains("sm6") || combinedSoc.contains("adreno")

        // Check Qualcomm Hexagon HTP / NNAPI / QNN runtime libraries on device
        val hasHexagonLibs = isQualcomm && (
            File("/vendor/lib64/libQnnHtp.so").exists() ||
            File("/vendor/lib64/libcdsprpc.so").exists() ||
            File("/system/vendor/lib64/libcdsprpc.so").exists() ||
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
        )

        // Probe Vulkan hardware version & hardware MediaCodec encoders (zero-copy Surface encode!)
        val pm = context.packageManager
        val hasVulkan11 = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
            pm.hasSystemFeature(PackageManager.FEATURE_VULKAN_HARDWARE_VERSION, 0x401000)
        val hasVulkan13 = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            pm.hasSystemFeature(PackageManager.FEATURE_VULKAN_HARDWARE_VERSION, 0x403000)

        var hasHwH264 = false
        var hasHwHevc = false
        var hasHwHevc10 = false
        var hasHwAv1 = false
        val encoderNames = JSArray()
        try {
            val codecList = MediaCodecList(MediaCodecList.REGULAR_CODECS)
            for (info in codecList.codecInfos) {
                if (!info.isEncoder) continue
                val isHw = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    info.isHardwareAccelerated
                } else {
                    !info.name.startsWith("OMX.google.", ignoreCase = true) &&
                    !info.name.startsWith("c2.android.", ignoreCase = true)
                }
                if (!isHw) continue
                for (mime in info.supportedTypes) {
                    when (mime.lowercase()) {
                        MediaFormat.MIMETYPE_VIDEO_AVC -> {
                            hasHwH264 = true
                            encoderNames.put("${info.name}:h264")
                        }
                        MediaFormat.MIMETYPE_VIDEO_HEVC -> {
                            hasHwHevc = true
                            encoderNames.put("${info.name}:hevc")
                            try {
                                val caps = info.getCapabilitiesForType(mime)
                                if (caps.profileLevels.any {
                                        it.profile == android.media.MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10 ||
                                        it.profile == android.media.MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10HDR10
                                    }) {
                                    hasHwHevc10 = true
                                }
                            } catch (_: Throwable) { /* optional profile query */ }
                        }
                        "video/av01" -> {
                            hasHwAv1 = true
                            encoderNames.put("${info.name}:av1")
                        }
                    }
                }
            }
        } catch (_: Throwable) { /* fallback cleanly */ }

        // Live Android thermal headroom & battery status for safe multi-device Render Farm participation
        val thermalState = readThermalState()
        val (batteryPct, isCharging) = readBatteryState()

        val result = JSObject()
            .put("platform", "android")
            .put("deviceModel", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
            .put("socManufacturer", socManufacturer)
            .put("socModel", socModel)
            .put("cpuCores", Runtime.getRuntime().availableProcessors())
            .put("isQualcomm", isQualcomm)
            .put("hasHexagonNpu", hasHexagonLibs)
            .put("hasVulkan11", hasVulkan11)
            .put("hasVulkan13", hasVulkan13)
            .put("hasMediaCodecH264", hasHwH264)
            .put("hasMediaCodecHevc", hasHwHevc)
            .put("hasMediaCodecHevc10", hasHwHevc10)
            .put("hasMediaCodecAv1", hasHwAv1)
            .put("hardwareEncoders", encoderNames)
            .put("thermalState", thermalState)
            .put("batteryPct", batteryPct)
            .put("isCharging", isCharging)
            .put("sdkInt", Build.VERSION.SDK_INT)

        call.resolve(result)
    }

    @PluginMethod
    fun getFarmHealth(call: PluginCall) {
        val (batteryPct, isCharging) = readBatteryState()
        val thermal = readThermalState()
        val safeForFarm = thermal != "serious" && thermal != "critical" && (isCharging || batteryPct >= 20)
        call.resolve(
            JSObject()
                .put("thermalState", thermal)
                .put("batteryPct", batteryPct)
                .put("isCharging", isCharging)
                .put("safeForFarm", safeForFarm),
        )
    }

    private fun readThermalState(): String {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return "nominal"
        return try {
            val pm = context.getSystemService(PowerManager::class.java)
            when (pm?.currentThermalStatus ?: PowerManager.THERMAL_STATUS_NONE) {
                PowerManager.THERMAL_STATUS_NONE,
                PowerManager.THERMAL_STATUS_LIGHT -> "nominal"
                PowerManager.THERMAL_STATUS_MODERATE -> "fair"
                PowerManager.THERMAL_STATUS_SEVERE -> "serious"
                else -> "critical"
            }
        } catch (_: Throwable) {
            "nominal"
        }
    }

    private fun readBatteryState(): Pair<Int, Boolean> {
        return try {
            val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
            val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
            val pct = if (level >= 0 && scale > 0) (level * 100) / scale else 100
            val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
            val charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
                status == BatteryManager.BATTERY_STATUS_FULL
            Pair(pct, charging)
        } catch (_: Throwable) {
            Pair(100, true)
        }
    }
}
