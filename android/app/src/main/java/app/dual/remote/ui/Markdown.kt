package app.dual.remote.ui

import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL

// ---------- blocks

sealed class Block {
    class Para(val text: String) : Block()
    class Heading(val level: Int, val text: String) : Block()
    class Code(val lang: String, val code: String) : Block()
    class Quote(val blocks: List<Block>) : Block()
    class Lst(val ordered: Boolean, val start: Int, val items: List<List<Block>>) : Block()
    class Table(val head: List<String>, val rows: List<List<String>>) : Block()
    object Hr : Block()
}

private val FENCE = Regex("^\\s{0,3}(```+|~~~+)\\s*([\\w+#.-]*).*$")
private val HEADING = Regex("^\\s{0,3}(#{1,6})\\s+(.*?)\\s*#*\\s*$")
private val HR = Regex("^\\s{0,3}([-*_])(\\s*\\1){2,}\\s*$")
private val QUOTE = Regex("^\\s{0,3}>\\s?(.*)$")
private val ITEM = Regex("^(\\s*)([-*+]|(\\d{1,9})[.)])\\s+(.*)$")
private val TABLE_SEP = Regex("^\\s*\\|?\\s*:?-+:?\\s*(\\|\\s*:?-+:?\\s*)*\\|?\\s*$")

private fun cells(line: String) = line.trim().removePrefix("|").removeSuffix("|").split(Regex("(?<!\\\\)\\|")).map { it.trim().replace("\\|", "|") }

fun parseMarkdown(src: String): List<Block> = parseLines(src.replace("\r\n", "\n").split("\n"))

private fun startsBlock(l: String) = FENCE.matches(l) || HEADING.matches(l) || QUOTE.matches(l) || ITEM.matches(l) || HR.matches(l)

private fun parseLines(lines: List<String>): List<Block> {
    val out = ArrayList<Block>()
    var i = 0
    while (i < lines.size) {
        val line = lines[i]
        if (line.isBlank()) { i++; continue }
        FENCE.matchEntire(line)?.let { m ->
            val fence = m.groupValues[1]
            val code = ArrayList<String>()
            i++
            while (i < lines.size && !lines[i].trim().startsWith(fence.take(3))) { code.add(lines[i]); i++ }
            i++
            out.add(Block.Code(m.groupValues[2], code.joinToString("\n")))
            return@let
        } ?: run {
            val h = HEADING.matchEntire(line)
            when {
                h != null -> { out.add(Block.Heading(h.groupValues[1].length, h.groupValues[2])); i++ }
                HR.matches(line) -> { out.add(Block.Hr); i++ }
                line.contains('|') && i + 1 < lines.size && TABLE_SEP.matches(lines[i + 1]) && lines[i + 1].contains('-') -> {
                    val head = cells(line)
                    i += 2
                    val rows = ArrayList<List<String>>()
                    while (i < lines.size && lines[i].contains('|') && lines[i].isNotBlank()) { rows.add(cells(lines[i])); i++ }
                    out.add(Block.Table(head, rows))
                }
                QUOTE.matches(line) -> {
                    val inner = ArrayList<String>()
                    while (i < lines.size && lines[i].isNotBlank()) {
                        val q = QUOTE.matchEntire(lines[i])
                        inner.add(q?.groupValues?.get(1) ?: lines[i]); i++
                    }
                    out.add(Block.Quote(parseLines(inner)))
                }
                ITEM.matches(line) -> {
                    val first = ITEM.matchEntire(line)!!
                    val indent = first.groupValues[1].length
                    val ordered = first.groupValues[3].isNotEmpty()
                    val start = first.groupValues[3].toIntOrNull() ?: 1
                    val items = ArrayList<List<Block>>()
                    var cur = ArrayList<String>()
                    while (i < lines.size) {
                        val l = lines[i]
                        val m = ITEM.matchEntire(l)
                        if (m != null && m.groupValues[1].length <= indent + 1) {
                            if ((m.groupValues[3].isNotEmpty()) != ordered) break
                            if (cur.isNotEmpty()) items.add(parseLines(cur))
                            cur = arrayListOf(m.groupValues[4]); i++; continue
                        }
                        if (l.isBlank()) {
                            val next = lines.getOrNull(i + 1)
                            if (next != null && (next.length - next.trimStart().length > indent || (ITEM.matchEntire(next)?.groupValues?.get(1)?.length ?: -1) == indent)) { cur.add(""); i++; continue }
                            break
                        }
                        val lead = l.length - l.trimStart().length
                        if (lead > indent) { cur.add(l.drop(minOf(lead, indent + 2))); i++; continue }
                        if (startsBlock(l)) break
                        cur.add(l.trim()); i++ // lazy continuation
                    }
                    if (cur.isNotEmpty()) items.add(parseLines(cur))
                    out.add(Block.Lst(ordered, start, items))
                }
                else -> {
                    val para = ArrayList<String>()
                    while (i < lines.size && lines[i].isNotBlank() && (para.isEmpty() || !startsBlock(lines[i]))) { para.add(lines[i].trim()); i++ }
                    out.add(Block.Para(para.joinToString("\n")))
                }
            }
        }
    }
    return out
}

