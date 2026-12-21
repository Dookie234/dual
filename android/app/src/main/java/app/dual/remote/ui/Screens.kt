package app.dual.remote.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.runtime.key
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

class Host(
    val onAttach: () -> Unit,
    val onClassic: () -> Unit,
    val onRescan: () -> Unit,
    val openUrl: (String) -> Unit,
)

@Composable
fun DualApp(store: DualStore, systemDark: Boolean, host: Host) {
    val theme = store.settings?.s("theme") ?: "system"
    val pal = if (theme == "light" || (theme == "system" && !systemDark)) LightPal else DarkPal
    var viewing by remember { mutableStateOf<Viewing?>(null) }
    androidx.compose.runtime.CompositionLocalProvider(LocalPal provides pal, LocalShowImage provides { v: Viewing -> viewing = v }) {
        val p = pal
        Box(Modifier.fillMaxSize().background(p.bg)) {
            if (store.unpaired) { Unpaired(host); return@Box }
            Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))) {
                TopBar(store)
                Box(Modifier.weight(1f).fillMaxWidth()) {
                    if (store.ready) Main(store, host)
                    SidebarOverlay(store)
                    ActivitySheet(store)
                }
            }
            Toasts(store)
            SettingsSheet(store, host)
            if (store.offline || (!store.ready && !store.unpaired)) Offline(store.ready, host)
            viewing?.let { v -> androidx.compose.runtime.key(v) { ImageViewer(v) { viewing = null } } }
        }
    }
}

// ---------- top bar

@Composable
private fun TopBar(store: DualStore) {
    val p = LocalPal.current
    val link = store.link
    Row(Modifier.fillMaxWidth().height(48.dp).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        IconBtn(IconData.panelLeft) { store.sidebar = !store.sidebar }
        Row(Modifier.padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Logo(20.dp)
            BasicText(store.settings?.s("appName") ?: "Dual", style = ts(14f, p.text, 600, ls = -0.01f))
        }
        Spacer(Modifier.weight(1f))
        if (link?.b("linked") == true) Box {
            IconBtn(IconData.radio) { store.toast("info", if (link.optString("status") == "connected") "Linked with ${link.optString("peerName")}" else "Friend link (not connected)") }
            Box(Modifier.align(Alignment.TopEnd).padding(6.dp).size(6.dp).background(if (link.optString("status") == "connected") p.ok else p.text3, CircleShape))
        }
        IconBtn(IconData.panelRight, on = store.activity) { store.activity = !store.activity }
        IconBtn(IconData.settings) { store.settingsOpen = true }
    }
}

// ---------- main area

private fun visible(list: List<Msg>) = list.filter { m -> !m.superseded && !(m.status == "done" && m.kind == null && m.text.isEmpty() && m.steps.isEmpty() && m.isAgent) }

/** Parallel build turns (same group) are shown together. */
private fun groupParallel(list: List<Msg>): List<List<Msg>> {
    val out = ArrayList<MutableList<Msg>>()
    for (m in list) {
        val last = out.lastOrNull()
        val g = m.group
        if (g != null && last != null && last.size > 0 && last[0].group == g) last.add(m) else out.add(mutableListOf(m))
    }
    return out
}

@Composable
private fun Main(store: DualStore, host: Host) {
    val f = store.friendActive
    if (f != null) { FriendConversation(store, f, host); return }
    val list = visible(store.messages)
    if (store.activeId == null || list.isEmpty()) EmptyState(store, host) else Conversation(store, list, host)
}

private fun ctxFor(store: DualStore, host: Host, owner: String?, show: ((Viewing) -> Unit)?): MsgCtx {
    val sid = store.activeId
    val friend = store.link?.s("peerName")?.takeIf { it.isNotBlank() } ?: "Your friend"
    return MsgCtx(
        friend = friend, owner = owner,
        onLink = { url ->
            val target = if (isLocalFile(url)) (if (sid != null && owner == null) store.api.attachmentUrl(url) ?: store.api.fileUrl(sid, url) else null) else url
            // images open in the in-app viewer, everything else in a Custom Tab
            if (target != null) { if (isImagePath(url) && show != null) show(Viewing(target)) else host.openUrl(target) }
        },
        imageUrl = { src -> if (src.startsWith("http")) src else if (sid != null && owner == null && isLocalFile(src)) store.api.fileUrl(sid, src) else null },
        attachmentUrl = { store.api.attachmentUrl(it) },
        onRegenerate = { mid -> sid?.let { store.call("regenerate", it, mid) } },
    )
}

