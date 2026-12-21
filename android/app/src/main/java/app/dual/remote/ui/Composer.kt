package app.dual.remote.ui

import android.view.HapticFeedbackConstants
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import org.json.JSONObject

// ---------- menus (the classic view's popovers)

@Composable
fun Pop(open: Boolean, onClose: () -> Unit, width: Dp = 240.dp, above: Boolean = true, alignEnd: Boolean = false, focusable: Boolean = true, content: @Composable ColumnScope.() -> Unit) {
    val p = LocalPal.current
    val st = remember { MutableTransitionState(false) }
    st.targetState = open
    if (!st.currentState && !st.targetState) return
    val d = LocalDensity.current
    val gap = with(d) { 6.dp.roundToPx() }
    val margin = with(d) { 8.dp.roundToPx() }
    val screen = LocalConfiguration.current.screenWidthDp.dp
    val w = if (width > screen - 16.dp) screen - 16.dp else width
    val provider = remember(above, alignEnd) {
        object : PopupPositionProvider {
            override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset {
                val x = if (alignEnd) anchorBounds.right - popupContentSize.width else anchorBounds.left
                val cx = x.coerceIn(margin, maxOf(margin, windowSize.width - popupContentSize.width - margin))
                val y = if (above) anchorBounds.top - gap - popupContentSize.height else anchorBounds.bottom + gap
                return IntOffset(cx, y.coerceAtLeast(margin))
            }
        }
    }
    val origin = TransformOrigin(if (alignEnd) 1f else 0f, if (above) 1f else 0f)
    Popup(popupPositionProvider = provider, onDismissRequest = onClose, properties = PopupProperties(focusable = focusable)) {
        AnimatedVisibility(st, enter = fadeIn(tween(140)) + scaleIn(tween(200, easing = EaseStd), 0.96f, origin), exit = fadeOut(tween(120)) + scaleOut(tween(120), 0.96f, origin)) {
            Column(Modifier.width(w).shadow(24.dp, RoundedCornerShape(16.dp), ambientColor = Color.Black, spotColor = Color.Black)
                .clip(RoundedCornerShape(16.dp)).background(p.raised).border(1.dp, p.borderStrong, RoundedCornerShape(16.dp)).padding(6.dp)) { content() }
        }
    }
}

@Composable
fun MenuLabel(text: String) {
    BasicText(text, Modifier.padding(start = 10.dp, end = 10.dp, top = 6.dp, bottom = 4.dp), style = ts(11.5f, LocalPal.current.text3))
}

@Composable
fun MenuItem(label: String, desc: String? = null, selected: Boolean = false, danger: Boolean = false, icon: (@Composable () -> Unit)? = null, onClick: () -> Unit) {
    val p = LocalPal.current
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).press(onClick = onClick).padding(horizontal = 10.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        icon?.invoke()
        Column(Modifier.weight(1f)) {
            BasicText(label, style = ts(13.5f, if (danger) p.err else p.text))
            if (desc != null) BasicText(desc, Modifier.padding(top = 1.dp), style = ts(12f, p.text3))
        }
        if (selected) Ic(IconData.check, p.text, 15.dp)
    }
}

