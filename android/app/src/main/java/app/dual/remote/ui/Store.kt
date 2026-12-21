package app.dual.remote.ui

import android.content.Context
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import app.dual.remote.LiveService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets

class ApiError(val code: Int, msg: String) : Exception(msg)

/** Dual's HTTP API: the same calls the classic page makes. */
class DualApi(link: String) {
    val origin: String
    val key: String

    init {
        val u = Uri.parse(link)
        origin = "${u.scheme}://${u.encodedAuthority}"
        key = (u.fragment ?: "").removePrefix("t=")
    }

    suspend fun call(name: String, vararg args: Any?): Any? = withContext(Dispatchers.IO) {
        val c = URL("$origin/api/$name").openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 10000; c.readTimeout = 60000
            c.requestMethod = "POST"; c.doOutput = true
            c.setRequestProperty("X-Dual-Token", key)
            c.setRequestProperty("Content-Type", "application/json")
            val arr = JSONArray(); for (a in args) arr.put(a ?: JSONObject.NULL)
            c.outputStream.use { it.write(arr.toString().toByteArray(StandardCharsets.UTF_8)) }
            val code = c.responseCode
            val body = (if (code < 400) c.inputStream else c.errorStream)?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() }?.trim() ?: ""
            if (code >= 400) {
                val msg = runCatching { JSONObject(body).optString("error") }.getOrNull()?.takeIf { it.isNotBlank() } ?: body.ifBlank { "Error $code" }
                throw ApiError(code, msg)
            }
            if (body.isEmpty() || body == "null") null else JSONTokener(body).nextValue()
        } finally { c.disconnect() }
    }

    fun attachmentUrl(path: String): String? {
        if (!Regex("[\\\\/]attachments[\\\\/][^\\\\/]+\\.(png|jpe?g|gif|webp)$", RegexOption.IGNORE_CASE).containsMatchIn(path)) return null
        return "$origin/attachments/${Uri.encode(path.split('/', '\\').last())}?t=${Uri.encode(key)}"
    }

    fun fileUrl(sessionId: String, p: String) = "$origin/files?s=${Uri.encode(sessionId)}&p=${Uri.encode(p)}&t=${Uri.encode(key)}"

    /** Dual's event stream. Reconnects by itself until the scope ends. */
    suspend fun follow(onOpen: suspend () -> Unit, onDown: suspend (Int) -> Unit, onEvent: suspend (JSONObject) -> Unit) = withContext(Dispatchers.IO) {
        var wait = 1000L
        while (isActive) {
            var code = 0
            try {
                val c = URL("$origin/api/events?t=$key").openConnection() as HttpURLConnection
                c.connectTimeout = 10000; c.readTimeout = 60000 // Dual pings every 20 s
                code = c.responseCode
                if (code == 200) {
                    wait = 1000L
                    withContext(Dispatchers.Main) { onOpen() }
                    BufferedReader(InputStreamReader(c.inputStream, StandardCharsets.UTF_8)).use { r ->
                        while (isActive) {
                            val line = r.readLine() ?: break
                            if (!line.startsWith("data:")) continue
                            val ev = runCatching { JSONObject(line.substring(5).trim()) }.getOrNull() ?: continue
                            withContext(Dispatchers.Main) { onEvent(ev) }
                        }
                    }
                }
                c.disconnect()
            } catch (_: Exception) {}
            if (!isActive) break
            withContext(Dispatchers.Main) { onDown(code) }
            delay(wait)
            wait = (wait * 2).coerceAtMost(15000L)
        }
    }
}

// ---------- small JSON helpers

fun JSONObject.s(k: String): String? = if (has(k) && !isNull(k)) optString(k) else null
fun JSONObject.b(k: String) = optBoolean(k, false)
fun JSONObject.o(k: String): JSONObject? = optJSONObject(k)
fun JSONObject.a(k: String): JSONArray? = optJSONArray(k)
fun JSONArray.objects(): List<JSONObject> = (0 until length()).mapNotNull { optJSONObject(it) }

