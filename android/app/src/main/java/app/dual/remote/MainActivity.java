package app.dual.remote;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.app.DownloadManager;
import android.os.Environment;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanner;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;

/**
 * Dual Remote: a remote control for Dual on your PC.
 * Scan the QR code from Dual (Settings > Remote), then Dual's own interface opens here, over Wi-Fi or Tailscale.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "dual";
    private static final int BG = Color.parseColor("#111111");
    private static final int TEXT = Color.parseColor("#EDEDED");
    private static final int TEXT2 = Color.parseColor("#9A9A9A");

    private WebView web;
    private String pendingOpen; // a chat to open, from a tapped notification
    private ValueCallback<Uri[]> filePick; // the page is waiting for files the user picks
    private static final int PICK = 7;
    private FrameLayout root;
    private boolean pageFailed;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        // Android 15+ draws apps edge to edge: keep Dual clear of the status bar, the navigation bar,
        // camera cutouts and the keyboard.
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
                return WindowInsets.CONSUMED;
            }
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        setContentView(root);
        String url = savedUrl();
        if (url == null) showSetup(null); else if (prefs().getBoolean("native", false)) showNative(url); else openDual(url);
        pendingOpen = getIntent() == null ? null : getIntent().getStringExtra(LiveService.EXTRA_OPEN);
        // notifications: the status-bar chip while agents work, and "done" when they finish
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 1);
        }
    }

    private SharedPreferences prefs() { return getSharedPreferences(PREFS, MODE_PRIVATE); }
    private String savedUrl() { return prefs().getString("url", null); }

    /** Only links made by Dual: http://<address>:<port>/#t=<48 hex characters>. */
    static boolean validLink(String s) {
        if (s == null) return false;
        return s.trim().matches("^http://[0-9A-Za-z.\\-\\[\\]:]+:\\d{2,5}/#t=[0-9a-f]{48}$");
    }

    // ---------- setup screen

    private void showSetup(String error) {
        dropNative();
        if (web != null) { root.removeView(web); web.destroy(); web = null; }
        root.removeAllViews();
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(28), dp(28), dp(28), dp(28));
        col.setGravity(Gravity.CENTER_VERTICAL);

        TextView title = text("Dual Remote", 28, TEXT);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);
        TextView body = text("Control Dual on your PC from here.\n\n"
                + "1. Connect this phone to the same Wi-Fi as the PC (or turn on Tailscale).\n"
                + "2. On the PC, open Dual → Settings → Remote → Show QR code.\n"
                + "3. Scan it.", 15, TEXT2);
        body.setLineSpacing(0, 1.25f);
        col.addView(body, margins(0, dp(12), 0, dp(24)));

        if (error != null) {
            TextView err = text(error, 14, Color.parseColor("#FF8A80"));
            col.addView(err, margins(0, 0, 0, dp(16)));
        }

        Button scan = button("Scan QR code", true);
        scan.setOnClickListener(v -> scan());
        col.addView(scan, margins(0, 0, 0, dp(28)));

        TextView or = text("Or paste the link from Dual:", 13, TEXT2);
        col.addView(or, margins(0, 0, 0, dp(8)));
        EditText input = new EditText(this);
        input.setHint("http://100.x.x.x:47822/#t=…");
        input.setHintTextColor(Color.parseColor("#666666"));
        input.setTextColor(TEXT);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        input.setBackground(rounded(Color.parseColor("#1C1C1C"), Color.parseColor("#2E2E2E")));
        input.setPadding(dp(14), dp(12), dp(14), dp(12));
        col.addView(input, margins(0, 0, 0, dp(10)));
        Button go = button("Connect", false);
        go.setOnClickListener(v -> useLink(input.getText().toString()));
        col.addView(go);

        root.addView(col, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void scan() {
        GmsBarcodeScannerOptions opts = new GmsBarcodeScannerOptions.Builder()
                .setBarcodeFormats(Barcode.FORMAT_QR_CODE).build();
        GmsBarcodeScanner scanner = GmsBarcodeScanning.getClient(this, opts);
        scanner.startScan()
                .addOnSuccessListener(code -> useLink(code.getRawValue()))
                .addOnFailureListener(e -> showSetup("Couldn't open the scanner (" + e.getMessage() + "). Paste the link instead: in Dual, the QR code's link can be copied."));
    }

    private void useLink(String s) {
        if (!validLink(s)) {
            showSetup("That isn't a Dual pairing code. Use the QR code from Dual → Settings → Remote.");
            return;
        }
        prefs().edit().putString("url", s.trim()).apply();
        openDual(s.trim());
    }

    // ---------- Dual itself

    // ---------- experimental native view

    private NativeUi nat;

    private void dropNative() { if (nat != null) { nat.destroy(); root.removeView(nat); nat = null; } }

    private void showNative(String url) {
        if (web != null) { root.removeView(web); web.destroy(); web = null; }
        dropNative();
        root.removeAllViews();
        nat = new NativeUi(this, url, () -> {
            prefs().edit().putBoolean("native", false).apply();
            openDual(url);
        });
        root.addView(nat, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void openDual(String url) {
        dropNative();
        root.removeAllViews();
        web = new WebView(this);
        web.setBackgroundColor(BG);
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setMediaPlaybackRequiresUserGesture(true);
        ws.setSupportMultipleWindows(false);
        web.addJavascriptInterface(new Bridge(), "DualAndroid");
        final String origin = Uri.parse(url).getScheme() + "://" + Uri.parse(url).getAuthority();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                String u = req.getUrl().toString();
                if (u.startsWith(origin + "/")) {
                    String path = req.getUrl().getPath();
                    return !(path == null || path.equals("/") || path.startsWith("/assets/") || path.startsWith("/api/") || path.startsWith("/files") || path.startsWith("/attachments/"));
                }
                // links in chats open in the phone's browser, never inside the remote
                try { startActivity(new Intent(Intent.ACTION_VIEW, req.getUrl())); } catch (Exception ignored) {}
                return true;
            }
            @Override
            public void onPageStarted(WebView v, String u, android.graphics.Bitmap icon) { pageFailed = false; }
            @Override
            public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame() && !pageFailed) { pageFailed = true; showOffline(url); }
            }
        });
        // the paperclip: the page asks for files, Android's picker answers
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (filePick != null) filePick.onReceiveValue(null);
                filePick = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try { startActivityForResult(Intent.createChooser(i, "Attach files"), PICK); }
                catch (Exception e) { filePick = null; Toast.makeText(MainActivity.this, "No file picker on this phone.", Toast.LENGTH_LONG).show(); return false; }
                return true;
            }
        });
        // files from Dual's file viewer: saved to Downloads
        web.setDownloadListener((dlUrl, ua, disposition, mime, length) -> {
            if (!dlUrl.startsWith(origin + "/")) return;
            try {
                String name = android.webkit.URLUtil.guessFileName(dlUrl, disposition, mime);
                DownloadManager.Request r = new DownloadManager.Request(Uri.parse(dlUrl))
                        .setTitle(name)
                        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                        .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r);
                Toast.makeText(this, "Downloading " + name, Toast.LENGTH_SHORT).show();
            } catch (Exception e) { Toast.makeText(this, "Couldn't download: " + e.getMessage(), Toast.LENGTH_LONG).show(); }
        });
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(url);
    }

    private void showOffline(String url) {
        dropNative();
        if (web != null) { root.removeView(web); web.destroy(); web = null; }
        root.removeAllViews();
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(28), dp(28), dp(28), dp(28));
        col.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = text("Can't reach Dual", 24, TEXT);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        col.addView(title);
        col.addView(text("Check that:\n• Dual is open on your PC\n• Settings → Remote → \"Allow remote control\" is on\n• This phone is on the same Wi-Fi as the PC (or Tailscale is on, on both)", 15, TEXT2), margins(0, dp(12), 0, dp(24)));
        Button retry = button("Try again", true);
        retry.setOnClickListener(v -> openDual(url));
        col.addView(retry, margins(0, 0, 0, dp(10)));
        Button rescan = button("Scan a new QR code", false);
        rescan.setOnClickListener(v -> forget());
        col.addView(rescan);
        root.addView(col, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void forget() {
        prefs().edit().remove("url").apply();
        if (web != null) { web.clearCache(false); }
        showSetup(null);
    }

    /** Called from Dual's page ("Scan QR code" when this phone isn't paired, or in Settings → Remote). */
    private class Bridge {
        @JavascriptInterface
        public void rescan() { runOnUiThread(() -> { forget(); scan(); }); }
        /** Settings → Experimental → Native app. */
        @JavascriptInterface
        public void setNative(boolean on) {
            runOnUiThread(() -> {
                prefs().edit().putBoolean("native", on).apply();
                String url = savedUrl();
                if (on && url != null) showNative(url);
            });
        }
        /** What is running in Dual now (JSON), for the status-bar chip and notifications. */
        @JavascriptInterface
        public void status(String json) {
            runOnUiThread(() -> {
                LiveService.report(MainActivity.this, json);
                if (pendingOpen != null) openChat(pendingOpen);
            });
        }
    }

    @Override
    protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (req != PICK || filePick == null) return;
        Uri[] picked = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                picked = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < picked.length; i++) picked[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) picked = new Uri[] { data.getData() };
        }
        filePick.onReceiveValue(picked); // null = cancelled: the page must always get an answer
        filePick = null;
    }

    private void openChat(String id) {
        pendingOpen = null;
        if (web == null || !id.matches("[A-Za-z0-9_-]{1,80}")) return;
        web.evaluateJavascript("window.__dualOpen && window.__dualOpen('" + id + "')", null);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String id = intent.getStringExtra(LiveService.EXTRA_OPEN);
        if (id != null) openChat(id);
    }

    @Override
    protected void onResume() {
        super.onResume();
        LiveService.appVisible = true;
        // the user is looking: clear "done" notifications
        try { LiveService.nm(this).getActiveNotifications(); for (android.service.notification.StatusBarNotification n : LiveService.nm(this).getActiveNotifications()) if (n.getId() >= 100) LiveService.nm(this).cancel(n.getId()); } catch (Exception ignored) {}
    }

    @Override
    protected void onPause() {
        super.onPause();
        LiveService.appVisible = false;
    }

    @Override
    public void onBackPressed() {
        if (nat != null) { if (!nat.back()) moveTaskToBack(true); return; }
        if (web != null && web.canGoBack()) { web.goBack(); return; }
        // let Dual close its menus and dialogs first
        if (web != null) {
            web.evaluateJavascript("(function(){var e=new KeyboardEvent('keydown',{key:'Escape',bubbles:true});document.dispatchEvent(e);return document.querySelector('[aria-modal=true], .modal, .sidebar.open') ? 1 : 0})()", r -> { if (!"1".equals(r)) moveTaskToBack(true); });
            return;
        }
        super.onBackPressed();
    }

    // ---------- small view helpers

    private int dp(int v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()); }
    private TextView text(String s, int sp, int color) {
        TextView t = new TextView(this);
        t.setText(s); t.setTextSize(sp); t.setTextColor(color);
        return t;
    }
    private LinearLayout.LayoutParams margins(int l, int t, int r, int b) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.setMargins(l, t, r, b);
        return p;
    }
    private GradientDrawable rounded(int fill, int stroke) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill); d.setCornerRadius(dp(14));
        if (stroke != 0) d.setStroke(dp(1), stroke);
        return d;
    }
    private Button button(String label, boolean primary) {
        Button b = new Button(this);
        b.setText(label); b.setAllCaps(false); b.setTextSize(16);
        b.setTextColor(primary ? BG : TEXT);
        b.setBackground(primary ? rounded(Color.WHITE, 0) : rounded(Color.parseColor("#1C1C1C"), Color.parseColor("#2E2E2E")));
        b.setPadding(dp(16), dp(14), dp(16), dp(14));
        b.setStateListAnimator(null);
        return b;
    }
}
