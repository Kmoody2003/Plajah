package com.plajah.app

import android.content.Intent
import android.graphics.BitmapFactory
import android.util.Base64
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * How the web layer learns WHY the app was launched (JS side: services/launchService.ts).
 *
 *  - Cold "Open with": MainActivity starts the WebView at /?open=media, index.tsx boots the light
 *    LocalMediaLaunch viewer, and it PULLS the file with getLaunchMedia(). Pull, not push, so the
 *    payload can't be lost to a listener that isn't registered yet.
 *  - Warm re-entry (singleTask onNewIntent): MainActivity pushes `launchMedia` / `launchExperience`
 *    events, retained until a listener consumes them.
 *
 * Cold experience-icon launches need nothing here: the slug rides in the start path (?view=<slug>).
 *
 * Org home-screen icons (services/orgAppIcon.ts): pinOrgShortcut() asks the launcher to pin a shortcut with the
 * church's own icon and name. Tapping it starts MainActivity with ORG_EXTRA — cold: start path ?org=<id>;
 * warm: the `launchOrg` event.
 */
@CapacitorPlugin(name = "PlajahLaunch")
class PlajahLaunchPlugin : Plugin() {

    @PluginMethod
    fun getLaunchMedia(call: PluginCall) {
        val result = JSObject()
        pendingMediaJson?.let { result.put("payload", it) }
        call.resolve(result)
    }

    fun emitMedia(json: String) = notifyListeners("launchMedia", JSObject().put("payload", json), true)

    fun emitExperience(slug: String) = notifyListeners("launchExperience", JSObject().put("experience", slug), true)

    fun emitOrg(orgId: String) = notifyListeners("launchOrg", JSObject().put("orgId", orgId), true)

    /** { orgId, label, iconBase64 (PNG, maskable-safe) } → asks the launcher to pin the org's shortcut. */
    @PluginMethod
    fun pinOrgShortcut(call: PluginCall) {
        val ctx = context
        val orgId = call.getString("orgId") ?: ""
        if (!ORG_ID_RE.matches(orgId)) { call.resolve(JSObject().put("pinned", false).put("reason", "bad-org")); return }
        val label = (call.getString("label") ?: "Plajah").trim().ifEmpty { "Plajah" }.take(24)
        if (!ShortcutManagerCompat.isRequestPinShortcutSupported(ctx)) {
            call.resolve(JSObject().put("pinned", false).put("reason", "This home screen doesn't allow pinned shortcuts.")); return
        }
        val icon = try {
            val bytes = Base64.decode(call.getString("iconBase64") ?: "", Base64.DEFAULT)
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.let { IconCompat.createWithAdaptiveBitmap(it) }
        } catch (_: Exception) { null } ?: IconCompat.createWithResource(ctx, R.mipmap.ic_launcher)
        val intent = Intent(ctx, MainActivity::class.java)
            .setAction(Intent.ACTION_VIEW)
            .putExtra(ORG_EXTRA, orgId)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val info = ShortcutInfoCompat.Builder(ctx, "org_$orgId")
            .setShortLabel(label)
            .setLongLabel(label)
            .setIcon(icon)
            .setIntent(intent)
            .build()
        val ok = try { ShortcutManagerCompat.requestPinShortcut(ctx, info, null) } catch (_: Exception) { false }
        call.resolve(JSObject().put("pinned", ok))
    }

    companion object {
        /** OPEN_MEDIA_FILE payload for the cold-start file, set by MainActivity before the bridge loads. */
        @Volatile var pendingMediaJson: String? = null
        const val ORG_EXTRA = "com.plajah.app.ORG"
        val ORG_ID_RE = Regex("^[A-Za-z0-9_-]{4,64}$")

        /** The org id a pinned org shortcut launched with, else null. */
        fun orgFor(intent: Intent?): String? = intent?.getStringExtra(ORG_EXTRA)?.takeIf { ORG_ID_RE.matches(it) }
    }
}