/** One chat message (a thin view over Dual's JSON). */
class Msg(val j: JSONObject) {
    val id: String = j.optString("id")
    val role: String get() = j.optString("role")
    val kind: String? get() = j.s("kind")
    val text: String get() = j.optString("text", "")
    val status: String get() = j.optString("status", "done")
    val steps: List<JSONObject> get() = j.a("steps")?.objects() ?: emptyList()
    val model: String? get() = j.s("model")?.takeIf { it.isNotBlank() }
    val remote: String? get() = j.o("remote")?.s("peer")
    val group: String? get() = j.s("group")
    val superseded get() = j.b("superseded")
    val createdAt get() = j.optLong("createdAt")
    val live get() = status == "streaming"
    val isAgent get() = role == "claude" || role == "codex"
}

class Toast(val id: Long, val level: String, val text: String)
class Attachment(val path: String, val name: String, val preview: ImageBitmap?)

val AGENT_NAME = mapOf("claude" to "Claude", "codex" to "Codex", "user" to "You", "system" to "Dual")
val MODES = listOf("collaborate", "debate", "build-review", "free", "manual", "goal", "loop")
val MODE_LABEL = mapOf("collaborate" to "Collaborate", "debate" to "Debate", "build-review" to "Build & Review", "free" to "Free conversation", "manual" to "Manual", "goal" to "Goal", "loop" to "Loop")
val MODE_HINT = mapOf(
    "collaborate" to "Both work toward one combined result", "debate" to "Argue opposing views, then summarize", "build-review" to "One builds, the other reviews",
    "free" to "Take turns up to the turn limit", "manual" to "Starter answers, then you pick who goes next",
    "goal" to "Split the work, build in parallel, cross-check until done", "loop" to "Take turns until the goal is done and both agree",
)
val MODE_ALIAS = mapOf("collaborate" to "collaborate", "collab" to "collaborate", "debate" to "debate", "build" to "build-review", "review" to "build-review", "build-review" to "build-review", "free" to "free", "manual" to "manual", "goal" to "goal", "parallel" to "goal", "loop" to "loop")
val CLAUDE_MODELS = listOf(
    Triple("", "Default", "Your Claude Code default"), Triple("opus", "Opus 5.5", "Most capable for hard, long work"),
    Triple("sonnet", "Sonnet 5.5", "Fast and smart for everyday coding"), Triple("haiku", "Haiku 5.5", "Fastest, lightest"), Triple("claude-fable-5-2", "Fable 5.2", "Claude Fable"),
)
val CLAUDE_EFFORTS = listOf("low", "medium", "high", "xhigh", "max")
private val EFFORT_LABEL = mapOf("low" to "Low", "medium" to "Medium", "high" to "High", "xhigh" to "Extra high", "max" to "Max", "minimal" to "Minimal", "none" to "None")
fun effortLabel(e: String) = EFFORT_LABEL[e] ?: e.replaceFirstChar { it.uppercase() }

class Cmd(val cmd: String, val args: String, val desc: String, val skill: Boolean = false)
val COMMANDS = listOf(
    Cmd("/goal", "what should be done", "Split it, build in parallel, cross-check until done (needs Can edit)"),
    Cmd("/loop", "what should be done", "Take turns until the goal is done and both agents agree"),
    Cmd("/btw", "claude|codex question", "Side question in a private fork. Does not interrupt."),
    Cmd("/claude", "message", "Send to Claude only"), Cmd("/codex", "message", "Send to Codex only"), Cmd("/both", "message", "Send to both agents"),
    Cmd("/stop", "", "Stop all agents now"), Cmd("/next", "claude|codex", "Let one agent respond next"), Cmd("/first", "claude|codex", "Choose who answers first"),
    Cmd("/model", "claude|codex <model>", "Switch model, e.g. /model claude opus"), Cmd("/effort", "claude|codex <level>", "Set effort, e.g. /effort codex high"),
    Cmd("/fast", "on|off", "Codex Fast mode (quicker, uses more of your limit)"), Cmd("/mode", "collaborate|debate|build|free|manual", "Switch collaboration mode"),
    Cmd("/turns", "number", "Agent turns per message"), Cmd("/edit", "on|off|full", "File edit permission"), Cmd("/new", "", "Start a new session"), Cmd("/settings", "", "Open settings"),
)

