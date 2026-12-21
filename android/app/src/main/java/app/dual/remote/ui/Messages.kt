package app.dual.remote.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import org.json.JSONObject

/** Fade + rise in, like the classic view's messages (only for new ones). */
@Composable
fun Enter(animate: Boolean, content: @Composable () -> Unit) {
    val a = remember { Animatable(if (animate) 0f else 1f) }
    LaunchedEffect(Unit) { a.animateTo(1f, tween(320, easing = EaseStd)) }
    Box(Modifier.graphicsLayer { alpha = a.value; translationY = (1 - a.value) * 8.dp.toPx() }) { content() }
}

/** The classic view's `.shimmer`: a light sweep over live text. */
@Composable
fun shimmer(base: TextStyle): TextStyle {
    val p = LocalPal.current
    val t = rememberInfiniteTransition(label = "shimmer")
    val x by t.animateFloat(-600f, 600f, infiniteRepeatable(tween(1800, easing = LinearEasing)), label = "shimmer")
    return base.copy(brush = Brush.linearGradient(listOf(p.text3, p.text, p.text3), start = Offset(x, 0f), end = Offset(x + 600f, 0f)))
}

@Composable
fun Skeleton(widthFraction: Float) {
    val p = LocalPal.current
    val t = rememberInfiniteTransition(label = "skeleton")
    val x by t.animateFloat(-800f, 800f, infiniteRepeatable(tween(1600, easing = LinearEasing)), label = "skeleton")
    Box(Modifier.fillMaxWidth(widthFraction).height(12.dp).clip(RoundedCornerShape(6.dp))
        .background(Brush.linearGradient(listOf(p.surface2, p.hover, p.surface2), start = Offset(x, 0f), end = Offset(x + 800f, 0f))))
}

@Composable
fun Tag(text: String, strong: Boolean = false, color: Color? = null) {
    val p = LocalPal.current
    BasicText(text, Modifier.border(1.dp, if (strong) p.borderStrong else p.border, RoundedCornerShape(999.dp)).padding(horizontal = 8.dp, vertical = 1.dp),
        style = ts(11.5f, color ?: if (strong) p.text else p.text2), maxLines = 1)
}

@Composable
fun IconBtn(icon: List<String>, size: Dp = 32.dp, iconSize: Dp = 17.dp, on: Boolean = false, color: Color? = null, onClick: () -> Unit) {
    val p = LocalPal.current
    Box(Modifier.size(size).clip(RoundedCornerShape(10.dp)).press(onClick = onClick), contentAlignment = Alignment.Center) {
        Ic(icon, color ?: if (on) p.text else p.text2, iconSize)
    }
}

private fun clean(t: String) = t
    .replace(Regex("\\[PLAN\\][\\s\\S]*?(\\[/PLAN\\]|$)", RegexOption.IGNORE_CASE), "")
    .replace(Regex("\\[NO AGREEMENT\\]", RegexOption.IGNORE_CASE), "")
    .replace(Regex("\\n?[ \\t]*\\[(FINAL|GOAL COMPLETE)\\][ \\t]*\\s*$"), "")
    .trimEnd()

private val PHASE_LABEL = mapOf("plan" to "Plan", "build" to "Build", "check" to "Cross-check")

class MsgCtx(
    val friend: String,
    val owner: String?,
    val onLink: (String) -> Unit,
    val imageUrl: (String) -> String?,
    val attachmentUrl: (String) -> String?,
    val onRegenerate: (String) -> Unit,
)

