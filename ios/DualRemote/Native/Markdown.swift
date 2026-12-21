import SwiftUI

// MARK: blocks

indirect enum Block {
    case para(String), heading(Int, String), code(String, String), quote([Block]), list(Bool, Int, [[Block]]), table([String], [[String]]), hr
}

private func re(_ p: String) -> NSRegularExpression { try! NSRegularExpression(pattern: p) }
private let FENCE = re("^\\s{0,3}(```+|~~~+)\\s*([\\w+#.-]*).*$")
private let HEADING = re("^\\s{0,3}(#{1,6})\\s+(.*?)\\s*#*\\s*$")
private let HR = re("^\\s{0,3}([-*_])(\\s*\\1){2,}\\s*$")
private let QUOTE = re("^\\s{0,3}>\\s?(.*)$")
private let ITEM = re("^(\\s*)([-*+]|(\\d{1,9})[.)])\\s+(.*)$")
private let TABLE_SEP = re("^\\s*\\|?\\s*:?-+:?\\s*(\\|\\s*:?-+:?\\s*)*\\|?\\s*$")

/// Capture groups of a whole-line match ("" for groups that didn't take part).
private func match(_ r: NSRegularExpression, _ s: String) -> [String]? {
    let ns = s as NSString
    guard let m = r.firstMatch(in: s, range: NSRange(location: 0, length: ns.length)), m.range.location == 0, m.range.length == ns.length else { return nil }
    return (0..<m.numberOfRanges).map { m.range(at: $0).location == NSNotFound ? "" : ns.substring(with: m.range(at: $0)) }
}

private func cells(_ line: String) -> [String] {
    var t = line.trimmingCharacters(in: .whitespaces)
    if t.hasPrefix("|") { t.removeFirst() }
    if t.hasSuffix("|") { t.removeLast() }
    return t.components(separatedBy: "|").map { $0.trimmingCharacters(in: .whitespaces) }
}

private func lead(_ s: String) -> Int { s.prefix { $0 == " " || $0 == "\t" }.count }
private func startsBlock(_ l: String) -> Bool { match(FENCE, l) != nil || match(HEADING, l) != nil || match(QUOTE, l) != nil || match(ITEM, l) != nil || match(HR, l) != nil }