@Composable
private fun Conversation(store: DualStore, list: List<Msg>, host: Host) {
    val p = LocalPal.current
    val d = LocalDensity.current
    val scope = rememberCoroutineScope()
    val state = rememberLazyListState()
    var dockH by remember { mutableStateOf(0) }
    val groups = remember(list) { groupParallel(list) }
    val lastAgentId = list.lastOrNull { it.isAgent && it.kind == null && it.remote == null }?.id
    val ctx = ctxFor(store, host, null, LocalShowImage.current)
    val nearBottom by remember {
        derivedStateOf {
            val info = state.layoutInfo
            val last = info.visibleItemsInfo.lastOrNull()
            last == null || (last.index >= info.totalItemsCount - 1 && last.offset + last.size <= info.viewportEndOffset + with(d) { 140.dp.roundToPx() })
        }
    }
    var follow by remember { mutableStateOf(true) }
    LaunchedEffect(Unit) { snapshotFlow { nearBottom }.collect { if (state.isScrollInProgress) follow = it } }
    // a new chat opens at the bottom; new output is followed only while you're at the bottom
    LaunchedEffect(store.activeId) { follow = true; delay(16); state.scrollToItem(maxOf(0, groups.size - 1), 100000) }
    val tail = list.lastOrNull()?.let { it.id + it.text.length + it.steps.size + it.status } ?: ""
    LaunchedEffect(tail, groups.size, dockH) { if (follow) state.scrollToItem(maxOf(0, groups.size - 1), 100000) }
    val kb = LocalSoftwareKeyboardController.current
    val focus = LocalFocusManager.current
    // scrolling up through the chat closes the keyboard
    val nested = remember {
        object : NestedScrollConnection {
            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                if (source == NestedScrollSource.UserInput && available.y > 6f) { kb?.hide(); focus.clearFocus() }
                return Offset.Zero
            }
        }
    }
    Box(Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize().nestedScroll(nested), state = state,
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 24.dp, bottom = with(d) { dockH.toDp() } + 16.dp)) {
            items(groups, key = { it[0].id }) { g ->
                Box(Modifier.fillMaxWidth().padding(bottom = 32.dp)) {
                    Enter(g[0].id !in store.seen) {
                        if (g.size > 1) ParallelGroup(g, ctx) else MessageView(g[0], g[0].id == lastAgentId && !store.running, ctx)
                    }
                }
            }
        }
        Dock(Modifier.align(Alignment.BottomCenter).onSizeChanged { dockH = it.height }) {
            Box(Modifier.fillMaxWidth()) {
                AnimatedVisibility(!nearBottom, Modifier.align(Alignment.TopCenter).padding(bottom = 6.dp), enter = fadeIn(tween(200)) + slideInVertically(tween(200, easing = EaseStd)) { it / 4 }, exit = fadeOut(tween(120))) {
                    Row(Modifier.height(32.dp).shadow(if (p.dark) 0.dp else 4.dp, RoundedCornerShape(999.dp)).clip(RoundedCornerShape(999.dp)).background(p.raised).border(1.dp, p.borderStrong, RoundedCornerShape(999.dp))
                        .press { follow = true; scope.launch { state.animateScrollToItem(maxOf(0, groups.size - 1), 100000) } }.padding(start = 10.dp, end = 12.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Ic(IconData.arrowDown, p.text2, 14.dp); BasicText("Jump to latest", style = ts(12.5f, p.text2))
                    }
                }
            }
            val meta = store.meta
            if (meta != null && (meta.s("mode") == "goal" || meta.s("mode") == "loop") && meta.b("running") && !meta.s("goal").isNullOrEmpty()) GoalBar(store, meta)
            if (meta != null && meta.s("mode") == "manual" && meta.s("target") == "both" && !meta.b("running") && store.messages.any { it.isAgent && it.remote == null }) ManualBar(store)
            Composer(store, false, host.onAttach)
        }
    }
}

/** The bottom area over the chat: fades the messages out under the composer. */
@Composable
private fun Dock(modifier: Modifier, content: @Composable () -> Unit) {
    val p = LocalPal.current
    Column(
        modifier.fillMaxWidth()
            .background(Brush.verticalGradient(0f to Color.Transparent, 0.38f to p.bg, 1f to p.bg))
            .windowInsetsPadding(WindowInsets.ime.union(WindowInsets.navigationBars).only(WindowInsetsSides.Bottom))
            .padding(start = 12.dp, end = 12.dp, top = 24.dp, bottom = 12.dp),
    ) { content() }
}

private val PHASE = mapOf("planning" to "Planning", "building" to "Building", "checking" to "Cross-check")

