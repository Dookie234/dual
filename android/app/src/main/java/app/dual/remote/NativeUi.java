package app.dual.remote;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.StyleSpan;
import android.text.style.TypefaceSpan;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.InputMethodManager;
import android.widget.AbsListView;
import android.widget.BaseAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.PopupMenu;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Experimental: Dual with the phone's own views instead of the web page. Talks to Dual's API directly
 * (the same calls the page makes) and follows its event stream for live updates.
 */
public class NativeUi extends FrameLayout {
    interface Host { void classicView(); }

    static final int BG = Color.parseColor("#111111"), SURFACE = Color.parseColor("#1A1A1A"), FIELD = Color.parseColor("#1F1F1F"),
            BORDER = Color.parseColor("#2C2C2C"), TEXT = Color.parseColor("#EDEDED"), TEXT2 = Color.parseColor("#9A9A9A"),
            TEXT3 = Color.parseColor("#666666"), GREEN = Color.parseColor("#3DDC84");

    private final Activity act;
    private final Host host;
    private final String origin, key;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newFixedThreadPool(3);
    private volatile boolean alive = true;
    private HttpURLConnection stream;

    // state
    private final List<JSONObject> sessions = new ArrayList<>();
    private final List<JSONObject> messages = new ArrayList<>();
    private String openId = null;
    private boolean openRunning = false;
    private String target = "both";

    // views
    private ListView chatList, msgList;
    private BaseAdapter chatAdapter, msgAdapter;
    private View listScreen, chatScreen;
    private TextView chatTitle, empty;
    private Button stopBtn, sendBtn;
    private EditText input;
    private final Button[] targetBtns = new Button[3];

    NativeUi(Activity act, String link, Host host) {
        super(act);
        this.act = act;
        this.host = host;
        Uri u = Uri.parse(link);
        origin = u.getScheme() + "://" + u.getAuthority();
        String f = u.getFragment() == null ? "" : u.getFragment();
        key = f.startsWith("t=") ? f.substring(2) : "";
        setBackgroundColor(BG);
        listScreen = buildList();
        chatScreen = buildChat();
        addView(listScreen, full());
        addView(chatScreen, full());
        chatScreen.setVisibility(GONE);
        loadSessions();
        follow();
    }

    void destroy() {
        alive = false;
        try { if (stream != null) stream.disconnect(); } catch (Exception ignored) {}
        io.shutdownNow();
    }

    /** Back: chat → list. Returns false when there's nothing to go back to. */
    boolean back() {
        if (chatScreen.getVisibility() == VISIBLE) { closeChat(); return true; }
        return false;
    }

    // ---------- screens

    private View buildList() {
        LinearLayout col = new LinearLayout(act);
        col.setOrientation(LinearLayout.VERTICAL);
        LinearLayout bar = bar();
        TextView t = text("Dual", 20, TEXT); t.setTypeface(Typeface.DEFAULT_BOLD);
        bar.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button add = pill("New chat", true);
        add.setOnClickListener(v -> newChat());
        bar.addView(add);
        Button more = pill("⋯", false);
        more.setOnClickListener(this::menu);
        LinearLayout.LayoutParams mp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        mp.leftMargin = dp(8);
        bar.addView(more, mp);
        col.addView(bar);
        TextView badge = text("Experimental native view", 12, TEXT3);
        badge.setPadding(dp(18), 0, dp(18), dp(8));
        col.addView(badge);

        chatList = new ListView(act);
        chatList.setDivider(null);
        chatList.setSelector(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT));
        chatAdapter = new BaseAdapter() {
            public int getCount() { return sessions.size(); }
            public Object getItem(int i) { return sessions.get(i); }
            public long getItemId(int i) { return i; }
            public View getView(int i, View cv, ViewGroup parent) {
                JSONObject s = sessions.get(i);
                LinearLayout row = new LinearLayout(act);
                row.setOrientation(LinearLayout.VERTICAL);
                row.setPadding(dp(18), dp(12), dp(18), dp(12));
                LinearLayout top = new LinearLayout(act);
                top.setGravity(Gravity.CENTER_VERTICAL);
                TextView title = text(s.optString("title", "New session"), 16, TEXT);
                title.setSingleLine(true);
                title.setEllipsize(android.text.TextUtils.TruncateAt.END);
                top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
                if (s.optBoolean("running")) { TextView w = text("● Working", 12, GREEN); w.setPadding(dp(8), 0, 0, 0); top.addView(w); }
                row.addView(top);
                String p = s.optString("preview", "");
                if (!p.isEmpty()) { TextView pv = text(p.replaceAll("\\s+", " "), 13, TEXT2); pv.setMaxLines(2); pv.setEllipsize(android.text.TextUtils.TruncateAt.END); pv.setPadding(0, dp(3), 0, 0); row.addView(pv); }
                return row;
            }
        };
        chatList.setAdapter(chatAdapter);
        chatList.setOnItemClickListener((p, v, i, id) -> openChat(sessions.get(i).optString("id")));
        empty = text("Loading your chats…", 14, TEXT2);
        empty.setGravity(Gravity.CENTER);
        empty.setPadding(dp(24), dp(40), dp(24), dp(24));
        col.addView(empty);
        col.addView(chatList, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        return col;
    }

