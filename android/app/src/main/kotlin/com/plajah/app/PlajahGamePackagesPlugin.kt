package com.plajah.app

import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.concurrent.Executors

/**
 * Capacitor plugin exposing APK-bundled game code status and on-demand verified delta updates
 * (`PlajahGameBundleManager`) to every Plajah game running inside the Android APK.
 */
@CapacitorPlugin(name = "PlajahGamePackages")
class PlajahGamePackagesPlugin : Plugin() {

    private val ioExecutor = Executors.newFixedThreadPool(2)
    private val manager: PlajahGameBundleManager by lazy { PlajahGameBundleManager(context) }

    @PluginMethod
    fun getInstalledBundle(call: PluginCall) {
        val gameId = call.getString("gameId") ?: return call.reject("gameId required")
        ioExecutor.execute {
            try {
                val info = manager.getInstalledBundleInfo(gameId)
                val out = JSObject()
                    .put("gameId", info.gameId)
                    .put("bundledInApk", info.bundledInApk)
                    .put("bundledVersion", info.bundledVersion)
                    .put("bundledBuild", info.bundledBuild)
                    .put("installedUpdate", info.installedUpdate)
                    .put("installedVersion", info.installedVersion)
                    .put("installedBuild", info.installedBuild)
                    .put("installedGroups", JSArray(info.installedGroups))
                    .put("diskBytes", info.diskBytes)
                    .put("activeSource", info.activeSource)
                call.resolve(out)
            } catch (e: Exception) {
                call.reject(e.message ?: "Failed to inspect game bundle")
            }
        }
    }

    @PluginMethod
    fun checkForUpdate(call: PluginCall) {
        val gameId = call.getString("gameId") ?: return call.reject("gameId required")
        val manifestUrl = call.getString("manifestUrl") ?: return call.reject("manifestUrl required")
        ioExecutor.execute {
            try {
                val res = manager.checkForUpdate(gameId, manifestUrl)
                call.resolve(
                    JSObject()
                        .put("gameId", res.gameId)
                        .put("updateAvailable", res.updateAvailable)
                        .put("currentBuild", res.currentBuild)
                        .put("remoteBuild", res.remoteBuild)
                        .put("remoteVersion", res.remoteVersion)
                        .put("downloadBytes", res.downloadBytes)
                        .put("reuseChunks", res.reuseChunks)
                        .put("fetchChunks", res.fetchChunks),
                )
            } catch (e: Exception) {
                call.reject(e.message ?: "Update check failed")
            }
        }
    }

    @PluginMethod
    fun installUpdate(call: PluginCall) {
        val gameId = call.getString("gameId") ?: return call.reject("gameId required")
        val manifestUrl = call.getString("manifestUrl") ?: return call.reject("manifestUrl required")
        val chunkBaseUrl = call.getString("chunkBaseUrl") ?: return call.reject("chunkBaseUrl required")
        val wifiOnly = call.getBoolean("wifiOnly", false) == true
        val groupsArr = call.getArray("groups")
        val groups = if (groupsArr != null) {
            List(groupsArr.length()) { i -> groupsArr.optString(i, "") }.filter { it.isNotEmpty() }
        } else null

        ioExecutor.execute {
            val res = manager.installUpdate(gameId, manifestUrl, chunkBaseUrl, groups, wifiOnly) { phase, pct, done, total ->
                notifyListeners(
                    "gamePackageProgress",
                    JSObject()
                        .put("gameId", gameId)
                        .put("phase", phase)
                        .put("percent", pct)
                        .put("downloadedBytes", done)
                        .put("totalBytes", total),
                )
            }
            call.resolve(
                JSObject()
                    .put("ok", res.ok)
                    .put("build", res.build)
                    .put("version", res.version)
                    .put("error", res.error),
            )
        }
    }

    @PluginMethod
    fun clearUpdates(call: PluginCall) {
        val gameId = call.getString("gameId") ?: return call.reject("gameId required")
        ioExecutor.execute {
            val ok = manager.clearUpdates(gameId)
            call.resolve(JSObject().put("ok", ok))
        }
    }
}
