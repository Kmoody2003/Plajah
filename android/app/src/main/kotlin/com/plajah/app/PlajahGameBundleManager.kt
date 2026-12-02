package com.plajah.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Manages APK-bundled optimized game code (`assets/games/<slug>/...`) AND on-demand verified
 * delta updates / asset packs stored in `getExternalFilesDir("games")/<gameId>/`.
 *
 * WebView request waterfall for `https://plajah.com/games/<slug>/<relPath>`:
 *   1. On-demand installed update/package on local UFS storage (`builds/<currentBuild>/games/<slug>/<relPath>`)
 *   2. APK-bundled optimized game code (`assets/games/<slug>/<relPath>`)
 *   3. Returns null -> live network fallback to https://plajah.com
 *
 * This lets the APK carry the lean optimized JS/HTML/WASM code for games like Plajah Motorsport: Apex
 * (~2.5 MB compressed) for zero-latency offline-ready launch while keeping heavy assets and future code
 * updates strictly on-demand with SHA-256 chunk verification and atomic build swaps.
 */
class PlajahGameBundleManager(private val context: Context) {

    data class BundleInfo(
        val gameId: String,
        val slug: String,
        val bundledInApk: Boolean,
        val bundledVersion: String?,
        val bundledBuild: Int,
        val installedUpdate: Boolean,
        val installedVersion: String?,
        val installedBuild: Int,
        val installedGroups: List<String>,
        val diskBytes: Long,
        val activeSource: String,
    )

    data class UpdateCheck(
        val gameId: String,
        val updateAvailable: Boolean,
        val currentBuild: Int,
        val remoteBuild: Int,
        val remoteVersion: String,
        val downloadBytes: Long,
        val reuseChunks: Int,
        val fetchChunks: Int,
    )

    data class UpdateResult(
        val ok: Boolean,
        val build: Int = 0,
        val version: String = "",
        val error: String? = null,
    )

    private val gamesRoot: File
        get() = File(context.getExternalFilesDir("games") ?: File(context.filesDir, "games"), "packages").apply { mkdirs() }

    private fun slugToGameId(slug: String): String = when (slug) {
        "apex" -> "apex-elohim"
        "era-clash" -> "era-clash"
        "ravencrest" -> "ravencrest"
        "rift-realm" -> "rift-realm"
        "lexicon" -> "lexicon"
        else -> slug
    }

    private fun gameIdToSlug(gameId: String): String = when (gameId) {
        "apex-elohim" -> "apex"
        else -> gameId
    }

    private fun gameDir(gameId: String): File = File(gamesRoot, gameId)
    private fun chunksDir(gameId: String): File = File(gameDir(gameId), "chunks").apply { mkdirs() }
    private fun buildsDir(gameId: String): File = File(gameDir(gameId), "builds").apply { mkdirs() }
    private fun currentPointerFile(gameId: String): File = File(gameDir(gameId), "current.json")

    private fun readCurrentPointer(gameId: String): JSONObject? {
        val f = currentPointerFile(gameId)
        if (!f.isFile) return null
        return try {
            JSONObject(f.readText())
        } catch (_: Exception) {
            null
        }
    }

    private fun readApkBundleMeta(slug: String): JSONObject? = try {
        context.assets.open("games/$slug/bundle-version.json").bufferedReader().use { JSONObject(it.readText()) }
    } catch (_: Exception) {
        null
    }

    private fun safeRelPath(raw: String): String? {
        val clean = raw.substringBefore('?').substringBefore('#').trimStart('/')
        if (clean.isEmpty()) return null
        val segs = clean.split('/')
        if (segs.any { it.isEmpty() || it == "." || it == ".." || it.contains('\\') }) return null
        return clean
    }

