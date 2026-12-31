package com.plajah.app

import android.app.ActivityManager
import android.app.GameManager
import android.app.GameState
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Build
import android.os.PerformanceHintManager
import android.os.PowerManager
import android.os.Process
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log
import android.view.WindowManager
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.io.File

/**
 * Native Android Snapdragon / Qualcomm / Multi-Chip Game Runtime Plugin (`PlajahGameRuntime`).
 *
 * Bridges real Android hardware telemetry & performance governors directly into Plajah's WebGPU/TSL
 * games (`playkit/platform/mobileStandard.ts`):
 *   - SoC & Silicon telemetry (`Build.SOC_MANUFACTURER`, `Build.SOC_MODEL`, CPU big.LITTLE clusters,
 *     Vulkan hardware level/version, LPDDR RAM, Qualcomm Hexagon NPU / NNAPI presence)
 *   - Android Dynamic Performance Framework (ADPF) `PerformanceHintManager` 60 FPS hint session
 *   - Android 13+ `GameManager.setGameState(...)` (CPU loading boost + uninterruptible gameplay mode)
 *   - Real-time `PowerManager` thermal status + headroom listener -> `plajah:thermal-change`
 *   - Real-time `ComponentCallbacks2.onTrimMemory` -> `plajah:memory-pressure`
 *   - Immersive edge-to-edge display, wake-lock, landscape lock, and crisp hardware haptics
 */
@CapacitorPlugin(name = "PlajahGameRuntime")
class PlajahGameRuntimePlugin : Plugin() {

    private var hintSession: PerformanceHintManager.Session? = null
    private var thermalListenerRegistered = false
    private var thermalListener: Any? = null
    private var memCallback: ComponentCallbacks2? = null
    private var activeGameId: String? = null

    override fun load() {
        super.load()
        registerThermalAndMemoryCallbacks()
    }

    override fun handleOnDestroy() {
        closeHintSession()
        unregisterThermalAndMemoryCallbacks()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun getHardwareProfile(call: PluginCall) {
        val ctx = context ?: return call.reject("No context")
        call.resolve(JSObject.fromJSONObject(collectHardwareProfile(ctx)))
    }

    @PluginMethod
    fun enterGameSession(call: PluginCall) {
        val act = activity ?: return call.reject("No active activity")
        val gameId = call.getString("gameId") ?: "plajah-game"
        val targetFps = (call.getInt("targetFps") ?: 60).coerceIn(30, 120)
        val lockLandscape = call.getBoolean("lockLandscape", false) == true
        val immersive = call.getBoolean("immersive", true) == true
        activeGameId = gameId

        act.runOnUiThread {
            try {
                act.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                if (immersive) {
                    (act as? MainActivity)?.setNativeSwitchVisible(false)
                    WindowCompat.setDecorFitsSystemWindows(act.window, false)
                    val ctrl = WindowInsetsControllerCompat(act.window, act.window.decorView)
                    ctrl.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    ctrl.hide(WindowInsetsCompat.Type.systemBars())
                }
                if (lockLandscape) {
                    act.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                }
                // Request 60/120 Hz preferred display refresh rate on modern Snapdragon OLED panels
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    val modes = act.display?.supportedModes
                    val best = modes
                        ?.filter { it.refreshRate >= targetFps - 1f }
                        ?.minByOrNull { kotlin.math.abs(it.refreshRate - targetFps.toFloat()) }
                    if (best != null) {
                        val lp = act.window.attributes
                        lp.preferredDisplayModeId = best.modeId
                        act.window.attributes = lp
                    }
                }
                openHintSession(targetFps)
                applyGameState(loading = false, gameplayActive = true)
            } catch (e: Exception) {
                Log.w(TAG, "enterGameSession partial setup: ${e.message}")
            }
            call.resolve(JSObject().put("active", true).put("gameId", gameId).put("targetFps", targetFps))
        }
    }