    private View buildChat() {
        LinearLayout col = new LinearLayout(act);
        col.setOrientation(LinearLayout.VERTICAL);
        LinearLayout bar = bar();
        Button back = pill("‹", false);
        back.setTextSize(22);
        back.setOnClickListener(v -> closeChat());
        bar.addView(back);
        chatTitle = text("", 17, TEXT);
        chatTitle.setTypeface(Typeface.DEFAULT_BOLD);
        chatTitle.setSingleLine(true);
        chatTitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        chatTitle.setPadding(dp(10), 0, dp(10), 0);
        bar.addView(chatTitle, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        stopBtn = pill("Stop", false);
        stopBtn.setOnClickListener(v -> { if (openId != null) call("stop", new JSONArray().put(openId), null); });
        bar.addView(stopBtn);
        col.addView(bar);

        msgList = new ListView(act);
        msgList.setDivider(null);
        msgList.setSelector(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT));
        msgList.setTranscriptMode(AbsListView.TRANSCRIPT_MODE_NORMAL);
        msgList.setStackFromBottom(true);
        msgAdapter = new BaseAdapter() {
            public int getCount() { return messages.size(); }
            public Object getItem(int i) { return messages.get(i); }
            public long getItemId(int i) { return i; }
            public View getView(int i, View cv, ViewGroup parent) { return messageView(messages.get(i)); }
        };
        msgList.setAdapter(msgAdapter);
        // scrolling up through the chat closes the keyboard
        msgList.setOnScrollListener(new AbsListView.OnScrollListener() {
            public void onScrollStateChanged(AbsListView v, int state) { if (state == SCROLL_STATE_TOUCH_SCROLL) hideKeyboard(); }
            public void onScroll(AbsListView v, int a, int b, int c) {}
        });
        col.addView(msgList, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));

