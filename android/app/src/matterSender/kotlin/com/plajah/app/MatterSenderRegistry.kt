package com.plajah.app

import com.getcapacitor.Plugin

/** Built when the CSA tv-casting library is present (see app/build.gradle): register the sender. */
object MatterSenderRegistry {
    val pluginClass: Class<out Plugin>? = PlajahMatterSenderPlugin::class.java
}
