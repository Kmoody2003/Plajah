package com.plajah.app

import android.content.Context
import android.content.pm.PackageManager
import android.util.Log
import chip.devicecontroller.ChipClusters
import chip.platform.ConfigurationManager
import chip.platform.PreferencesConfigurationManager
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.matter.casting.DACProviderStub
import com.matter.casting.core.CastingApp
import com.matter.casting.core.CastingPlayer
import com.matter.casting.core.CastingPlayerDiscovery
import com.matter.casting.core.Endpoint
import com.matter.casting.core.MatterCastingPlayerDiscovery
import com.matter.casting.support.AppParameters
import com.matter.casting.support.CommissionableData
import com.matter.casting.support.CommissionerDeclaration
import com.matter.casting.support.ConnectionCallbacks
import com.matter.casting.support.DataProvider
import com.matter.casting.support.IdentificationDeclarationOptions
import com.matter.casting.support.MatterCallback
import com.matter.casting.support.MatterError
import com.matter.casting.support.TargetAppInfo
import java.security.SecureRandom
import java.util.Optional

/**
 * PlajahMatterSender — the PHONE end of Matter casting, on the CSA tv-casting library
 * (connectedhomeip examples/tv-casting-app, `com.matter.casting.*`). JS: services/matterCastingService.ts.
 *
 * The TV end is a Matter "Casting Player" (Fire TV, LG / Samsung Matter TVs, an Android TV with a
 * Matter agent). Flow:
 *   1. startDiscovery(): DNS-SD for commissioners of device type 35 (Video Player). Every add /
 *      change / remove emits `playersChanged` {players}.
 *   2. connect({deviceId}): verifyOrEstablishConnection. A TV paired before reconnects over CASE
 *      with no prompt. A new TV is commissioned through User Directed Commissioning:
 *        • TV supports commissioner-generated passcodes → the TV shows a code, we emit
 *          `passcodeRequired`, the user types it on the phone, submitPasscode() continues.
 *        • otherwise → we emit `showPasscode` {passcode}: the phone's own setup code, which the
 *          user enters (or approves) on the TV.
 *      TargetAppInfo names Plajah (vendor/product id from the manifest) so the TV launches, or
 *      offers to install, the Plajah TV app as the content app.
 *   3. launchUrl({deviceId, plajahUrl, mediaUrl, displayString}): ContentLauncher.LaunchURL on the
 *      Plajah content-app endpoint (it gets plajahUrl: its receiver, MatterCommandReceiver.kt,
 *      opens plajah.com links only), else on any endpoint with ContentLauncher (gets mediaUrl).
 *   4. playback({command: play|pause|stop|seek, positionMs}): MediaPlayback on the same endpoint.
 *
 * Device attestation uses the upstream DACProviderStub (test certificates): good for development
 * against TVs that accept test-vendor casting clients, NOT for a certified release.
 */
@CapacitorPlugin(name = "PlajahMatterSender")
class PlajahMatterSenderPlugin : Plugin() {

    private val discovery: CastingPlayerDiscovery by lazy { MatterCastingPlayerDiscovery.getInstance() }
    private var discovering = false
    private var connectCall: PluginCall? = null
    private var connectingPlayer: CastingPlayer? = null
    /** deviceId → endpoint id chosen for launch / playback. */
    private val activeEndpoint = HashMap<String, Int>()

    private val listener = object : CastingPlayerDiscovery.CastingPlayerChangeListener() {
        override fun onAdded(player: CastingPlayer) = emitPlayers()
        override fun onChanged(player: CastingPlayer) = emitPlayers()
        override fun onRemoved(player: CastingPlayer) = emitPlayers()
    }

    override fun load() {
        super.load()
        initError = ensureStarted(context.applicationContext)
    }

    override fun handleOnDestroy() {
        try { if (discovering) discovery.stopDiscovery() } catch (_: Throwable) { }
        try { discovery.removeCastingPlayerChangeListener(listener) } catch (_: Throwable) { }
        discovering = false
        super.handleOnDestroy()
    }

    // ── Status ───────────────────────────────────────────────────────────────────────────────

    @PluginMethod
    fun getStatus(call: PluginCall) {
        val (vid, pid) = plajahIds(context)
        call.resolve(JSObject()
            .put("available", initError == null)
            .put("error", initError)
            .put("discovering", discovering)
            .put("vendorId", vid)
            .put("productId", pid)
            .put("testAttestation", true))
    }