func parseMarkdown(_ src: String) -> [Block] { parseLines(src.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")) }

private func parseLines(_ lines: [String]) -> [Block] {
    var out: [Block] = []
    var i = 0
    while i < lines.count {
        let line = lines[i]
        if line.trimmingCharacters(in: .whitespaces).isEmpty { i += 1; continue }
        if let f = match(FENCE, line) {
            let fence = String(f[1].prefix(3))
            var code: [String] = []
            i += 1
            while i < lines.count && !lines[i].trimmingCharacters(in: .whitespaces).hasPrefix(fence) { code.append(lines[i]); i += 1 }
            i += 1
            out.append(.code(f[2], code.joined(separator: "\n")))
        } else if let h = match(HEADING, line) {
            out.append(.heading(h[1].count, h[2])); i += 1
        } else if match(HR, line) != nil {
            out.append(.hr); i += 1
        } else if line.contains("|") && i + 1 < lines.count && match(TABLE_SEP, lines[i + 1]) != nil && lines[i + 1].contains("-") {
            let head = cells(line); i += 2
            var rows: [[String]] = []
            while i < lines.count && lines[i].contains("|") && !lines[i].trimmingCharacters(in: .whitespaces).isEmpty { rows.append(cells(lines[i])); i += 1 }
            out.append(.table(head, rows))
        } else if match(QUOTE, line) != nil {
            var inner: [String] = []
            while i < lines.count && !lines[i].trimmingCharacters(in: .whitespaces).isEmpty { inner.append(match(QUOTE, lines[i])?[1] ?? lines[i]); i += 1 }
            out.append(.quote(parseLines(inner)))
        } else if let first = match(ITEM, line) {
            let indent = first[1].count
            let ordered = !first[3].isEmpty
            let start = Int(first[3]) ?? 1
            var items: [[Block]] = []
            var cur: [String] = []
            while i < lines.count {
                let l = lines[i]
                if let m = match(ITEM, l), m[1].count <= indent + 1 {
                    if !m[3].isEmpty != ordered { break }
                    if !cur.isEmpty { items.append(parseLines(cur)) }
                    cur = [m[4]]; i += 1; continue
                }
                if l.trimmingCharacters(in: .whitespaces).isEmpty {
                    if i + 1 < lines.count, lead(lines[i + 1]) > indent || (match(ITEM, lines[i + 1])?[1].count ?? -1) == indent { cur.append(""); i += 1; continue }
                    break
                }
                let ld = lead(l)
                if ld > indent { cur.append(String(l.dropFirst(min(ld, indent + 2)))); i += 1; continue }
                if startsBlock(l) { break }
                cur.append(l.trimmingCharacters(in: .whitespaces)); i += 1
            }
            if !cur.isEmpty { items.append(parseLines(cur)) }
            out.append(.list(ordered, start, items))
        } else {
            var para: [String] = []
            while i < lines.count && !lines[i].trimmingCharacters(in: .whitespaces).isEmpty && (para.isEmpty || !startsBlock(lines[i])) { para.append(lines[i].trimmingCharacters(in: .whitespaces)); i += 1 }
            out.append(.para(para.joined(separator: "\n")))
        }
    }
    return out
}

// MARK: inline

private let INLINE = re(
    "`([^`]+)`" +
    "|!\\[([^\\]]*)\\]\\(([^)\\s]+)[^)]*\\)" +
    "|\\[([^\\]]+)\\]\\(([^)\\s]+)[^)]*\\)" +
    "|\\*\\*(.+?)\\*\\*|__(.+?)__" +
    "|(?<![\\w*])\\*(?!\\s)(.+?)(?<!\\s)\\*(?![\\w*])|(?<!\\w)_(?!\\s)(.+?)(?<!\\s)_(?!\\w)" +
    "|~~(.+?)~~" +
    "|(https?://[^\\s<>()]+[^\\s<>().,;:!?'\"])")

func isLocalFile(_ href: String) -> Bool {
    if href.lowercased().hasPrefix("file:") || href.range(of: "^[A-Za-z]:[\\\\/]", options: .regularExpression) != nil { return true }
    if href.range(of: "^[a-z][a-z0-9+.-]*:", options: [.regularExpression, .caseInsensitive]) != nil || href.hasPrefix("#") || href.hasPrefix("//") { return false }
    return true
}

/// Links become dual:// URLs so the chat decides what to do with them (open in Safari, or a file on the PC).
func linkURL(_ href: String) -> URL? {
    var c = URLComponents(); c.scheme = "dual"; c.host = "open"; c.queryItems = [URLQueryItem(name: "u", value: href)]
    return c.url
}

struct InlineStyle { let size: CGFloat; let color: Color; let pal: Pal; var weight = 400; var italic = false; var strike = false; var mono = false }

func inline(_ s: String, _ st: InlineStyle) -> AttributedString {
    var t = s.replacingOccurrences(of: "\\\\([*_`\\[\\]#|\\\\~])", with: "$1", options: .regularExpression)
    t = t.replacingOccurrences(of: " {2,}\\n|\\\\\\n", with: "\u{2028}", options: .regularExpression).replacingOccurrences(of: "\n", with: " ").replacingOccurrences(of: "\u{2028}", with: "\n")
    return run(t, st)
}

private func plain(_ s: String, _ st: InlineStyle) -> AttributedString {
    var a = AttributedString(s)
    var f = Fonts.ui(st.mono ? st.size * 0.86 : st.size, st.weight, mono: st.mono)
    if st.italic, let d = f.fontDescriptor.withSymbolicTraits(.traitItalic) { f = UIFont(descriptor: d, size: f.pointSize) }
    a.font = Font(f)
    a.foregroundColor = st.color
    if st.strike { a.strikethroughStyle = Text.LineStyle.single }
    if st.mono { a.backgroundColor = st.pal.raised }
    return a
}

private func run(_ s: String, _ st: InlineStyle) -> AttributedString {
    var out = AttributedString()
    let ns = s as NSString
    var last = 0
    for m in INLINE.matches(in: s, range: NSRange(location: 0, length: ns.length)) {
        if m.range.location < last { continue }
        if m.range.location > last { out += plain(ns.substring(with: NSRange(location: last, length: m.range.location - last)), st) }
        func g(_ i: Int) -> String { m.range(at: i).location == NSNotFound ? "" : ns.substring(with: m.range(at: i)) }
        if !g(1).isEmpty { var c = st; c.mono = true; out += plain(" \(g(1)) ", c) }
        else if !g(3).isEmpty { out += link(g(2).isEmpty ? "image" : g(2), g(3), st) }
        else if !g(5).isEmpty { out += link(g(4), g(5), st) }
        else if !g(6).isEmpty || !g(7).isEmpty { var c = st; c.weight = 600; out += run(g(6).isEmpty ? g(7) : g(6), c) }
        else if !g(8).isEmpty || !g(9).isEmpty { var c = st; c.italic = true; out += run(g(8).isEmpty ? g(9) : g(8), c) }
        else if !g(10).isEmpty { var c = st; c.strike = true; out += run(g(10), c) }
        else if !g(11).isEmpty { out += link(g(11), g(11), st) }
        last = m.range.location + m.range.length
    }
    if last < ns.length { out += plain(ns.substring(from: last), st) }
    return out
}

private func link(_ label: String, _ href: String, _ st: InlineStyle) -> AttributedString {
    var a = run(label, st)
    a.link = linkURL(href)
    a.underlineStyle = isLocalFile(href) ? Text.LineStyle(pattern: .dash) : Text.LineStyle.single
    a.foregroundColor = st.pal.text
    return a
}

// MARK: views

struct Markdown: View {
    @Environment(\.pal) var p
    let text: String
    var size: CGFloat = 15.5
    var imageURL: (String) -> URL? = { _ in nil }
    var body: some View {
        BlocksView(blocks: parseMarkdown(text), size: size, color: p.text, imageURL: imageURL)
    }
}

private struct BlocksView: View {
    @Environment(\.pal) var p
    let blocks: [Block]
    let size: CGFloat
    let color: Color
    let imageURL: (String) -> URL?
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { i, b in
                if i > 0 { Spacer().frame(height: (isHeading(b) ? 1.4 : 0.85) * size) }
                block(b)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func isHeading(_ b: Block) -> Bool { if case .heading = b { return true }; return false }

    @ViewBuilder private func block(_ b: Block) -> some View {
        switch b {
        case .para(let t):
            if let m = t.range(of: "^!\\[[^\\]]*\\]\\(([^)\\s]+)[^)]*\\)$", options: .regularExpression).map({ String(t[$0]) }),
               let src = m.firstIndex(of: "(").map({ String(m[m.index(after: $0)...].prefix { $0 != ")" && $0 != " " }) }), let u = imageURL(src) {
                NetImage(url: u).frame(maxWidth: 520).clipShape(RoundedRectangle(cornerRadius: 16))
            } else {
                Text(inline(t, InlineStyle(size: size, color: color, pal: p))).lineSpacing(size * 0.68 - 2).fixedSize(horizontal: false, vertical: true)
            }
        case .heading(let l, let t):
            let f: CGFloat = l == 1 ? 1.45 : l == 2 ? 1.25 : l == 3 ? 1.08 : 1
            Text(inline(t, InlineStyle(size: size * f, color: color, pal: p, weight: 600))).tracking(-0.015 * size * f).fixedSize(horizontal: false, vertical: true)
        case .code(let lang, let code): CodeBlock(lang: lang, code: code)
        case .hr: Rectangle().fill(p.border).frame(height: 1).padding(.vertical, size * 0.75)
        case .quote(let inner):
            BlocksView(blocks: inner, size: size, color: p.text2, imageURL: imageURL).padding(.leading, 14)
                .overlay(alignment: .leading) { Rectangle().fill(p.borderStrong).frame(width: 2) }
        case .list(let ordered, let start, let items):
            VStack(alignment: .leading, spacing: size * 0.25) {
                ForEach(Array(items.enumerated()), id: \.offset) { n, item in
                    HStack(alignment: .firstTextBaseline, spacing: 0) {
                        Text(ordered ? "\(start + n)." : "•").ts(size, p.text3, lh: 1.68).frame(width: size * 1.4, alignment: .leading)
                        BlocksView(blocks: item, size: size, color: color, imageURL: imageURL)
                    }
                }
            }
        case .table(let head, let rows):
            ScrollView(.horizontal, showsIndicators: false) {
                VStack(alignment: .leading, spacing: 0) {
                    let all = [head] + rows
                    let cols = all.map(\.count).max() ?? 0
                    ForEach(Array(all.enumerated()), id: \.offset) { r, row in
                        HStack(alignment: .top, spacing: 0) {
                            ForEach(0..<cols, id: \.self) { c in
                                Text(inline(c < row.count ? row[c] : "", InlineStyle(size: size * 0.93 * (r == 0 ? 0.92 : 1), color: r == 0 ? p.text2 : color, pal: p, weight: r == 0 ? 600 : 400)))
                                    .frame(minWidth: 64, maxWidth: 260, alignment: .leading).padding(.vertical, 8).padding(.trailing, 14)
                            }
                        }
                        .overlay(alignment: .bottom) { Rectangle().fill(p.border).frame(height: 1) }
                    }
                }
            }
        }
    }
}

struct CodeBlock: View {
    @Environment(\.pal) var p
    let lang: String
    let code: String
    @State private var copied = false
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(lang.isEmpty ? "text" : lang).ts(12, p.text3, mono: true)
                Spacer()
                IconBtn(icon: copied ? IconData.check : IconData.copy, size: 28, iconSize: 15) {
                    UIPasteboard.general.string = code; copied = true
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1.4) { copied = false }
                }
            }
            .padding(.leading, 14).padding(.trailing, 6).padding(.top, 6)
            ScrollView(.horizontal, showsIndicators: false) {
                Text(code).ts(13, p.text, lh: 1.6, mono: true).fixedSize().textSelection(.enabled)
                    .padding(.horizontal, 14).padding(.top, 4).padding(.bottom, 14)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(p.codeBg)
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(p.border, lineWidth: 1))
    }
}

// MARK: images from Dual

@MainActor
final class ImageCache {
    static let shared = ImageCache()
    private let cache = NSCache<NSURL, UIImage>()
    func load(_ url: URL) async -> UIImage? {
        if let i = cache.object(forKey: url as NSURL) { return i }
        guard let (data, _) = try? await URLSession.shared.data(from: url), let img = UIImage(data: data) else { return nil }
        cache.setObject(img, forKey: url as NSURL)
        return img
    }
}

struct NetImage: View {
    @Environment(\.pal) var p
    let url: URL
    var fill = false
    @State private var img: UIImage?
    @Environment(\.showImage) private var showImage
    var body: some View {
        Group {
            if let img { Image(uiImage: img).resizable().aspectRatio(contentMode: fill ? .fill : .fit) }
            else { Rectangle().fill(p.surface2).frame(minHeight: 120) }
        }
        .contentShape(Rectangle())
        .onTapGesture { if img != nil { showImage?(ViewerItem(url: url, image: img)) } }
        .task(id: url) { img = await ImageCache.shared.load(url) }
    }
}