/** Everything the native view shows, kept in step with Dual's event stream. */
class DualStore(private val ctx: Context, val api: DualApi, private val scope: CoroutineScope) {
    var ready by mutableStateOf(false)
    var offline by mutableStateOf(false)
    var unpaired by mutableStateOf(false)
    var sessions by mutableStateOf<List<JSONObject>>(emptyList())
    var settings by mutableStateOf<JSONObject?>(null)
    var activeId by mutableStateOf<String?>(null)
    var meta by mutableStateOf<JSONObject?>(null)
    val messages = mutableStateListOf<Msg>()
    var link by mutableStateOf<JSONObject?>(null)
    var friendActive by mutableStateOf<String?>(null)
    val friendMsgs = mutableStateListOf<Msg>()
    var limits by mutableStateOf<JSONObject?>(null)
    var codexModels by mutableStateOf<List<JSONObject>>(emptyList())
    var skills by mutableStateOf<List<JSONObject>>(emptyList())
    val toasts = mutableStateListOf<Toast>()
    var draft by mutableStateOf("")
    val attachments = mutableStateListOf<Attachment>()
    var pendingGoal by mutableStateOf<String?>(null)
    var stopping by mutableStateOf(false)
    var sidebar by mutableStateOf(false)
    var activity by mutableStateOf(false)
    var settingsOpen by mutableStateOf(false)
    var search by mutableStateOf("")
    /** messages that were already there when the chat opened: they don't animate in */
    var seen: Set<String> = emptySet()
    private var pendingOpen: String? = null
    private var toastSeq = 0L

    fun start(openId: String?) {
        pendingOpen = openId
        scope.launch {
            api.follow(
                onOpen = { offline = false; unpaired = false; refresh() },
                onDown = { code -> if (code == 401) unpaired = true else if (ready) offline = true },
                onEvent = { apply(it) },
            )
        }
        scope.launch { while (isActive) { delay(30000); runCatching { limits = api.call("limits") as? JSONObject } } }
    }

    private suspend fun refresh() {
        try {
            val r = api.call("init") as? JSONObject ?: return
            settings = r.o("settings")
            setSessions(r.a("sessions"))
            ready = true
            activeId?.let { load(it) }
            friendActive?.let { openFriend(it) }
            pendingOpen?.let { pendingOpen = null; open(it) }
            runCatching { link = api.call("linkInfo") as? JSONObject }
            runCatching { limits = api.call("limits") as? JSONObject }
            runCatching { skills = (api.call("skills") as? JSONArray)?.objects() ?: emptyList() }
            loadCodexModels()
        } catch (e: ApiError) { if (e.code == 401) unpaired = true else toast("error", e.message ?: "Error") } catch (_: Exception) { offline = true }
    }

    fun loadCodexModels() {
        if (codexModels.isNotEmpty()) return
        scope.launch { runCatching { codexModels = (api.call("codexModels") as? JSONArray)?.objects() ?: emptyList() } }
    }

    private fun setSessions(arr: JSONArray?) {
        if (arr == null) return
        sessions = arr.objects()
        LiveService.fromSessions(ctx, arr) // the status-bar chip and "done" notifications
    }