    // ── Discovery ────────────────────────────────────────────────────────────────────────────

    @PluginMethod
    fun startDiscovery(call: PluginCall) {
        initError?.let { return call.reject(it) }
        try {
            discovery.removeCastingPlayerChangeListener(listener)
        } catch (_: Throwable) { }
        val addErr = discovery.addCastingPlayerChangeListener(listener)
        if (addErr.hasError()) Log.w(TAG, "addCastingPlayerChangeListener: $addErr")
        if (discovering) { try { discovery.stopDiscovery() } catch (_: Throwable) { } }
        val err = discovery.startDiscovery(DEVICE_TYPE_VIDEO_PLAYER)
        if (err.hasError()) return call.reject("Matter discovery failed: $err")
        discovering = true
        emitPlayers()
        call.resolve(JSObject().put("players", playersJson()))
    }

    @PluginMethod
    fun stopDiscovery(call: PluginCall) {
        if (discovering) {
            val err = discovery.stopDiscovery()
            if (err.hasError()) Log.w(TAG, "stopDiscovery: $err")
        }
        discovering = false
        call.resolve()
    }

    @PluginMethod
    fun getPlayers(call: PluginCall) {
        call.resolve(JSObject().put("players", playersJson()))
    }

    private fun emitPlayers() {
        notifyListeners("playersChanged", JSObject().put("players", playersJson()))
    }

    private fun playersJson(): JSArray {
        val arr = JSArray()
        val list = try { discovery.castingPlayers } catch (_: Throwable) { emptyList<CastingPlayer>() }
        list.forEach { arr.put(playerJson(it)) }
        return arr
    }

    private fun playerJson(p: CastingPlayer): JSObject {
        val ips = JSArray()
        try { p.ipAddresses?.forEach { ips.put(it.hostAddress) } } catch (_: Throwable) { }
        return JSObject()
            .put("deviceId", p.deviceId)
            .put("name", p.deviceName ?: p.hostName ?: "Matter TV")
            .put("host", p.hostName)
            .put("ipAddresses", ips)
            .put("port", p.port)
            .put("vendorId", p.vendorId)
            .put("productId", p.productId)
            .put("deviceType", p.deviceType)
            .put("connected", p.isConnected)
            .put("supportsCommissionerPasscode", p.supportsCommissionerGeneratedPasscode)
    }

    private fun findPlayer(deviceId: String?): CastingPlayer? =
        if (deviceId == null) null
        else try { discovery.castingPlayers.firstOrNull { it.deviceId == deviceId } } catch (_: Throwable) { null }

    // ── Connect / commission ─────────────────────────────────────────────────────────────────