// ---------- inline

private val INLINE = Regex(
    "`([^`]+)`" +                                 // 1 code
        "|!\\[([^\\]]*)\\]\\(([^)\\s]+)[^)]*\\)" +   // 2,3 image
        "|\\[([^\\]]+)\\]\\(([^)\\s]+)[^)]*\\)" +    // 4,5 link
        "|\\*\\*(.+?)\\*\\*|__(.+?)__" +             // 6,7 bold
        "|(?<![\\w*])\\*(?!\\s)(.+?)(?<!\\s)\\*(?![\\w*])|(?<!\\w)_(?!\\s)(.+?)(?<!\\s)_(?!\\w)" + // 8,9 italic
        "|~~(.+?)~~" +                               // 10 strike
        "|(https?://[^\\s<>()]+[^\\s<>().,;:!?'\"])",     // 11 bare url
)

class Inline(val pal: Pal, val onLink: (String) -> Unit)

fun inline(s: String, ctx: Inline): AnnotatedString = buildAnnotatedString { appendInline(this, s.replace(Regex("\\\\([*_`\\[\\]#|\\\\~])"), "$1").replace(Regex(" {2,}\\n|\\\\\\n"), "\n").replace('\n', ' '), ctx) }

private fun appendInline(b: AnnotatedString.Builder, s: String, ctx: Inline) {
    var last = 0
    for (m in INLINE.findAll(s)) {
        if (m.range.first < last) continue
        b.append(s.substring(last, m.range.first))
        val g = m.groupValues
        when {
            g[1].isNotEmpty() -> b.withStyle(SpanStyle(fontFamily = Mono, fontSize = 0.86.em, background = ctx.pal.raised)) { append(" ${g[1]} ") }
            g[3].isNotEmpty() -> link(b, g[2].ifEmpty { "image" }, g[3], ctx)
            g[5].isNotEmpty() -> link(b, g[4], g[5], ctx)
            g[6].isNotEmpty() || g[7].isNotEmpty() -> b.withStyle(SpanStyle(fontWeight = FontWeight(600))) { appendInline(b, g[6].ifEmpty { g[7] }, ctx) }
            g[8].isNotEmpty() || g[9].isNotEmpty() -> b.withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { appendInline(b, g[8].ifEmpty { g[9] }, ctx) }
            g[10].isNotEmpty() -> b.withStyle(SpanStyle(textDecoration = TextDecoration.LineThrough)) { appendInline(b, g[10], ctx) }
            g[11].isNotEmpty() -> link(b, g[11], g[11], ctx)
        }
        last = m.range.last + 1
    }
    b.append(s.substring(last))
}

private fun link(b: AnnotatedString.Builder, label: String, url: String, ctx: Inline) {
    val local = isLocalFile(url)
    val style = TextLinkStyles(SpanStyle(color = ctx.pal.text, textDecoration = TextDecoration.Underline))
    b.withLink(LinkAnnotation.Clickable(url, style) { ctx.onLink(url) }) {
        if (local) withStyle(SpanStyle(background = ctx.pal.surface2)) { appendInline(b, label, ctx) } else appendInline(b, label, ctx)
    }
}

fun isLocalFile(href: String): Boolean {
    if (href.startsWith("file:", true) || Regex("^[A-Za-z]:[\\\\/]").containsMatchIn(href)) return true
    if (Regex("^[a-z][a-z0-9+.-]*:", RegexOption.IGNORE_CASE).containsMatchIn(href) || href.startsWith("#") || href.startsWith("//")) return false
    return true
}

// ---------- rendering

@Composable
fun Markdown(text: String, onLink: (String) -> Unit, imageUrl: (String) -> String?, size: Float = 15.5f) {
    val p = LocalPal.current
    val blocks = remember(text) { parseMarkdown(text) }
    val ctx = remember(p) { Inline(p, onLink) }
    Column(Modifier.fillMaxWidth()) { Blocks(blocks, ctx, imageUrl, size, p.text) }
}

