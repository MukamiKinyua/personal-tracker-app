package com.glorymukami.tracker;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.provider.Settings;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CalendarContract;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.HashSet;
import java.util.Set;
import java.util.TimeZone;

/**
 * The phone's own calendars, read through CalendarContract.
 *
 * Read only: the app asks for READ_CALENDAR and never writes. The permission
 * is asked when the person presses Connect, never at start-up, and they can
 * take it back in Settings at any time (status() then reports it).
 *
 * Events come from the Instances table, so a repeating event arrives as one
 * row per occurrence with its own begin time, and an exception to the series
 * (a moved or cancelled meeting) is already applied by the system.
 */
@CapacitorPlugin(
    name = "DeviceCalendar",
    permissions = { @Permission(alias = "calendar", strings = { Manifest.permission.READ_CALENDAR }) }
)
public class DeviceCalendarPlugin extends Plugin {

    private static final long DAY_MS = 24L * 60 * 60 * 1000;
    private static final int MAX_DAYS = 400;
    private static final int MAX_EVENTS = 3000;

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", true);
        PermissionState state = getPermissionState("calendar");
        result.put("granted", state == PermissionState.GRANTED);
        // "denied" means Android will not show the prompt again (asked and refused before);
        // only the app's settings page can turn it on then.
        result.put("state", state.toString());
        call.resolve(result);
    }

    /** Opens this app's page in Android's settings, where Permissions > Calendar can be switched on. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    /** Shows Android's own permission prompt. The answer comes back in status form. */
    @PluginMethod
    public void requestAccess(PluginCall call) {
        if (getPermissionState("calendar") == PermissionState.GRANTED) {
            status(call);
            return;
        }
        requestPermissionForAlias("calendar", call, "afterRequest");
    }

    @PermissionCallback
    private void afterRequest(PluginCall call) {
        status(call);
    }

    /** The calendars on this phone: one per account calendar the system syncs or holds. */
    @PluginMethod
    public void calendars(PluginCall call) {
        if (getPermissionState("calendar") != PermissionState.GRANTED) {
            call.reject("Calendar access is off", "NOT_GRANTED");
            return;
        }
        String[] projection = {
            CalendarContract.Calendars._ID,
            CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
            CalendarContract.Calendars.ACCOUNT_NAME,
            CalendarContract.Calendars.ACCOUNT_TYPE,
            CalendarContract.Calendars.CALENDAR_COLOR,
            CalendarContract.Calendars.VISIBLE,
            CalendarContract.Calendars.IS_PRIMARY,
        };
        JSArray list = new JSArray();
        ContentResolver resolver = getContext().getContentResolver();
        try (Cursor cursor = resolver.query(CalendarContract.Calendars.CONTENT_URI, projection, null, null, null)) {
            while (cursor != null && cursor.moveToNext()) {
                JSObject calendar = new JSObject();
                calendar.put("id", String.valueOf(cursor.getLong(0)));
                calendar.put("name", text(cursor, 1));
                calendar.put("account", text(cursor, 2));
                calendar.put("accountType", text(cursor, 3));
                calendar.put("color", String.format("#%06X", 0xFFFFFF & cursor.getInt(4)));
                calendar.put("visible", cursor.getInt(5) == 1);
                calendar.put("primary", !cursor.isNull(6) && cursor.getInt(6) == 1);
                list.put(calendar);
            }
        } catch (SecurityException error) {
            call.reject("Calendar access is off", "NOT_GRANTED");
            return;
        }
        JSObject result = new JSObject();
        result.put("calendars", list);
        call.resolve(result);
    }

    /**
     * Occurrences between `from` and `to` (milliseconds) in the chosen
     * calendars. Declined invitations and cancelled occurrences are left out.
     */
    @PluginMethod
    public void query(PluginCall call) {
        if (getPermissionState("calendar") != PermissionState.GRANTED) {
            call.reject("Calendar access is off", "NOT_GRANTED");
            return;
        }
        Long fromValue = call.getLong("from");
        Long toValue = call.getLong("to");
        if (fromValue == null || toValue == null || toValue <= fromValue) {
            call.reject("from and to are needed");
            return;
        }
        long from = fromValue;
        long to = Math.min(toValue, from + MAX_DAYS * DAY_MS);
        Set<String> wanted = new HashSet<>();
        JSArray ids = call.getArray("calendarIds");
        if (ids != null) {
            for (int i = 0; i < ids.length(); i++) {
                String id = ids.optString(i, null);
                if (id != null) wanted.add(id);
            }
        }

        Uri.Builder builder = CalendarContract.Instances.CONTENT_URI.buildUpon();
        ContentUris.appendId(builder, from);
        ContentUris.appendId(builder, to);
        String[] projection = {
            CalendarContract.Instances.EVENT_ID,
            CalendarContract.Instances.BEGIN,
            CalendarContract.Instances.END,
            CalendarContract.Instances.TITLE,
            CalendarContract.Instances.EVENT_LOCATION,
            CalendarContract.Instances.ALL_DAY,
            CalendarContract.Instances.CALENDAR_ID,
            CalendarContract.Instances.CALENDAR_DISPLAY_NAME,
            CalendarContract.Instances.DISPLAY_COLOR,
            CalendarContract.Instances.EVENT_TIMEZONE,
            CalendarContract.Instances.STATUS,
            CalendarContract.Instances.SELF_ATTENDEE_STATUS,
        };
        JSArray events = new JSArray();
        boolean truncated = false;
        ContentResolver resolver = getContext().getContentResolver();
        try (Cursor cursor = resolver.query(builder.build(), projection, null, null, CalendarContract.Instances.BEGIN + " ASC")) {
            while (cursor != null && cursor.moveToNext()) {
                String calendarId = String.valueOf(cursor.getLong(6));
                if (!wanted.isEmpty() && !wanted.contains(calendarId)) continue;
                if (!cursor.isNull(10) && cursor.getInt(10) == CalendarContract.Instances.STATUS_CANCELED) continue;
                if (!cursor.isNull(11) && cursor.getInt(11) == CalendarContract.Attendees.ATTENDEE_STATUS_DECLINED) continue;
                if (events.length() >= MAX_EVENTS) {
                    truncated = true;
                    break;
                }
                JSObject event = new JSObject();
                event.put("eventId", String.valueOf(cursor.getLong(0)));
                event.put("begin", cursor.getLong(1));
                event.put("end", cursor.isNull(2) ? cursor.getLong(1) : cursor.getLong(2));
                event.put("title", text(cursor, 3));
                event.put("location", text(cursor, 4));
                event.put("allDay", cursor.getInt(5) == 1);
                event.put("calendarId", calendarId);
                event.put("calendarName", text(cursor, 7));
                event.put("color", cursor.isNull(8) ? "" : String.format("#%06X", 0xFFFFFF & cursor.getInt(8)));
                event.put("eventTimeZone", text(cursor, 9));
                events.put(event);
            }
        } catch (SecurityException error) {
            call.reject("Calendar access is off", "NOT_GRANTED");
            return;
        }
        JSObject result = new JSObject();
        result.put("events", events);
        result.put("from", from);
        result.put("to", to);
        result.put("timeZone", TimeZone.getDefault().getID());
        result.put("truncated", truncated);
        call.resolve(result);
    }

    private static String text(Cursor cursor, int index) {
        String value = cursor.isNull(index) ? null : cursor.getString(index);
        return value == null ? "" : value;
    }
}