@Composable
fun MessageView(m: Msg, canRegenerate: Boolean, c: MsgCtx) {
    when {
        m.kind == "plan" && m.j.o("plan") != null -> PlanCard(m)
        m.kind == "ask" -> AskCard(m, c)
        m.kind == "ask-in" -> SideCard(
            head = if (c.owner != null) "${m.j.s("askFrom") ?: "An agent"} asked ${c.owner}'s ${AGENT_NAME[m.role]}" else "Question from ${m.j.s("askFrom") ?: "your friend's agent"} · answered by your ${AGENT_NAME[m.role]}",
            icon = IconData.arrowDownLeft, m = m, c = c, waiting = "Answering…",
        )
        m.kind == "btw" -> SideCard("Side question to ${AGENT_NAME[m.role]} · not shared with the other agent", IconData.messageCircleQuestion, m, c, "Thinking about it…")
        m.kind == "note" -> Note(m)
        m.role == "user" -> UserMsg(m, c)
        else -> AgentMsg(m, canRegenerate, c)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Head(content: @Composable () -> Unit) {
    FlowRow(Modifier.fillMaxWidth().heightIn(min = 24.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.Center) { content() }
}

@Composable
private fun UserMsg(m: Msg, c: MsgCtx) {
    val p = LocalPal.current
    val peer = m.remote
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.heightIn(min = 24.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            AgentMark("user", letter = peer?.let { (it.firstOrNull() ?: 'F').uppercase() })
            BasicText(peer ?: "You", style = ts(14f, p.text, 600, ls = -0.01f))
            if (peer != null) Tag("friend", color = p.text3)
            if (m.j.has("goal") && m.j.opt("goal") != false && !m.j.isNull("goal")) Tag("Goal", strong = true)
            m.j.s("skill")?.let { Tag("/$it") }
            m.j.s("target")?.takeIf { it != "both" }?.let { Tag("to ${AGENT_NAME[it]}") }
        }
        val files = m.j.a("attachments")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: emptyList()
        if (files.isNotEmpty()) Attachments(files, c)
        val count = m.j.optInt("attachedCount", 0)
        if (count > 0) FileChip("$count attached file${if (count > 1) "s" else ""} (on $peer's PC)")
        if (m.text.isNotEmpty()) SelectionContainer {
            BasicText(m.text, Modifier.clip(RoundedCornerShape(16.dp)).background(p.bubble).padding(horizontal = 14.dp, vertical = 10.dp), style = ts(15.5f, p.text, lh = 1.5f))
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Attachments(files: List<String>, c: MsgCtx) {
    val p = LocalPal.current
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (f in files) {
            val url = c.attachmentUrl(f)
            if (url != null) NetImage(url, Modifier.widthIn(max = 320.dp).heightIn(max = 240.dp).clip(RoundedCornerShape(16.dp)).border(1.dp, p.border, RoundedCornerShape(16.dp)), ContentScale.Fit)
            else FileChip(f.split('/', '\\').last())
        }
    }
}

@Composable
fun FileChip(name: String, onRemove: (() -> Unit)? = null) {
    val p = LocalPal.current
    Row(Modifier.height(28.dp).widthIn(max = 260.dp).clip(RoundedCornerShape(10.dp)).background(p.surface2).padding(start = 10.dp, end = if (onRemove != null) 6.dp else 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Ic(IconData.paperclip, p.text2, 12.dp)
        BasicText(name, Modifier.weight(1f, fill = false), style = ts(12.5f, p.text2), maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (onRemove != null) Box(Modifier.size(18.dp).clip(RoundedCornerShape(5.dp)).press(onClick = onRemove), contentAlignment = Alignment.Center) { Ic(IconData.x, p.text3, 13.dp) }
    }
}

@Composable
private fun AgentMsg(m: Msg, canRegenerate: Boolean, c: MsgCtx) {
    val p = LocalPal.current
    val clip = LocalClipboardManager.current
    var showMeta by remember { mutableStateOf(false) }
    var copied by remember { mutableStateOf(false) }
    LaunchedEffect(copied) { if (copied) { delay(1400); copied = false } }
    val live = m.live
    val peer = m.remote
    Column(Modifier.fillMaxWidth().graphicsLayer { alpha = 1f }, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.fillMaxWidth().heightIn(min = 24.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.graphicsLayer { alpha = if (peer != null) 0.55f else 1f }) { AgentMark(m.role) }
            BasicText(if (peer != null) "$peer's ${AGENT_NAME[m.role]}" else AGENT_NAME[m.role] ?: m.role, style = ts(14f, p.text, 600, ls = -0.01f), maxLines = 1)
            if (peer != null) Tag("friend's agent", color = p.text3)
            m.model?.let { BasicText(it, Modifier.weight(1f, fill = false), style = ts(12f, p.text3, mono = true), maxLines = 1, overflow = TextOverflow.Ellipsis) }
            m.j.s("phase")?.let { ph -> Tag((if (m.j.optInt("round", 0) > 0) "R${m.j.optInt("round")} · " else "") + (PHASE_LABEL[ph] ?: ph)) }
            Spacer(Modifier.weight(1f))
            if (!live && m.status != "error") Row(Modifier.padding(end = 0.dp)) {
                IconBtn(if (copied) IconData.check else IconData.copy, 28.dp, 15.dp) { clip.setText(AnnotatedString(clean(m.text))); copied = true }
                if (canRegenerate) IconBtn(IconData.rotateCcw, 28.dp, 15.dp) { c.onRegenerate(m.id) }
                IconBtn(IconData.info, 28.dp, 15.dp, on = showMeta) { showMeta = !showMeta }
            }
        }
        Column {
            Steps(m.steps, live)
            val text = clean(m.text)
            if (text.isNotEmpty()) SelectionContainer { Markdown(text, c.onLink, c.imageUrl) }
            else if (live && m.steps.isEmpty()) Column(Modifier.padding(vertical = 6.dp).widthIn(max = 420.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { Skeleton(0.92f); Skeleton(0.7f) }
            if (m.status == "error") ErrBox(m.j.s("error") ?: "Something went wrong.")
            if (m.status == "interrupted") Row(Modifier.padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Ic(IconData.circleSlash, p.text3, 13.dp); BasicText("Interrupted", style = ts(12.5f, p.text3))
            }
            AnimatedVisibility(showMeta && !live, enter = fadeIn(tween(200)) + expandVertically(tween(200, easing = EaseStd)), exit = fadeOut(tween(200)) + shrinkVertically(tween(200, easing = EaseStd))) {
                MetaRow(m)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun MetaRow(m: Msg) {
    val p = LocalPal.current
    val meta = m.j.o("meta") ?: JSONObject()
    FlowRow(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        val st = ts(12f, p.text3)
        BasicText("Time ${fmtDuration(meta.optLong("durationMs", 0))}", style = st)
        if (meta.has("inputTokens")) BasicText("Input ${"%,d".format(meta.optLong("inputTokens"))} tokens", style = st)
        if (meta.has("outputTokens")) BasicText("Output ${"%,d".format(meta.optLong("outputTokens"))} tokens", style = st)
        if (meta.has("costUsd")) BasicText("Cost $${"%.4f".format(meta.optDouble("costUsd"))}", style = st)
        m.model?.let { BasicText("Model $it", style = st) }
    }
}

fun fmtDuration(ms: Long?): String {
    if (ms == null || ms <= 0) return "—"
    val s = ms / 1000.0
    return if (s < 60) "%.1fs".format(s) else "${(s / 60).toInt()}m ${(s % 60).toInt()}s"
}

@Composable
fun ErrBox(text: String) {
    val p = LocalPal.current
    BasicText(text, Modifier.padding(top = 6.dp).fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(p.errSoft).padding(horizontal = 12.dp, vertical = 10.dp), style = ts(13f, p.err, mono = true))
}

private fun stepIcon(type: String) = when (type) {
    "command" -> IconData.squareTerminal; "file" -> IconData.fileText; "read" -> IconData.fileSearch
    "search" -> IconData.search; "note" -> IconData.listChecks; else -> IconData.wrench
}

private fun summarize(steps: List<JSONObject>): String {
    var cmd = 0; var file = 0; var other = 0
    for (s in steps) when (s.optString("type")) { "command" -> cmd++; "file" -> file++; else -> other++ }
    val parts = ArrayList<String>()
    if (cmd > 0) parts.add("$cmd command${if (cmd > 1) "s" else ""}")
    if (file > 0) parts.add("$file file change${if (file > 1) "s" else ""}")
    if (other > 0) parts.add("$other other step${if (other > 1) "s" else ""}")
    return parts.joinToString(", ")
}

@Composable
private fun Steps(steps: List<JSONObject>, live: Boolean) {
    if (steps.isEmpty()) return
    val p = LocalPal.current
    var open by remember { mutableStateOf(false) }
    val rot by animateFloatAsState(if (open) 90f else 0f, tween(200, easing = EaseStd), label = "chev")
    val current = steps.lastOrNull { it.optString("status") == "running" }
    Column(Modifier.padding(top = 2.dp, bottom = 8.dp)) {
        Row(Modifier.padding(start = 0.dp).clip(RoundedCornerShape(8.dp)).press { open = !open }.padding(start = 0.dp, end = 8.dp, top = 3.dp, bottom = 3.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Box(Modifier.graphicsLayer { rotationZ = rot }) { Ic(IconData.chevronRight, p.text2, 14.dp) }
            if (live && current != null) {
                val t = current.optString("title").lineSequence().first().take(70)
                BasicText((if (current.optString("type") == "command") "Running " else "Working: ") + t, style = shimmer(ts(13f, p.text2)), maxLines = 1, overflow = TextOverflow.Ellipsis)
            } else BasicText("${if (live) "Working" else "Worked"} · ${summarize(steps)}", style = ts(13f, p.text2))
        }
        AnimatedVisibility(open, enter = fadeIn(tween(250)) + expandVertically(tween(250, easing = EaseStd)), exit = fadeOut(tween(250)) + shrinkVertically(tween(250, easing = EaseStd))) {
            Column(Modifier.padding(start = 7.dp, top = 4.dp).drawBehind { drawLine(p.border, Offset(0f, 0f), Offset(0f, size.height), 1.dp.toPx()) }.padding(start = 14.dp, top = 2.dp, bottom = 2.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp)) {
                for (s in steps) StepRow(s)
            }
        }
    }
}

@Composable
private fun StepRow(s: JSONObject) {
    val p = LocalPal.current
    var open by remember { mutableStateOf(false) }
    val type = s.optString("type")
    val status = s.optString("status")
    val detail = s.s("detail") ?: ""
    val output = s.s("output") ?: ""
    val more = output.isNotEmpty() || (detail.isNotEmpty() && type != "command")
    val mono = type == "command" || type == "file" || type == "read"
    val badge = when (status) { "running" -> ""; "error" -> detail.ifEmpty { "failed" }; "cancelled" -> "stopped"; else -> if (type == "command") detail else "" }
    Column {
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).press(enabled = more) { open = !open }.padding(horizontal = 0.dp, vertical = 3.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(Modifier.padding(top = 3.dp)) { Ic(stepIcon(type), p.text2, 14.dp) }
            val base = if (mono) ts(12.5f, p.text2, lh = 1.55f, mono = true) else ts(13f, p.text2, lh = 1.55f)
            BasicText(s.optString("title"), Modifier.weight(1f), style = if (status == "running") shimmer(base) else base)
            if (badge.isNotEmpty()) BasicText(badge, Modifier.padding(top = 2.dp), style = ts(11f, if (status == "error") p.err else p.text3))
        }
        AnimatedVisibility(open && more, enter = fadeIn(tween(200)) + expandVertically(tween(200, easing = EaseStd)), exit = fadeOut(tween(200)) + shrinkVertically(tween(200, easing = EaseStd))) {
            val txt = listOf(if (type != "command") detail else "", output).filter { it.isNotEmpty() }.joinToString("\n\n").ifEmpty { "(no output)" }
            SelectionContainer {
                BasicText(txt, Modifier.padding(start = 22.dp, top = 4.dp, bottom = 6.dp).fillMaxWidth().heightIn(max = 280.dp).clip(RoundedCornerShape(10.dp)).background(p.codeBg)
                    .verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 10.dp), style = ts(12f, p.text2, lh = 1.55f, mono = true))
            }
        }
    }
}

@Composable
private fun Note(m: Msg) {
    val p = LocalPal.current
    val level = m.j.s("level")
    val (fg, bg) = when (level) { "success" -> p.ok to p.okSoft; "warning" -> p.warn to p.warnSoft; else -> p.text2 to p.surface2 }
    Row(Modifier.fillMaxWidth().padding(top = 0.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(Modifier.weight(1f).height(1.dp).background(p.border))
        Row(Modifier.widthIn(max = 300.dp).clip(RoundedCornerShape(999.dp)).background(bg).padding(horizontal = 12.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Ic(if (level == "success") IconData.check else IconData.flag, fg, 13.dp)
            BasicText(m.text, style = ts(12.5f, fg))
        }
        Box(Modifier.weight(1f).height(1.dp).background(p.border))
    }
}

@Composable
private fun SideCard(head: String, icon: List<String>, m: Msg, c: MsgCtx, waiting: String) {
    val p = LocalPal.current
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(if (p.dark) p.surface2 else p.surface).border(1.dp, p.border, RoundedCornerShape(16.dp)).padding(horizontal = 16.dp, vertical = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) { Ic(icon, p.text3, 14.dp); BasicText(head, style = ts(12f, p.text3)) }
        Spacer(Modifier.height(6.dp))
        BasicText(m.j.s("question") ?: "", style = ts(13.5f, p.text2))
        Spacer(Modifier.height(8.dp))
        Steps(m.steps, m.live)
        if (m.text.isNotEmpty()) SelectionContainer { Markdown(m.text, c.onLink, c.imageUrl) }
        else if (m.live) BasicText(waiting, style = shimmer(ts(13f, p.text2)))
        if (m.status == "error") ErrBox(m.j.s("error") ?: "")
    }
}

@Composable
private fun AskCard(m: Msg, c: MsgCtx) {
    val p = LocalPal.current
    val from = if (m.j.s("askFrom") == "codex") "Codex" else "Claude"
    val to = m.j.s("askTo")?.let { AGENT_NAME[it] } ?: "agent"
    val title = if (c.owner != null) "${c.owner}'s $from asked your $to" else "$from asked ${c.friend}'s $to"
    val err = m.status == "error"
    Column(Modifier.fillMaxWidth().border(1.dp, if (err) p.err.copy(alpha = 0.35f) else p.border, RoundedCornerShape(16.dp)).padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Ic(IconData.arrowUpRight, p.text2, 14.dp)
            BasicText(title, Modifier.weight(1f), style = ts(13f, p.text, 500))
            val st = when { m.live -> "Waiting for the answer…"; err -> "Not answered"; else -> "Answered" + (m.j.s("answeredIn")?.let { " in \"$it\"" } ?: "") }
            BasicText(st, style = if (m.live) shimmer(ts(12f, p.text3)) else ts(12f, p.text3))
        }
        m.j.s("askChat")?.let { Tag("chat: $it") }
        BasicText(m.j.s("question") ?: "", style = ts(13.5f, p.text2))
        if (err) m.j.s("error")?.let { ErrBox(it) }
    }
}

@Composable
private fun PlanCard(m: Msg) {
    val p = LocalPal.current
    val plan = m.j.o("plan")!!
    val round = m.j.optInt("round", 0)
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(p.raised).border(1.dp, p.borderStrong, RoundedCornerShape(24.dp)).padding(horizontal = 14.dp, vertical = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Ic(IconData.listChecks, p.text, 15.dp)
            BasicText("Plan" + if (round > 1) " · round $round" else "", style = ts(13f, p.text, 600))
            BasicText("building in parallel", style = ts(12f, p.text3))
        }
        Spacer(Modifier.height(10.dp))
        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            for (a in listOf("claude", "codex")) {
                val part = plan.o(a) ?: continue
                Column {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) { AgentMark(a, 12.dp); BasicText(AGENT_NAME[a]!!, style = ts(12f, p.text2, 600)) }
                    Spacer(Modifier.height(4.dp))
                    BasicText(part.optString("task"), style = ts(13.5f, p.text, lh = 1.45f))
                    val files = part.a("files")?.let { f -> (0 until f.length()).map { f.optString(it) } } ?: emptyList()
                    if (files.isNotEmpty()) Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        files.take(4).forEach { BasicText(it, Modifier.clip(RoundedCornerShape(6.dp)).background(p.surface2).padding(horizontal = 6.dp, vertical = 1.dp), style = ts(11.5f, p.text2, mono = true), maxLines = 1) }
                    }
                }
            }
        }
    }
}

/** Parallel build turns are shown as cards (side by side on the PC, stacked on a phone). */
@Composable
fun ParallelGroup(list: List<Msg>, c: MsgCtx) {
    val p = LocalPal.current
    Column(verticalArrangement = Arrangement.spacedBy(20.dp)) {
        for (m in list) Box(Modifier.fillMaxWidth().border(1.dp, p.border, RoundedCornerShape(24.dp)).padding(horizontal = 14.dp, vertical = 12.dp)) { MessageView(m, false, c) }
    }
}

@Composable
fun Dot(color: Color, size: Dp = 7.dp) = Box(Modifier.size(size).background(color, CircleShape))