@Composable
private fun GoalBar(store: DualStore, meta: JSONObject) {
    val p = LocalPal.current
    val parallel = meta.s("mode") == "goal"
    val max = store.settings?.optInt("goalMaxTurns", 30) ?: 30
    val plan = meta.o("goalPlan")
    fun doing(a: String): String {
        val st = meta.o("agentState")?.o(a)
        if (meta.s("goalPhase") == "building" && plan != null) return if (st?.s("state") == "generating") plan.o(a)?.optString("task") ?: "" else "Done, waiting"
        return if (st != null && st.s("state") != "idle" && st.s("state") != "waiting") st.s("task")?.ifEmpty { null } ?: "Working" else "Waiting"
    }
    Column(Modifier.padding(start = 6.dp, end = 6.dp, bottom = 10.dp).fillMaxWidth().shadow(if (p.dark) 0.dp else 4.dp, RoundedCornerShape(16.dp)).clip(RoundedCornerShape(16.dp))
        .background(p.raised).border(1.dp, p.borderStrong, RoundedCornerShape(16.dp)).padding(start = 14.dp, end = 8.dp, top = 8.dp, bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Ic(IconData.target, p.text, 14.dp); BasicText(if (parallel) "Goal" else "Loop", style = ts(13f, p.text, 600))
            }
            BasicText(meta.optString("goal"), Modifier.weight(1f), style = ts(13f, p.text2), maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (parallel) meta.s("goalPhase")?.let { BasicText(PHASE[it] ?: it, Modifier.clip(RoundedCornerShape(999.dp)).background(p.active).padding(horizontal = 8.dp, vertical = 2.dp), style = ts(11.5f, p.text, 600)) }
            BasicText("${if (parallel) "round" else "turn"} ${meta.optInt("loopTurn", 1).coerceAtLeast(1)} / $max", style = ts(12f, p.text3))
            Row(Modifier.height(30.dp).clip(RoundedCornerShape(10.dp)).border(1.dp, p.borderStrong, RoundedCornerShape(10.dp)).press { store.stop() }.padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.size(10.dp).clip(RoundedCornerShape(2.dp)).background(p.text)); BasicText("Stop", style = ts(13.5f, p.text, 500))
            }
        }
        if (parallel && meta.s("goalPhase") != null) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (a in listOf("claude", "codex")) {
                val on = meta.o("agentState")?.o(a)?.s("state")?.let { it != "idle" && it != "waiting" } == true
                Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    AgentMark(a, 11.dp); BasicText(doing(a), style = ts(12f, if (on) p.text2 else p.text3), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

@Composable
private fun ManualBar(store: DualStore) {
    val p = LocalPal.current
    Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically) {
        BasicText("Who goes next?", style = ts(13f, p.text2))
        for (a in listOf("claude", "codex")) PillBtn(AGENT_NAME[a]!!, { AgentMark(a, 12.dp) }) { store.activeId?.let { store.call("next", it, a) } }
    }
}

@Composable
private fun PillBtn(label: String, icon: (@Composable () -> Unit)?, onClick: () -> Unit) {
    val p = LocalPal.current
    Row(Modifier.height(32.dp).clip(RoundedCornerShape(999.dp)).background(p.raised).border(1.dp, p.borderStrong, RoundedCornerShape(999.dp)).press(onClick = onClick).padding(start = 10.dp, end = 14.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        icon?.invoke(); BasicText(label, style = ts(13f, p.text))
    }
}

// ---------- empty state

private class Example(val icon: List<String>, val label: String, val prompt: String, val mode: String)
private val EXAMPLES = listOf(
    Example(IconData.hammer, "Build something together", "Build a small, polished to-do app in a single HTML file. Claude, propose the structure; Codex, implement it; then refine it together.", "collaborate"),
    Example(IconData.scale, "Debate an idea", "Debate: should a small startup build its backend as a monolith or as microservices?", "debate"),
    Example(IconData.codeXml, "Review my code", "Review the code in this workspace folder for bugs, security issues and readability. One of you builds a list of fixes, the other reviews it.", "build-review"),
    Example(IconData.telescope, "Research a topic", "Research the trade-offs between SQLite and PostgreSQL for a desktop app that may later sync to the cloud. Combine your findings into one recommendation.", "collaborate"),
)

@Composable
private fun Rise(delayMs: Int, scaleFrom: Float = 1f, durationMs: Int = 500, content: @Composable () -> Unit) {
    val a = remember { Animatable(0f) }
    LaunchedEffect(Unit) { delay(delayMs.toLong()); a.animateTo(1f, tween(durationMs, easing = if (scaleFrom < 1f) EaseEmph else EaseStd)) }
    Box(Modifier.graphicsLayer {
        alpha = a.value
        if (scaleFrom < 1f) { val s = scaleFrom + (1 - scaleFrom) * a.value; scaleX = s; scaleY = s } else translationY = (1 - a.value) * 8.dp.toPx()
    }) { content() }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun EmptyState(store: DualStore, host: Host) {
    val p = LocalPal.current
    Column(
        Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.ime.union(WindowInsets.navigationBars).only(WindowInsetsSides.Bottom))
            .verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 24.dp, bottom = 48.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
    ) {
        Spacer(Modifier.height(40.dp))
        Rise(0, 0.94f, 600) { EmptyMark() }
        Spacer(Modifier.height(32.dp))
        Rise(50) { BasicText("Two minds. One workspace.", style = ts(28f, p.text, 600, lh = 1.1f, ls = -0.035f).copy(textAlign = TextAlign.Center)) }
        Spacer(Modifier.height(12.dp))
        Rise(100) {
            BasicText("Give Claude and Codex a problem, and watch them work through it together.", Modifier.widthIn(max = 460.dp),
                style = ts(16f, p.text2, lh = 1.55f).copy(textAlign = TextAlign.Center))
        }
        Spacer(Modifier.height(32.dp))
        Rise(150) {
            Column(Modifier.widthIn(max = 720.dp).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                Composer(store, true, host.onAttach)
                Spacer(Modifier.height(16.dp))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (e in EXAMPLES) Row(Modifier.height(34.dp).clip(RoundedCornerShape(999.dp)).border(1.dp, p.border, RoundedCornerShape(999.dp))
                        .press { store.draft = e.prompt; store.setOpt(JSONObject().put("mode", e.mode).put("target", "both")) }.padding(horizontal = 14.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Ic(e.icon, p.text2, 15.dp); BasicText(e.label, style = ts(13f, p.text2))
                    }
                }
            }
        }
    }
}

/** The empty-state mark: Claude's circle, a moving dash, Codex's ring. */
@Composable
private fun EmptyMark() {
    val p = LocalPal.current
    val t = rememberInfiniteTransition(label = "mark")
    val off by t.animateFloat(80f, 0f, infiniteRepeatable(tween(2400, easing = LinearEasing)), label = "dash")
    Canvas(Modifier.size(168.dp, 44.dp)) {
        val u = size.width / 168f
        drawCircle(p.text, 14 * u, Offset(22 * u, 22 * u))
        drawLine(p.borderStrong, Offset(44 * u, 22 * u), Offset(124 * u, 22 * u), 1.5f * u)
        drawLine(p.text, Offset(44 * u, 22 * u), Offset(124 * u, 22 * u), 1.5f * u, StrokeCap.Round, PathEffect.dashPathEffect(floatArrayOf(14 * u, 66 * u), off * u))
        drawCircle(p.text, 13.25f * u, Offset(146 * u, 22 * u), style = Stroke(1.5f * u))
    }
}

// ---------- friend's chat (read-only, live)

@Composable
private fun FriendConversation(store: DualStore, id: String, host: Host) {
    val p = LocalPal.current
    val d = LocalDensity.current
    val view = androidx.compose.ui.platform.LocalView.current
    val link = store.link
    val peer = link?.s("peerName")?.takeIf { it.isNotBlank() } ?: "Friend"
    val chat = link?.a("chats")?.objects()?.firstOrNull { it.optString("id") == id }
    val me = link?.s("name")
    val list = visible(store.friendMsgs).map { m ->
        if (m.role == "system" || (m.role == "user" && m.j.s("author") != null && m.j.s("author") == me)) m
        else Msg(JSONObject(m.j.toString()).put("remote", JSONObject().put("peer", if (m.role == "user" && m.j.s("author") != null) m.j.s("author") else peer)))
    }
    val live = link?.optString("status") == "connected"
    val state = rememberLazyListState()
    var dockH by remember { mutableStateOf(0) }
    var text by remember { mutableStateOf("") }
    var to by remember { mutableStateOf("both") }
    var sending by remember { mutableStateOf(false) }
    val ctx = ctxFor(store, host, peer, LocalShowImage.current)
    LaunchedEffect(id, list.size, list.lastOrNull()?.text?.length) { if (list.isNotEmpty()) state.scrollToItem(list.size, 100000) }
    Box(Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), state = state, contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 24.dp, bottom = with(d) { dockH.toDp() } + 16.dp)) {
            item {
                Row(Modifier.padding(bottom = 16.dp).fillMaxWidth().border(1.dp, p.border, RoundedCornerShape(16.dp)).padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Ic(IconData.eye, p.text2, 15.dp)
                    BasicText("$peer's chat" + if (chat?.b("running") == true) " · agents working" else "", Modifier.weight(1f), style = ts(13f, p.text, 600))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Dot(if (live) p.ok else p.text3, 6.dp); BasicText(if (live) "Live" else "Offline, last copy", style = ts(12f, p.text2))
                    }
                }
            }
            items(list, key = { it.id }) { m -> Box(Modifier.padding(bottom = 32.dp)) { Enter(m.id !in store.seen) { MessageView(m, false, ctx) } } }
            if (list.isEmpty()) item { BasicText("No messages yet.", Modifier.fillMaxWidth().padding(vertical = 14.dp), style = ts(12.5f, p.text3).copy(textAlign = TextAlign.Center)) }
        }
        Dock(Modifier.align(Alignment.BottomCenter).onSizeChanged { dockH = it.height }) {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(p.raised).border(1.dp, p.borderStrong, RoundedCornerShape(24.dp)).padding(8.dp)) {
                BasicTextField(text, { text = it }, Modifier.fillMaxWidth().heightIn(min = 30.dp, max = 200.dp).padding(start = 10.dp, end = 10.dp, top = 8.dp, bottom = 6.dp),
                    enabled = live, textStyle = ts(15f, p.text, lh = 1.55f), cursorBrush = SolidColor(p.text),
                    decorationBox = { inner -> Box { if (text.isEmpty()) BasicText(if (live) "Message $peer's agents in this chat. $peer sees it too." else "$peer's Dual is offline", style = ts(15f, p.text3, lh = 1.55f)); inner() } })
                Row(Modifier.fillMaxWidth().padding(start = 8.dp, end = 2.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    BasicText("To $peer's", style = ts(12.5f, p.text3))
                    Seg(listOf("both" to "Both", "claude" to "Claude", "codex" to "Codex"), to, small = true) { to = it }
                    Spacer(Modifier.weight(1f))
                    val ok = live && text.isNotBlank() && !sending
                    Box(Modifier.size(36.dp).clip(RoundedCornerShape(16.dp)).background(if (ok) p.btn else p.active).press(enabled = ok) {
                        view.performHapticFeedback(android.view.HapticFeedbackConstants.CONFIRM)
                        sending = true
                        store.friendSay(text.trim(), to) { done -> sending = false; if (done) text = "" }
                    }, contentAlignment = Alignment.Center) { Ic(IconData.arrowUp, if (ok) p.btnText else p.text3, 17.dp, 2.2f) }
                }
            }
            BasicText("$peer's agents answer read-only unless $peer allows edits.", Modifier.fillMaxWidth().padding(top = 8.dp), style = ts(12f, p.text3).copy(textAlign = TextAlign.Center))
        }
    }
}

