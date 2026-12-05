package com.plajah.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.app.UiModeManager
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import android.view.WindowManager
import android.widget.ArrayAdapter
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.util.UUID

/**
 * PlajahHeartRate — Bluetooth LE Heart Rate Profile for the Android app (WebView has no Web Bluetooth).
 *
 * The bridge is reachable by any script in the loaded page, so a script can never pick a sensor by itself:
 * connect() always shows this native list and does nothing until the person taps a device. Readings stop on
 * disconnect(), when the activity is destroyed, and are not kept here. Foreground only: no service, no
 * background capture.
 *
 * JS (services/health/heartRateSource.ts): connect() → { name }; 'reading' { data: raw 0x2A37 bytes },
 * 'state' { state: connected | reconnecting | lost }.
 */
@SuppressLint("MissingPermission") // every entry point checks the alias for this Android version first
@CapacitorPlugin(
    name = "PlajahHeartRate",
    permissions = [
        Permission(strings = [Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT], alias = "nearby"),
        // Android 11 and lower only: BLE scanning is gated on location there.
        Permission(strings = [Manifest.permission.ACCESS_FINE_LOCATION], alias = "location")
    ]
)
class PlajahHeartRatePlugin : Plugin() {

    companion object {
        private val SERVICE = UUID.fromString("0000180d-0000-1000-8000-00805f9b34fb")
        private val MEASUREMENT = UUID.fromString("00002a37-0000-1000-8000-00805f9b34fb")
        private val CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
        private const val SCAN_MS = 20_000L
        private const val GIVE_UP_MS = 60_000L
    }

    private val main = Handler(Looper.getMainLooper())
    private var gatt: BluetoothGatt? = null
    private var pending: PluginCall? = null
    private var scan: ScanCallback? = null
    private var picker: AlertDialog? = null
    private var deviceName = ""

    private val adapter get() = (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
    private val permissionAlias get() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) "nearby" else "location"

