package com.plajah.app

import com.getcapacitor.Plugin

/**
 * Built when android/app/libs/matter-casting (the CSA tv-casting library) is missing: no Matter
 * casting sender is registered, so `PlajahMatterSender` is absent in JS and the cast sheet hides
 * its "Matter TVs" section. The real plugin lives in src/matterSender; see app/build.gradle.
 */
object MatterSenderRegistry {
    val pluginClass: Class<out Plugin>? = null
}
