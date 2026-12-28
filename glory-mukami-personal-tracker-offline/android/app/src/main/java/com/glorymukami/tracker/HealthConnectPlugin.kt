package com.glorymukami.tracker

import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.time.Instant
import java.time.LocalDate
import java.time.Period
import java.time.ZoneId
import kotlin.reflect.KClass
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Health Connect: steps and distance, sleep, exercise sessions and heart
 * rate, read only.
 *
 * Each category is its own permission, asked on Health Connect's own screen
 * when the person picks it, never at start-up; they can take any of them back
 * in Health Connect at any time (status() then reports it). Nothing is ever
 * written to Health Connect.
 *
 * Day totals (steps, distance, heart rate) come from Health Connect's own
 * aggregation, which removes overlaps when a phone and a watch both count the
 * same walk. Sleep and exercise come as the sessions other apps recorded,
 * each with its own id and the app that wrote it.
 *
 * Health Connect needs Android 8 (API 26) or newer; it is built into Android
 * 14 and later, and is an app from the Play Store before that.
 */
@CapacitorPlugin(name = "HealthConnect")
class HealthConnectPlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private val categories: Map<String, List<KClass<out Record>>> = mapOf(
        "steps" to listOf(StepsRecord::class, DistanceRecord::class),
        "sleep" to listOf(SleepSessionRecord::class),
        "exercise" to listOf(ExerciseSessionRecord::class, ActiveCaloriesBurnedRecord::class),
        "heart-rate" to listOf(HeartRateRecord::class, RestingHeartRateRecord::class),
    )

    private fun readPermission(type: KClass<out Record>) = HealthPermission.getReadPermission(type)

    private fun sdkStatus(): Int =
        if (Build.VERSION.SDK_INT < 26) HealthConnectClient.SDK_UNAVAILABLE
        else HealthConnectClient.getSdkStatus(context)

    private fun client() = HealthConnectClient.getOrCreate(context)

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

    /** Whether Health Connect is there, and which categories this app may read. */
    @PluginMethod
    fun status(call: PluginCall) {
        val sdk = sdkStatus()
        val result = JSObject()
        result.put("available", sdk == HealthConnectClient.SDK_AVAILABLE)
        result.put("needsUpdate", sdk == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED)
        result.put("sdk", Build.VERSION.SDK_INT)
        if (sdk != HealthConnectClient.SDK_AVAILABLE) {
            result.put("granted", JSArray())
            call.resolve(result)
            return
        }
        scope.launch {
            try {
                val granted = client().permissionController.getGrantedPermissions()
                result.put("granted", grantedCategories(granted))
                call.resolve(result)
            } catch (error: Exception) {
                call.reject(error.message ?: "Could not ask Health Connect", error)
            }
        }
    }

    private fun grantedCategories(granted: Set<String>): JSArray {
        val list = JSArray()
        // A category counts as granted when its main type is: steps without distance still works.
        for ((name, types) in categories) if (granted.contains(readPermission(types.first()))) list.put(name)
        return list
    }

    /** Shows Health Connect's own permission screen for the chosen categories. */
    @PluginMethod
    fun requestAccess(call: PluginCall) {
        if (sdkStatus() != HealthConnectClient.SDK_AVAILABLE) {
            call.reject("Health Connect is not available", "UNAVAILABLE")
            return
        }
        val wanted = call.getArray("categories")?.toList<String>() ?: emptyList()
        val permissions = wanted.flatMap { categories[it] ?: emptyList() }.map { readPermission(it) }.toSet()
        if (permissions.isEmpty()) {
            status(call)
            return
        }
        val intent = PermissionController.createRequestPermissionResultContract().createIntent(context, permissions)
        startActivityForResult(call, intent, "afterRequest")
    }

    @ActivityCallback
    private fun afterRequest(call: PluginCall, @Suppress("UNUSED_PARAMETER") result: ActivityResult) {
        // The screen's own answer is not needed: ask Health Connect what is granted now.
        status(call)
    }

    /** Health Connect's own settings, where any permission can be taken back or given. */
    @PluginMethod
    fun openSettings(call: PluginCall) {
        val intent = Intent(if (Build.VERSION.SDK_INT >= 34) "android.health.connect.action.HEALTH_HOME_SETTINGS" else "androidx.health.ACTION_HEALTH_CONNECT_SETTINGS").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(intent)
            call.resolve()
        } catch (error: Exception) {
            call.reject("Health Connect settings could not be opened", error)
        }
    }

    /** Before Android 14 Health Connect is an app; this opens its Play Store page to install or update it. */
    @PluginMethod
    fun openInstall(call: PluginCall) {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.apps.healthdata&url=healthconnect%3A%2F%2Fonboarding"))
            .setPackage("com.android.vending")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(intent)
        } catch (error: Exception) {
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        call.resolve()
    }

    /**
     * The last `days` local days (today included), for the granted categories
     * only. Health Connect itself limits reading to about 30 days before access
     * was first given.
     */
    @PluginMethod
    fun query(call: PluginCall) {
        if (sdkStatus() != HealthConnectClient.SDK_AVAILABLE) {
            call.reject("Health Connect is not available", "UNAVAILABLE")
            return
        }
        val days = (call.getInt("days") ?: 30).coerceIn(1, 60)
        scope.launch {
            try {
                call.resolve(read(days))
            } catch (error: SecurityException) {
                call.reject("Health Connect access was taken back", "NOT_GRANTED", error)
            } catch (error: Exception) {
                call.reject(error.message ?: "Could not read Health Connect", error)
            }
        }
    }

    private suspend fun read(days: Int): JSObject {
        val zone = ZoneId.systemDefault()
        val client = client()
        val granted = client.permissionController.getGrantedPermissions()
        fun has(type: KClass<out Record>) = granted.contains(readPermission(type))
        val firstDay = LocalDate.now(zone).minusDays((days - 1).toLong())
        val start = firstDay.atStartOfDay()
        val end = LocalDate.now(zone).plusDays(1).atStartOfDay()

        // Day totals: one aggregation for every granted metric, sliced by local day.
        val metrics = buildSet {
            if (has(StepsRecord::class)) add(StepsRecord.COUNT_TOTAL)
            if (has(DistanceRecord::class)) add(DistanceRecord.DISTANCE_TOTAL)
            if (has(HeartRateRecord::class)) {
                add(HeartRateRecord.BPM_MIN); add(HeartRateRecord.BPM_MAX); add(HeartRateRecord.BPM_AVG)
            }
            if (has(RestingHeartRateRecord::class)) add(RestingHeartRateRecord.BPM_AVG)
        }
        val dayList = JSArray()
        if (metrics.isNotEmpty()) {
            val groups = client.aggregateGroupByPeriod(
                AggregateGroupByPeriodRequest(metrics, TimeRangeFilter.between(start, end), Period.ofDays(1))
            )
            for (group in groups) {
                val result = group.result
                val day = JSObject()
                day.put("day", group.startTime.toLocalDate().toString())
                if (has(StepsRecord::class)) day.put("steps", result[StepsRecord.COUNT_TOTAL] ?: JSONObject.NULL)
                if (has(DistanceRecord::class)) day.put("distanceM", result[DistanceRecord.DISTANCE_TOTAL]?.inMeters ?: JSONObject.NULL)
                if (has(HeartRateRecord::class)) {
                    day.put("minBpm", result[HeartRateRecord.BPM_MIN] ?: JSONObject.NULL)
                    day.put("maxBpm", result[HeartRateRecord.BPM_MAX] ?: JSONObject.NULL)
                    day.put("avgBpm", result[HeartRateRecord.BPM_AVG] ?: JSONObject.NULL)
                }
                if (has(RestingHeartRateRecord::class)) day.put("restingBpm", result[RestingHeartRateRecord.BPM_AVG] ?: JSONObject.NULL)
                day.put("origins", JSArray(result.dataOrigins.map { it.packageName }))
                dayList.put(day)
            }
        }

        // Sessions: a night that ends inside the range belongs to it, so look a day earlier for its start.
        val sessionRange = TimeRangeFilter.between(start.minusDays(1).atZone(zone).toInstant(), Instant.now())
        val sleepList = JSArray()
        if (has(SleepSessionRecord::class)) {
            for (record in readAll(client, SleepSessionRecord::class, sessionRange)) {
                if (record.endTime.atZone(zone).toLocalDateTime() < start) continue
                val night = JSObject()
                night.put("id", record.metadata.id)
                night.put("start", record.startTime.toEpochMilli())
                night.put("end", record.endTime.toEpochMilli())
                night.put("title", record.title ?: "")
                night.put("origin", record.metadata.dataOrigin.packageName)
                val stages = JSObject()
                for (stage in record.stages) {
                    val key = when (stage.stage) {
                        SleepSessionRecord.STAGE_TYPE_DEEP -> "deep"
                        SleepSessionRecord.STAGE_TYPE_LIGHT -> "light"
                        SleepSessionRecord.STAGE_TYPE_REM -> "rem"
                        SleepSessionRecord.STAGE_TYPE_AWAKE, SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED, SleepSessionRecord.STAGE_TYPE_OUT_OF_BED -> "awake"
                        else -> "asleep"
                    }
                    val ms = stage.endTime.toEpochMilli() - stage.startTime.toEpochMilli()
                    stages.put(key, stages.optLong(key, 0L) + ms)
                }
                night.put("stages", stages)
                sleepList.put(night)
            }
        }
        val exerciseList = JSArray()
        if (has(ExerciseSessionRecord::class)) {
            for (record in readAll(client, ExerciseSessionRecord::class, sessionRange)) {
                if (record.startTime.atZone(zone).toLocalDateTime() < start) continue
                val session = JSObject()
                session.put("id", record.metadata.id)
                session.put("start", record.startTime.toEpochMilli())
                session.put("end", record.endTime.toEpochMilli())
                session.put("type", record.exerciseType)
                session.put("title", record.title ?: "")
                session.put("origin", record.metadata.dataOrigin.packageName)
                if (has(ActiveCaloriesBurnedRecord::class)) {
                    // Active calories during the session, from whichever app or watch recorded them.
                    val energy = client.aggregate(
                        AggregateRequest(setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL), TimeRangeFilter.between(record.startTime, record.endTime))
                    )[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]
                    session.put("kcal", energy?.inKilocalories ?: JSONObject.NULL)
                }
                exerciseList.put(session)
            }
        }

        val result = JSObject()
        result.put("timeZone", zone.id)
        result.put("firstDay", firstDay.toString())
        result.put("lastDay", LocalDate.now(zone).toString())
        result.put("granted", grantedCategories(granted))
        result.put("days", dayList)
        result.put("sleep", sleepList)
        result.put("exercise", exerciseList)
        return result
    }

    private suspend fun <T : Record> readAll(client: HealthConnectClient, type: KClass<T>, range: TimeRangeFilter): List<T> {
        val out = mutableListOf<T>()
        var token: String? = null
        do {
            val response = client.readRecords(ReadRecordsRequest(type, range, pageToken = token))
            out.addAll(response.records)
            token = response.pageToken
        } while (token != null && out.size < 2000)
        return out
    }
}