    private fun unavailableReason(): String? {
        val ui = context.getSystemService(Context.UI_MODE_SERVICE) as UiModeManager
        if (ui.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION) return "Connect the sensor from your phone, not the TV."
        if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE) || adapter == null)
            return "This device has no Bluetooth Low Energy."
        return null
    }

    @PluginMethod
    fun isAvailable(call: PluginCall) {
        val reason = unavailableReason()
        call.resolve(JSObject().put("available", reason == null).apply { if (reason != null) put("reason", reason) })
    }

    @PluginMethod
    fun connect(call: PluginCall) {
        unavailableReason()?.let { call.reject(it); return }
        if (getPermissionState(permissionAlias) != PermissionState.GRANTED) {
            requestPermissionForAlias(permissionAlias, call, "afterPermission")
            return
        }
        main.post { startScan(call) }
    }

    @PermissionCallback
    private fun afterPermission(call: PluginCall) {
        if (getPermissionState(permissionAlias) == PermissionState.GRANTED) main.post { startScan(call) }
        else call.reject("Allow nearby devices so Plajah can find your sensor.")
    }

    private fun startScan(call: PluginCall) {
        val scanner = adapter?.takeIf { it.isEnabled }?.bluetoothLeScanner
        if (scanner == null) { call.reject("Turn Bluetooth on, then try again."); return }
        release()
        pending = call

        val devices = ArrayList<BluetoothDevice>()
        val names = ArrayAdapter<String>(activity, android.R.layout.simple_list_item_1)
        picker = AlertDialog.Builder(activity)
            .setTitle("Choose your heart rate sensor")
            .setAdapter(names) { _, which -> devices.getOrNull(which)?.let { open(it) } }
            .setNegativeButton("Cancel") { _, _ -> fail("No sensor chosen.") }
            .setOnCancelListener { fail("No sensor chosen.") }
            .show()

        val found = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                main.post {
                    val d = result.device
                    if (devices.none { it.address == d.address }) {
                        devices.add(d)
                        names.add(result.scanRecord?.deviceName ?: d.name ?: "Sensor ${d.address.takeLast(5)}")
                    }
                }
            }
            override fun onScanFailed(errorCode: Int) { main.post { fail("Bluetooth scan failed ($errorCode).") } }
        }
        scan = found
        scanner.startScan(
            listOf(ScanFilter.Builder().setServiceUuid(ParcelUuid(SERVICE)).build()),
            ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(),
            found
        )
        main.postDelayed(stopScanLater, SCAN_MS) // the list stays open; only the radio stops
    }

    private val stopScanLater = Runnable { stopScan() }
    private val giveUpLater = Runnable { emitState("lost"); release() }

    private fun stopScan() {
        main.removeCallbacks(stopScanLater)
        scan?.let { cb -> try { adapter?.bluetoothLeScanner?.stopScan(cb) } catch (_: Exception) { /* radio already off */ } }
        scan = null
    }

    private fun open(device: BluetoothDevice) {
        stopScan()
        deviceName = device.name ?: "Heart rate sensor"
        main.postDelayed(giveUpConnecting, 30_000L)
        gatt = device.connectGatt(context, false, callback, BluetoothDevice.TRANSPORT_LE)
    }

    private val giveUpConnecting = Runnable { fail("The sensor did not answer. Wear it, wake it and try again.") }

    private val callback = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
            main.post {
                if (g !== gatt) return@post
                if (newState == BluetoothProfile.STATE_CONNECTED) {
                    g.discoverServices()
                } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                    if (pending != null) { fail("The sensor disconnected."); return@post }
                    emitState("reconnecting")
                    main.removeCallbacks(giveUpLater)
                    main.postDelayed(giveUpLater, GIVE_UP_MS)
                    g.connect() // the stack reconnects when the sensor is back in range
                }
            }
        }

        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            main.post {
                if (g !== gatt) return@post
                val ch = g.getService(SERVICE)?.getCharacteristic(MEASUREMENT)
                val cccd = ch?.getDescriptor(CCCD)
                if (ch == null || cccd == null) { fail("That device does not send heart rate."); return@post }
                g.setCharacteristicNotification(ch, true)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    g.writeDescriptor(cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
                } else {
                    @Suppress("DEPRECATION")
                    cccd.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                    @Suppress("DEPRECATION")
                    g.writeDescriptor(cccd)
                }
                main.removeCallbacks(giveUpConnecting)
                main.removeCallbacks(giveUpLater)
                activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                pending?.resolve(JSObject().put("name", deviceName))
                pending = null
                emitState("connected")
            }
        }

        // Android 13+
        override fun onCharacteristicChanged(g: BluetoothGatt, ch: BluetoothGattCharacteristic, value: ByteArray) {
            emitReading(value)
        }

        @Deprecated("Android 12 and lower")
        override fun onCharacteristicChanged(g: BluetoothGatt, ch: BluetoothGattCharacteristic) {
            @Suppress("DEPRECATION")
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) emitReading(ch.value ?: return)
        }
    }

    private fun emitReading(value: ByteArray) {
        val data = JSArray()
        value.forEach { data.put(it.toInt() and 0xff) }
        notifyListeners("reading", JSObject().put("data", data))
    }

    private fun emitState(state: String) = notifyListeners("state", JSObject().put("state", state))

    private fun fail(message: String) {
        val call = pending
        pending = null
        release()
        call?.reject(message)
    }

    private fun release() {
        stopScan()
        main.removeCallbacks(giveUpConnecting)
        main.removeCallbacks(giveUpLater)
        picker?.dismiss()
        picker = null
        gatt?.let { try { it.disconnect(); it.close() } catch (_: Exception) { /* already closed */ } }
        gatt = null
        activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        pending?.reject("Cancelled.")
        pending = null
    }

    @PluginMethod
    fun disconnect(call: PluginCall) {
        main.post { release(); call.resolve() }
    }

    override fun handleOnDestroy() {
        release()
        super.handleOnDestroy()
    }
}
