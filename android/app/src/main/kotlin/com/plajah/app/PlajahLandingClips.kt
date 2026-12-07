package com.plajah.app

import android.content.Context
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream

/**
 * Landing-page background clips bundled in the APK (assets/landing/m/, copied by
 * `node scripts/encodeLandingClips.mjs --android`), served under the real https://plajah.com URL so
 * the page needs no network for them. Anything not bundled falls through to the live site.
 * Clips are a few hundred KB, so they're read whole; Range requests get a 206 slice (video players
 * ask for ranges).
 */
class PlajahLandingClips(private val context: Context) {

    fun intercept(request: WebResourceRequest): WebResourceResponse? {
        if (!"GET".equals(request.method, ignoreCase = true)) return null
        val uri = request.url ?: return null
        val host = uri.host?.lowercase() ?: return null
        if (host != "plajah.com" && host != "www.plajah.com" && host != "plajah.app") return null
        val path = uri.path ?: return null
        if (!path.startsWith("/landing/m/")) return null
        val name = path.removePrefix("/landing/m/")
        if (!NAME.matches(name)) return null

        val bytes = try {
            context.assets.open("landing/m/$name").use { it.readBytes() }
        } catch (_: Exception) {
            return null // not bundled → network
        }
        val mime = if (name.endsWith(".mp4")) "video/mp4" else "image/webp"
        val headers = mutableMapOf(
            "Access-Control-Allow-Origin" to "https://plajah.com",
            "Cache-Control" to "public, max-age=31536000, immutable",
            "Accept-Ranges" to "bytes",
            "X-Plajah-Source" to "apk-bundled",
        )

        val range = request.requestHeaders?.entries?.firstOrNull { it.key.equals("Range", ignoreCase = true) }?.value
        val m = range?.let { RANGE.find(it) }
        if (m != null && bytes.isNotEmpty()) {
            val start = m.groupValues[1].toLongOrNull() ?: 0L
            val end = (m.groupValues[2].toLongOrNull() ?: (bytes.size - 1L)).coerceAtMost(bytes.size - 1L)
            if (start <= end && start < bytes.size) {
                val slice = bytes.copyOfRange(start.toInt(), end.toInt() + 1)
                headers["Content-Range"] = "bytes $start-$end/${bytes.size}"
                headers["Content-Length"] = slice.size.toString()
                return WebResourceResponse(mime, null, 206, "Partial Content", headers, ByteArrayInputStream(slice))
            }
        }
        headers["Content-Length"] = bytes.size.toString()
        return WebResourceResponse(mime, null, 200, "OK", headers, ByteArrayInputStream(bytes))
    }

    private companion object {
        val NAME = Regex("^[a-z0-9-]+\\.(mp4|webp)$")
        val RANGE = Regex("bytes=(\\d+)-(\\d*)")
    }
}
