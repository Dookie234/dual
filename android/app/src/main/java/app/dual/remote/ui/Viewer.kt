package app.dual.remote.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlin.math.abs

/** An image to look at full screen: from Dual (url) or picked on the phone (bitmap). */
class Viewing(val url: String? = null, val bitmap: ImageBitmap? = null)

/** Opens the in-app image viewer (provided by DualApp). */
val LocalShowImage = staticCompositionLocalOf<((Viewing) -> Unit)?> { null }

private val IMAGE = Regex("\\.(png|jpe?g|gif|webp|bmp|heic)$", RegexOption.IGNORE_CASE)
fun isImagePath(s: String) = IMAGE.containsMatchIn(s.substringBefore('?'))

/** Full-screen image viewer: pinch or double-tap to zoom, drag to pan, swipe down or back to close. */
@Composable
fun ImageViewer(item: Viewing, close: () -> Unit) {
    val scope = rememberCoroutineScope()
    val shown = remember { Animatable(0f) }
    var scale by remember { mutableFloatStateOf(1f) }
    var offset by remember { mutableStateOf(Offset.Zero) }
    var dismiss by remember { mutableFloatStateOf(0f) }
    var size by remember { mutableStateOf(IntSize.Zero) }
    var chrome by remember { mutableStateOf(true) }
    val state by produceState<Pair<ImageBitmap?, Boolean>>(item.bitmap to (item.bitmap != null), item) {
        if (item.bitmap == null && item.url != null) value = Images.load(item.url).let { it to true }
    }
    val img = state.first
    LaunchedEffect(Unit) { shown.animateTo(1f, tween(280, easing = EaseEmph)) }

    fun clamp(o: Offset, s: Float): Offset {
        val mx = size.width * (s - 1) / 2f
        val my = size.height * (s - 1) / 2f
        return Offset(o.x.coerceIn(-mx, maxOf(mx, -mx)), o.y.coerceIn(-my, maxOf(my, -my)))
    }
    fun leave() = scope.launch { shown.animateTo(0f, tween(200, easing = EaseExit)); close() }
    BackHandler { leave() }

    val fade = (shown.value * (1f - abs(dismiss) / 1200f)).coerceIn(0f, 1f)
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = fade)).onSizeChanged { size = it }) {
        if (img != null) {
            Image(img, null,
                Modifier.fillMaxSize()
                    .pointerInput(Unit) {
                        detectTapGestures(
                            onTap = { chrome = !chrome },
                            onDoubleTap = { at ->
                                val zoomed = scale > 1.01f
                                val target = if (zoomed) 1f else 2.5f
                                val to = if (zoomed) Offset.Zero else clamp(Offset((size.width / 2f - at.x) * 1.5f, (size.height / 2f - at.y) * 1.5f), target)
                                val from = offset
                                val s0 = scale
                                scope.launch { animate(0f, 1f, animationSpec = tween(300, easing = EaseEmph)) { v, _ -> scale = s0 + (target - s0) * v; offset = from + (to - from) * v } }
                            },
                        )
                    }
                    .pointerInput(Unit) {
                        awaitEachGesture {
                            awaitFirstDown(requireUnconsumed = false)
                            var dragged = false
                            do {
                                val ev = awaitPointerEvent()
                                val zoom = ev.calculateZoom()
                                val pan = ev.calculatePan()
                                if (ev.changes.size > 1 || scale > 1.01f) {
                                    val s = (scale * zoom).coerceIn(0.8f, 6f)
                                    scale = s
                                    offset = if (s > 1f) clamp(offset + pan, s) else offset + pan
                                } else if (pan != Offset.Zero) {
                                    dismiss += pan.y
                                    dragged = true
                                }
                                ev.changes.forEach { if (it.positionChanged()) it.consume() }
                            } while (ev.changes.any { it.pressed })
                            if (scale < 1f) {
                                val s0 = scale; val o0 = offset
                                scope.launch { animate(0f, 1f, animationSpec = tween(250, easing = EaseEmph)) { v, _ -> scale = s0 + (1f - s0) * v; offset = o0 * (1f - v) } }
                            }
                            if (dragged) {
                                if (abs(dismiss) > 120.dp.toPx()) leave()
                                else { val d0 = dismiss; scope.launch { animate(d0, 0f, animationSpec = tween(250, easing = EaseStd)) { v, _ -> dismiss = v } } }
                            }
                        }
                    }
                    .graphicsLayer {
                        val enter = 0.94f + 0.06f * shown.value
                        scaleX = scale * enter; scaleY = scale * enter
                        translationX = offset.x; translationY = offset.y + dismiss
                        alpha = shown.value
                    },
                contentScale = ContentScale.Fit)
        } else if (state.second) {
            Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
                Ic(IconData.circleAlert, Color(0xFFA3A3A3), 22.dp)
                Spacer(Modifier.size(10.dp))
                BasicText("Couldn't load the image", style = ts(14f, Color(0xFFA3A3A3)))
            }
        } else Box(Modifier.align(Alignment.Center)) { Spinner(Color(0xFF6B6B6B), 22.dp) }
        if (chrome) Row(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.safeDrawing).padding(horizontal = 16.dp, vertical = 8.dp)
            .graphicsLayer { alpha = (shown.value * (1f - abs(dismiss) / 600f)).coerceIn(0f, 1f) }) {
            Box(Modifier.size(40.dp).background(Color.White.copy(alpha = 0.14f), CircleShape).press { leave() }, contentAlignment = Alignment.Center) {
                Ic(IconData.x, Color.White, 18.dp)
            }
        }
    }
}