    /**
     * Intercepts `https://plajah.com/games/<slug>/<relPath>` requests so locally installed updates
     * and APK-bundled optimized game code serve straight off local storage under the real origin.
     */
    fun interceptGameRequest(request: WebResourceRequest): WebResourceResponse? {
        if (!"GET".equals(request.method, ignoreCase = true)) return null
        val uri = request.url ?: return null
        val host = uri.host?.lowercase() ?: return null
        if (host != "plajah.com" && host != "www.plajah.com" && host != "plajah.app") return null
        val path = uri.path ?: return null
        if (!path.startsWith("/games/")) return null

        val rest = path.removePrefix("/games/")
        val slash = rest.indexOf('/')
        if (slash <= 0 || slash >= rest.length - 1) return null
        val slug = rest.substring(0, slash)
        val rel = safeRelPath(rest.substring(slash + 1)) ?: return null
        val gameId = slugToGameId(slug)
        val webPath = "games/$slug/$rel"

        // 1. On-demand downloaded update / installed package takes priority over APK code!
        val ptr = readCurrentPointer(gameId)
        if (ptr != null) {
            val buildDirName = ptr.optString("dir", "")
            if (buildDirName.isNotEmpty()) {
                val buildRoot = File(buildsDir(gameId), buildDirName).canonicalFile
                val target = File(buildRoot, webPath).canonicalFile
                if (target.path.startsWith(buildRoot.path + File.separator) && target.isFile) {
                    return fileResponse(target, rel, "update")
                }
            }
        }

        // 2. APK-bundled optimized game code (`assets/games/<slug>/<rel>`)
        val assetPath = "games/$slug/$rel"
        try {
            val stream = context.assets.open(assetPath)
            val mime = mimeFor(rel)
            val encoding = if (mime.startsWith("text/") || mime == "application/javascript" || mime == "application/json" || mime == "image/svg+xml") "UTF-8" else null
            val headers = mapOf(
                "Access-Control-Allow-Origin" to "https://plajah.com",
                "Cache-Control" to "public, max-age=3600",
                "X-Plajah-Source" to "apk-bundled",
            )
            return WebResourceResponse(mime, encoding, 200, "OK", headers, stream)
        } catch (_: Exception) {
            // Asset not bundled in APK -> fall through to live network cleanly
        }
        return null
    }

    private fun fileResponse(file: File, rel: String, sourceTag: String): WebResourceResponse {
        val mime = mimeFor(rel)
        val encoding = if (mime.startsWith("text/") || mime == "application/javascript" || mime == "application/json" || mime == "image/svg+xml") "UTF-8" else null
        val headers = mapOf(
            "Access-Control-Allow-Origin" to "https://plajah.com",
            "Cache-Control" to "public, max-age=3600",
            "Content-Length" to file.length().toString(),
            "X-Plajah-Source" to sourceTag,
        )
        return WebResourceResponse(mime, encoding, 200, "OK", headers, BufferedInputStream(FileInputStream(file), 64 * 1024))
    }

    fun getInstalledBundleInfo(gameId: String): BundleInfo {
        val slug = gameIdToSlug(gameId)
        val apkMeta = readApkBundleMeta(slug)
        val bundledInApk = apkMeta != null
        val bundledVer = apkMeta?.optString("version", "")?.takeIf { it.isNotEmpty() }
        val bundledBuild = apkMeta?.optInt("build", 0) ?: 0

        val ptr = readCurrentPointer(gameId)
        val installedUpdate = ptr != null
        val installedVer = ptr?.optString("version", "")?.takeIf { it.isNotEmpty() }
        val installedBuild = ptr?.optInt("build", 0) ?: 0
        val groups = mutableListOf<String>()
        ptr?.optJSONArray("groups")?.let { arr ->
            for (i in 0 until arr.length()) arr.optString(i).takeIf { it.isNotEmpty() }?.let { groups += it }
        }
        val diskBytes = dirSizeBytes(gameDir(gameId))
        val activeSource = when {
            installedUpdate && installedBuild >= bundledBuild -> "update"
            bundledInApk -> "apk"
            else -> "web"
        }
        return BundleInfo(
            gameId = gameId,
            slug = slug,
            bundledInApk = bundledInApk,
            bundledVersion = bundledVer,
            bundledBuild = bundledBuild,
            installedUpdate = installedUpdate,
            installedVersion = installedVer,
            installedBuild = installedBuild,
            installedGroups = groups,
            diskBytes = diskBytes,
            activeSource = activeSource,
        )
    }