        // composer
        LinearLayout comp = new LinearLayout(act);
        comp.setOrientation(LinearLayout.VERTICAL);
        comp.setPadding(dp(12), dp(10), dp(12), dp(12));
        comp.setBackground(rounded(SURFACE, BORDER, 22));
        input = new EditText(act);
        input.setHint("Ask or instruct the agents");
        input.setHintTextColor(TEXT3);
        input.setTextColor(TEXT);
        input.setTextSize(16);
        input.setBackground(null);
        input.setMaxLines(6);
        input.setPadding(dp(6), dp(4), dp(6), dp(4));
        comp.addView(input);
        LinearLayout row = new LinearLayout(act);
        row.setGravity(Gravity.CENTER_VERTICAL);
        String[][] t = { { "both", "Both" }, { "claude", "Claude" }, { "codex", "Codex" } };
        for (int i = 0; i < 3; i++) {
            final String id = t[i][0];
            Button b = pill(t[i][1], false);
            b.setOnClickListener(v -> { target = id; paintTargets(); });
            targetBtns[i] = b;
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.rightMargin = dp(6);
            row.addView(b, lp);
        }
        row.addView(new View(act), new LinearLayout.LayoutParams(0, 1, 1));
        sendBtn = pill("Send", true);
        sendBtn.setOnClickListener(v -> send());
        row.addView(sendBtn);
        comp.addView(row);
        LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cp.setMargins(dp(10), dp(4), dp(10), dp(10));
        col.addView(comp, cp);
        paintTargets();
        return col;
    }

    private View messageView(JSONObject m) {
        String role = m.optString("role");
        boolean user = "user".equals(role);
        LinearLayout box = new LinearLayout(act);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(16), dp(10), dp(16), dp(10));
        String who = user ? (m.optJSONObject("remote") != null ? "Friend" : "You")
                : ("claude".equals(role) ? "Claude" : "codex".equals(role) ? "Codex" : role);
        if (m.optJSONObject("remote") != null && !user) who = "Friend's " + who;
        String kind = m.optString("kind", "");
        if ("ask".equals(kind)) who = who + " asked your friend's agent";
        TextView name = text(who, 13, user ? TEXT2 : TEXT);
        name.setTypeface(Typeface.DEFAULT_BOLD);
        String model = m.optString("model", "");
        if (!user && !model.isEmpty()) name.append("  ·  " + model);
        box.addView(name);
        String body = m.optString("text", "");
        String status = m.optString("status", "");
        if (body.isEmpty()) body = "running".equals(status) ? "Working…" : "error".equals(status) ? ("Error: " + m.optString("error", "")) : "";
        TextView tv = new TextView(act);
        tv.setText(markdown(body));
        tv.setTextColor("running".equals(status) && m.optString("text", "").isEmpty() ? TEXT2 : TEXT);
        tv.setTextSize(15.5f);
        tv.setLineSpacing(0, 1.25f);
        tv.setTextIsSelectable(true);
        if (user) {
            tv.setBackground(rounded(FIELD, 0, 16));
            tv.setPadding(dp(12), dp(9), dp(12), dp(9));
        }
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(5);
        box.addView(tv, lp);
        return box;
    }

    /** Light Markdown: **bold**, `code`, # headings, - bullets. */
    static CharSequence markdown(String s) {
        String t = s.replaceAll("(?m)^#{1,6}\\s+", "").replaceAll("(?m)^\\s*[-*]\\s+", "• ").replaceAll("```[a-zA-Z0-9_-]*\\n?", "");
        SpannableStringBuilder b = new SpannableStringBuilder();
        Matcher mt = Pattern.compile("\\*\\*(.+?)\\*\\*|`([^`]+)`|\\[([^\\]]+)\\]\\([^)]+\\)").matcher(t);
        int last = 0;
        while (mt.find()) {
            b.append(t, last, mt.start());
            int at = b.length();
            if (mt.group(1) != null) { b.append(mt.group(1)); b.setSpan(new StyleSpan(Typeface.BOLD), at, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE); }
            else if (mt.group(2) != null) { b.append(mt.group(2)); b.setSpan(new TypefaceSpan("monospace"), at, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE); }
            else { b.append(mt.group(3)); }
            last = mt.end();
        }
        b.append(t.substring(last));
        return b;
    }

    // ---------- actions

    private void menu(View anchor) {
        PopupMenu pm = new PopupMenu(act, anchor);
        pm.getMenu().add("Back to the classic view");
        pm.getMenu().add("Refresh");
        pm.setOnMenuItemClickListener(it -> {
            if (it.getTitle().toString().startsWith("Back")) host.classicView(); else loadSessions();
            return true;
        });
        pm.show();
    }

    private void newChat() {
        call("create", new JSONArray(), r -> { if (r instanceof JSONObject) openChat(((JSONObject) r).optString("id")); });
    }

    private void openChat(String id) {
        openId = id;
        messages.clear();
        msgAdapter.notifyDataSetChanged();
        chatTitle.setText("");
        listScreen.setVisibility(GONE);
        chatScreen.setVisibility(VISIBLE);
        call("session", new JSONArray().put(id), r -> {
            if (!(r instanceof JSONObject) || !id.equals(openId)) return;
            JSONObject s = (JSONObject) r;
            chatTitle.setText(s.optString("title", "New session"));
            openRunning = s.optBoolean("running");
            String t = s.optString("target", "both");
            if (!t.isEmpty()) { target = t; paintTargets(); }
            JSONArray ms = s.optJSONArray("messages");
            messages.clear();
            for (int i = 0; ms != null && i < ms.length(); i++) if (shown(ms.optJSONObject(i))) messages.add(ms.optJSONObject(i));
            msgAdapter.notifyDataSetChanged();
            msgList.setSelection(messages.size() - 1);
            paintRunning();
        });
    }

    private void closeChat() {
        hideKeyboard();
        openId = null;
        chatScreen.setVisibility(GONE);
        listScreen.setVisibility(VISIBLE);
        chatAdapter.notifyDataSetChanged();
    }

    private void send() {
        String text = input.getText().toString().trim();
        if (text.isEmpty() || openId == null) return;
        JSONObject s = find(openId);
        try {
            JSONObject payload = new JSONObject()
                    .put("text", text).put("target", target).put("attachments", new JSONArray());
            if (s != null && s.has("mode")) payload.put("mode", s.optString("mode"));
            call("send", new JSONArray().put(openId).put(payload), null);
            input.setText("");
        } catch (Exception ignored) {}
    }

    private void loadSessions() {
        call("init", new JSONArray(), r -> { if (r instanceof JSONObject) setSessions(((JSONObject) r).optJSONArray("sessions")); });
    }

    private void setSessions(JSONArray arr) {
        if (arr == null) return;
        sessions.clear();
        for (int i = 0; i < arr.length(); i++) sessions.add(arr.optJSONObject(i));
        chatAdapter.notifyDataSetChanged();
        empty.setVisibility(sessions.isEmpty() ? VISIBLE : GONE);
        empty.setText("No chats yet. Tap New chat.");
        if (openId != null) { JSONObject s = find(openId); if (s != null) { openRunning = s.optBoolean("running"); chatTitle.setText(s.optString("title")); paintRunning(); } }
        LiveService.fromSessions(act, arr); // the status-bar chip
    }

    private JSONObject find(String id) { for (JSONObject s : sessions) if (id.equals(s.optString("id"))) return s; return null; }

    private static boolean shown(JSONObject m) {
        if (m == null) return false;
        String role = m.optString("role");
        return "user".equals(role) || "claude".equals(role) || "codex".equals(role);
    }

    private void onMessage(String sessionId, JSONObject m) {
        if (openId == null || !openId.equals(sessionId) || !shown(m)) return;
        String id = m.optString("id");
        boolean atEnd = msgList.getLastVisiblePosition() >= messages.size() - 2;
        for (int i = 0; i < messages.size(); i++) if (id.equals(messages.get(i).optString("id"))) { messages.set(i, m); msgAdapter.notifyDataSetChanged(); return; }
        messages.add(m);
        msgAdapter.notifyDataSetChanged();
        if (atEnd) msgList.setSelection(messages.size() - 1);
    }

    private void paintTargets() {
        String[] ids = { "both", "claude", "codex" };
        for (int i = 0; i < 3; i++) {
            boolean on = ids[i].equals(target);
            targetBtns[i].setBackground(rounded(on ? Color.WHITE : FIELD, on ? 0 : BORDER, 999));
            targetBtns[i].setTextColor(on ? BG : TEXT2);
        }
    }

    private void paintRunning() { stopBtn.setVisibility(openRunning ? VISIBLE : GONE); }

    private void hideKeyboard() {
        InputMethodManager imm = (InputMethodManager) act.getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) imm.hideSoftInputFromWindow(getWindowToken(), 0);
        input.clearFocus();
    }

    // ---------- network

    interface Done { void got(Object result); }

    private void call(String name, JSONArray args, Done done) {
        io.execute(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(origin + "/api/" + name).openConnection();
                c.setConnectTimeout(10000); c.setReadTimeout(30000);
                c.setRequestMethod("POST"); c.setDoOutput(true);
                c.setRequestProperty("X-Dual-Token", key);
                c.setRequestProperty("Content-Type", "application/json");
                try (OutputStream o = c.getOutputStream()) { o.write(args.toString().getBytes(StandardCharsets.UTF_8)); }
                int code = c.getResponseCode();
                StringBuilder sb = new StringBuilder();
                try (BufferedReader in = new BufferedReader(new InputStreamReader(code < 400 ? c.getInputStream() : c.getErrorStream(), StandardCharsets.UTF_8))) { String l; while ((l = in.readLine()) != null) sb.append(l); }
                c.disconnect();
                String body = sb.toString().trim();
                if (code >= 400) {
                    String msg = code == 401 ? "This phone isn't paired anymore. Scan the QR code again." : body;
                    try { msg = new JSONObject(body).optString("error", msg); } catch (Exception ignored) {}
                    final String m = msg;
                    main.post(() -> Toast.makeText(act, m, Toast.LENGTH_LONG).show());
                    return;
                }
                Object r = body.isEmpty() || body.equals("null") ? null : body.startsWith("[") ? new JSONArray(body) : body.startsWith("{") ? new JSONObject(body) : body;
                if (done != null) main.post(() -> { if (alive) done.got(r); });
            } catch (Exception e) {
                main.post(() -> { if (alive) Toast.makeText(act, "Can't reach Dual on your PC.", Toast.LENGTH_SHORT).show(); });
            }
        });
    }

    /** Dual's event stream: live messages, chat list and running state. */
    private void follow() {
        io.execute(() -> {
            int wait = 1000;
            while (alive) {
                try {
                    HttpURLConnection c = (HttpURLConnection) new URL(origin + "/api/events?t=" + key).openConnection();
                    c.setConnectTimeout(10000); c.setReadTimeout(60000);
                    stream = c;
                    BufferedReader in = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8));
                    wait = 1000;
                    main.post(() -> { if (alive) { loadSessions(); if (openId != null) openChat(openId); } }); // catch up after a reconnect
                    String line;
                    while (alive && (line = in.readLine()) != null) {
                        if (!line.startsWith("data:")) continue;
                        JSONObject ev = new JSONObject(line.substring(5).trim());
                        String type = ev.optString("type");
                        if ("sessions".equals(type)) { JSONArray a = ev.optJSONArray("sessions"); main.post(() -> { if (alive) setSessions(a); }); }
                        else if ("message".equals(type)) { String sid = ev.optString("sessionId"); JSONObject m = ev.optJSONObject("message"); main.post(() -> { if (alive) onMessage(sid, m); }); }
                        else if ("meta".equals(type)) {
                            JSONObject s = ev.optJSONObject("session");
                            if (s != null) main.post(() -> { if (alive && s.optString("id").equals(openId)) { openRunning = s.optBoolean("running"); chatTitle.setText(s.optString("title")); paintRunning(); } });
                        }
                    }
                } catch (Exception ignored) {
                } finally { try { if (stream != null) stream.disconnect(); } catch (Exception ignored) {} }
                if (!alive) break;
                try { Thread.sleep(wait); } catch (InterruptedException ie) { break; }
                wait = Math.min(wait * 2, 15000);
            }
        });
    }

    // ---------- view helpers

    private LayoutParams full() { return new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT); }
    private int dp(float v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()); }
    private LinearLayout bar() {
        LinearLayout b = new LinearLayout(act);
        b.setGravity(Gravity.CENTER_VERTICAL);
        b.setPadding(dp(14), dp(10), dp(14), dp(10));
        return b;
    }
    private TextView text(String s, float sp, int color) {
        TextView t = new TextView(act);
        t.setText(s); t.setTextSize(sp); t.setTextColor(color);
        return t;
    }
    private GradientDrawable rounded(int fill, int stroke, int radius) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill); d.setCornerRadius(dp(radius));
        if (stroke != 0) d.setStroke(dp(1), stroke);
        return d;
    }
    private Button pill(String label, boolean primary) {
        Button b = new Button(act);
        b.setText(label); b.setAllCaps(false); b.setTextSize(14);
        b.setTextColor(primary ? BG : TEXT);
        b.setBackground(rounded(primary ? Color.WHITE : FIELD, primary ? 0 : BORDER, 999));
        b.setMinHeight(0); b.setMinimumHeight(0); b.setMinWidth(0); b.setMinimumWidth(0);
        b.setPadding(dp(14), dp(8), dp(14), dp(8));
        b.setStateListAnimator(null);
        return b;
    }
}