// ---------- sidebar

@Composable
private fun SidebarOverlay(store: DualStore) {
    val p = LocalPal.current
    val st = remember { MutableTransitionState(false) }
    st.targetState = store.sidebar
    val kb = LocalSoftwareKeyboardController.current
    LaunchedEffect(store.sidebar) { if (store.sidebar) kb?.hide() }
    AnimatedVisibility(st, enter = fadeIn(tween(320)), exit = fadeOut(tween(220))) {
        Box(Modifier.fillMaxSize().background(p.scrim).clickable(remember { MutableInteractionSource() }, null) { store.sidebar = false })
    }
    val w = minOf(LocalConfiguration.current.screenWidthDp * 0.86f, 340f).dp
    AnimatedVisibility(st, enter = slideInHorizontally(tween(320, easing = EaseEmph)) { -(it * 1.05f).toInt() }, exit = slideOutHorizontally(tween(220, easing = EaseExit)) { -(it * 1.05f).toInt() }) {
        var drag by remember { mutableStateOf(0f) }
        Box(Modifier.width(w).fillMaxHeight().pointerInput(Unit) {
            detectHorizontalDragGestures(onDragStart = { drag = 0f }, onDragEnd = { if (drag < -60f) store.sidebar = false }) { _, dx -> drag += dx }
        }) { Sidebar(store) }
    }
}