    @PluginMethod
    fun connect(call: PluginCall) {
        initError?.let { return call.reject(it) }
        val player = findPlayer(call.getString("deviceId")) ?: return call.reject("That TV is no longer on the network.")
        connectCall?.reject("Replaced by a new connection attempt.")
        connectCall = call
        connectingPlayer = player

        val useTvCode = player.supportsCommissionerGeneratedPasscode
        val (vid, pid) = plajahIds(context)
        // (noPasscode, cdUponPasscodeDialog, commissionerPasscode, commissionerPasscodeReady, cancelPasscode)
        val idOptions = IdentificationDeclarationOptions(false, true, useTvCode, false, false)
        if (vid > 0) idOptions.addTargetAppInfo(TargetAppInfo(vid, pid))

        if (useTvCode) {
            // The TV shows a code; the user types it here (submitPasscode). Until then the phone's
            // own code must not be offered.
        } else {
            // The user enters THIS code on the TV (or approves it there).
            notifyListeners("showPasscode", JSObject()
                .put("deviceId", player.deviceId)
                .put("passcode", formatPasscode(commissionable.setupPasscode)))
        }

        val callbacks = ConnectionCallbacks(
            object : MatterCallback<Void>() {
                override fun handle(v: Void?) {
                    val c = connectCall; connectCall = null; connectingPlayer = null
                    restoreOwnPasscode()
                    val ep = pickEndpoint(player, preferPlajah = true)
                    if (ep != null) activeEndpoint[player.deviceId] = ep.id
                    notifyListeners("connectionState", JSObject().put("deviceId", player.deviceId).put("state", "connected"))
                    emitPlayers()
                    c?.resolve(JSObject()
                        .put("connected", true)
                        .put("player", playerJson(player))
                        .put("endpointId", ep?.id)
                        .put("plajahApp", ep != null && ep.vendorId == plajahIds(context).first))
                }
            },
            object : MatterCallback<MatterError>() {
                override fun handle(err: MatterError) {
                    val c = connectCall; connectCall = null; connectingPlayer = null
                    restoreOwnPasscode()
                    notifyListeners("connectionState", JSObject().put("deviceId", player.deviceId).put("state", "failed").put("error", err.toString()))
                    c?.reject("Could not pair with ${player.deviceName ?: "the TV"}: $err")
                }
            },
            object : MatterCallback<CommissionerDeclaration>() {
                override fun handle(cd: CommissionerDeclaration) {
                    Log.i(TAG, "CommissionerDeclaration: $cd")
                    when {
                        cd.cancelPasscode -> {
                            notifyListeners("connectionState", JSObject().put("deviceId", player.deviceId).put("state", "cancelled"))
                            val c = connectCall; connectCall = null; connectingPlayer = null
                            restoreOwnPasscode()
                            c?.reject("Pairing was cancelled on the TV.")
                        }
                        cd.noAppsFound -> notifyListeners("connectionState", JSObject()
                            .put("deviceId", player.deviceId).put("state", "noApp"))
                        cd.commissionerPasscode -> notifyListeners("passcodeRequired", JSObject()
                            .put("deviceId", player.deviceId))
                    }
                }
            },
        )

        notifyListeners("connectionState", JSObject().put("deviceId", player.deviceId).put("state", "connecting"))
        val err = player.verifyOrEstablishConnection(callbacks, CONNECT_TIMEOUT_SEC, idOptions)
        if (err.hasError()) {
            connectCall = null; connectingPlayer = null
            call.reject("Could not start pairing: $err")
        }
    }

    /** Commissioner-generated passcode flow: the code the TV is showing. */
    @PluginMethod
    fun submitPasscode(call: PluginCall) {
        val player = connectingPlayer ?: return call.reject("No pairing in progress.")
        val digits = (call.getString("passcode") ?: "").filter { it.isDigit() }
        val code = digits.toLongOrNull()
        if (digits.length != 8 || code == null) return call.reject("Enter the 8-digit code shown on the TV.")
        commissionable.setSetupPasscode(code)
        commissionable.setDiscriminator(CGP_DISCRIMINATOR)
        val err = player.continueConnecting()
        if (err.hasError()) return call.reject("The TV did not accept the code: $err")
        call.resolve()
    }

    @PluginMethod
    fun cancelConnect(call: PluginCall) {
        val player = connectingPlayer
        if (player != null) {
            val err = player.stopConnecting()
            if (err.hasError()) Log.w(TAG, "stopConnecting: $err")
        }
        connectCall?.reject("Pairing cancelled.")
        connectCall = null; connectingPlayer = null
        restoreOwnPasscode()
        call.resolve()
    }

    @PluginMethod
    fun disconnect(call: PluginCall) {
        val player = findPlayer(call.getString("deviceId"))
        try { player?.disconnect() } catch (t: Throwable) { Log.w(TAG, "disconnect: ${t.message}") }
        player?.let { activeEndpoint.remove(it.deviceId) }
        emitPlayers()
        call.resolve()
    }

    // ── ContentLauncher / MediaPlayback ──────────────────────────────────────────────────────

    @PluginMethod
    fun launchUrl(call: PluginCall) {
        val player = findPlayer(call.getString("deviceId")) ?: return call.reject("That TV is no longer on the network.")
        if (!player.isConnected) return call.reject("Pair with the TV first.")
        val ep = endpointFor(player, ContentLauncherClass) ?: return call.reject("This TV cannot open links over Matter.")
        val isPlajah = ep.vendorId == plajahIds(context).first
        val url = (if (isPlajah) call.getString("plajahUrl") else call.getString("mediaUrl"))
            ?: call.getString("plajahUrl") ?: call.getString("mediaUrl")
            ?: return call.reject("Nothing to cast.")
        val display = call.getString("displayString")
        val cluster = ep.getCluster(ContentLauncherClass) ?: return call.reject("ContentLauncher unavailable.")
        cluster.launchURL(
            object : ChipClusters.ContentLauncherCluster.LauncherResponseCallback {
                override fun onSuccess(status: Int?, data: Optional<String>?) {
                    // LauncherResponse.Status: 0 Success, 1 URLNotAvailable, 2 AuthFailed, …
                    if (status == null || status == 0) {
                        call.resolve(JSObject().put("status", status ?: 0).put("endpointId", ep.id)
                            .put("plajahApp", isPlajah).put("url", url))
                    } else {
                        call.reject(launchStatusText(status, data?.orElse(null)))
                    }
                }
                override fun onError(e: Exception) {
                    call.reject("The TV did not open it: ${e.message}")
                }
            },
            url,
            if (display.isNullOrBlank()) Optional.empty() else Optional.of(display),
            Optional.empty(),
        )
    }

