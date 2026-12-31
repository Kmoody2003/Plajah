package com.plajah.app

import android.app.Activity
import android.graphics.Color
import android.graphics.drawable.Drawable
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.SurfaceHolder
import android.view.ViewGroup
import android.webkit.WebView
import com.pedro.common.ConnectChecker
import com.pedro.encoder.input.video.CameraHelper
import com.pedro.encoder.utils.gl.AspectRatioMode
import com.pedro.library.rtmp.RtmpCamera2
import com.pedro.library.util.BitrateAdapter
import com.pedro.library.view.OpenGlView
import java.io.File

/**
 * The broadcaster's camera for Go Live, done natively.
 *
 * Why: in the WebView the camera went getUserMedia → canvas → MediaRecorder (software VP8) → WebSocket →
 * server ffmpeg → origin. Every hop cost frames on a phone. Here the camera feeds the hardware H.264
 * encoder through GL and goes straight to our origin over RTMP (RootEncoder, Apache-2.0), with one
 * zoom control that walks the phone's lenses (Camera2 CONTROL_ZOOM_RATIO on the logical back camera:
 * 0.5x ultra-wide → 1x main → telephoto) and optical/electronic stabilisation.
 *
 * The preview is a SurfaceView placed BEHIND the WebView, and the WebView is made transparent, so the
 * web UI (chat, buttons, Simple/Pro) stays exactly as it is on top of a native picture.
 * A local MP4 is recorded at the same time (the replay), written to app storage.
 *
 * All calls are on the main thread (the plugin hops there). State changes are reported through [onEvent].
 */