@Composable
private fun Blocks(blocks: List<Block>, ctx: Inline, imageUrl: (String) -> String?, size: Float, color: androidx.compose.ui.graphics.Color) {
    val p = ctx.pal
    blocks.forEachIndexed { i, b ->
        if (i > 0) Spacer(Modifier.height(((if (b is Block.Heading) 1.4f else 0.85f) * size).dp))
        when (b) {
            is Block.Para -> {
                val img = Regex("^!\\[([^\\]]*)\\]\\(([^)\\s]+)[^)]*\\)$").matchEntire(b.text.trim())
                val url = img?.let { imageUrl(it.groupValues[2]) }
                if (url != null) NetImage(url, Modifier.widthIn(max = 520.dp).clip(RoundedCornerShape(16.dp)), ContentScale.FillWidth)
                else BasicText(inline(b.text, ctx), style = ts(size, color, lh = 1.68f))
            }
            is Block.Heading -> {
                val f = when (b.level) { 1 -> 1.45f; 2 -> 1.25f; 3 -> 1.08f; else -> 1f }
                BasicText(inline(b.text, ctx), style = ts(size * f, color, 600, lh = 1.3f, ls = -0.015f))
            }
            is Block.Code -> CodeBlock(b.lang, b.code)
            is Block.Hr -> Box(Modifier.padding(vertical = (0.75f * size).dp).fillMaxWidth().height(1.dp).background(p.border))
            is Block.Quote -> Column(Modifier.drawBehind { drawRect(p.borderStrong, size = androidx.compose.ui.geometry.Size(2.dp.toPx(), this.size.height)) }.padding(start = 14.dp)) {
                Blocks(b.blocks, ctx, imageUrl, size, p.text2)
            }
            is Block.Lst -> Column(verticalArrangement = Arrangement.spacedBy((0.25f * size).dp)) {
                b.items.forEachIndexed { n, item ->
                    Row {
                        Box(Modifier.width((1.4f * size).dp), contentAlignment = Alignment.TopStart) {
                            BasicText(if (b.ordered) "${b.start + n}." else "•", style = ts(size, p.text3, lh = 1.68f))
                        }
                        Column(Modifier.weight(1f)) { Blocks(item, ctx, imageUrl, size, color) }
                    }
                }
            }
            is Block.Table -> Box(Modifier.horizontalScroll(rememberScrollState())) {
                Column {
                    val rows = listOf(b.head) + b.rows
                    val cols = rows.maxOf { it.size }
                    rows.forEachIndexed { r, row ->
                        Row(Modifier.drawBehind { drawLine(p.border, Offset(0f, this.size.height), Offset(this.size.width, this.size.height), 1.dp.toPx()) }) {
                            for (c in 0 until cols) {
                                val t = row.getOrElse(c) { "" }
                                BasicText(
                                    inline(t, ctx),
                                    Modifier.widthIn(min = 64.dp, max = 260.dp).padding(top = 8.dp, bottom = 8.dp, end = 14.dp),
                                    style = if (r == 0) ts(size * 0.93f * 0.92f, p.text2, 600) else ts(size * 0.93f, color),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun CodeBlock(lang: String, code: String) {
    val p = LocalPal.current
    val clip = LocalClipboardManager.current
    var copied by remember { mutableStateOf(false) }
    LaunchedEffect(copied) { if (copied) { delay(1400); copied = false } }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(p.codeBg).border(1.dp, p.border, RoundedCornerShape(16.dp))) {
        Row(Modifier.fillMaxWidth().padding(start = 14.dp, top = 6.dp, end = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            BasicText(lang.ifEmpty { "text" }, Modifier.weight(1f), style = ts(12f, p.text3, mono = true))
            Box(Modifier.size(28.dp).clip(RoundedCornerShape(10.dp)).press { clip.setText(AnnotatedString(code)); copied = true }, contentAlignment = Alignment.Center) {
                Ic(if (copied) IconData.check else IconData.copy, p.text2, 15.dp)
            }
        }
        Box(Modifier.horizontalScroll(rememberScrollState()).padding(start = 14.dp, end = 14.dp, top = 4.dp, bottom = 14.dp)) {
            BasicText(code, style = ts(13f, p.text, lh = 1.6f, mono = true), softWrap = false)
        }
    }
}

// ---------- images from Dual (attachments and files the agents link)

object Images {
    private val cache = LruCache<String, ImageBitmap>(40)
    suspend fun load(url: String): ImageBitmap? {
        cache.get(url)?.let { return it }
        return withContext(Dispatchers.IO) {
            runCatching {
                val c = URL(url).openConnection() as HttpURLConnection
                c.connectTimeout = 10000; c.readTimeout = 30000
                val bytes = c.inputStream.use { it.readBytes() }
                c.disconnect()
                decode(bytes, 1600)
            }.getOrNull()?.also { cache.put(url, it) }
        }
    }

    fun decode(bytes: ByteArray, max: Int): ImageBitmap? {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, o)
        var s = 1
        while (o.outWidth / (s * 2) >= max || o.outHeight / (s * 2) >= max) s *= 2
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = s })?.asImageBitmap()
    }
}

@Composable
fun NetImage(url: String, modifier: Modifier = Modifier, scale: ContentScale = ContentScale.Crop) {
    val p = LocalPal.current
    val img by produceState<ImageBitmap?>(null, url) { value = Images.load(url) }
    val bmp = img
    if (bmp == null) Box(modifier.heightIn(min = 120.dp).fillMaxWidth().background(p.surface2))
    else {
        val show = LocalShowImage.current
        Image(bmp, null, if (show != null) modifier.press { show(Viewing(url, bmp)) } else modifier, contentScale = scale)
    }
}