    fun checkForUpdate(gameId: String, manifestUrl: String): UpdateCheck {
        val info = getInstalledBundleInfo(gameId)
        val currentBuild = maxOf(info.bundledBuild, info.installedBuild)
        val manifest = fetchManifest(manifestUrl)
        val remoteBuild = manifest.optInt("build", 0)
        val remoteVersion = manifest.optString("version", "0.0.0")
        val chunks = manifest.optJSONArray("chunks") ?: JSONArray()
        val cDir = chunksDir(gameId)

        var reuse = 0
        var fetch = 0
        var dlBytes = 0L
        for (i in 0 until chunks.length()) {
            val c = chunks.getJSONObject(i)
            val id = c.getString("id")
            val hex = id.removePrefix("sha256:")
            val bytes = c.getLong("bytes")
            val existing = File(cDir, hex)
            if (existing.isFile && existing.length() == bytes) {
                reuse++
            } else {
                fetch++
                dlBytes += bytes
            }
        }
        return UpdateCheck(
            gameId = gameId,
            updateAvailable = remoteBuild > currentBuild,
            currentBuild = currentBuild,
            remoteBuild = remoteBuild,
            remoteVersion = remoteVersion,
            downloadBytes = dlBytes,
            reuseChunks = reuse,
            fetchChunks = fetch,
        )
    }

