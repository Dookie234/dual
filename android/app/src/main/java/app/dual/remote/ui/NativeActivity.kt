package app.dual.remote.ui

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.lifecycle.lifecycleScope
import app.dual.remote.LiveService
import app.dual.remote.MainActivity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Settings > Experimental > Native app: Dual drawn with the phone's own views instead of the web page. */
class NativeActivity : ComponentActivity() {
    private var store: DualStore? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val url = intent.getStringExtra("url") ?: getSharedPreferences("dual", MODE_PRIVATE).getString("url", null)
        if (url == null) { classic(rescan = true); return }
        val api = DualApi(url)
        val s = DualStore(applicationContext, api, lifecycleScope)
        store = s
        s.start(intent.getStringExtra(LiveService.EXTRA_OPEN))
        setContent {
            val dark = isSystemInDarkTheme()
            val theme = s.settings?.s("theme") ?: "system"
            val useDark = theme == "dark" || (theme == "system" && dark)
            LaunchedEffect(useDark) {
                val bar = if (useDark) SystemBarStyle.dark(android.graphics.Color.TRANSPARENT) else SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT)
                enableEdgeToEdge(bar, bar)
            }
            val scope = rememberCoroutineScope()
            val pick = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
                for (u in uris) scope.launch { attach(s, u) }
            }
            val host = remember { Host(onAttach = { pick.launch("*/*") }, onClassic = { classic(false) }, onRescan = { classic(true) }, openUrl = { open(it) }) }
            BackHandler(s.sidebar || s.activity || s.settingsOpen) {
                when { s.settingsOpen -> s.settingsOpen = false; s.activity -> s.activity = false; else -> s.sidebar = false }
            }
            BackHandler(!(s.sidebar || s.activity || s.settingsOpen)) { moveTaskToBack(true) }
            DualApp(s, dark, host)
        }
    }

    private suspend fun attach(s: DualStore, u: Uri) {
        val r = withContext(Dispatchers.IO) {
            runCatching {
                var name = "file"
                contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) name = c.getString(0) ?: name }
                val mime = contentResolver.getType(u) ?: "application/octet-stream"
                val bytes = contentResolver.openInputStream(u)?.use { it.readBytes() } ?: ByteArray(0)
                val preview = if (mime.startsWith("image/")) Images.decode(bytes, 256) else null
                Triple(name, mime, bytes) to preview
            }.getOrNull()
        }
        if (r == null) { s.toast("error", "Couldn't read that file."); return }
        val (f, preview) = r
        s.upload(f.first, if (f.second == "image/jpg") "image/jpeg" else f.second, f.third, preview)
    }

    private fun open(url: String) {
        try {
            // web pages and files from the PC open inside the app (Custom Tab), not in a separate browser
            if (url.startsWith("http")) androidx.browser.customtabs.CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this, Uri.parse(url))
            else startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (_: Exception) { store?.toast("error", "No app can open that link.") }
    }

    /** Back to the classic (web) view, or to pairing. */
    private fun classic(rescan: Boolean) {
        getSharedPreferences("dual", MODE_PRIVATE).edit().putBoolean("native", false).apply()
        startActivity(Intent(this, MainActivity::class.java).putExtra("classic", true).putExtra("rescan", rescan).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP))
        finish()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra(LiveService.EXTRA_OPEN)?.let { store?.open(it) }
    }

    override fun onResume() {
        super.onResume()
        LiveService.appVisible = true
        // you're looking: clear "done" notifications
        try { val nm = LiveService.nm(this); for (n in nm.activeNotifications) if (n.id >= 100) nm.cancel(n.id) } catch (_: Exception) {}
    }

    override fun onPause() {
        super.onPause()
        LiveService.appVisible = false
    }
}
