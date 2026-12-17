package com.plajah.app

import android.util.Base64
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.RandomAccessFile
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

    // ── Phase 4A: Presigned Backblaze B2 chunk storage bridge matching services/gamePackages/mobileNativePipeline.ts ──

    private fun safeId(raw: String): String = raw.replace(Regex("[^a-zA-Z0-9._:-]"), "_")

    private fun b2GameRoot(gameId: String): File {
        val base = context.getExternalFilesDir("games") ?: File(context.filesDir, "games")
        return File(File(base, "packages"), safeId(gameId)).apply { mkdirs() }
    }

    @PluginMethod
    fun listVerifiedChunks(call: PluginCall) {
        val gameId = call.getString("gameId") ?: return call.reject("gameId required")
        ioExecutor.execute {
            try {
                val dir = File(b2GameRoot(gameId), "chunks")
                val arr = JSArray()
                dir.listFiles()?.forEach { f ->
                    if (f.isFile && f.name.endsWith(".bin")) {
                        val hex = f.name.removeSuffix(".bin")
                        arr.put(if (hex.startsWith("sha256:")) hex else "sha256:$hex")
                    }
                }
                call.resolve(JSObject().put("chunks", arr))
            } catch (e: Exception) {
                call.reject(e.message ?: "Failed to list verified chunks")
            }
        }
    }

    @PluginMethod
    fun writeChunkBase64(call: PluginCall) {
        val gameId = call.getString("gameId") ?: return call.reject("gameId required")
        val chunkId = call.getString("chunkId") ?: return call.reject("chunkId required")
        val base64 = call.getString("base64") ?: return call.reject("base64 required")
        ioExecutor.execute {
            try {
                val hex = chunkId.removePrefix("sha256:").replace(Regex("[^a-fA-F0-9]"), "")
                if (hex.length != 64) return@execute call.reject("Invalid sha256 chunkId")
                val bytes = Base64.decode(base64, Base64.DEFAULT)
                val dir = File(b2GameRoot(gameId), "chunks").apply { mkdirs() }
                val tmp = File(dir, "$hex.tmp")
                val dest = File(dir, "$hex.bin")
                tmp.writeBytes(bytes)
                if (dest.exists()) dest.delete()
                tmp.renameTo(dest)
                call.resolve(JSObject().put("ok", true).put("bytes", bytes.size))
            } catch (e: Exception) {
                call.reject(e.message ?: "Failed to write chunk")
            }
        }
    }

    @PluginMethod
    fun readChunkSliceBase64(call: PluginCall) {
        val gameId = call.getString("gameId") ?: return call.reject("gameId required")
        val chunkId = call.getString("chunkId") ?: return call.reject("chunkId required")
        val offset = call.getInt("offset", 0) ?: 0
        val length = call.getInt("length", 0) ?: 0
        ioExecutor.execute {
            try {
                val hex = chunkId.removePrefix("sha256:").replace(Regex("[^a-fA-F0-9]"), "")
                val file = File(File(b2GameRoot(gameId), "chunks"), "$hex.bin")
                if (!file.exists() || offset < 0 || length <= 0 || offset.toLong() + length.toLong() > file.length()) {
                    return@execute call.resolve(JSObject().put("base64", ""))
                }
                val buf = ByteArray(length)
                RandomAccessFile(file, "r").use { raf ->
                    raf.seek(offset.toLong())
                    raf.readFully(buf)
                }
                val b64 = Base64.encodeToString(buf, Base64.NO_WRAP)
                call.resolve(JSObject().put("base64", b64))
            } catch (e: Exception) {
                call.reject(e.message ?: "Failed to read chunk slice")
            }
        }
    }

    @PluginMethod
    fun writeInstalledIndex(call: PluginCall) {
        val gameId = call.getString("gameId") ?: return call.reject("gameId required")
        val indexJson = call.getString("indexJson") ?: return call.reject("indexJson required")
        ioExecutor.execute {
            try {
                val root = b2GameRoot(gameId)
                File(root, "index.json").writeText(indexJson)
                val baseUrl = "https://appassets.androidplatform.net/plajah-packages/${safeId(gameId)}/"
                call.resolve(JSObject().put("ok", true).put("localBaseUrl", baseUrl))
            } catch (e: Exception) {
                call.reject(e.message ?: "Failed to write installed index")
            }
        }
    }
}
