package com.glorymukami.tracker;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Process;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;

/**
 * Screen time, read from Android's own usage records (UsageStatsManager).
 *
 * Needs "Usage access", which Android only lets the person grant by hand in
 * Settings; the app can open that screen but never grant it itself. Nothing
 * is read until it is granted, and nothing is read in the background: the
 * web layer asks, this answers, and the person can revoke access in Settings
 * at any time (status() then reports it).
 *
 * Time per app comes from the foreground/background events, cut at local
 * midnight, which is how Android's own Digital Wellbeing counts. Android
 * keeps those events for about a week to ten days; for an older day with no
 * events the system's daily totals are used instead and marked as such.
 * Manufacturers differ in what they record, so the result says which method
 * produced each day.
 */
@CapacitorPlugin(name = "DeviceUsage")
public class DeviceUsagePlugin extends Plugin {

    private static final long DAY_MS = 24L * 60 * 60 * 1000;
    private static final int MAX_DAYS = 10;
    private static final int MAX_APPS_PER_DAY = 40;
    private static final long MIN_APP_MS = 30_000;
    // Event types by number, so the code compiles against every SDK level.
    private static final int RESUMED = 1;          // ACTIVITY_RESUMED / MOVE_TO_FOREGROUND
    private static final int PAUSED = 2;           // ACTIVITY_PAUSED / MOVE_TO_BACKGROUND
    private static final int SCREEN_NON_INTERACTIVE = 16;
    private static final int KEYGUARD_HIDDEN = 18; // an unlock (API 28+)
    private static final int ACTIVITY_STOPPED = 23;

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", true);
        result.put("granted", hasUsageAccess());
        result.put("manufacturer", Build.MANUFACTURER);
        result.put("model", Build.MODEL);
        result.put("sdk", Build.VERSION.SDK_INT);
        call.resolve(result);
    }

    /** Opens the Usage access screen. The person grants it there, or not. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
        intent.setData(Uri.parse("package:" + context.getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            context.startActivity(intent);
        } catch (Exception withPackage) {
            // Some builds reject the package-specific form; open the list.
            Intent list = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            list.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(list);
        }
        call.resolve();
    }

    /** Per-day, per-app foreground time for the last `days` days, today included. */
    @PluginMethod
    public void query(PluginCall call) {
        if (!hasUsageAccess()) {
            call.reject("Usage access has not been granted", "NOT_GRANTED");
            return;
        }
        int days = Math.max(1, Math.min(MAX_DAYS, call.getInt("days", 7)));
        new Thread(() -> {
            try {
                call.resolve(readDays(days));
            } catch (Exception error) {
                call.reject("Could not read usage: " + error.getMessage(), "READ_FAILED");
            }
        }).start();
    }

    private boolean hasUsageAccess() {
        Context context = getContext();
        AppOpsManager appOps = (AppOpsManager) context.getSystemService(Context.APP_OPS_SERVICE);
        if (appOps == null) return false;
        int mode;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            mode = appOps.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.getPackageName());
        } else {
            mode = appOps.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.getPackageName());
        }
        return mode == AppOpsManager.MODE_ALLOWED;
    }

    private JSObject readDays(int days) {
        Context context = getContext();
        UsageStatsManager manager = (UsageStatsManager) context.getSystemService(Context.USAGE_STATS_SERVICE);
        PackageManager packages = context.getPackageManager();
        Set<String> excluded = excludedPackages(packages);
        TimeZone zone = TimeZone.getDefault();
        long now = System.currentTimeMillis();

        Calendar calendar = Calendar.getInstance(zone);
        calendar.setTimeInMillis(now);
        calendar.set(Calendar.HOUR_OF_DAY, 0);
        calendar.set(Calendar.MINUTE, 0);
        calendar.set(Calendar.SECOND, 0);
        calendar.set(Calendar.MILLISECOND, 0);
        long todayStart = calendar.getTimeInMillis();

        Map<String, String> labels = new HashMap<>();
        JSArray out = new JSArray();
        for (int back = days - 1; back >= 0; back--) {
            Calendar day = (Calendar) calendar.clone();
            day.setTimeInMillis(todayStart);
            day.add(Calendar.DAY_OF_MONTH, -back);
            long start = day.getTimeInMillis();
            day.add(Calendar.DAY_OF_MONTH, 1);
            long end = Math.min(day.getTimeInMillis(), now);
            if (end <= start) continue;
            out.put(readDay(manager, packages, excluded, labels, start, end, end == now, zone));
        }

        JSObject result = new JSObject();
        result.put("days", out);
        result.put("timeZone", zone.getID());
        result.put("readAt", now);
        return result;
    }

    private JSObject readDay(
        UsageStatsManager manager,
        PackageManager packages,
        Set<String> excluded,
        Map<String, String> labels,
        long start,
        long end,
        boolean isToday,
        TimeZone zone
    ) {
        Map<String, Long> totals = new HashMap<>();
        Map<String, Long> lastUsed = new HashMap<>();
        Map<String, Integer> launches = new HashMap<>();
        // Open foreground sessions, keyed by package/activity.
        Map<String, Long> open = new HashMap<>();
        Set<String> seenAny = new HashSet<>();
        int unlocks = 0;
        int eventCount = 0;
        String lastForeground = null;

        UsageEvents events = manager.queryEvents(start, end);
        UsageEvents.Event event = new UsageEvents.Event();
        while (events != null && events.hasNextEvent()) {
            events.getNextEvent(event);
            eventCount++;
            int type = event.getEventType();
            long at = event.getTimeStamp();
            String pkg = event.getPackageName();
            String key = pkg + "/" + event.getClassName();

            if (type == KEYGUARD_HIDDEN) {
                unlocks++;
                continue;
            }
            if (type == SCREEN_NON_INTERACTIVE) {
                // Screen off ends every session.
                for (Map.Entry<String, Long> session : open.entrySet()) {
                    String owner = session.getKey().substring(0, session.getKey().indexOf('/'));
                    add(totals, owner, at - session.getValue());
                    lastUsed.put(owner, at);
                }
                open.clear();
                lastForeground = null;
                continue;
            }
            if (pkg == null || excluded.contains(pkg)) continue;

            if (type == RESUMED) {
                if (!open.containsKey(key)) open.put(key, at);
                if (!pkg.equals(lastForeground)) launches.put(pkg, launches.getOrDefault(pkg, 0) + 1);
                lastForeground = pkg;
                seenAny.add(pkg);
            } else if (type == PAUSED || type == ACTIVITY_STOPPED) {
                Long began = open.remove(key);
                if (began != null) {
                    add(totals, pkg, at - began);
                } else if (!seenAny.contains(pkg) && type == PAUSED) {
                    // In the foreground since before midnight: count from midnight.
                    add(totals, pkg, at - start);
                }
                seenAny.add(pkg);
                lastUsed.put(pkg, at);
            }
        }
        // Still in the foreground at the end of the window (only true today).
        if (isToday) {
            for (Map.Entry<String, Long> session : open.entrySet()) {
                String owner = session.getKey().substring(0, session.getKey().indexOf('/'));
                add(totals, owner, end - session.getValue());
                lastUsed.put(owner, end);
            }
        }

        String method = "events";
        if (eventCount == 0) {
            // No events kept for this day: fall back to the system's daily totals.
            method = "daily-totals";
            List<UsageStats> stats = manager.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, start, end);
            if (stats != null) {
                for (UsageStats stat : stats) {
                    String pkg = stat.getPackageName();
                    if (excluded.contains(pkg)) continue;
                    if (stat.getLastTimeUsed() < start) continue;
                    add(totals, pkg, stat.getTotalTimeInForeground());
                    lastUsed.put(pkg, Math.max(lastUsed.getOrDefault(pkg, 0L), stat.getLastTimeUsed()));
                }
            }
        }

        long window = end - start;
        List<Map.Entry<String, Long>> sorted = new ArrayList<>(totals.entrySet());
        sorted.sort((a, b) -> Long.compare(b.getValue(), a.getValue()));
        JSArray apps = new JSArray();
        long total = 0;
        int listed = 0;
        for (Map.Entry<String, Long> entry : sorted) {
            long ms = Math.min(entry.getValue(), window);
            if (ms <= 0) continue;
            total += ms;
            if (ms < MIN_APP_MS || listed >= MAX_APPS_PER_DAY) continue;
            listed++;
            JSObject app = new JSObject();
            app.put("package", entry.getKey());
            app.put("label", labelFor(packages, labels, entry.getKey()));
            app.put("ms", ms);
            app.put("launches", launches.getOrDefault(entry.getKey(), 0));
            Long last = lastUsed.get(entry.getKey());
            if (last != null) app.put("lastUsed", last);
            apps.put(app);
        }

        Calendar local = Calendar.getInstance(zone);
        local.setTimeInMillis(start);
        JSObject day = new JSObject();
        day.put("day", String.format(Locale.ROOT, "%04d-%02d-%02d",
            local.get(Calendar.YEAR), local.get(Calendar.MONTH) + 1, local.get(Calendar.DAY_OF_MONTH)));
        day.put("start", start);
        day.put("end", end);
        day.put("complete", !isToday);
        // Overlapping apps (split screen) can exceed wall-clock time; cap it.
        day.put("totalMs", Math.min(total, window));
        day.put("unlocks", unlocks);
        day.put("method", method);
        day.put("apps", apps);
        return day;
    }

    private static void add(Map<String, Long> totals, String pkg, long ms) {
        if (ms <= 0) return;
        totals.put(pkg, totals.getOrDefault(pkg, 0L) + ms);
    }

    /** The home screen and system interface are not "using an app". */
    private Set<String> excludedPackages(PackageManager packages) {
        Set<String> excluded = new HashSet<>();
        excluded.add("com.android.systemui");
        excluded.add("android");
        // Apps with an icon in the app drawer are apps, even if they can also
        // act as a home screen (Settings has a fallback home for first boot).
        Intent drawer = new Intent(Intent.ACTION_MAIN);
        drawer.addCategory(Intent.CATEGORY_LAUNCHER);
        Set<String> launchable = new HashSet<>();
        for (ResolveInfo info : packages.queryIntentActivities(drawer, 0)) {
            if (info.activityInfo != null) launchable.add(info.activityInfo.packageName);
        }
        Intent home = new Intent(Intent.ACTION_MAIN);
        home.addCategory(Intent.CATEGORY_HOME);
        for (ResolveInfo info : packages.queryIntentActivities(home, 0)) {
            if (info.activityInfo == null) continue;
            String pkg = info.activityInfo.packageName;
            if (!launchable.contains(pkg)) excluded.add(pkg);
        }
        // The current home screen, whatever else it offers.
        ResolveInfo current = packages.resolveActivity(home, PackageManager.MATCH_DEFAULT_ONLY);
        if (current != null && current.activityInfo != null && !"com.android.settings".equals(current.activityInfo.packageName)) {
            excluded.add(current.activityInfo.packageName);
        }
        return excluded;
    }

    private static String labelFor(PackageManager packages, Map<String, String> cache, String pkg) {
        String cached = cache.get(pkg);
        if (cached != null) return cached;
        String label = pkg;
        try {
            ApplicationInfo info = packages.getApplicationInfo(pkg, 0);
            CharSequence text = packages.getApplicationLabel(info);
            if (text != null && text.length() > 0) label = text.toString();
        } catch (PackageManager.NameNotFoundException ignored) {
            // Uninstalled since, or not visible to this app: keep the package name.
        }
        cache.put(pkg, label);
        return label;
    }
}