class PlajahLiveCamera(
    private val activity: Activity,
    private val webView: WebView,
    private val onEvent: (type: String, data: Map<String, Any?>) -> Unit,
) : ConnectChecker, SurfaceHolder.Callback {

    private companion object {
        const val TAG = "PlajahLiveCamera"
        const val W = 1280
        const val H = 720
    }

    private val main = Handler(Looper.getMainLooper())
    private var glView: OpenGlView? = null
    private var camera: RtmpCamera2? = null
    private var savedWebBg: Drawable? = null
    private var facing = CameraHelper.Facing.BACK
    private var fps = 30
    private var bitrate = 2_500_000
    private var wantPreview = false
    private var audioReady = false
    private var recordFile: File? = null
    private var bitrateAdapter: BitrateAdapter? = null
    private var stopping = false

    val isOpen get() = camera != null
    val isStreaming get() = camera?.isStreaming == true

    /** Bitrate per frame rate, the same ladder the server relay uses. */
    private fun bitrateFor(f: Int) = when (f) { 60 -> 4_000_000; 24 -> 2_200_000; else -> 2_500_000 }

    fun open(front: Boolean, frameRate: Int): Map<String, Any?> {
        fps = if (frameRate == 24 || frameRate == 60) frameRate else 30
        bitrate = bitrateFor(fps)
        facing = if (front) CameraHelper.Facing.FRONT else CameraHelper.Facing.BACK
        if (camera == null) {
            val parent = webView.parent as ViewGroup
            val view = OpenGlView(activity)
            view.setAspectRatioMode(AspectRatioMode.Fill)
            view.holder.addCallback(this)
            parent.addView(view, 0, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            savedWebBg = webView.background
            webView.setBackgroundColor(Color.TRANSPARENT)
            glView = view
            camera = RtmpCamera2(view, this)
        }
        wantPreview = true
        val cam = camera!!
        val rotation = CameraHelper.getCameraOrientation(activity)
        if (!cam.prepareVideo(W, H, fps, bitrate, rotation)) throw IllegalStateException("This phone's encoder can't do 720p$fps")
        // Already have a surface (re-open): start right away; otherwise surfaceChanged does it.
        if (glView?.holder?.surface?.isValid == true && !cam.isOnPreview) startPreviewNow()
        return status()
    }

    private fun startPreviewNow() {
        val cam = camera ?: return
        if (cam.isOnPreview) return
        try {
            cam.startPreview(facing, W, H, fps, CameraHelper.getCameraOrientation(activity))
            // Stabilisation needs the camera open; it opens asynchronously.
            main.postDelayed({ stabilise() }, 700)
            main.postDelayed({ onEvent("camera", status()) }, 750)
        } catch (e: Exception) {
            Log.e(TAG, "startPreview failed", e)
            onEvent("error", mapOf("message" to (e.message ?: "Camera didn't start")))
        }
    }

    private fun stabilise() {
        val cam = camera ?: return
        try { if (!cam.enableOpticalVideoStabilization()) cam.enableVideoStabilization() } catch (_: Exception) { }
    }

    fun status(): Map<String, Any?> {
        val cam = camera
        val range = try { cam?.zoomRange } catch (_: Exception) { null }
        return mapOf(
            "open" to (cam != null),
            "facing" to if (facing == CameraHelper.Facing.FRONT) "front" else "back",
            "zoom" to (try { cam?.zoom } catch (_: Exception) { null } ?: 1f),
            "zoomMin" to (range?.lower ?: 1f),
            "zoomMax" to (range?.upper ?: 1f),
            "exposureMin" to (try { cam?.minExposure } catch (_: Exception) { null } ?: 0),
            "exposureMax" to (try { cam?.maxExposure } catch (_: Exception) { null } ?: 0),
            "torch" to (try { cam?.isLanternEnabled } catch (_: Exception) { null } ?: false),
            "streaming" to (cam?.isStreaming == true),
            "recording" to (cam?.isRecording == true),
            "fps" to fps,
        )
    }

    fun setZoom(v: Float): Float {
        val cam = camera ?: return 1f
        cam.zoom = v
        return cam.zoom
    }

    fun switchCamera(): Map<String, Any?> {
        val cam = camera ?: return status()
        try { cam.switchCamera() } catch (e: Exception) { Log.w(TAG, "switchCamera", e) }
        facing = cam.cameraFacing
        main.postDelayed({ stabilise(); onEvent("camera", status()) }, 700)
        return status()
    }

    fun setTorch(on: Boolean): Boolean {
        val cam = camera ?: return false
        return try { if (on) cam.enableLantern() else cam.disableLantern(); cam.isLanternEnabled } catch (_: Exception) { false }
    }

    fun setExposure(v: Int) { camera?.exposure = v }

    private var micMuted = false
    private var videoMuted = false
    /** Mic / picture off for the audience (the stream keeps running, so nothing reconnects). */
    fun setMute(audio: Boolean?, video: Boolean?) {
        val cam = camera ?: return
        if (audio != null) { micMuted = audio; try { if (audio) cam.disableAudio() else cam.enableAudio() } catch (_: Exception) { } }
        if (video != null) { videoMuted = video; try { if (video) cam.glInterface.muteVideo() else cam.glInterface.unMuteVideo() } catch (_: Exception) { } }
    }

    /** Start publishing to [url] (rtmp://…, from our server) and recording the replay locally. */
    fun startStream(url: String, record: Boolean): Map<String, Any?> {
        val cam = camera ?: throw IllegalStateException("Camera isn't open")
        if (cam.isStreaming) return status()
        if (!audioReady) {
            audioReady = cam.prepareAudio(128_000, 48_000, true, false, false) || cam.prepareAudio(128_000, 44_100, true, false, false)
            if (!audioReady) throw IllegalStateException("Microphone didn't start")
        }
        stopping = false
        cam.streamClient.setReTries(40)
        bitrateAdapter = BitrateAdapter { b -> camera?.setVideoBitrateOnFly(b) }.also { it.setMaxBitrate(bitrate + 128_000) }
        if (record && !cam.isRecording) {
            try {
                val dir = activity.getExternalFilesDir(Environment.DIRECTORY_MOVIES) ?: activity.filesDir
                val f = File(dir, "plajah-live-${System.currentTimeMillis()}.mp4")
                cam.startRecord(f.absolutePath)
                recordFile = f
            } catch (e: Exception) {
                Log.w(TAG, "local recording didn't start", e)
                recordFile = null
            }
        }
        cam.startStream(url)
        return status()
    }

    /** Stop publishing + recording. Returns the replay file (path, bytes) if one was recorded. */
    fun stopStream(): Map<String, Any?> {
        val cam = camera ?: return mapOf("path" to null)
        stopping = true
        try { if (cam.isStreaming) cam.stopStream() } catch (e: Exception) { Log.w(TAG, "stopStream", e) }
        try { if (cam.isRecording) cam.stopRecord() } catch (e: Exception) { Log.w(TAG, "stopRecord", e) }
        val f = recordFile
        recordFile = null
        return mapOf("path" to f?.absolutePath, "bytes" to (f?.length() ?: 0L))
    }

    /** Release the camera and give the screen back to the WebView. */
    fun close() {
        wantPreview = false
        val cam = camera
        if (cam != null) {
            stopStream()
            try { if (cam.isOnPreview) cam.stopPreview() } catch (_: Exception) { }
        }
        camera = null
        audioReady = false
        glView?.let { v -> v.holder.removeCallback(this); (v.parent as? ViewGroup)?.removeView(v) }
        glView = null
        webView.background = savedWebBg
    }

    // Activity lifecycle: keep streaming in the background (camera keeps going without a preview);
    // when not streaming, let go of the camera so other apps can have it.
    fun onPause() {
        val cam = camera ?: return
        if (cam.isStreaming) { try { cam.replaceView(activity) } catch (e: Exception) { Log.w(TAG, "replaceView(bg)", e) } }
    }

    fun onResume() {
        val cam = camera ?: return
        val v = glView ?: return
        if (cam.isStreaming) { try { cam.replaceView(v) } catch (e: Exception) { Log.w(TAG, "replaceView(fg)", e) } }
        if (videoMuted) try { cam.glInterface.muteVideo() } catch (_: Exception) { }
    }

    // SurfaceHolder.Callback
    override fun surfaceCreated(holder: SurfaceHolder) {}
    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
        if (wantPreview && camera?.isStreaming != true) startPreviewNow()
    }
    override fun surfaceDestroyed(holder: SurfaceHolder) {
        val cam = camera ?: return
        if (!cam.isStreaming && cam.isOnPreview) { try { cam.stopPreview() } catch (_: Exception) { } }
    }

    // ConnectChecker — RTMP state, reported to the page.
    override fun onConnectionStarted(url: String) { main.post { onEvent("live", mapOf("state" to "connecting")) } }
    override fun onConnectionSuccess() { main.post { onEvent("live", mapOf("state" to "live")) } }
    override fun onConnectionFailed(reason: String) {
        main.post {
            val cam = camera
            if (stopping || cam == null) return@post
            if (cam.streamClient.reTry(3000, reason)) onEvent("live", mapOf("state" to "retrying", "reason" to reason))
            else { onEvent("live", mapOf("state" to "failed", "reason" to reason)); try { cam.stopStream() } catch (_: Exception) { } }
        }
    }
    override fun onNewBitrate(bitrate: Long) {
        val cam = camera ?: return
        bitrateAdapter?.adaptBitrate(bitrate, cam.streamClient.hasCongestion())
    }
    override fun onDisconnect() { main.post { if (!stopping) onEvent("live", mapOf("state" to "disconnected")) } }
    override fun onAuthError() { main.post { onEvent("live", mapOf("state" to "failed", "reason" to "auth")) } }
    override fun onAuthSuccess() {}
}