@Composable
private fun Sidebar(store: DualStore) {
    val p = LocalPal.current
    val scope = rememberCoroutineScope()
    val q = store.search.trim().lowercase()
    val list = if (q.isEmpty()) store.sessions else store.sessions.filter { it.optString("title").lowercase().contains(q) || it.optString("preview").lowercase().contains(q) }
    val pinned = list.filter { it.b("pinned") }
    val recent = list.filter { !it.b("pinned") }
    val link = store.link
    val friends = if (link?.b("linked") == true && link.b("useFriend")) (link.a("chats")?.objects() ?: emptyList()).filter { q.isEmpty() || it.optString("title").lowercase().contains(q) || it.optString("preview").lowercase().contains(q) } else emptyList()
    val activeId = if (store.friendActive != null) null else store.activeId
    var searchFocused by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().shadow(if (p.dark) 24.dp else 16.dp, RoundedCornerShape(0.dp)).background(p.bg)
        .drawBehind { drawLine(p.border, Offset(size.width, 0f), Offset(size.width, size.height), 1.dp.toPx()) }
        .windowInsetsPadding(WindowInsets.navigationBars.only(WindowInsetsSides.Bottom)).padding(start = 12.dp, end = 12.dp, top = 4.dp, bottom = 12.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)) {
        SideBtn(IconData.squarePen, "New session") { scope.launch { store.newSession() } }
        Row(Modifier.fillMaxWidth().height(36.dp).clip(RoundedCornerShape(10.dp)).background(if (searchFocused) p.surface2 else Color.Transparent).padding(horizontal = 10.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Ic(IconData.search, p.text2, 15.dp)
            BasicTextField(store.search, { store.search = it }, Modifier.weight(1f).onFocusChanged { searchFocused = it.isFocused }, singleLine = true,
                textStyle = ts(13.5f, p.text), cursorBrush = SolidColor(p.text),
                decorationBox = { inner -> Box { if (store.search.isEmpty()) BasicText("Search sessions", style = ts(13.5f, p.text3)); inner() } })
        }
        LazyColumn(Modifier.weight(1f).fillMaxWidth()) {
            if (pinned.isNotEmpty()) { item { SideSection("Pinned") }; items(pinned, key = { "p" + it.optString("id") }) { SideItem(store, it, it.optString("id") == activeId) } }
            if (recent.isNotEmpty()) { item { SideSection("Recent") }; items(recent, key = { "r" + it.optString("id") }) { SideItem(store, it, it.optString("id") == activeId) } }
            if (friends.isNotEmpty()) {
                item { SideSection("${link?.optString("peerName")}'s chats" + if (link?.optString("status") != "connected") " · offline" else "") }
                items(friends, key = { "f" + it.optString("id") }) { c ->
                    val active = c.optString("id") == store.friendActive
                    Row(Modifier.fillMaxWidth().height(34.dp).clip(RoundedCornerShape(10.dp)).background(if (active) p.sideActive else Color.Transparent).press { store.openFriend(c.optString("id")) }.padding(start = 10.dp, end = 6.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (c.b("running")) LiveDot(p.text)
                        BasicText(c.optString("title"), Modifier.weight(1f), style = ts(13.5f, if (active) p.text else p.text2), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
            if (list.isEmpty()) item { BasicText(if (q.isNotEmpty()) "No matching sessions" else "No sessions yet", Modifier.padding(horizontal = 10.dp, vertical = 12.dp), style = ts(13f, p.text3)) }
        }
        Column(Modifier.fillMaxWidth().drawBehind { drawLine(p.border, Offset(0f, 0f), Offset(size.width, 0f), 1.dp.toPx()) }.padding(top = 8.dp)) {
            Usage(store)
            SideBtn(IconData.settings, "Settings") { store.sidebar = false; store.settingsOpen = true }
        }
    }
}

@Composable
private fun SideBtn(icon: List<String>, label: String, onClick: () -> Unit) {
    val p = LocalPal.current
    Row(Modifier.fillMaxWidth().height(36.dp).clip(RoundedCornerShape(10.dp)).press(onClick = onClick).padding(horizontal = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Ic(icon, p.text2, 16.dp); BasicText(label, style = ts(13.5f, p.text))
    }
}

@Composable
private fun SideSection(t: String) = BasicText(t, Modifier.padding(start = 10.dp, end = 10.dp, top = 16.dp, bottom = 4.dp), style = ts(12f, LocalPal.current.text3, 500))

@Composable
private fun SideItem(store: DualStore, s: JSONObject, active: Boolean) {
    val p = LocalPal.current
    val id = s.optString("id")
    var menu by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf(s.optString("title")) }
    var confirm by remember { mutableStateOf(false) }
    LaunchedEffect(confirm) { if (confirm) { delay(2500); confirm = false } }
    val fr = remember { FocusRequester() }
    Box {
        Row(Modifier.fillMaxWidth().height(34.dp).clip(RoundedCornerShape(10.dp)).background(if (active || menu) p.sideActive else Color.Transparent)
            .press(onLongClick = { menu = true }) { if (!editing) store.open(id) }.padding(start = 10.dp, end = 6.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (s.b("running")) LiveDot(p.text)
            if (editing) {
                LaunchedEffect(Unit) { fr.requestFocus() }
                val commit = { editing = false; if (name.isNotBlank() && name != s.optString("title")) store.call("update", id, JSONObject().put("title", name.trim())) }
                BasicTextField(name, { name = it }, Modifier.weight(1f).focusRequester(fr).onFocusChanged { if (!it.isFocused && editing) commit() }, singleLine = true,
                    textStyle = ts(13.5f, p.text), cursorBrush = SolidColor(p.text), keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { commit() }))
            } else BasicText(s.optString("title"), Modifier.weight(1f), style = ts(13.5f, if (active) p.text else p.text2), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Pop(menu, { menu = false }, 220.dp, above = false) {
            MenuItem("Rename", icon = { Ic(IconData.pencil, p.text2, 16.dp) }) { menu = false; name = s.optString("title"); editing = true }
            MenuItem(if (s.b("pinned")) "Unpin" else "Pin", icon = { Ic(if (s.b("pinned")) IconData.pinOff else IconData.pin, p.text2, 16.dp) }) { menu = false; store.call("update", id, JSONObject().put("pinned", !s.b("pinned"))) }
            MenuItem(if (confirm) "Tap again to delete" else "Delete", danger = confirm, icon = { Ic(IconData.trash2, if (confirm) p.err else p.text2, 16.dp) }) {
                if (!confirm) confirm = true
                else { menu = false; store.call("remove", id); if (store.activeId == id) store.open(null) }
            }
        }
    }
}

@Composable
private fun Usage(store: DualStore) {
    val p = LocalPal.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    Column(Modifier.padding(start = 10.dp, end = 10.dp, top = 10.dp, bottom = 6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            BasicText("Usage left", Modifier.weight(1f), style = ts(12f, p.text3, 500))
            BasicText("5h", Modifier.width(52.dp), style = ts(11f, p.text3))
            BasicText("week", Modifier.width(52.dp), style = ts(11f, p.text3))
            Box(Modifier.size(22.dp).clip(RoundedCornerShape(6.dp)).press(enabled = !busy) {
                busy = true
                scope.launch { runCatching { store.limits = store.api.call("refreshLimits", "all") as? JSONObject ?: store.limits }; busy = false }
            }, contentAlignment = Alignment.Center) { if (busy) Spinner(p.text3, 12.dp) else Ic(IconData.refreshCw, p.text3, 12.dp) }
        }
        for (a in listOf("claude", "codex")) Row(Modifier.height(24.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AgentMark(a, 11.dp)
            BasicText(AGENT_NAME[a]!!, Modifier.weight(1f), style = ts(12.5f, p.text2))
            for (k in listOf("fiveHour", "weekly")) {
                val w = store.limits?.o(a)?.o(k)
                val left = w?.let { (100 - it.optDouble("pct", 0.0)).coerceIn(0.0, 100.0).toFloat() }
                Row(Modifier.width(52.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Ring(left)
                    BasicText(left?.let { "${it.toInt()}%" } ?: "—", style = ts(12f, when { left == null -> p.text; left <= 10 -> p.err; left <= 25 -> p.warn; else -> p.text }))
                }
            }
        }
    }
}

// ---------- activity (a bottom sheet on phones)

private val STATE_LABEL = mapOf("idle" to "Idle", "waiting" to "Waiting", "planning" to "Planning", "generating" to "Generating", "reviewing" to "Reviewing", "completed" to "Completed", "failed" to "Connection failed")

@Composable
private fun ActivitySheet(store: DualStore) {
    val p = LocalPal.current
    val st = remember { MutableTransitionState(false) }
    st.targetState = store.activity
    AnimatedVisibility(st, enter = fadeIn(tween(320)), exit = fadeOut(tween(200))) {
        Box(Modifier.fillMaxSize().background(p.scrim).clickable(remember { MutableInteractionSource() }, null) { store.activity = false })
    }
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
        AnimatedVisibility(st, enter = slideInVertically(tween(320, easing = EaseEmph)) { it }, exit = slideOutVertically(tween(200)) { it }) {
            Column(Modifier.fillMaxWidth().fillMaxHeight(0.72f).shadow(24.dp, RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)).clip(RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp))
                .background(p.bg).border(1.dp, p.border, RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp))
                .verticalScroll(rememberScrollState()).windowInsetsPadding(WindowInsets.navigationBars.only(WindowInsetsSides.Bottom)).padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp)) {
                Row(Modifier.fillMaxWidth().padding(top = 12.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    BasicText("Agents", Modifier.weight(1f), style = ts(12f, p.text3, 500))
                    IconBtn(IconData.x) { store.activity = false }
                }
                val meta = store.meta
                val msgs = store.messages.filter { !it.superseded }
                val running = meta?.b("running") == true
                for (a in listOf("claude", "codex")) {
                    val raw = meta?.o("agentState")?.o(a)?.s("state")
                    val last = msgs.lastOrNull { it.role == a && it.kind == null && it.remote == null }
                    val state = when { running && raw != null && raw != "idle" -> raw; !running && last?.status == "error" -> "failed"; !running && last?.status == "done" -> "completed"; else -> raw ?: "idle" }
                    val stats = meta?.o("agents")?.o(a)?.o("stats")
                    val model = meta?.o("agents")?.o(a)?.s("model")?.ifEmpty { null } ?: store.settings?.o("models")?.s(a)?.ifEmpty { null } ?: "CLI default"
                    val task = if (running) meta?.o("agentState")?.o(a)?.s("task") ?: "" else ""
                    Column(Modifier.fillMaxWidth().padding(top = 12.dp, bottom = 16.dp)) {
                        Row(Modifier.padding(bottom = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            AgentMark(a, 16.dp); BasicText(AGENT_NAME[a]!!, Modifier.weight(1f), style = ts(14f, p.text, 600))
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                when (state) {
                                    "generating", "reviewing", "planning" -> LiveDot(p.text, 7.dp)
                                    "waiting" -> Box(Modifier.size(7.dp).border(1.5.dp, p.text2, CircleShape))
                                    "completed" -> Dot(p.ok); "failed" -> Dot(p.err); else -> Dot(p.text3)
                                }
                                BasicText(STATE_LABEL[state] ?: state, style = ts(12f, if (state == "failed") p.err else p.text2))
                            }
                        }
                        Kv("Model", model, mono = true)
                        Kv("Messages", "${stats?.optInt("messages", 0) ?: 0}")
                        Kv("Last response", fmtDuration(stats?.optLong("lastDurationMs", 0)))
                        Kv("Tokens in", stats?.optLong("inputTokens", 0)?.takeIf { it > 0 }?.let { "%,d".format(it) } ?: "—")
                        Kv("Tokens out", stats?.optLong("outputTokens", 0)?.takeIf { it > 0 }?.let { "%,d".format(it) } ?: "—")
                        if (a == "claude") Kv("Cost (API est.)", stats?.optDouble("costUsd", 0.0)?.takeIf { it > 0 }?.let { "$" + "%.4f".format(it) } ?: "—")
                        if (task.isNotEmpty()) BasicText(if (task.length > 160) task.take(160) + "…" else task, Modifier.padding(top = 7.dp).fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(p.surface2).padding(horizontal = 8.dp, vertical = 6.dp), style = ts(12f, p.text2, mono = true))
                    }
                    if (a == "claude") Box(Modifier.fillMaxWidth().height(1.dp).background(p.border))
                }
                BasicText("Session", Modifier.padding(top = 20.dp, bottom = 8.dp), style = ts(12f, p.text3, 500))
                if (meta != null) {
                    val mode = meta.s("mode") ?: "collaborate"
                    val tgt = meta.s("target") ?: "both"
                    Kv("Messages", "${msgs.count { it.kind == null }}")
                    Kv("Mode", if (tgt == "both") MODE_LABEL[mode] ?: mode else "${AGENT_NAME[tgt]} only")
                    val s = store.settings
                    Kv("Turn limit", when (mode) { "goal" -> "${s?.optInt("goalMaxTurns", 30)} rounds"; "loop" -> "${s?.optInt("goalMaxTurns", 30)} turns"; else -> "${s?.optInt("maxTurns", 6)} per message" })
                    Kv("Status", if (running) "Running" else "Idle")
                    BasicText("Workspace folder", Modifier.padding(top = 20.dp, bottom = 2.dp), style = ts(12f, p.text3, 500))
                    BasicText(meta.s("cwd") ?: "Created when the session starts", Modifier.padding(top = 6.dp).fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(p.surface2).padding(horizontal = 10.dp, vertical = 8.dp), style = ts(12f, p.text2, mono = true))
                } else BasicText("Start a session to see activity.", style = ts(13f, p.text2))
            }
        }
    }
}

@Composable
private fun Kv(k: String, v: String, mono: Boolean = false) {
    val p = LocalPal.current
    Row(Modifier.fillMaxWidth().padding(vertical = 3.5.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        BasicText(k, style = ts(12.5f, p.text3))
        BasicText(v, Modifier.weight(1f), style = ts(12.5f, p.text, mono = mono).copy(textAlign = TextAlign.End), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

// ---------- settings (full screen on phones, tabs on top)

@Composable
private fun SettingsSheet(store: DualStore, host: Host) {
    val p = LocalPal.current
    val st = remember { MutableTransitionState(false) }
    st.targetState = store.settingsOpen
    var tab by remember { mutableStateOf("general") }
    AnimatedVisibility(st, enter = fadeIn(tween(200)) + scaleIn(tween(240, easing = EaseEmph), 0.98f), exit = fadeOut(tween(160))) {
        Column(Modifier.fillMaxSize().background(p.surface).clickable(remember { MutableInteractionSource() }, null) {}.windowInsetsPadding(WindowInsets.safeDrawing)) {
            Row(Modifier.fillMaxWidth().background(p.navBg).drawBehind { drawLine(p.border, Offset(0f, size.height), Offset(size.width, size.height), 1.dp.toPx()) }.padding(12.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for ((id, label, icon) in listOf(Triple("general", "General", IconData.settings), Triple("remote", "Remote", IconData.smartphone), Triple("experimental", "Experimental", IconData.flaskConical))) {
                        Row(Modifier.height(36.dp).clip(RoundedCornerShape(999.dp)).background(if (tab == id) p.sideActive else Color.Transparent).press { tab = id }.padding(horizontal = 12.dp),
                            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Ic(icon, p.text2, 16.dp); BasicText(label, style = ts(13.5f, p.text))
                        }
                    }
                }
                IconBtn(IconData.x) { store.settingsOpen = false }
            }
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 24.dp, bottom = 32.dp)) {
                when (tab) {
                    "general" -> {
                        H3("General")
                        Field("Theme", "Light, dark, or follow the system. This is Dual's setting, so it changes on the PC too.") {
                            Seg(listOf("system" to "System", "light" to "Light", "dark" to "Dark"), store.settings?.s("theme") ?: "system") { v ->
                                store.call("settings", JSONObject().put("theme", v)); store.settings = store.settings?.let { JSONObject(it.toString()).put("theme", v) }
                            }
                        }
                        val turns = store.settings?.optInt("maxTurns", 6) ?: 6
                        Field("Agent turns per message", "How many times the agents may answer each other after one message.") {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Btn("−", false, small = true) { if (turns > 1) store.call("settings", JSONObject().put("maxTurns", turns - 1)).also { store.settings = store.settings?.let { JSONObject(it.toString()).put("maxTurns", turns - 1) } } }
                                BasicText("$turns", Modifier.width(28.dp), style = ts(14f, p.text, 500).copy(textAlign = TextAlign.Center))
                                Btn("+", false, small = true) { if (turns < 20) store.call("settings", JSONObject().put("maxTurns", turns + 1)).also { store.settings = store.settings?.let { JSONObject(it.toString()).put("maxTurns", turns + 1) } } }
                            }
                        }
                        Field("All settings", "Skills, MCP, models and the rest are in the classic view.", last = true) { Btn("Open classic view", false, small = true) { host.onClassic() } }
                    }
                    "remote" -> {
                        H3("Remote")
                        Field("This phone", "Paired with Dual on your PC at ${store.api.origin.removePrefix("http://")}.") { Dot(if (store.offline) p.text3 else p.ok, 8.dp) }
                        Field("Pair again", "Scan a new QR code from Dual → Settings → Remote.", last = true) { Btn("Scan QR code", false, small = true) { host.onRescan() } }
                    }
                    else -> {
                        H3("Experimental")
                        BasicText("Features still being tried out. They may be rough or missing things.", Modifier.padding(bottom = 8.dp), style = ts(13f, p.text2, lh = 1.55f))
                        Field("Native app", "You're using the phone's own screens instead of the web view. Turn it off to go back to the classic view.", last = true) { Switch(true) { if (!it) host.onClassic() } }
                    }
                }
            }
        }
    }
}

@Composable
private fun H3(t: String) = BasicText(t, Modifier.padding(bottom = 24.dp), style = ts(18f, LocalPal.current.text, 600, ls = -0.01f))

@Composable
private fun Field(label: String, hint: String?, last: Boolean = false, control: @Composable () -> Unit) {
    val p = LocalPal.current
    Row(Modifier.fillMaxWidth().then(if (last) Modifier else Modifier.drawBehind { drawLine(p.border, Offset(0f, size.height), Offset(size.width, size.height), 1.dp.toPx()) }).padding(vertical = 16.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(24.dp)) {
        Column(Modifier.weight(1f)) {
            BasicText(label, style = ts(14f, p.text))
            if (hint != null) BasicText(hint, Modifier.padding(top = 2.dp), style = ts(12.5f, p.text2, lh = 1.45f))
        }
        control()
    }
}

// ---------- toasts, offline, unpaired

@Composable
private fun Toasts(store: DualStore) {
    val p = LocalPal.current
    Column(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars).padding(top = 56.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (t in store.toasts.toList()) key(t.id) {
            val vis = remember { MutableTransitionState(false) }.apply { targetState = true }
            AnimatedVisibility(vis, enter = fadeIn(tween(200)) + slideInVertically(tween(240, easing = EaseStd)) { -it / 2 }) {
                Row(Modifier.widthIn(max = 560.dp).padding(horizontal = 16.dp).shadow(16.dp, RoundedCornerShape(14.dp)).clip(RoundedCornerShape(14.dp)).background(p.btn)
                    .press { store.toasts.remove(t) }.padding(start = 14.dp, end = 12.dp, top = 10.dp, bottom = 10.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    val (icon, color) = when (t.level) {
                        "error" -> IconData.circleAlert to (if (p.dark) p.err else Color(0xFFFF8A80))
                        "warning" -> IconData.triangleAlert to Color(0xFFF5C26B)
                        "success" -> IconData.check to (if (p.dark) Color(0xFF1F9D55) else Color(0xFF6EE7A0))
                        else -> IconData.info to p.btnText
                    }
                    Ic(icon, color, 15.dp)
                    BasicText(t.text, Modifier.weight(1f, fill = false), style = ts(13f, p.btnText))
                    Ic(IconData.x, p.btnText.copy(alpha = 0.6f), 15.dp)
                }
            }
        }
    }
}

@Composable
private fun Offline(wasReady: Boolean, host: Host) {
    val p = LocalPal.current
    Box(Modifier.fillMaxSize().background(p.bg.copy(alpha = if (wasReady) 0.7f else 1f)).clickable(remember { MutableInteractionSource() }, null) {}, contentAlignment = Alignment.Center) {
        if (!wasReady) { Spinner(p.text3, 20.dp); return@Box }
        Column(Modifier.widthIn(max = 420.dp).padding(16.dp).clip(RoundedCornerShape(24.dp)).background(p.raised).border(1.dp, p.border, RoundedCornerShape(24.dp)).padding(28.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Spinner(p.text3, 20.dp)
            BasicText("Can't reach Dual", style = ts(17f, p.text, 600))
            BasicText("Trying to reconnect… Make sure Dual is open on your PC, and that this phone is on the same Wi-Fi (or Tailscale is on, on both).", style = ts(13.5f, p.text2, lh = 1.5f).copy(textAlign = TextAlign.Center))
            Spacer(Modifier.height(6.dp))
            Btn("Scan a new QR code", false) { host.onRescan() }
        }
    }
}

@Composable
private fun Unpaired(host: Host) {
    val p = LocalPal.current
    Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
        Column(Modifier.widthIn(max = 380.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            BasicText("This phone isn't paired", style = ts(22f, p.text, 600, ls = -0.01f))
            BasicText("On your PC, open Dual and go to Settings → Remote, then tap Show QR code and scan it. If you removed this phone there, pair it again the same way.", style = ts(14.5f, p.text2, lh = 1.55f))
            Btn("Scan QR code", true) { host.onRescan() }
        }
    }
}