    fun installUpdate(
        gameId: String,
        manifestUrl: String,
        chunkBaseUrl: String,
        wantedGroups: List<String>?,
        wifiOnly: Boolean,
        onProgress: (phase: String, pct: Int, downloadedBytes: Long, totalBytes: Long) -> Unit,
    ): UpdateResult {
        if (wifiOnly && isMeteredConnection()) {
            return UpdateResult(ok = false, error = "Paused: unmetered Wi-Fi required for game updates")
        }
        return try {
            onProgress("manifest", 2, 0, 0)
            val manifest = fetchManifest(manifestUrl)
            if (manifest.optInt("schema", 0) != 1) return UpdateResult(ok = false, error = "Unsupported manifest schema")
            val mGameId = manifest.optString("gameId", "")
            if (mGameId != gameId) return UpdateResult(ok = false, error = "Manifest gameId mismatch ($mGameId)")
            val build = manifest.optInt("build", 0)
            val version = manifest.optString("version", "0.0.0")
            val tier = manifest.optString("tier", "native-mobile")
            if (build < 1) return UpdateResult(ok = false, error = "Invalid build number")

            val chunkSizes = HashMap<String, Long>()
            val chunksArr = manifest.optJSONArray("chunks") ?: JSONArray()
            for (i in 0 until chunksArr.length()) {
                val c = chunksArr.getJSONObject(i)
                val id = c.getString("id")
                if (!SHA_RE.matches(id)) return UpdateResult(ok = false, error = "Invalid chunk id: $id")
                chunkSizes[id] = c.getLong("bytes")
            }

            // Select required core group + any explicitly requested groups (or all groups if null)
            val groupsArr = manifest.optJSONArray("groups") ?: JSONArray()
            val selectedGroups = mutableListOf<String>()
            val selectedChunks = LinkedHashSet<String>()
            for (i in 0 until groupsArr.length()) {
                val g = groupsArr.getJSONObject(i)
                val gid = g.getString("id")
                val req = g.optBoolean("required", false)
                if (req || wantedGroups == null || wantedGroups.contains(gid)) {
                    selectedGroups += gid
                    val gc = g.getJSONArray("chunks")
                    for (j in 0 until gc.length()) selectedChunks += gc.getString(j)
                }
            }

            val cDir = chunksDir(gameId)
            val base = if (chunkBaseUrl.endsWith("/")) chunkBaseUrl else "$chunkBaseUrl/"
            val totalBytes = selectedChunks.sumOf { chunkSizes[it] ?: 0L }.coerceAtLeast(1L)
            var doneBytes = 0L

            for (cid in selectedChunks) {
                val hex = cid.removePrefix("sha256:")
                val expectedBytes = chunkSizes[cid] ?: return UpdateResult(ok = false, error = "Missing chunk size: $cid")
                val dest = File(cDir, hex)
                if (dest.isFile && dest.length() == expectedBytes && sha256File(dest) == hex) {
                    doneBytes += expectedBytes
                    onProgress("downloading", ((doneBytes * 80) / totalBytes).toInt().coerceIn(5, 82), doneBytes, totalBytes)
                    continue
                }
                val part = File(cDir, "$hex.part")
                downloadChunkResumable("$base$hex", part, expectedBytes) { delta ->
                    doneBytes += delta
                    onProgress("downloading", ((doneBytes * 80) / totalBytes).toInt().coerceIn(5, 82), doneBytes, totalBytes)
                }
                val actualHash = sha256File(part)
                if (!actualHash.equals(hex, ignoreCase = true)) {
                    part.delete()
                    return UpdateResult(ok = false, error = "SHA-256 verification failed for chunk $hex")
                }
                if (dest.exists()) dest.delete()
                if (!part.renameTo(dest)) {
                    part.copyTo(dest, overwrite = true)
                    part.delete()
                }
            }

            // Stage & unpack files belonging to selectedChunks into builds/b<build>
            onProgress("unpacking", 86, totalBytes, totalBytes)
            val dirName = "b$build"
            val stagingDir = File(buildsDir(gameId), "$dirName.tmp").apply {
                if (exists()) deleteRecursively()
                mkdirs()
            }
            val filesObj = manifest.optJSONObject("files") ?: JSONObject()
            val installedPaths = mutableListOf<String>()
            val keys = filesObj.keys()
            while (keys.hasNext()) {
                val webPath = keys.next()
                val safe = safeRelPath(webPath) ?: return UpdateResult(ok = false, error = "Unsafe manifest path: $webPath")
                val ref = filesObj.getString(webPath)
                val m = FILE_REF_RE.matchEntire(ref) ?: return UpdateResult(ok = false, error = "Invalid file ref: $ref")
                val cid = m.groupValues[1]
                if (!selectedChunks.contains(cid)) continue
                val offset = m.groupValues[2].toLong()
                val length = m.groupValues[3].toLong()
                val chunkFile = File(cDir, cid.removePrefix("sha256:"))
                val outFile = File(stagingDir, safe)
                outFile.parentFile?.mkdirs()
                RandomAccessFile(chunkFile, "r").use { raf ->
                    raf.seek(offset)
                    FileOutputStream(outFile).use { out ->
                        val buf = ByteArray(64 * 1024)
                        var rem = length
                        while (rem > 0) {
                            val r = raf.read(buf, 0, minOf(buf.size.toLong(), rem).toInt())
                            if (r <= 0) break
                            out.write(buf, 0, r)
                            rem -= r
                        }
                    }
                }
                installedPaths += safe
            }
            installedPaths.sort()

            // Write InstalledIndex (index.json) matching services/gamePackages/manifest.ts
            val idxJson = JSONObject()
                .put("gameId", gameId)
                .put("version", version)
                .put("build", build)
                .put("tier", tier)
                .put("groups", JSONArray(selectedGroups))
                .put("paths", JSONArray(installedPaths))
            File(stagingDir, "index.json").writeText(idxJson.toString())

            // Atomic swap into builds/b<build> & update current.json (keeping previous.json for rollback)
            val finalDir = File(buildsDir(gameId), dirName)
            if (finalDir.exists()) finalDir.deleteRecursively()
            if (!stagingDir.renameTo(finalDir)) {
                stagingDir.copyRecursively(finalDir, overwrite = true)
                stagingDir.deleteRecursively()
            }

            val prevPtr = currentPointerFile(gameId)
            if (prevPtr.isFile) {
                prevPtr.copyTo(File(gameDir(gameId), "previous.json"), overwrite = true)
            }
            val nextPtr = JSONObject()
                .put("gameId", gameId)
                .put("version", version)
                .put("build", build)
                .put("tier", tier)
                .put("dir", dirName)
                .put("groups", JSONArray(selectedGroups))
            val ptrTmp = File(gameDir(gameId), "current.json.tmp")
            ptrTmp.writeText(nextPtr.toString())
            if (prevPtr.exists()) prevPtr.delete()
            ptrTmp.renameTo(prevPtr)

            onProgress("complete", 100, totalBytes, totalBytes)
            UpdateResult(ok = true, build = build, version = version)
        } catch (e: Exception) {
            Log.e(TAG, "Game update failed for $gameId: ${e.message}", e)
            UpdateResult(ok = false, error = e.message ?: "Update failed")
        }
    }