@Composable
fun Chip(open: Boolean = false, round: Boolean = false, warn: Boolean = false, faded: Boolean = false, onClick: () -> Unit, content: @Composable RowScope.(Color) -> Unit) {
    val p = LocalPal.current
    val fg = if (warn) p.warn else if (open) p.text else p.text2
    Row(
        Modifier.height(32.dp).then(if (round) Modifier.width(32.dp) else Modifier).alpha(if (faded) 0.6f else 1f).clip(RoundedCornerShape(16.dp))
            .background(if (open) p.hover else Color.Transparent).press(onClick = onClick).padding(horizontal = if (round) 0.dp else 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = if (round) Arrangement.Center else Arrangement.spacedBy(6.dp),
    ) { content(fg) }
}

@Composable
fun Btn(label: String, primary: Boolean, small: Boolean = false, modifier: Modifier = Modifier, icon: List<String>? = null, onClick: () -> Unit) {
    val p = LocalPal.current
    Row(
        modifier.height(if (small) 30.dp else 36.dp).clip(RoundedCornerShape(10.dp))
            .then(if (primary) Modifier.background(p.btn) else Modifier.border(1.dp, p.borderStrong, RoundedCornerShape(10.dp)))
            .press(onClick = onClick).padding(horizontal = if (small) 12.dp else 16.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
    ) {
        if (icon != null) Ic(icon, if (primary) p.btnText else p.text, 15.dp)
        BasicText(label, style = ts(13.5f, if (primary) p.btnText else p.text, 500), maxLines = 1)
    }
}

@Composable
fun Switch(on: Boolean, onChange: (Boolean) -> Unit) {
    val p = LocalPal.current
    val x by animateDpAsState(if (on) 16.dp else 0.dp, tween(200, easing = EaseStd), label = "knob")
    val bg by animateColorAsState(if (on) p.btn else p.active, tween(200), label = "track")
    val knob = if (p.dark) (if (on) Color(0xFF101010) else p.text2) else p.surface
    Box(Modifier.size(40.dp, 24.dp).clip(RoundedCornerShape(999.dp)).background(bg).press { onChange(!on) }) {
        Box(Modifier.offset(x = 3.dp + x, y = 3.dp).size(18.dp).shadow(1.dp, CircleShape).background(knob, CircleShape))
    }
}

/** The classic segmented control (`.seg`). */
@Composable
fun Seg(options: List<Pair<String, String>>, value: String, small: Boolean = false, onChange: (String) -> Unit) {
    val p = LocalPal.current
    Row(Modifier.clip(RoundedCornerShape(12.dp)).background(if (p.dark) p.elev else p.surface2).padding(3.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
        for ((id, label) in options) {
            val on = id == value
            val bg by animateColorAsState(if (on) (if (p.dark) p.active else p.surface) else Color.Transparent, tween(200), label = "seg")
            Box(Modifier.height(if (small) 26.dp else 30.dp).clip(RoundedCornerShape(9.dp)).background(bg).press { onChange(id) }.padding(horizontal = if (small) 10.dp else 12.dp), contentAlignment = Alignment.Center) {
                BasicText(label, style = ts(if (small) 12f else 13f, if (on) p.text else p.text2), maxLines = 1)
            }
        }
    }
}

private val PERM_ICON = mapOf("read" to IconData.lock, "edit" to IconData.pencilLine, "full" to IconData.shieldAlert)

private fun shortModel(agent: String, id: String?, codex: List<JSONObject>): String {
    if (id.isNullOrEmpty()) {
        if (agent == "codex") return codex.firstOrNull { it.b("isDefault") }?.optString("name")?.replace(Regex("^GPT-", RegexOption.IGNORE_CASE), "") ?: "Default"
        return "Default"
    }
    if (agent == "claude") return CLAUDE_MODELS.firstOrNull { it.first == id }?.second?.split(" ")?.first() ?: id
    return (codex.firstOrNull { it.optString("id") == id }?.optString("name") ?: id).replace(Regex("^GPT-", RegexOption.IGNORE_CASE), "")
}

private fun codexModel(codex: List<JSONObject>, id: String?) = codex.firstOrNull { it.optString("id") == id } ?: codex.firstOrNull { it.b("isDefault") }
private fun fastTier(codex: List<JSONObject>, model: String?) = codexModel(codex, model)?.a("tiers")?.objects()?.firstOrNull { Regex("fast", RegexOption.IGNORE_CASE).containsMatchIn(it.optString("name")) || it.optString("id") == "priority" }
private fun isFast(tiers: JSONObject, codex: List<JSONObject>, model: String?): Boolean {
    val t = fastTier(codex, model) ?: return false
    val v = tiers.s("codex")
    if (!v.isNullOrEmpty()) return v == t.optString("id")
    return codexModel(codex, model)?.s("defaultTier") == t.optString("id")
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun Composer(store: DualStore, centered: Boolean, onAttach: () -> Unit) {
    val p = LocalPal.current
    val view = LocalView.current
    var menu by remember { mutableStateOf<String?>(null) }
    var tfv by remember { mutableStateOf(TextFieldValue(store.draft, TextRange(store.draft.length))) }
    LaunchedEffect(store.draft) { if (store.draft != tfv.text) tfv = TextFieldValue(store.draft, TextRange(store.draft.length)) }
    val focus = remember { MutableInteractionSource() }
    val focused by focus.collectIsFocusedAsState()
    val border by animateColorAsState(if (focused) p.text.copy(alpha = 0.26f) else p.borderStrong, tween(200), label = "border")
    var cardWidth by remember { mutableStateOf(0) }

    val target = store.target
    val mode = store.mode
    val permission = store.permission
    val starter = store.starter
    val running = store.running
    val models = store.prefs("models")
    val efforts = store.prefs("efforts")
    val tiers = store.prefs("tiers")
    val codex = store.codexModels
    val fast = target != "claude" && isFast(tiers, codex, models.s("codex"))

    val hasText = tfv.text.isNotBlank() || store.attachments.isNotEmpty()
    val btn = when { store.stopping -> "stopping"; running && !hasText -> "stop"; hasText -> "ready"; else -> "idle" }

    val slash = Regex("^/(\\S*)$").find(tfv.text)?.groupValues?.get(1)?.lowercase()
    val suggestions = if (slash == null) emptyList() else (COMMANDS + store.skills.filter { it.b("enabled") }.map { Cmd("/" + it.optString("name"), "request", it.optString("description"), true) })
        .filter { it.cmd.drop(1).startsWith(slash) }

    Column(Modifier.fillMaxWidth()) {
        Box(Modifier.fillMaxWidth().onSizeChanged { cardWidth = it.width }) {
            // slash commands, above the box
            if (suggestions.isNotEmpty()) {
                val w = with(LocalDensity.current) { cardWidth.toDp() }
                Pop(true, { tfv = TextFieldValue(""); store.draft = "" }, width = w, focusable = false) {
                    Column(Modifier.heightIn(max = 300.dp).verticalScroll(rememberScrollState())) {
                        suggestions.forEachIndexed { i, c ->
                            if (i == 0 || suggestions[i - 1].skill != c.skill) MenuLabel(if (c.skill) "Skills" else "Commands")
                            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).press {
                                val t = c.cmd + if (c.args.isNotEmpty()) " " else ""
                                tfv = TextFieldValue(t, TextRange(t.length)); store.draft = t
                            }.padding(horizontal = 10.dp, vertical = 7.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                BasicText(c.cmd, Modifier.widthIn(min = 76.dp), style = ts(12.5f, p.text, mono = true))
                                BasicText(c.desc, Modifier.weight(1f), style = ts(13.5f, p.text2), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
            }
            Column(Modifier.fillMaxWidth().shadow(if (p.dark) 0.dp else 6.dp, RoundedCornerShape(24.dp), ambientColor = Color(0x14000000), spotColor = Color(0x14000000))
                .clip(RoundedCornerShape(24.dp)).background(p.raised).border(1.dp, border, RoundedCornerShape(24.dp)).padding(8.dp)) {
                store.pendingGoal?.let { goal ->
                    FlowRow(Modifier.padding(start = 6.dp, end = 6.dp, top = 4.dp, bottom = 6.dp).fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(p.warnSoft).padding(horizontal = 12.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Ic(IconData.shieldAlert, p.warn, 16.dp)
                        BasicText("/goal needs Can edit. Both agents write their own files at the same time; on Read only they can't build anything.", Modifier.fillMaxWidth(0.85f), style = ts(13f, p.text))
                        Btn("Switch to Can edit and start", true, small = true) { store.pendingGoal = null; store.setOpt(JSONObject().put("permission", "edit")); store.submitGoal(goal) }
                        Btn("Cancel", false, small = true) { store.draft = goal; store.pendingGoal = null }
                    }
                }
                if (store.attachments.isNotEmpty()) FlowRow(Modifier.padding(start = 6.dp, end = 6.dp, top = 4.dp, bottom = 2.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (a in store.attachments.toList()) {
                        val prev = a.preview
                        if (prev != null) Box(Modifier.size(64.dp).clip(RoundedCornerShape(10.dp)).border(1.dp, p.border, RoundedCornerShape(10.dp)).background(p.surface2)) {
                            val show = LocalShowImage.current
                            Image(prev, null, Modifier.size(64.dp).press { show?.invoke(Viewing(bitmap = prev)) }, contentScale = ContentScale.Crop)
                            Box(Modifier.align(Alignment.TopEnd).padding(4.dp).size(18.dp).background(Color(0x99000000), CircleShape).press { store.attachments.remove(a) }, contentAlignment = Alignment.Center) {
                                Ic(IconData.x, Color.White, 12.dp)
                            }
                        } else FileChip(a.name) { store.attachments.remove(a) }
                    }
                }
                BasicTextField(
                    value = tfv,
                    onValueChange = { tfv = it; store.draft = it.text },
                    modifier = Modifier.fillMaxWidth().heightIn(min = 30.dp, max = 260.dp).padding(start = 10.dp, end = 10.dp, top = 8.dp, bottom = 6.dp),
                    textStyle = ts(15f, p.text, lh = 1.55f),
                    cursorBrush = SolidColor(p.text),
                    interactionSource = focus,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    decorationBox = { inner ->
                        Box {
                            if (tfv.text.isEmpty()) BasicText(
                                if (running) "Interrupt and steer, or type /btw for a side question…" else "Ask or instruct the agents, or type / for commands",
                                style = ts(15f, p.text3, lh = 1.55f), maxLines = 2,
                            )
                            inner()
                        }
                    },
                )
                BoxWithConstraints(Modifier.fillMaxWidth()) {
                    val wide = maxWidth >= 520.dp
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            Chip(round = true, onClick = onAttach) { Ic(IconData.paperclip, it, 15.dp) }
                            Box {
                                Chip(open = menu == "agent", onClick = { menu = if (menu == "agent") null else "agent" }) { fg ->
                                    if (target == "both") Logo(16.dp) else AgentMark(target, 13.dp)
                                    if (wide) BasicText(if (target == "both") "${AGENT_NAME[starter]} first" else AGENT_NAME[target] ?: target, style = ts(13f, fg))
                                    Ic(IconData.chevronDown, p.text3, 13.dp)
                                }
                                Pop(menu == "agent", { menu = null }, 240.dp) {
                                    MenuLabel("Send to")
                                    MenuItem("Both · Claude first", "Claude answers first, then they take turns", target == "both" && starter == "claude", icon = { Logo(16.dp) }) { store.setOpt(JSONObject().put("target", "both").put("starter", "claude")); menu = null }
                                    MenuItem("Both · Codex first", "Codex answers first, then they take turns", target == "both" && starter == "codex", icon = { Logo(16.dp) }) { store.setOpt(JSONObject().put("target", "both").put("starter", "codex")); menu = null }
                                    MenuItem("Claude only", selected = target == "claude", icon = { AgentMark("claude", 13.dp) }) { store.setOpt(JSONObject().put("target", "claude")); menu = null }
                                    MenuItem("Codex only", selected = target == "codex", icon = { AgentMark("codex", 13.dp) }) { store.setOpt(JSONObject().put("target", "codex")); menu = null }
                                }
                            }
                            Box {
                                Chip(open = menu == "mode", faded = target != "both", onClick = { menu = if (menu == "mode") null else "mode" }) { fg ->
                                    BasicText(if (target == "both") MODE_LABEL[mode] ?: mode else "Mode", Modifier.widthIn(max = if (wide) 200.dp else 76.dp), style = ts(13f, fg), maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Ic(IconData.chevronDown, p.text3, 13.dp)
                                }
                                Pop(menu == "mode", { menu = null }, 290.dp) {
                                    MenuLabel(if (target == "both") "Collaboration mode" else "Collaboration mode · switches to both agents")
                                    val builder = store.settings?.s("builder") ?: "claude"
                                    for (m in MODES) {
                                        val desc = if (m == "build-review") "${AGENT_NAME[builder]} builds, ${AGENT_NAME[if (builder == "claude") "codex" else "claude"]} reviews" else MODE_HINT[m]
                                        MenuItem(MODE_LABEL[m]!!, desc, mode == m) { store.setOpt(if (target == "both") JSONObject().put("mode", m) else JSONObject().put("mode", m).put("target", "both")); menu = null }
                                    }
                                }
                            }
                            Box {
                                Chip(open = menu == "perm", warn = permission == "full", onClick = { menu = if (menu == "perm") null else "perm" }) { fg ->
                                    Ic(PERM_ICON[permission] ?: IconData.lock, fg, 15.dp)
                                    if (wide) BasicText(PERM[permission]?.first ?: permission, style = ts(13f, fg))
                                }
                                Pop(menu == "perm", { menu = null }, 300.dp) {
                                    MenuLabel("Permissions")
                                    for ((k, v) in PERM) MenuItem(v.first, v.second, permission == k, icon = { Ic(PERM_ICON[k]!!, p.text2, 16.dp) }) { store.setOpt(JSONObject().put("permission", k)); menu = null }
                                }
                            }
                            Box {
                                Chip(open = menu == "model", onClick = { store.loadCodexModels(); menu = if (menu == "model") null else "model" }) { fg ->
                                    if (fast) Ic(IconData.zap, p.warn, 15.dp) else Ic(IconData.cpu, fg, 15.dp)
                                    if (wide) BasicText((if (target == "both") listOf("claude", "codex") else listOf(target)).joinToString(" · ") { shortModel(it, models.s(it), codex) }, style = ts(13f, fg))
                                    Ic(IconData.chevronDown, p.text3, 13.dp)
                                }
                                Pop(menu == "model", { menu = null }, 320.dp, alignEnd = true) {
                                    Column(Modifier.heightIn(max = 460.dp).verticalScroll(rememberScrollState())) {
                                        val agents = if (target == "both") listOf("claude", "codex") else listOf(target)
                                        agents.forEachIndexed { i, a ->
                                            if (i > 0) Box(Modifier.padding(vertical = 6.dp).fillMaxWidth().height(1.dp).background(p.border))
                                            ModelSection(a, models, efforts, tiers, codex) { store.setOpt(it) }
                                        }
                                    }
                                }
                            }
                        }
                        SendButton(btn) {
                            if (btn == "stop") store.stop()
                            else if (btn == "ready") {
                                view.performHapticFeedback(HapticFeedbackConstants.CONFIRM)
                                store.submit()
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SendButton(state: String, onClick: () -> Unit) {
    val p = LocalPal.current
    val idle = state == "idle"
    val bg by animateColorAsState(if (idle) p.active else p.btn, tween(200), label = "send")
    val fg = if (idle) p.text3 else p.btnText
    Box(Modifier.size(36.dp).clip(RoundedCornerShape(16.dp)).background(bg).press(enabled = !idle, onClick = onClick), contentAlignment = Alignment.Center) {
        AnimatedContent(if (state == "ready" || state == "idle") "send" else state, transitionSpec = {
            (fadeIn(tween(160)) + scaleIn(tween(160, easing = EaseStd), 0.6f)) togetherWith (fadeOut(tween(160)) + scaleOut(tween(160, easing = EaseStd), 0.6f))
        }, label = "send") { s ->
            when (s) {
                "stopping" -> Spinner(fg, 17.dp)
                "stop" -> Box(Modifier.size(13.dp).clip(RoundedCornerShape(2.dp)).background(fg))
                else -> Ic(IconData.arrowUp, fg, 17.dp, 2.2f)
            }
        }
    }
}

@Composable
private fun ModelSection(agent: String, models: JSONObject, efforts: JSONObject, tiers: JSONObject, codex: List<JSONObject>, onChange: (JSONObject) -> Unit) {
    val p = LocalPal.current
    val model = models.s(agent) ?: ""
    val effort = efforts.s(agent) ?: ""
    val options: List<Triple<String, String, String>>
    val levels: List<String>
    var def: String? = null
    if (agent == "claude") { options = CLAUDE_MODELS; levels = CLAUDE_EFFORTS }
    else {
        val d = codex.firstOrNull { it.b("isDefault") }
        options = listOf(Triple("", "Default", d?.let { "${it.optString("name")} (from your Codex config)" } ?: "From your Codex config")) +
            codex.map { Triple(it.optString("id"), it.optString("name"), it.optString("description")) }
        val cur = codexModel(codex, model)
        levels = cur?.a("efforts")?.objects()?.map { it.optString("value") } ?: emptyList()
        def = cur?.s("defaultEffort")
    }
    Column(Modifier.padding(4.dp)) {
        Row(Modifier.padding(start = 6.dp, end = 6.dp, top = 4.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AgentMark(agent, 12.dp); BasicText(AGENT_NAME[agent]!!, style = ts(12f, p.text2, 600))
        }
        for ((id, name, desc) in options) {
            val sel = id == model
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(if (sel) p.active else Color.Transparent).press {
                val patch = JSONObject().put("models", JSONObject().put(agent, id))
                if (agent == "codex" && effort.isNotEmpty()) {
                    val m = codexModel(codex, id)
                    if (m != null && m.a("efforts")?.objects()?.none { it.optString("value") == effort } == true) patch.put("efforts", JSONObject().put("codex", ""))
                }
                onChange(patch)
            }.padding(horizontal = 8.dp, vertical = 7.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Column(Modifier.weight(1f)) {
                    BasicText(name, style = ts(13f, p.text, 500))
                    if (desc.isNotEmpty()) BasicText(desc, style = ts(11.5f, p.text3), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (sel) Ic(IconData.check, p.text, 14.dp)
            }
        }
        if (agent == "codex" && codex.isEmpty()) BasicText("Loading Codex models…", Modifier.padding(8.dp), style = ts(12f, p.text3))
        if (levels.isNotEmpty()) EffortSlider(levels, effort, def) { onChange(JSONObject().put("efforts", JSONObject().put(agent, it))) }
        if (agent == "codex") fastTier(codex, model)?.let { t ->
            val on = isFast(tiers, codex, model)
            Box(Modifier.padding(top = 8.dp).fillMaxWidth().height(1.dp).background(p.border))
            Row(Modifier.padding(start = 6.dp, end = 6.dp, top = 10.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Ic(IconData.zap, if (on) p.warn else p.text3, 15.dp)
                Column(Modifier.weight(1f)) {
                    BasicText(t.optString("name"), style = ts(13f, p.text, 500))
                    BasicText(t.optString("description"), style = ts(11.5f, p.text3), maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                Switch(on) { v -> onChange(JSONObject().put("tiers", JSONObject().put("codex", if (v) t.optString("id") else "default"))) }
            }
        }
    }
}

@Composable
private fun EffortSlider(levels: List<String>, value: String, def: String?, onChange: (String) -> Unit) {
    val p = LocalPal.current
    val auto = value.isEmpty() || value !in levels
    val idx = if (!auto) levels.indexOf(value) else levels.indexOf(def ?: "").takeIf { it >= 0 } ?: (levels.size / 2)
    Column(Modifier.padding(top = 8.dp)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(p.border))
        Column(Modifier.padding(start = 6.dp, end = 6.dp, top = 10.dp, bottom = 4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                BasicText("Effort", Modifier.weight(1f), style = ts(12f, p.text2, 600))
                if (auto) BasicText("Default" + (def?.let { " · ${effortLabel(it)}" } ?: ""), style = ts(12.5f, p.text3))
                else {
                    BasicText(effortLabel(value), style = ts(12.5f, p.text, 600))
                    BasicText("Reset", Modifier.clip(RoundedCornerShape(6.dp)).press { onChange("") }.padding(horizontal = 6.dp, vertical = 1.dp), style = ts(11.5f, p.text3))
                }
            }
            Spacer(Modifier.height(10.dp))
            val n = levels.size
            val choose = { f: Float -> val i = (f * (n - 1) + 0.5f).toInt().coerceIn(0, n - 1); if (levels[i] != value) onChange(levels[i]) }
            BoxWithConstraints(Modifier.fillMaxWidth().height(18.dp)) {
                val wpx = constraints.maxWidth.toFloat()
                val thumb = with(LocalDensity.current) { 16.dp.toPx() }
                fun frac(x: Float) = ((x - thumb / 2) / (wpx - thumb)).coerceIn(0f, 1f)
                Canvas(Modifier.fillMaxWidth().height(18.dp)
                    .pointerInput(levels, value) { detectTapGestures { choose(frac(it.x)) } }
                    .pointerInput(levels, value) { detectHorizontalDragGestures { ch, _ -> choose(frac(ch.position.x)) } }) {
                    val y = size.height / 2
                    val h = 4.dp.toPx()
                    val f = if (n > 1) idx / (n - 1f) else 0f
                    val cx = thumb / 2 + f * (size.width - thumb)
                    drawRoundRect(p.ringTrack, Offset(0f, y - h / 2), androidx.compose.ui.geometry.Size(size.width, h), CornerRadius(h))
                    drawRoundRect(if (auto) p.text3 else p.text, Offset(0f, y - h / 2), androidx.compose.ui.geometry.Size(cx, h), CornerRadius(h))
                    for (i in 0 until n) {
                        val tx = thumb / 2 + (if (n > 1) i / (n - 1f) else 0f) * (size.width - thumb)
                        drawCircle(if (i <= idx) p.bg.copy(alpha = 0.8f) else p.text3.copy(alpha = 0.5f), 2.dp.toPx(), Offset(tx, y))
                    }
                    drawCircle(p.surface, thumb / 2, Offset(cx, y))
                    drawCircle(if (auto) p.text3 else p.text, thumb / 2 - 1.dp.toPx(), Offset(cx, y), style = Stroke(2.dp.toPx()))
                }
            }
            Row(Modifier.fillMaxWidth().padding(top = 4.dp)) {
                BasicText(effortLabel(levels.first()), Modifier.weight(1f), style = ts(11f, p.text3))
                BasicText(effortLabel(levels.last()), style = ts(11f, p.text3))
            }
        }
    }
}