    private fun apply(ev: JSONObject) {
        when (ev.optString("type")) {
            "sessions" -> setSessions(ev.a("sessions"))
            "meta" -> ev.o("session")?.let { if (it.optString("id") == activeId) { meta = it; if (!it.b("running")) stopping = false } }
            "full" -> ev.o("session")?.let { if (it.optString("id") == activeId) setFull(it) }
            "message" -> if (ev.optString("sessionId") == activeId) ev.o("message")?.let { upsert(messages, Msg(it)) }
            "toast" -> toast(ev.optString("level", "info"), ev.optString("text"))
            "limits" -> limits = ev.o("limits")
            "link" -> ev.o("link")?.let { l ->
                link = l
                val ids = l.a("chats")?.objects()?.map { it.optString("id") } ?: emptyList()
                if (friendActive != null && friendActive !in ids) friendActive = null
            }
            "friend-messages" -> if (ev.optString("chatId") == friendActive) {
                val list = ev.a("messages")?.objects()?.map { Msg(it) } ?: emptyList()
                if (ev.b("full")) { friendMsgs.clear(); friendMsgs.addAll(list) } else list.forEach { upsert(friendMsgs, it) }
            }
        }
    }

    private fun upsert(list: MutableList<Msg>, m: Msg) {
        val i = list.indexOfFirst { it.id == m.id }
        if (i >= 0) list[i] = m else list.add(m)
    }

    private fun setFull(s: JSONObject) {
        val ms = s.a("messages")?.objects()?.map { Msg(it) } ?: emptyList()
        val copy = JSONObject(s.toString()); copy.remove("messages")
        meta = copy
        seen = ms.map { it.id }.toSet() + seen
        messages.clear(); messages.addAll(ms)
    }

    private suspend fun load(id: String) {
        try { (api.call("session", id) as? JSONObject)?.let { if (id == activeId) setFull(it) } } catch (e: Exception) { toast("error", e.message ?: "Couldn't open that chat") }
    }

    fun open(id: String?) {
        friendActive = null
        sidebar = false
        if (id == activeId && id != null) return
        activeId = id
        meta = null
        messages.clear()
        seen = emptySet()
        pendingGoal = null
        if (id != null) scope.launch { load(id) }
    }

    fun openFriend(id: String) {
        friendActive = id
        sidebar = false
        scope.launch {
            try {
                val r = api.call("friendChat", id) as? JSONObject
                val ms = r?.a("messages")?.objects()?.map { Msg(it) } ?: emptyList()
                if (friendActive == id) { seen = ms.map { it.id }.toSet(); friendMsgs.clear(); friendMsgs.addAll(ms) }
            } catch (e: Exception) { toast("error", e.message ?: "Couldn't open your friend's chat") }
        }
    }

    suspend fun newSession(): String? = try {
        val r = api.call("create") as? JSONObject
        val id = r?.s("id")
        if (id != null) { friendActive = null; sidebar = false; activeId = id; meta = r; messages.clear(); seen = emptySet() }
        id
    } catch (e: Exception) { toast("error", e.message ?: "Couldn't start a session"); null }

    fun toast(level: String, text: String) {
        if (text.isBlank()) return
        val t = Toast(++toastSeq, level, text)
        toasts.add(t)
        if (toasts.size > 3) toasts.removeAt(0)
        scope.launch { delay(if (level == "error") 6000 else 3500); toasts.remove(t) }
    }

    // ---------- what the composer uses (the chat's own choice, else the default for new chats)

    private fun pick(k: String, sk: String = k, def: String) = meta?.s(k) ?: settings?.s(sk) ?: def
    val target get() = pick("target", def = "both")
    val mode get() = pick("mode", def = "collaborate")
    val permission get() = pick("permission", def = "read")
    val starter get() = pick("starter", "startAgent", "claude")
    val running get() = meta?.b("running") == true
    fun prefs(k: String): JSONObject = meta?.o(k) ?: settings?.o(k) ?: JSONObject()