    fun clearUpdates(gameId: String): Boolean = try {
        val dir = gameDir(gameId)
        if (dir.exists()) dir.deleteRecursively() else true
    } catch (_: Exception) {
        false
    }

    /** JavaScript snippet injected into the WebView exposing APK-bundled & installed game bundles. */
    fun buildInjectedBundlesJs(): String {
        val obj = JSONObject()
        for (gameId in listOf("apex-elohim", "era-clash", "ravencrest", "rift-realm", "lexicon")) {
            val info = getInstalledBundleInfo(gameId)
            if (info.bundledInApk || info.installedUpdate) {
                obj.put(
                    gameId,
                    JSONObject()
                        .put("bundledInApk", info.bundledInApk)
                        .put("bundledVersion", info.bundledVersion ?: JSONObject.NULL)
                        .put("bundledBuild", info.bundledBuild)
                        .put("installedUpdate", info.installedUpdate)
                        .put("installedVersion", info.installedVersion ?: JSONObject.NULL)
                        .put("installedBuild", info.installedBuild)
                        .put("activeSource", info.activeSource),
                )
            }
        }
        return "window.__plajahApkGames=${obj};"
    }

    private fun fetchManifest(urlStr: String): JSONObject {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 20_000
            requestMethod = "GET"
            setRequestProperty("Accept", "application/json")
        }
        try {
            val code = conn.responseCode
            if (code !in 200..299) throw IllegalStateException("Manifest HTTP $code")
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            return JSONObject(body)
        } finally {
            conn.disconnect()
        }
    }

    private fun downloadChunkResumable(urlStr: String, partFile: File, expectedBytes: Long, onDelta: (Long) -> Unit) {
        val existing = if (partFile.isFile && partFile.length() < expectedBytes) partFile.length() else 0L
        if (existing == 0L && partFile.exists()) partFile.delete()
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 30_000
            requestMethod = "GET"
            if (existing > 0L) setRequestProperty("Range", "bytes=$existing-")
        }
        try {
            val code = conn.responseCode
            val append = existing > 0L && code == 206
            if (code !in 200..299) throw IllegalStateException("Chunk HTTP $code")
            if (append) onDelta(existing)
            FileOutputStream(partFile, append).use { out ->
                conn.inputStream.use { inp ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = inp.read(buf)
                        if (n <= 0) break
                        out.write(buf, 0, n)
                        onDelta(n.toLong())
                    }
                }
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun sha256File(file: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        FileInputStream(file).use { inp ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = inp.read(buf)
                if (n <= 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    private fun isMeteredConnection(): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
        val net = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(net) ?: return false
        return !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
    }

    private fun dirSizeBytes(dir: File): Long {
        if (!dir.exists()) return 0L
        if (dir.isFile) return dir.length()
        return dir.listFiles()?.sumOf { dirSizeBytes(it) } ?: 0L
    }

    private fun mimeFor(path: String): String = when (path.substringAfterLast('.', "").lowercase()) {
        "html", "htm" -> "text/html"
        "js", "mjs" -> "application/javascript"
        "css" -> "text/css"
        "json" -> "application/json"
        "wasm" -> "application/wasm"
        "svg" -> "image/svg+xml"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        "ktx2" -> "image/ktx2"
        "glb" -> "model/gltf-binary"
        "gltf" -> "model/gltf+json"
        "bin", "f32" -> "application/octet-stream"
        "ogg" -> "audio/ogg"
        "mp3" -> "audio/mpeg"
        "wav" -> "audio/wav"
        else -> "application/octet-stream"
    }

    companion object {
        private const val TAG = "PlajahGameBundles"
        private val SHA_RE = Regex("^sha256:[0-9a-f]{64}$")
        private val FILE_REF_RE = Regex("^(sha256:[0-9a-f]{64})@(\\d+)\\+(\\d+)$")
    }
}