    @PluginMethod
    fun setImmersive(call: PluginCall) {
        val act = activity ?: return call.reject("No active activity")
        val immersive = call.getBoolean("immersive", true) == true
        val lockLandscape = call.getBoolean("lockLandscape")

        act.runOnUiThread {
            try {
                val ctrl = WindowInsetsControllerCompat(act.window, act.window.decorView)
                if (immersive) {
                    (act as? MainActivity)?.setNativeSwitchVisible(false)
                    act.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    WindowCompat.setDecorFitsSystemWindows(act.window, false)
                    ctrl.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    ctrl.hide(WindowInsetsCompat.Type.systemBars())
                } else {
                    (act as? MainActivity)?.setNativeSwitchVisible(true)
                    ctrl.show(WindowInsetsCompat.Type.systemBars())
                }
                if (lockLandscape != null) {
                    act.requestedOrientation = if (lockLandscape) {
                        ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                    } else {
                        ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "setImmersive failed: ${e.message}")
            }
            call.resolve(JSObject().put("immersive", immersive))
        }
    }

    @PluginMethod
    fun setLoadingState(call: PluginCall) {
        val loading = call.getBoolean("loading", false) == true
        val gameplayActive = call.getBoolean("gameplayActive", false) == true
        applyGameState(loading, gameplayActive)
        call.resolve(JSObject().put("loading", loading).put("gameplayActive", gameplayActive))
    }

    @PluginMethod
    fun reportFrameDuration(call: PluginCall) {
        val durationNs = call.getLong("durationNs") ?: 16_666_666L
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                hintSession?.reportActualWorkDuration(durationNs.coerceIn(100_000L, 100_000_000L))
            } catch (_: Throwable) { /* ignore if session closed */ }
        }
        call.resolve()
    }

    @PluginMethod
    fun leaveGameSession(call: PluginCall) {
        val act = activity
        activeGameId = null
        closeHintSession()
        applyGameState(loading = false, gameplayActive = false)
        act?.runOnUiThread {
            try {
                (act as? MainActivity)?.setNativeSwitchVisible(true)
                act.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                act.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                val ctrl = WindowInsetsControllerCompat(act.window, act.window.decorView)
                ctrl.show(WindowInsetsCompat.Type.systemBars())
            } catch (_: Exception) { /* ignore */ }
        }
        call.resolve(JSObject().put("active", false))
    }

    @PluginMethod
    fun hapticPulse(call: PluginCall) {
        val ctx = context ?: return call.resolve()
        val kind = call.getString("kind") ?: "light"
        try {
            val vib = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
            if (vib != null && vib.hasVibrator()) {
                val (ms, amp) = when (kind) {
                    "impact" -> 32L to 220
                    "heavy" -> 20L to 170
                    "medium" -> 12L to 110
                    else -> 6L to 65
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vib.vibrate(VibrationEffect.createOneShot(ms, amp))
                } else {
                    @Suppress("DEPRECATION")
                    vib.vibrate(ms)
                }
            }
        } catch (_: Exception) { /* device has no vibrator or permission disabled */ }
        call.resolve()
    }

    private fun collectGameThreadIds(): IntArray {
        val ids = LinkedHashSet<Int>()
        ids.add(Process.myTid())
        try {
            val taskDir = File("/proc/self/task")
            val entries = taskDir.listFiles()
            if (entries != null) {
                for (entry in entries) {
                    if (ids.size >= 12) break
                    val tid = entry.name.toIntOrNull() ?: continue
                    val comm = runCatching { File(entry, "comm").readText().trim() }.getOrNull() ?: continue
                    if (comm.startsWith("RenderThread") ||
                        comm.startsWith("CrRendererMain") ||
                        comm.startsWith("Chrome_InProcGp") ||
                        comm.startsWith("Chrome_IOThread") ||
                        comm.startsWith("Compositor") ||
                        comm.startsWith("VizCompositor") ||
                        comm.startsWith("ThreadPoolForeg")
                    ) {
                        ids.add(tid)
                    }
                }
            }
        } catch (_: Throwable) { /* restricted procfs on some OEMs */ }
        return ids.toIntArray()
    }

    private fun openHintSession(targetFps: Int) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val ctx = context ?: return
        closeHintSession()
        try {
            val mgr = ctx.getSystemService(PerformanceHintManager::class.java) ?: return
            val targetNs = (1_000_000_000L / targetFps.coerceIn(30, 120))
            val tids = collectGameThreadIds()
            val session = runCatching { mgr.createHintSession(tids, targetNs) }.getOrNull()
                ?: mgr.createHintSession(intArrayOf(Process.myTid()), targetNs)
            hintSession = session
            // Android 15+ (API 35): opt out of power-efficiency bias during active gameplay so big/prime cores hold 60 FPS
            if (session != null && Build.VERSION.SDK_INT >= 35) {
                runCatching {
                    session.javaClass.getMethod("setPreferPowerEfficiency", Boolean::class.javaPrimitiveType)
                        .invoke(session, false)
                }
            }
            Log.i(TAG, "ADPF PerformanceHintSession active (tids=${tids.size}, target=${targetNs / 1_000_000.0} ms)")
        } catch (e: Throwable) {
            Log.w(TAG, "ADPF PerformanceHintSession unavailable: ${e.message}")
        }
    }

    private fun closeHintSession() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try { hintSession?.close() } catch (_: Throwable) { /* ignore */ }
        }
        hintSession = null
    }

    private fun applyGameState(loading: Boolean, gameplayActive: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        val ctx = context ?: return
        try {
            val gm = ctx.getSystemService(GameManager::class.java) ?: return
            val mode = if (gameplayActive) GameState.MODE_GAMEPLAY_UNINTERRUPTIBLE else GameState.MODE_CONTENT
            gm.setGameState(GameState(loading, mode))
        } catch (_: Throwable) { /* GameManager optional on non-game categories or custom ROMs */ }
    }

    private fun registerThermalAndMemoryCallbacks() {
        val ctx = context ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && !thermalListenerRegistered) {
            try {
                val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager
                if (pm != null) {
                    val listener = PowerManager.OnThermalStatusChangedListener { status ->
                        val level = thermalStatusName(status)
                        val headroom = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                            try { pm.getThermalHeadroom(10).toDouble() } catch (_: Throwable) { -1.0 }
                        } else -1.0
                        pushEventToWeb("plajah:thermal-change", JSONObject().put("status", level).put("headroom", headroom))
                    }
                    pm.addThermalStatusListener(listener)
                    thermalListener = listener
                    thermalListenerRegistered = true
                }
            } catch (e: Throwable) {
                Log.w(TAG, "Thermal listener unavailable: ${e.message}")
            }
        }
        if (memCallback == null) {
            val cb = object : ComponentCallbacks2 {
                override fun onConfigurationChanged(newConfig: Configuration) = Unit
                override fun onLowMemory() {
                    pushEventToWeb("plajah:memory-pressure", JSONObject().put("severity", "critical"))
                }
                override fun onTrimMemory(level: Int) {
                    val sev = when {
                        level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL -> "critical"
                        level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW -> "moderate"
                        else -> return
                    }
                    pushEventToWeb("plajah:memory-pressure", JSONObject().put("severity", sev).put("trimLevel", level))
                }
            }
            ctx.applicationContext.registerComponentCallbacks(cb)
            memCallback = cb
        }
    }

    private fun unregisterThermalAndMemoryCallbacks() {
        val ctx = context ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && thermalListenerRegistered) {
            try {
                val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager
                val l = thermalListener as? PowerManager.OnThermalStatusChangedListener
                if (pm != null && l != null) pm.removeThermalStatusListener(l)
            } catch (_: Throwable) { /* ignore */ }
            thermalListenerRegistered = false
            thermalListener = null
        }
        memCallback?.let {
            try { ctx.applicationContext.unregisterComponentCallbacks(it) } catch (_: Throwable) { /* ignore */ }
            memCallback = null
        }
    }

    private fun pushEventToWeb(eventName: String, detail: JSONObject) {
        val wv = bridge?.webView ?: return
        val js = "(function(){var d=$detail;window.dispatchEvent(new CustomEvent('$eventName',{detail:d}));try{var fs=document.querySelectorAll('iframe');for(var i=0;i<fs.length;i++){try{fs[i].contentWindow&&fs[i].contentWindow.postMessage({type:'plajah.runtime.event',eventName:'$eventName',detail:d},window.location.origin);}catch(_){}}}catch(_){}})();"
        wv.post { wv.evaluateJavascript(js, null) }
    }

    companion object {
        private const val TAG = "PlajahGameRuntime"

        private fun thermalStatusName(status: Int): String = when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && status >= PowerManager.THERMAL_STATUS_CRITICAL -> "critical"
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && status >= PowerManager.THERMAL_STATUS_SEVERE -> "severe"
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && status >= PowerManager.THERMAL_STATUS_MODERATE -> "moderate"
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && status >= PowerManager.THERMAL_STATUS_LIGHT -> "light"
            else -> "none"
        }

        private fun probeCpuTopology(): Triple<Int, Int, Int> {
            val total = Runtime.getRuntime().availableProcessors().coerceAtLeast(1)
            val freqs = mutableListOf<Int>()
            for (i in 0 until total) {
                try {
                    val f = File("/sys/devices/system/cpu/cpu$i/cpufreq/cpuinfo_max_freq")
                    if (f.canRead()) {
                        f.readText().trim().toIntOrNull()?.let { freqs += it }
                    }
                } catch (_: Exception) { /* sysfs restricted on some OEMs */ }
            }
            if (freqs.isEmpty()) return Triple(total, (total / 2).coerceAtLeast(1), 0)
            val maxKhz = freqs.maxOrNull() ?: 0
            val prime = freqs.count { it >= (maxKhz * 0.94).toInt() }
            val big = freqs.count { it >= (maxKhz * 0.72).toInt() && it < (maxKhz * 0.94).toInt() }
            return Triple(maxKhz, prime + big, prime)
        }

        private fun detectHexagonNpu(socManufacturer: String, socModel: String, hardware: String): Boolean {
            val combined = "$socManufacturer $socModel $hardware".lowercase()
            val isQcom = combined.contains("qti") || combined.contains("qualcomm") ||
                combined.contains("snapdragon") || combined.contains("qcom") ||
                Regex("\\bsm[678]\\d{3}\\b").containsMatchIn(combined)
            if (isQcom) return true
            val qnnPaths = listOf(
                "/vendor/lib64/libQnnHtp.so",
                "/vendor/lib64/libcdsprpc.so",
                "/system/vendor/lib64/libQnnHtp.so",
            )
            return qnnPaths.any { runCatching { File(it).exists() }.getOrDefault(false) }
        }

        fun collectHardwareProfile(context: Context): JSONObject {
            val socMfg = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) Build.SOC_MANUFACTURER else ""
            val socModel = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) Build.SOC_MODEL else ""
            val cores = Runtime.getRuntime().availableProcessors().coerceAtLeast(1)
            val (maxKhz, perfCores, primeCores) = probeCpuTopology()

            val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
            val memInfo = ActivityManager.MemoryInfo()
            am?.getMemoryInfo(memInfo)
            val totalMemMb = (memInfo.totalMem / (1024L * 1024L)).toInt()
            val availMemMb = (memInfo.availMem / (1024L * 1024L)).toInt()

            var vulkanLevel = 0
            var vulkanVersion = 0
            try {
                val feats = context.packageManager.systemAvailableFeatures
                for (f in feats) {
                    if (f.name == PackageManager.FEATURE_VULKAN_HARDWARE_LEVEL) vulkanLevel = f.version
                    if (f.name == PackageManager.FEATURE_VULKAN_HARDWARE_VERSION) vulkanVersion = f.version
                }
            } catch (_: Exception) { /* ignore */ }

            val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
            val thermalStatus = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && pm != null) {
                thermalStatusName(pm.currentThermalStatus)
            } else "none"
            val thermalHeadroom = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && pm != null) {
                runCatching { pm.getThermalHeadroom(10).toDouble() }.getOrDefault(-1.0)
            } else -1.0

            val hasHexagon = detectHexagonNpu(socMfg, socModel, Build.HARDWARE)
            return JSONObject()
                .put("platform", "android")
                .put("sdkInt", Build.VERSION.SDK_INT)
                .put("socManufacturer", socMfg)
                .put("socModel", socModel)
                .put("hardware", Build.HARDWARE)
                .put("board", Build.BOARD)
                .put("deviceModel", Build.MODEL)
                .put("vulkanLevel", vulkanLevel)
                .put("vulkanVersion", vulkanVersion)
                .put("cpuCores", cores)
                .put("bigCoreCount", (perfCores - primeCores).coerceAtLeast(0))
                .put("primeCoreCount", primeCores)
                .put("littleCoreCount", (cores - perfCores).coerceAtLeast(0))
                .put("maxCpuKhz", maxKhz)
                .put("totalMemMb", totalMemMb)
                .put("availMemMb", availMemMb)
                .put("lowMemory", memInfo.lowMemory)
                .put("thermalStatus", thermalStatus)
                .put("thermalHeadroom", thermalHeadroom)
                .put("hasHexagonNpu", hasHexagon)
                .put("nnapiAvailable", Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
                .put("adpfSupported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
                .put("gameModeApiAvailable", Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
        }

        fun buildHardwareInjectionJs(context: Context): String {
            val json = collectHardwareProfile(context)
            return "window.__plajahAndroidHardware=$json;"
        }
    }
}
