package app.dual.remote;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import org.json.JSONArray;
import org.json.JSONObject;

import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * While Dual's agents work: an ongoing "Live Update" notification, shown on Android 16 as a chip in the
 * status bar ("Working"), like a call or a screen recording. When a chat finishes: a "Done" notification.
 *
 * The page reports its state through {@link #report}. As a foreground service it also keeps the app
 * (and so the page's live connection to Dual) running while the phone is locked or another app is open.
 */
public class LiveService extends Service {
    static final String CH_WORK = "work", CH_DONE = "done";
    static final int ID_WORK = 1;
    public static final String EXTRA_OPEN = "open";

    /** id -> title of the chats running now */
    static final Map<String, String> running = new LinkedHashMap<>();
    static final Map<String, String[]> recent = new LinkedHashMap<>(); // id -> {title, preview}
    static long since = 0;
    public static boolean appVisible = false;
    private static boolean serviceUp = false;

    /** Called (on the main thread) with the page's JSON: {running:[{id,title}], recent:[{id,title,preview}]}. */
    static void report(Context ctx, String json) {
        Map<String, String> now = new LinkedHashMap<>();
        try {
            JSONObject o = new JSONObject(json);
            JSONArray r = o.optJSONArray("running");
            for (int i = 0; r != null && i < r.length(); i++) now.put(r.getJSONObject(i).getString("id"), r.getJSONObject(i).optString("title", "Chat"));
            JSONArray rc = o.optJSONArray("recent");
            recent.clear();
            for (int i = 0; rc != null && i < rc.length(); i++) {
                JSONObject s = rc.getJSONObject(i);
                recent.put(s.getString("id"), new String[] { s.optString("title", "Chat"), s.optString("preview", "") });
            }
        } catch (Exception e) { return; }
        apply(ctx, now);
    }

    /** Dual's own session list (from its API or event stream): [{id,title,running,preview}]. */
    public static void fromSessions(Context ctx, JSONArray list) {
        Map<String, String> now = new LinkedHashMap<>();
        recent.clear();
        for (int i = 0; i < list.length(); i++) {
            JSONObject s = list.optJSONObject(i);
            if (s == null) continue;
            String id = s.optString("id"), title = s.optString("title", "");
            if (title.isEmpty()) title = "New session";
            if (s.optBoolean("running")) now.put(id, title);
            if (i < 30) recent.put(id, new String[] { title, s.optString("preview", "") });
        }
        apply(ctx, now);
    }

    private static void apply(Context ctx, Map<String, String> now) {

        channels(ctx);
        // finished since last time
        for (Map.Entry<String, String> e : running.entrySet()) {
            if (!now.containsKey(e.getKey()) && !appVisible) done(ctx, e.getKey(), e.getValue());
        }
        boolean was = !running.isEmpty();
        running.clear(); running.putAll(now);
        if (!running.isEmpty()) {
            if (!was) since = System.currentTimeMillis();
            if (!serviceUp) {
                try {
                    ctx.startForegroundService(new Intent(ctx, LiveService.class));
                    serviceUp = true;
                } catch (Exception notAllowedNow) {
                    // Android only lets a visible app start this; fall back to a plain notification
                    nm(ctx).notify(ID_WORK, working(ctx));
                }
            } else {
                nm(ctx).notify(ID_WORK, working(ctx));
            }
        } else {
            nm(ctx).cancel(ID_WORK);
            ctx.stopService(new Intent(ctx, LiveService.class)); // safe if it isn't running
            serviceUp = false;
        }
    }

    // ---------- listening to Dual directly
    // The page inside the app is paused by Android while the app is in the background, so it can't be
    // trusted to say "done". While the chip shows, this service follows Dual's own event stream.

    private volatile boolean watching = false;
    private Thread watcher;
    private HttpURLConnection stream;

    private void startWatching() {
        if (watching) return;
        String link = getSharedPreferences("dual", MODE_PRIVATE).getString("url", null);
        if (link == null) return;
        Uri u = Uri.parse(link);
        final String origin = u.getScheme() + "://" + u.getAuthority();
        String frag = u.getFragment() == null ? "" : u.getFragment();
        final String key = frag.startsWith("t=") ? frag.substring(2) : "";
        if (!key.matches("[0-9a-f]{48}")) return;
        watching = true;
        final Handler main = new Handler(Looper.getMainLooper());
        watcher = new Thread(() -> {
            int wait = 1000;
            while (watching) {
                try {
                    // the current state first (a change may have happened while we weren't listening)
                    JSONArray list = new JSONObject(post(origin + "/api/init", key)).getJSONArray("sessions");
                    main.post(() -> fromSessions(this, list));
                    HttpURLConnection c = (HttpURLConnection) new URL(origin + "/api/events?t=" + key).openConnection();
                    c.setConnectTimeout(10000);
                    c.setReadTimeout(60000); // Dual pings every 20 s
                    stream = c;
                    BufferedReader in = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8));
                    wait = 1000;
                    String line;
                    while (watching && (line = in.readLine()) != null) {
                        if (!line.startsWith("data:") || !line.contains("\"type\":\"sessions\"")) continue;
                        JSONObject ev = new JSONObject(line.substring(5).trim());
                        JSONArray ss = ev.optJSONArray("sessions");
                        if (ss != null) main.post(() -> fromSessions(this, ss));
                    }
                } catch (Exception e) {
                    // PC asleep, Wi-Fi dropped...: try again
                } finally {
                    try { if (stream != null) stream.disconnect(); } catch (Exception ignored) {}
                }
                if (!watching) break;
                try { Thread.sleep(wait); } catch (InterruptedException ie) { break; }
                wait = Math.min(wait * 2, 15000);
            }
        }, "dual-watch");
        watcher.setDaemon(true);
        watcher.start();
    }

    private void stopWatching() {
        watching = false;
        try { if (stream != null) stream.disconnect(); } catch (Exception ignored) {}
        if (watcher != null) watcher.interrupt();
    }

    private static String post(String url, String key) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(10000); c.setReadTimeout(15000);
            c.setRequestMethod("POST"); c.setDoOutput(true);
            c.setRequestProperty("X-Dual-Token", key);
            c.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = c.getOutputStream()) { o.write("[]".getBytes(StandardCharsets.UTF_8)); }
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            StringBuilder sb = new StringBuilder();
            try (BufferedReader in = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) { String l; while ((l = in.readLine()) != null) sb.append(l); }
            return sb.toString();
        } finally { c.disconnect(); }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification n = working(this);
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(ID_WORK, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(ID_WORK, n);
        } catch (Exception e) {
            serviceUp = false;
            stopSelf();
            return START_NOT_STICKY;
        }
        if (running.isEmpty()) { stopSelf(); return START_NOT_STICKY; }
        startWatching();
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        serviceUp = false;
        stopWatching();
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    // ---------- notifications

    public static NotificationManager nm(Context c) { return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); }

    static void channels(Context c) {
        NotificationManager m = nm(c);
        if (m.getNotificationChannel(CH_WORK) == null) {
            NotificationChannel w = new NotificationChannel(CH_WORK, "Agents working", NotificationManager.IMPORTANCE_DEFAULT);
            w.setDescription("Shows while Claude or Codex is working, with a chip in the status bar.");
            w.setSound(null, null);
            w.enableVibration(false);
            w.setShowBadge(false);
            m.createNotificationChannel(w);
        }
        if (m.getNotificationChannel(CH_DONE) == null) {
            NotificationChannel d = new NotificationChannel(CH_DONE, "Agents finished", NotificationManager.IMPORTANCE_HIGH);
            d.setDescription("When Claude or Codex finishes a chat.");
            m.createNotificationChannel(d);
        }
    }

    static PendingIntent openApp(Context c, String chatId, int req) {
        Intent i = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (chatId != null) i.putExtra(EXTRA_OPEN, chatId);
        return PendingIntent.getActivity(c, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static Notification working(Context c) {
        String first = running.isEmpty() ? null : running.keySet().iterator().next();
        String title = running.size() <= 1
                ? (first == null ? "Working" : running.get(first))
                : running.size() + " chats working";
        String text = running.size() <= 1 ? "Claude and Codex are working…" : String.join(" · ", running.values());
        Notification.Builder b = new Notification.Builder(c, CH_WORK)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(true)
                .setWhen(since > 0 ? since : System.currentTimeMillis())
                .setUsesChronometer(true)
                .setProgress(0, 0, true)
                .setCategory(Notification.CATEGORY_PROGRESS)
                .setContentIntent(openApp(c, first, 1));
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        // Android 16 "Live Updates": promoted to a status-bar chip. Called by name so the app still
        // builds against older SDKs and runs on older phones.
        if (Build.VERSION.SDK_INT >= 36) {
            call(b, "setRequestPromotedOngoing", boolean.class, true);
            call(b, "setShortCriticalText", String.class, "Working");
        }
        return b.build();
    }

    static void done(Context c, String id, String fallbackTitle) {
        String[] info = recent.get(id);
        String title = info != null ? info[0] : fallbackTitle;
        String preview = info != null && !info[1].isEmpty() ? info[1] : "Tap to see the result.";
        Notification n = new Notification.Builder(c, CH_DONE)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle("Done: " + title)
                .setContentText(preview)
                .setStyle(new Notification.BigTextStyle().bigText(preview))
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_STATUS)
                .setContentIntent(openApp(c, id, id.hashCode()))
                .build();
        nm(c).notify(100 + (id.hashCode() & 0xffff), n);
    }

    private static void call(Object target, String name, Class<?> type, Object arg) {
        try {
            Method m = target.getClass().getMethod(name, type);
            m.invoke(target, arg);
        } catch (Exception ignored) { /* not on this Android version */ }
    }
}
