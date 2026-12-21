package app.dual.remote.ui

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import app.dual.remote.R

/** Dual's design tokens (src/styles.css), so the native view looks like the classic one. */
data class Pal(
    val dark: Boolean,
    val bg: Color, val surface: Color, val surface2: Color, val elev: Color, val hover: Color, val active: Color,
    val text: Color, val text2: Color, val text3: Color, val btn: Color, val btnText: Color,
    val border: Color, val borderStrong: Color, val scrim: Color, val codeBg: Color,
    val ok: Color, val warn: Color, val err: Color, val okSoft: Color, val warnSoft: Color, val errSoft: Color,
    val ringTrack: Color,
) {
    /** what the classic view uses for raised things: composer, menus, user bubbles */
    val raised get() = if (dark) elev else surface
    val bubble get() = if (dark) elev else surface2
    val sideActive get() = if (dark) hover else active
    val navBg get() = if (dark) Color(0xFF141414) else surface2
}

val DarkPal = Pal(
    dark = true,
    bg = Color(0xFF101010), surface = Color(0xFF171717), surface2 = Color(0xFF1B1B1B), elev = Color(0xFF202020),
    hover = Color(0xFF292929), active = Color(0xFF303030),
    text = Color(0xFFF5F5F5), text2 = Color(0xFFA3A3A3), text3 = Color(0xFF6B6B6B), btn = Color(0xFFF5F5F5), btnText = Color(0xFF171717),
    border = Color(0x14FFFFFF), borderStrong = Color(0x24FFFFFF), scrim = Color(0x99101010), codeBg = Color(0xFF1B1B1B),
    ok = Color(0xFF4ADE80), warn = Color(0xFFF5B84B), err = Color(0xFFFF6B5E),
    okSoft = Color(0x1A4ADE80), warnSoft = Color(0x1FF5B84B), errSoft = Color(0x1FFF6B5E),
    ringTrack = Color(0x1AFFFFFF),
)

val LightPal = Pal(
    dark = false,
    bg = Color(0xFFFAFAFA), surface = Color(0xFFFFFFFF), surface2 = Color(0xFFF5F5F5), elev = Color(0xFFFFFFFF),
    hover = Color(0xFFEEEEEE), active = Color(0xFFE8E8E8),
    text = Color(0xFF141414), text2 = Color(0xFF737373), text3 = Color(0xFFA3A3A3), btn = Color(0xFF171717), btnText = Color(0xFFFFFFFF),
    border = Color(0x14000000), borderStrong = Color(0x24000000), scrim = Color(0x99FAFAFA), codeBg = Color(0xFFF5F5F5),
    ok = Color(0xFF1F9D55), warn = Color(0xFFB7791F), err = Color(0xFFD93025),
    okSoft = Color(0x1A1F9D55), warnSoft = Color(0x1FB7791F), errSoft = Color(0x1AD93025),
    ringTrack = Color(0x14000000),
)

val LocalPal = staticCompositionLocalOf { DarkPal }

private fun inter(w: Int) = Font(R.font.inter, FontWeight(w), variationSettings = FontVariation.Settings(FontVariation.weight(w)))
private fun mono(w: Int) = Font(R.font.geist_mono, FontWeight(w), variationSettings = FontVariation.Settings(FontVariation.weight(w)))
val Inter = FontFamily(inter(400), inter(500), inter(600), inter(700))
val Mono = FontFamily(mono(400), mono(500), mono(600))

val EaseStd = CubicBezierEasing(0.2f, 0f, 0f, 1f)
val EaseEmph = CubicBezierEasing(0.333f, 0f, 0f, 1f)
val EaseExit = CubicBezierEasing(0.3f, 0f, 0.8f, 0.15f)

/** A text style in the classic view's units: px = sp, line height as a multiple, letter spacing in em. */
fun ts(size: Float, color: Color, weight: Int = 400, lh: Float = 1.5f, ls: Float = 0f, mono: Boolean = false) = TextStyle(
    fontFamily = if (mono) Mono else Inter,
    fontSize = size.sp,
    fontWeight = FontWeight(weight),
    color = color,
    lineHeight = (size * lh).sp,
    letterSpacing = ls.em,
    lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None),
)