    /** Composer choices: saved on the chat, or as the default for new chats. */
    fun setOpt(patch: JSONObject) = scope.launch {
        val id = activeId
        try {
            if (id != null) {
                meta = meta?.let { m -> JSONObject(m.toString()).also { c -> merge(c, patch) } }
                api.call("update", id, patch)
                if (patch.has("models") || patch.has("efforts") || patch.has("tiers")) settings = settings?.let { s -> JSONObject(s.toString()).also { merge(it, patch.keepOnly("models", "efforts", "tiers")) } }
            } else {
                val p = JSONObject()
                for (k in patch.keys()) {
                    when (k) {
                        "starter" -> p.put("startAgent", patch.get(k))
                        "models", "efforts", "tiers" -> p.put(k, JSONObject((settings?.o(k) ?: JSONObject()).toString()).also { cur -> patch.o(k)?.let { n -> for (x in n.keys()) cur.put(x, n.get(x)) } })
                        else -> p.put(k, patch.get(k))
                    }
                }
                saveSettings(p)
            }
        } catch (e: Exception) { toast("error", e.message ?: "Couldn't save that") }
    }

    suspend fun saveSettings(p: JSONObject) {
        settings = settings?.let { s -> JSONObject(s.toString()).also { for (k in p.keys()) it.put(k, p.get(k)) } }
        (api.call("settings", p) as? JSONObject)?.let { settings = it }
    }

    private fun merge(into: JSONObject, patch: JSONObject) {
        for (k in patch.keys()) {
            val v = patch.get(k)
            if (v is JSONObject && (k == "models" || k == "efforts" || k == "tiers")) {
                val cur = into.o(k) ?: JSONObject().also { into.put(k, it) }
                for (x in v.keys()) cur.put(x, v.get(x))
            } else into.put(k, v)
        }
    }

    private fun JSONObject.keepOnly(vararg ks: String) = JSONObject().also { o -> for (k in ks) if (has(k)) o.put(k, get(k)) }

    // ---------- sending

    private suspend fun ensureSession(): String? = activeId ?: newSession()

    fun submit() = scope.launch {
        val text = draft.trim()
        if (text.isEmpty() && attachments.isEmpty()) return@launch
        if (text.startsWith("/") && !text.startsWith("//")) runCommand(text) else sendText(text.replace(Regex("^//"), "/"))
    }

    suspend fun sendText(text: String, t: String = target, m: String = mode, perm: String = permission) {
        if (m == "goal" && t == "both" && perm == "read") { pendingGoal = text; return }
        pendingGoal = null
        val id = ensureSession() ?: return
        val files = JSONArray(); attachments.forEach { files.put(it.path) }
        draft = ""; attachments.clear()
        try {
            api.call("send", id, JSONObject().put("text", text).put("target", t).put("mode", m).put("attachments", files).put("permission", perm).put("starter", starter))
        } catch (e: Exception) { toast("error", e.message ?: "Couldn't send") }
    }

    fun submitGoal(text: String) = scope.launch { sendText(text, "both", "goal", "edit") }

    fun stop() = scope.launch { val id = activeId ?: return@launch; stopping = true; runCatching { api.call("stop", id) } }

    private fun agentArg(s: String) = s.lowercase().takeIf { it == "claude" || it == "codex" }