    @PluginMethod
    fun playback(call: PluginCall) {
        val player = findPlayer(call.getString("deviceId")) ?: return call.reject("That TV is no longer on the network.")
        if (!player.isConnected) return call.reject("Pair with the TV first.")
        val ep = endpointFor(player, MediaPlaybackClass) ?: return call.reject("This TV has no Matter playback controls.")
        val cluster = ep.getCluster(MediaPlaybackClass) ?: return call.reject("MediaPlayback unavailable.")
        val cb = object : ChipClusters.MediaPlaybackCluster.PlaybackResponseCallback {
            override fun onSuccess(status: Int?, data: Optional<String>?) {
                // PlaybackResponse.Status: 0 Success, 1 InvalidStateForCommand, 2 NotAllowed, 3 NotActive, 4 SpeedOutOfRange, 5 SeekOutOfRange
                if (status == null || status == 0) call.resolve(JSObject().put("status", status ?: 0))
                else call.reject("The TV refused (status $status)${data?.orElse(null)?.let { ": $it" } ?: ""}")
            }
            override fun onError(e: Exception) { call.reject("Playback command failed: ${e.message}") }
        }
        when (call.getString("command")) {
            "play" -> cluster.play(cb)
            "pause" -> cluster.pause(cb)
            "stop" -> cluster.stop(cb)
            "seek" -> {
                val pos = call.getDouble("positionMs") ?: return call.reject("positionMs required")
                cluster.seek(cb, pos.toLong().coerceAtLeast(0))
            }
            else -> call.reject("Unknown command")
        }
    }

    // ── Endpoints ────────────────────────────────────────────────────────────────────────────

    private fun endpointFor(player: CastingPlayer, cluster: Class<out ChipClusters.BaseChipCluster>): Endpoint? {
        val eps = try { player.endpoints ?: emptyList() } catch (_: Throwable) { emptyList<Endpoint>() }
        activeEndpoint[player.deviceId]?.let { id -> eps.firstOrNull { it.id == id && hasCluster(it, cluster) }?.let { return it } }
        return pickEndpoint(player, preferPlajah = true, cluster = cluster)
    }

    /** The Plajah content app's endpoint first, then any endpoint that has [cluster]. */
    private fun pickEndpoint(
        player: CastingPlayer,
        preferPlajah: Boolean,
        cluster: Class<out ChipClusters.BaseChipCluster> = ContentLauncherClass,
    ): Endpoint? {
        val eps = try { player.endpoints ?: emptyList() } catch (_: Throwable) { emptyList<Endpoint>() }
        val withCluster = eps.filter { hasCluster(it, cluster) }
        if (preferPlajah) {
            val vid = plajahIds(context).first
            withCluster.firstOrNull { it.vendorId == vid }?.let { return it }
        }
        return withCluster.firstOrNull()
    }

    private fun hasCluster(ep: Endpoint, cluster: Class<out ChipClusters.BaseChipCluster>): Boolean =
        try { ep.hasCluster(cluster) } catch (_: Throwable) { false }

    private fun launchStatusText(status: Int, data: String?): String = when (status) {
        1 -> "The TV could not open that link${data?.let { ": $it" } ?: ""}."
        2 -> "The TV app needs you to sign in first."
        else -> "The TV refused (status $status)${data?.let { ": $it" } ?: ""}."
    }

    // ── Passcode ─────────────────────────────────────────────────────────────────────────────

