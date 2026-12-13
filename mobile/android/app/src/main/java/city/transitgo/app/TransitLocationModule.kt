package city.transitgo.app

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Handler
import android.os.Looper
import androidx.core.location.LocationManagerCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.common.LifecycleState
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.Granularity
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource

/** On-demand only. No uploads, background service, observers or persisted locations. */
class TransitLocationModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context), LifecycleEventListener {
    private val main = Handler(Looper.getMainLooper())
    private var cancelCurrent: (() -> Unit)? = null
    init { context.addLifecycleEventListener(this) }
    override fun getName() = "TransitLocation"

    @ReactMethod
    fun currentPosition(timeoutMs: Double, promise: Promise) {
        main.post {
            if (context.lifecycleState != LifecycleState.RESUMED || context.currentActivity == null) {
                promise.reject("inactive", "Open TransitGo to request your location.")
                return@post
            }
            val precise = context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            val approximate = context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
            if (!precise && !approximate) {
                promise.reject("denied", "Location permission was not granted.")
                return@post
            }
            val manager = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
            if (manager == null) {
                promise.reject("unavailable", "Android location service is unavailable.")
                return@post
            }
            if (!LocationManagerCompat.isLocationEnabled(manager)) {
                promise.reject("disabled", "Device Location is off. Turn it on in Android Settings.")
                return@post
            }
            if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(context) != ConnectionResult.SUCCESS) {
                promise.reject("unavailable", "Google location service is unavailable.")
                return@post
            }
            cancelCurrent?.invoke()
            val token = CancellationTokenSource()
            var done = false
            lateinit var deadline: Runnable
            fun finish(action: () -> Unit) {
                if (done) return
                done = true
                main.removeCallbacks(deadline)
                cancelCurrent = null
                token.cancel()
                action()
            }
            val duration = timeoutMs.toLong().coerceIn(500L, 16_000L)
            deadline = Runnable { finish { promise.reject("no_fix", "No recent location from Google location service.") } }
            cancelCurrent = { finish { promise.reject("inactive", "Location request cancelled.") } }
            main.postDelayed(deadline, duration + 200)
            try {
                val request = CurrentLocationRequest.Builder()
                    .setPriority(if (precise) Priority.PRIORITY_HIGH_ACCURACY else Priority.PRIORITY_BALANCED_POWER_ACCURACY)
                    .setGranularity(Granularity.GRANULARITY_PERMISSION_LEVEL)
                    .setMaxUpdateAgeMillis(10_000L)
                    .setDurationMillis(duration)
                    .build()
                LocationServices.getFusedLocationProviderClient(context)
                    .getCurrentLocation(request, token.token)
                    .addOnSuccessListener(context.mainExecutorCompat()) { fix ->
                        if (fix == null) {
                            finish { promise.reject("no_fix", "No recent location from Google location service.") }
                        } else {
                            finish {
                                val coords = Arguments.createMap()
                                coords.putDouble("latitude", fix.latitude)
                                coords.putDouble("longitude", fix.longitude)
                                coords.putDouble("accuracy", fix.accuracy.toDouble())
                                val result = Arguments.createMap()
                                result.putMap("coords", coords)
                                promise.resolve(result)
                            }
                        }
                    }
                    .addOnFailureListener(context.mainExecutorCompat()) {
                        finish { promise.reject("unavailable", "Google location service could not return a fix.") }
                    }
            } catch (_: SecurityException) {
                finish { promise.reject("denied", "Location permission was not granted.") }
            } catch (_: RuntimeException) {
                finish { promise.reject("unavailable", "Google location service is unavailable.") }
            }
        }
    }

    private fun ReactApplicationContext.mainExecutorCompat() = java.util.concurrent.Executor { main.post(it) }
    override fun onHostResume() = Unit
    override fun onHostPause() { main.post { cancelCurrent?.invoke() } }
    override fun onHostDestroy() { main.post { cancelCurrent?.invoke() } }
    override fun invalidate() {
        context.removeLifecycleEventListener(this)
        main.post { cancelCurrent?.invoke() }
        super.invalidate()
    }
}