    private suspend fun runCommand(raw: String) {
        val m = Regex("^/(\\w+)\\s*([\\s\\S]*)$").find(raw)
        val cmd = m?.groupValues?.get(1)?.lowercase() ?: ""
        val arg = m?.groupValues?.get(2)?.trim() ?: ""
        when (cmd) {
            "btw" -> {
                val parts = arg.split(Regex("\\s+"), limit = 2)
                val named = agentArg(parts.getOrElse(0) { "" }.trim('[', '(', '<', '@', ']', ')', '>', ':', ','))
                val agent = named ?: if (target == "codex") "codex" else "claude"
                val q = (if (named != null) parts.getOrElse(1) { "" } else arg).trim()
                if (q.isEmpty()) return toast("info", "Usage: /btw [claude|codex] your question")
                val id = ensureSession() ?: return
                draft = ""
                runCatching { api.call("btw", id, agent, q) }
            }
            "goal", "loop" -> {
                setOpt(JSONObject().put("mode", cmd).put("target", "both")).join()
                if (arg.isEmpty()) { draft = ""; return toast("success", if (cmd == "goal") "Goal mode: describe the goal and send. They split it, build in parallel and cross-check until done." else "Loop mode: describe the goal and send. They take turns until it is done.") }
                if (cmd == "loop" && permission == "read") toast("info", "Heads up: agents are read-only. Use /edit on if the goal needs file changes.")
                sendText(arg, "both", cmd)
            }
            "claude", "codex", "both" -> {
                if (arg.isEmpty()) { setOpt(JSONObject().put("target", cmd)); draft = ""; return toast("success", "Now talking to ${if (cmd == "both") "both agents" else AGENT_NAME[cmd]}") }
                sendText(arg, cmd)
            }
            "stop" -> { draft = ""; stop() }
            "next" -> { val a = agentArg(arg) ?: return toast("info", "Usage: /next claude or /next codex"); val id = ensureSession() ?: return; draft = ""; runCatching { api.call("next", id, a) } }
            "first" -> { val a = agentArg(arg) ?: return toast("info", "Usage: /first claude or /first codex"); setOpt(JSONObject().put("starter", a).put("target", "both")); draft = ""; toast("success", "${AGENT_NAME[a]} answers first") }
            "mode" -> { val md = MODE_ALIAS[arg.lowercase()] ?: return toast("info", "Modes: collaborate, debate, build, free, manual"); setOpt(JSONObject().put("mode", md)); draft = ""; toast("success", "Mode: ${MODE_LABEL[md]}") }
            "turns" -> { val n = arg.toIntOrNull(); if (n == null || n !in 1..20) return toast("info", "Usage: /turns 1-20"); runCatching { saveSettings(JSONObject().put("maxTurns", n)) }; draft = ""; toast("success", "Up to $n agent turns per message") }
            "edit" -> {
                val p = mapOf("on" to "edit", "off" to "read", "full" to "full")[arg.lowercase()] ?: return toast("info", "Usage: /edit on, off or full")
                setOpt(JSONObject().put("permission", p)); draft = ""; toast("success", PERM.getValue(p).first)
            }
            "model", "effort", "fast" -> toast("info", "Use the model button next to Send to change models, effort and Fast mode.")
            "folder" -> toast("info", "The workspace folder can only be changed on the PC.")
            "new" -> { draft = ""; newSession() }
            "settings" -> { draft = ""; settingsOpen = true }
            else -> sendText(raw)
        }
    }

    fun friendSay(text: String, to: String, done: (Boolean) -> Unit) = scope.launch {
        val id = friendActive ?: return@launch
        try { api.call("friendSay", id, text, to); done(true) } catch (e: Exception) { toast("error", (e.message ?: "").removePrefix("Error: ")); done(false) }
    }

    fun call(name: String, vararg args: Any?) = scope.launch { try { api.call(name, *args) } catch (e: Exception) { toast("error", e.message ?: "Error") } }

    fun upload(name: String, mime: String, bytes: ByteArray, preview: ImageBitmap?) = scope.launch {
        try {
            val image = Regex("^image/(png|jpeg|jpg|gif|webp)$").matches(mime)
            if (bytes.size > (if (image) 20 else 25) * 1024 * 1024) return@launch toast("error", "$name is larger than ${if (image) 20 else 25} MB.")
            val data = "data:$mime;base64," + android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
            val path = (if (image) api.call("saveImage", data) else api.call("saveUpload", name, data)) as? String ?: return@launch
            if (attachments.none { it.path == path }) attachments.add(Attachment(path, name, if (image) preview else null))
        } catch (e: Exception) { toast("error", e.message ?: "Couldn't attach $name") }
    }
}

val PERM = mapOf(
    "read" to Pair("Read only", "Agents can read and run safe commands"),
    "edit" to Pair("Can edit", "Agents can edit files in the workspace"),
    "full" to Pair("Full access", "No sandbox. Use with care"),
)