    private fun restoreOwnPasscode() {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        commissionable.setSetupPasscode(prefs.getLong(KEY_PASSCODE, commissionable.setupPasscode))
        commissionable.setDiscriminator(prefs.getInt(KEY_DISCRIMINATOR, commissionable.discriminator))
    }

    private fun formatPasscode(p: Long): String = p.toString().padStart(8, '0').let { "${it.take(4)}-${it.drop(4)}" }

    companion object {
        private const val TAG = "PlajahMatterSender"
        private const val PREFS = "plajah_matter_sender"
        private const val KEY_PASSCODE = "setupPasscode"
        private const val KEY_DISCRIMINATOR = "discriminator"
        /** Matter device type 0x0023 Casting Video Player. */
        private const val DEVICE_TYPE_VIDEO_PLAYER = 35L
        private const val CONNECT_TIMEOUT_SEC: Short = 180
        /** Upstream example's discriminator for the commissioner-generated passcode flow. */
        private const val CGP_DISCRIMINATOR = 0

        private val ContentLauncherClass = ChipClusters.ContentLauncherCluster::class.java
        private val MediaPlaybackClass = ChipClusters.MediaPlaybackCluster::class.java

        /** Spec 5.1.7.1: these setup codes are invalid. */
        private val INVALID_PASSCODES = setOf(
            0L, 11111111L, 22222222L, 33333333L, 44444444L, 55555555L, 66666666L, 77777777L,
            88888888L, 99999999L, 12345678L, 87654321L,
        )

        /** Process-wide: CastingApp is a singleton and initialises once. */
        private lateinit var commissionable: CommissionableData
        @Volatile private var started = false
        @Volatile private var initError: String? = null

        private fun plajahIds(context: Context): Pair<Int, Int> = try {
            val meta = context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA).metaData
            (meta?.getInt("com.matter.tv.app.api.vendor_id", -1) ?: -1) to (meta?.getInt("com.matter.tv.app.api.product_id", -1) ?: -1)
        } catch (_: Throwable) { -1 to -1 }

        /** This install's own setup passcode + discriminator, made once and kept. */
        private fun ownCommissionableData(context: Context): CommissionableData {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            var passcode = prefs.getLong(KEY_PASSCODE, -1L)
            var disc = prefs.getInt(KEY_DISCRIMINATOR, -1)
            if (passcode !in 1L..99999998L || passcode in INVALID_PASSCODES || disc !in 0..0xFFF) {
                val rnd = SecureRandom()
                do { passcode = 1L + rnd.nextInt(99_999_998) } while (passcode in INVALID_PASSCODES)
                disc = rnd.nextInt(0x1000)
                prefs.edit().putLong(KEY_PASSCODE, passcode).putInt(KEY_DISCRIMINATOR, disc).apply()
            }
            return CommissionableData(passcode, disc)
        }

        @Synchronized
        private fun ensureStarted(app: Context): String? {
            if (started) return initError
            started = true
            initError = try {
                System.loadLibrary("TvCastingApp")
                commissionable = ownCommissionableData(app)
                val rotatingId = ByteArray(16).also { id ->
                    val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    val hex = prefs.getString("rotatingId", null)
                    if (hex != null && hex.length == 32) {
                        for (i in 0 until 16) id[i] = hex.substring(i * 2, i * 2 + 2).toInt(16).toByte()
                    } else {
                        SecureRandom().nextBytes(id)
                        prefs.edit().putString("rotatingId", id.joinToString("") { "%02x".format(it) }).apply()
                    }
                }
                val params = AppParameters(
                    app,
                    object : DataProvider<ConfigurationManager>() {
                        override fun get(): ConfigurationManager =
                            PreferencesConfigurationManager(app, "chip.platform.ConfigurationManager")
                    },
                    object : DataProvider<ByteArray>() { override fun get(): ByteArray = rotatingId },
                    object : DataProvider<CommissionableData>() { override fun get(): CommissionableData = commissionable },
                    DACProviderStub(),
                )
                val e1 = CastingApp.getInstance().initialize(params)
                if (e1.hasError()) "Matter init failed: $e1"
                else {
                    val e2 = CastingApp.getInstance().start()
                    if (e2.hasError()) "Matter start failed: $e2" else null
                }
            } catch (t: Throwable) {
                Log.e(TAG, "Matter casting unavailable", t)
                "Matter casting unavailable: ${t.message}"
            }
            return initError
        }
    }
}
