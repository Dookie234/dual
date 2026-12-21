package app.dual.remote.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

private val iconCache = HashMap<Pair<List<String>, Float>, ImageVector>()

private fun vector(paths: List<String>, stroke: Float): ImageVector = iconCache.getOrPut(paths to stroke) {
    val b = ImageVector.Builder(defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f)
    for (d in paths) b.addPath(
        pathData = addPathNodes(d), fill = null, stroke = SolidColor(Color.Black), strokeLineWidth = stroke,
        strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round,
    )
    b.build()
}

/** A lucide icon, drawn the way the classic view draws it (24 grid, round caps, 1.75 stroke). */
@Composable
fun Ic(paths: List<String>, color: Color, size: Dp = 17.dp, stroke: Float = 1.75f, modifier: Modifier = Modifier) {
    Image(rememberVectorPainter(vector(paths, stroke)), null, modifier.size(size), colorFilter = ColorFilter.tint(color))
}

/** Pressable: 97% scale while pressed, no ripple (the classic view's `.press`). */
fun Modifier.press(enabled: Boolean = true, onLongClick: (() -> Unit)? = null, onClick: () -> Unit): Modifier = composed {
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    val s by animateFloatAsState(if (pressed && enabled) 0.97f else 1f, tween(120, easing = EaseStd), label = "press")
    val m = this.graphicsLayer { scaleX = s; scaleY = s }
    if (onLongClick != null) m.combinedClickable(interactionSource = src, indication = null, enabled = enabled, onLongClick = onLongClick, onClick = onClick)
    else m.clickable(src, null, enabled) { onClick() }
}

/** The logo: two overlapping circles, solid + outlined. */
@Composable
fun Logo(size: Dp = 20.dp) {
    val p = LocalPal.current
    Canvas(Modifier.size(size)) {
        val u = this.size.width / 32f
        drawCircle(p.text, 9 * u, Offset(11 * u, 16 * u))
        drawCircle(p.bg, 8 * u, Offset(21 * u, 16 * u))
        drawCircle(p.text, 8 * u, Offset(21 * u, 16 * u), style = Stroke(1.5f * u))
    }
}

/** Agent identity: Claude = solid circle, Codex = outlined circle, you = a lettered disc. */
@Composable
fun AgentMark(role: String, size: Dp = 18.dp, letter: String? = null) {
    val p = LocalPal.current
    val box = size + 6.dp
    if (role == "user") {
        val peer = letter != null
        Box(
            Modifier.size(box).background(if (peer) Color.Transparent else p.active, CircleShape)
                .then(if (peer) Modifier.border(1.dp, p.borderStrong, CircleShape) else Modifier),
            contentAlignment = Alignment.Center,
        ) { BasicText(letter ?: "Y", style = ts(11f, if (peer) p.text else p.text2, 600, lh = 1f)) }
        return
    }
    Box(Modifier.size(box), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(size)) {
            val u = this.size.width / 20f
            if (role == "claude") drawCircle(p.text, 8 * u, center)
            else drawCircle(p.text, 7.25f * u, center, style = Stroke(1.5f * u))
        }
    }
}

/** Usage ring: what's left of a limit window. */
@Composable
fun Ring(left: Float?, size: Dp = 14.dp) {
    val p = LocalPal.current
    val fill = when { left == null -> p.text; left <= 10 -> p.err; left <= 25 -> p.warn; else -> p.text }
    val a by animateFloatAsState(left ?: 0f, tween(800, easing = EaseEmph), label = "ring")
    Canvas(Modifier.size(size)) {
        val sw = 2.5f * this.size.width / size.value
        val inset = sw / 2
        val s = Size(this.size.width - sw, this.size.height - sw)
        drawArc(p.ringTrack, 0f, 360f, false, Offset(inset, inset), s, style = Stroke(sw))
        if (left != null) drawArc(fill, -90f, 360f * a / 100f, false, Offset(inset, inset), s, style = Stroke(sw, cap = StrokeCap.Round))
    }
}

/** Spinning loader (lucide loader-circle). */
@Composable
fun Spinner(color: Color, size: Dp = 17.dp) {
    val t = rememberInfiniteTransition(label = "spin")
    val r by t.animateFloat(0f, 360f, infiniteRepeatable(tween(800, easing = LinearEasing)), label = "spin")
    Box(Modifier.size(size).graphicsLayer { rotationZ = r }) { Ic(IconData.loaderCircle, color, size, 2f) }
}

/** Pulsing dot (running chats, live states). */
@Composable
fun LiveDot(color: Color, size: Dp = 6.dp) {
    val t = rememberInfiniteTransition(label = "pulse")
    val a by t.animateFloat(1f, 0.25f, infiniteRepeatable(tween(800, easing = EaseStd), RepeatMode.Reverse), label = "pulse")
    Box(Modifier.size(size).alpha(a).background(color, CircleShape))
}

