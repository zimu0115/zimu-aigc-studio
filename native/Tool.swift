// 本机小工具：看图、缩略图、调色、联系表、剪贴板、读文稿。全部离线，不改原图。
import AppKit
import ImageIO
import PDFKit
import UniformTypeIdentifiers
import Vision

struct Fail: Error, CustomStringConvertible { let description: String; init(_ s: String) { description = s } }
let args = CommandLine.arguments
func arg(_ i: Int) throws -> String { guard args.count > i else { throw Fail("参数不完整") }; return args[i] }
func print(json: Any) throws { FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: json)) }

/// 按拍摄方向摆正后解码；limit 为 0 时用原尺寸。
func load(_ path: String, limit: Int = 0) throws -> CGImage {
    guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil), CGImageSourceGetCount(source) > 0,
          let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let w = props[kCGImagePropertyPixelWidth] as? Int, let h = props[kCGImagePropertyPixelHeight] as? Int else { throw Fail("无法读取图片") }
    let options = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                   kCGImageSourceThumbnailMaxPixelSize: limit > 0 ? min(limit, max(w, h)) : max(w, h)] as [CFString: Any]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { throw Fail("图片不完整") }
    return image
}
func save(_ image: CGImage, _ path: String) throws {
    let type: UTType = path.lowercased().hasSuffix(".png") ? .png : .jpeg
    let data = NSMutableData()
    guard let dest = CGImageDestinationCreateWithData(data, type.identifier as CFString, 1, nil) else { throw Fail("无法写入图片") }
    CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
    guard CGImageDestinationFinalize(dest) else { throw Fail("无法写入图片") }
    try (data as Data).write(to: URL(fileURLWithPath: path), options: .atomic)
}
let srgb = CGColorSpace(name: CGColorSpace.sRGB)!
func context(_ w: Int, _ h: Int) throws -> CGContext {
    guard let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: srgb,
                            bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { throw Fail("图片过大") }
    c.interpolationQuality = .high
    return c
}

// MARK: 调色。只动颜色和明暗，不重画。
let toLinear: [Float] = (0..<256).map { let x = Float($0) / 255; return x <= 0.04045 ? x / 12.92 : pow((x + 0.055) / 1.055, 2.4) }
let toGamma: [UInt8] = (0...4096).map { let x = Float($0) / 4096; let y = x <= 0.0031308 ? x * 12.92 : 1.055 * pow(x, 1 / 2.4) - 0.055; return UInt8(max(0, min(255, y * 255 + 0.5))) }
struct Lab { var l: [Float], a: [Float], b: [Float] }
func lab(_ c: CGContext) -> Lab {
    let n = c.width * c.height, p = c.data!.assumingMemoryBound(to: UInt8.self)
    var out = Lab(l: .init(repeating: 0, count: n), a: .init(repeating: 0, count: n), b: .init(repeating: 0, count: n))
    for i in 0..<n {
        let r = toLinear[Int(p[i*4])], g = toLinear[Int(p[i*4+1])], b = toLinear[Int(p[i*4+2])]
        let x = cbrtf(0.4122214708*r + 0.5363325363*g + 0.0514459929*b), y = cbrtf(0.2119034982*r + 0.6806995451*g + 0.1073969566*b), z = cbrtf(0.0883024619*r + 0.2817188376*g + 0.6299787005*b)
        out.l[i] = 0.2104542553*x + 0.7936177850*y - 0.0040720468*z
        out.a[i] = 1.9779984951*x - 2.4285922050*y + 0.4505937099*z
        out.b[i] = 0.0259040371*x + 0.7827717662*y - 0.8086757660*z
    }
    return out
}
func stats(_ v: [Float]) -> (mean: Float, dev: Float) {
    let n = Double(max(1, v.count)); var s = 0.0, q = 0.0
    for x in v { s += Double(x); q += Double(x) * Double(x) }
    let m = s / n; return (Float(m), Float(max(0, q / n - m * m).squareRoot()))
}
func percentiles(_ v: [Float], _ at: [Float]) -> [Float] {
    var bins = [Int](repeating: 0, count: 4097)
    for x in v { bins[Int(max(0, min(1, x)) * 4096)] += 1 }
    var out: [Float] = [], seen = 0, i = 0
    for q in at {
        let want = Int(Float(v.count) * q / 100)
        while i < 4096 && seen + bins[i] < want { seen += bins[i]; i += 1 }
        out.append(Float(i) / 4096)
    }
    return out
}
func write(_ v: Lab, _ c: CGContext) {
    let p = c.data!.assumingMemoryBound(to: UInt8.self)
    let g = { (x: Float) -> UInt8 in toGamma[Int(max(0, min(1, x)) * 4096 + 0.5)] }
    for i in 0..<v.l.count {
        let L = v.l[i], A = v.a[i], B = v.b[i]
        let x = L + 0.3963377774*A + 0.2158037573*B, y = L - 0.1055613458*A - 0.0638541728*B, z = L - 0.0894841775*A - 1.2914855480*B
        let l = x*x*x, m = y*y*y, s = z*z*z
        p[i*4] = g(4.0767416621*l - 3.3077115913*m + 0.2309699292*s)
        p[i*4+1] = g(-1.2684380046*l + 2.6097574011*m - 0.3413193965*s)
        p[i*4+2] = g(-0.0041960863*l - 0.7034186147*m + 1.7076147010*s)
    }
}
func draw(_ image: CGImage) throws -> CGContext {
    let c = try context(image.width, image.height); let r = CGRect(x: 0, y: 0, width: image.width, height: image.height)
    c.setFillColor(CGColor(gray: 1, alpha: 1)); c.fill(r); c.draw(image, in: r); return c
}
func grade(_ src: String, _ ref: String, _ k: Float, _ out: String) throws {
    let c = try draw(load(src)); var s = lab(c); let r = lab(try draw(load(ref, limit: 640)))
    let q = (0..<13).map { 2 + Float($0) * 8 }, a = percentiles(s.l, q), b = percentiles(r.l, q)
    var m: [Float] = [0]
    for i in 1..<13 { let d = max(a[i] - a[i-1], 0.001); m.append(m[i-1] + max(0.4, min(1.8, (b[i] - b[i-1]) / d)) * (a[i] - a[i-1])) }
    let shift = percentiles(r.l, [50])[0] - m.sorted()[6]; m = m.map { $0 + shift }
    var curve = [Float](repeating: 0, count: 4097), j = 1
    for i in 0...4096 {
        let L = Float(i) / 4096
        if L < a[0] { curve[i] = m[0] * L / max(a[0], 0.001) } else if L > a[12] { curve[i] = m[12] + (L - a[12]) * 0.5 }
        else { while j < 12 && L > a[j] { j += 1 }; curve[i] = m[j-1] + (m[j] - m[j-1]) * (L - a[j-1]) / max(a[j] - a[j-1], 0.0001) }
    }
    let sa = stats(s.a), sb = stats(s.b), ra = stats(r.a), rb = stats(r.b)
    let ga = max(0.6, min(1.4, ra.dev / max(sa.dev, 0.001))), gb = max(0.6, min(1.4, rb.dev / max(sb.dev, 0.001)))
    for i in 0..<s.l.count {
        let L = s.l[i]; s.l[i] = L + k * 0.7 * (curve[Int(max(0, min(1, L)) * 4096)] - L)
        s.a[i] += k * ((s.a[i] - sa.mean) * ga + ra.mean - s.a[i]); s.b[i] += k * ((s.b[i] - sb.mean) * gb + rb.mean - s.b[i])
    }
    write(s, c); try save(c.makeImage()!, out)
}
func fade(_ src: String, _ percent: Float, _ out: String) throws {
    let c = try draw(load(src)); var s = lab(c); let k = 1 - max(0, min(100, percent)) / 100
    for i in 0..<s.l.count { s.a[i] *= k; s.b[i] *= k }
    write(s, c); try save(c.makeImage()!, out)
}
func sheet(_ start: Int, _ out: String, _ files: [String], big: Bool = false) throws {
    let cols = min(big && files.count > 3 ? (files.count > 6 ? 3 : 2) : 4, files.count), rows = (files.count + cols - 1) / cols, cell = big ? (files.count > 4 ? 560 : 720) : 360, bar = 34
    let c = try context(cols * cell, rows * (cell + bar)); c.setFillColor(CGColor(gray: 0.16, alpha: 1)); c.fill(CGRect(x: 0, y: 0, width: c.width, height: c.height))
    NSGraphicsContext.current = NSGraphicsContext(cgContext: c, flipped: false)
    for (i, f) in files.enumerated() {
        let image = try load(f, limit: cell), x = i % cols * cell, y = c.height - (i / cols + 1) * (cell + bar)
        let k = min(CGFloat(cell - 12) / CGFloat(image.width), CGFloat(cell - 12) / CGFloat(image.height)), w = CGFloat(image.width) * k, h = CGFloat(image.height) * k
        c.draw(image, in: CGRect(x: CGFloat(x) + (CGFloat(cell) - w) / 2, y: CGFloat(y) + (CGFloat(cell) - h) / 2, width: w, height: h))
        ("#\(start + i)" as NSString).draw(at: NSPoint(x: x + 10, y: y + cell + 5), withAttributes: [.font: NSFont.boldSystemFont(ofSize: 21), .foregroundColor: NSColor.white])
    }
    try save(c.makeImage()!, out)
}
// MARK: 预演分镜：把一张多格整图切成一格一张，统一成纯黑白线稿。
/// 先找黑色分隔条，没有就找纯色的缝，都没有就等分。每格输出同样大小；没画东西的格子不输出。
// 整图里每个格子的位置：每格严格按比例，居中摆，四周和缝都是黑的。版式图和切图用同一套算法。
func cells(_ cols: Int, _ rows: Int, _ W: Double, _ H: Double, _ ratio: Double) -> (xs: [(Double, Double)], ys: [(Double, Double)]) {
    if cols * rows == 1 { return ([(0, W)], [(0, H)]) }
    let g = max(W, H) / 100; var w = (W - g * Double(cols + 1)) / Double(cols), h = (H - g * Double(rows + 1)) / Double(rows)
    if w / h > ratio { w = h * ratio } else { h = w / ratio }
    let x = (W - w * Double(cols) - g * Double(cols - 1)) / 2, y = (H - h * Double(rows) - g * Double(rows - 1)) / 2
    return ((0..<cols).map { (x + (w + g) * Double($0), x + (w + g) * Double($0) + w) }, (0..<rows).map { (y + (h + g) * Double($0), y + (h + g) * Double($0) + h) })
}
func panels(_ path: String, _ cols: Int, _ rows: Int, _ outW: Int, _ outH: Int, _ folder: String) throws {
    let image = try load(path), c = try draw(image), W = c.width, H = c.height, p = c.data!.assumingMemoryBound(to: UInt8.self)
    func grey(_ x: Int, _ y: Int) -> Double { let o = (y * W + x) * 4; return Double(p[o]) * 0.3 + Double(p[o+1]) * 0.6 + Double(p[o+2]) * 0.1 }
    func line(_ i: Int, _ vertical: Bool) -> (mean: Double, dev: Double) {
        let n = vertical ? H : W; var s = 0.0, q = 0.0, m = 0.0
        for k in stride(from: 0, to: n, by: 2) { let v = vertical ? grey(i, k) : grey(k, i); s += v; q += v * v; m += 1 }
        return (s / m, max(0, q / m - s / m * s / m).squareRoot())
    }
    var found = 0
    func bands(_ plan: [(Double, Double)], _ size: Int, _ vertical: Bool) -> [(Int, Int)] {
        let n = plan.count, rowsOf = (0..<size).map { line($0, vertical) }, reach = Int((plan[0].1 - plan[0].0) / 5), first = Int(plan[0].0.rounded()), last = Int(plan[n - 1].1.rounded())
        func seam(_ want: Int, _ edge: Bool) -> (Int, Int)? {
            let lo = max(0, want - reach), hi = min(size - 1, want + reach)
            for test in [{ (l: (mean: Double, dev: Double)) in l.mean < 70 }, { (l: (mean: Double, dev: Double)) in !edge && l.dev < 7 }] {
                guard let at = (lo...hi).filter({ test(rowsOf[$0]) }).min(by: { abs($0 - want) < abs($1 - want) }) else { continue }
                var a = at, b = at
                while a > lo && test(rowsOf[a - 1]) { a -= 1 }
                while b < hi && test(rowsOf[b + 1]) { b += 1 }
                return (a, b)
            }
            return nil
        }
        // 外圈没画成黑的：空白就按版式的位置切，画了东西说明画面铺到了边上，整格都要
        func plain(_ a: Int, _ b: Int) -> Bool { b - a < 3 || (a..<b).allSatisfy { rowsOf[$0].dev < 7 } }
        var out: [(Int, Int)] = [], from = seam(max(0, first - 2), true).map { $0.1 + 1 } ?? (plain(0, first) ? first : 0)
        for k in 1..<max(n, 1) {
            let want = Int((plan[k - 1].1 + plan[k].0) / 2), s = seam(want, false)
            if s != nil { found += 1 }
            out.append((from, s?.0 ?? want)); from = (s?.1 ?? want - 1) + 1
        }
        out.append((from, seam(min(size - 1, last + 2), true)?.0 ?? (plain(last, size) ? last : size))); return out
    }
    let plan = cells(cols, rows, Double(W), Double(H), Double(outW) / Double(outH)), xs = bands(plan.xs, W, true), ys = bands(plan.ys, H, false), inset = max(2, W / 400)
    var made: [Any] = [], ink: [Double] = []
    for y in ys { for x in xs {
        var w = Double(x.1 - x.0 - inset * 2), h = Double(y.1 - y.0 - inset * 2)
        guard w > 40, h > 40 else { throw Fail("切图失败") }
        let mx = Double(x.0 + x.1) / 2, my = Double(y.0 + y.1) / 2, want = Double(outW) / Double(outH)
        if w / h > want { w = h * want } else { h = w / want }
        guard let cell = image.cropping(to: CGRect(x: mx - w / 2, y: my - h / 2, width: w, height: h).integral) else { throw Fail("切图失败") }
        let o = try context(outW, outH); o.draw(cell, in: CGRect(x: 0, y: 0, width: outW, height: outH))
        let q = o.data!.assumingMemoryBound(to: UInt8.self); var dark = 0
        for i in 0..<outW * outH {                                       // 去色，浅灰推成白、深灰推成黑，线条边缘留一点过渡
            let v = Double(q[i*4]) * 0.3 + Double(q[i*4+1]) * 0.6 + Double(q[i*4+2]) * 0.1, t = max(0, min(1, (v - 70) / 125)), k = UInt8(t * t * (3 - 2 * t) * 255)
            q[i*4] = k; q[i*4+1] = k; q[i*4+2] = k; if k < 128 { dark += 1 }
        }
        let share = Double(dark) / Double(outW * outH); ink.append(share)
        if share < 0.002 || share > 0.9 { made.append(NSNull()) } else { let name = folder + "/\(made.count + 1).jpg"; try save(o.makeImage()!, name); made.append(name) }
    } }
    try print(json: ["cells": made, "found": found, "seams": cols + rows - 2, "ink": ink])
}
/// 空白格子的版式图，给出图的 AI 照着画，格子才会整齐。
func grid(_ cols: Int, _ rows: Int, _ W: Int, _ H: Int, _ ratio: Double, _ out: String) throws {
    let c = try context(W, H), plan = cells(cols, rows, Double(W), Double(H), ratio); c.setFillColor(CGColor(gray: 0, alpha: 1)); c.fill(CGRect(x: 0, y: 0, width: W, height: H)); c.setFillColor(CGColor(gray: 1, alpha: 1))
    for x in plan.xs { for y in plan.ys { c.fill(CGRect(x: x.0, y: y.0, width: x.1 - x.0, height: y.1 - y.0)) } }
    try save(c.makeImage()!, out)
}
/// 按行列切开拼图：先在预计的分界附近找真正的缝，再把每格四周的边框修掉。
func split(_ path: String, _ cols: Int, _ rows: Int, _ folder: String) throws {
    let image = try load(path), c = try draw(image), W = c.width, H = c.height, p = c.data!.assumingMemoryBound(to: UInt8.self)
    func rough(_ i: Int, _ vertical: Bool) -> Double {          // 一整条线有多“花”：缝几乎是纯色
        let n = vertical ? H : W; var s = 0.0, q = 0.0, m = 0.0
        for k in stride(from: 0, to: n, by: 3) { let o = vertical ? (k * W + i) * 4 : (i * W + k) * 4, v = Double(p[o]) * 0.3 + Double(p[o+1]) * 0.6 + Double(p[o+2]) * 0.1; s += v; q += v * v; m += 1 }
        return max(0, q / m - s / m * s / m).squareRoot()
    }
    func cuts(_ n: Int, _ size: Int, _ vertical: Bool) -> [(Int, Int)] {
        var out: [(Int, Int)] = [], from = 0
        for k in 1..<max(n, 1) {
            let want = size * k / n, reach = size / n / 6, near = (want - reach...want + reach).map { (abs($0 - want), $0, rough($0, vertical)) }
            var a = want, b = want
            if let seam = near.filter({ $0.2 < 7 }).min(by: { $0.0 < $1.0 }) { a = seam.1; b = seam.1; while a > want - reach && rough(a - 1, vertical) < 7 { a -= 1 }; while b < want + reach && rough(b + 1, vertical) < 7 { b += 1 } }
            out.append((from, a)); from = b + 1
        }
        out.append((from, size)); return out
    }
    func trimmed(_ r: (Int, Int), _ vertical: Bool) -> (Int, Int) { // 外圈边框
        var (a, b) = r; let most = (b - a) / 12
        var k = 0; while k < most && rough(a, vertical) < 5 { a += 1; k += 1 }; k = 0; while k < most && rough(b - 1, vertical) < 5 { b -= 1; k += 1 }
        return (a + 2, b - 2)
    }
    let xs = cuts(cols, W, true).map { trimmed($0, true) }, ys = cuts(rows, H, false).map { trimmed($0, false) }; var names: [String] = []
    for y in ys { for x in xs {
        guard let cell = image.cropping(to: CGRect(x: x.0, y: y.0, width: x.1 - x.0, height: y.1 - y.0)) else { throw Fail("切图失败") }
        let name = folder + "/\(names.count + 1).jpg"; try save(cell, name); names.append(name)
    } }
    try print(json: names)
}
func text(_ path: String) throws -> String {
    let url = URL(fileURLWithPath: path)
    if path.lowercased().hasSuffix(".pdf") {
        guard let s = PDFDocument(url: url)?.string, !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw Fail("没有读到可选文字，请先转换扫描件") }
        return s
    }
    if [".docx", ".doc", ".rtf"].contains(where: path.lowercased().hasSuffix) { return try NSAttributedString(url: url, options: [:], documentAttributes: nil).string }
    let data = try Data(contentsOf: url)
    if let s = String(data: data, encoding: .utf8) { return s }
    let gb = String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(CFStringEncoding(CFStringEncodings.GB_18030_2000.rawValue)))
    if let s = String(data: data, encoding: gb) { return s }
    throw Fail("无法识别文稿编码")
}
do {
    switch try arg(1) {
    case "check":
        let image = try load(arg(2)), least = args.count > 3 ? Int(args[3]) ?? 0 : 0
        let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: args[2]) as CFURL, nil)!
        guard CGImageSourceGetStatusAtIndex(source, 0) == .statusComplete else { throw Fail("图片没有下载完整") }
        // 系统解码器会把残缺的图补成灰色，所以再核对文件尾。
        let data = try Data(contentsOf: URL(fileURLWithPath: args[2]))
        if data.starts(with: [0x89, 0x50, 0x4E, 0x47]) && data.suffix(32).range(of: Data("IEND".utf8)) == nil { throw Fail("图片没有下载完整") }
        if data.starts(with: [0xFF, 0xD8]) && data.suffix(4096).range(of: Data([0xFF, 0xD9])) == nil { throw Fail("图片没有下载完整") }
        if data.starts(with: Data("RIFF".utf8)), data.count > 8 {
            let size = data[4..<8].enumerated().reduce(0) { $0 + Int($1.element) << (8 * $1.offset) }
            if data.count < size + 8 { throw Fail("图片没有下载完整") }
        }
        guard min(image.width, image.height) >= least else { throw Fail("图片太小，可能只是缩略图") }
        try print(json: ["w": image.width, "h": image.height])
    case "thumb": try save(load(arg(2), limit: Int(arg(4)) ?? 512), arg(3))
    case "grade": try grade(arg(2), arg(3), Float(arg(4)) ?? 0.6, arg(5))
    case "fade": try fade(arg(2), Float(arg(3)) ?? 80, arg(4))
    case "sheet": try sheet(Int(arg(2)) ?? 1, arg(3), Array(args[4...]))
    case "board": try sheet(Int(arg(2)) ?? 1, arg(3), Array(CommandLine.arguments.dropFirst(4)), big: true)
    case "panels": try panels(arg(2), Int(arg(3)) ?? 1, Int(arg(4)) ?? 1, Int(arg(5)) ?? 1280, Int(arg(6)) ?? 720, arg(7))
    case "grid": try grid(Int(arg(2)) ?? 1, Int(arg(3)) ?? 1, Int(arg(4)) ?? 1536, Int(arg(5)) ?? 864, (Double(arg(6)) ?? 16) / (Double(arg(7)) ?? 9), arg(8))
    case "split": try split(arg(2), Int(arg(3)) ?? 1, Int(arg(4)) ?? 1, arg(5))
    case "faces":                                                    // 每张图有几张脸、脸占多高、转了多少，用来挑正脸
        try print(json: args[2...].map { path -> [String: Any] in
            guard let image = try? load(path, limit: 800) else { return ["n": -1] }
            let ask = VNDetectFaceRectanglesRequest(); try? VNImageRequestHandler(cgImage: image).perform([ask])
            let all = ask.results ?? [], big = all.max { $0.boundingBox.height < $1.boundingBox.height }
            return ["n": all.count, "tall": Double(big?.boundingBox.height ?? 0), "yaw": abs(big?.yaw?.doubleValue ?? 0), "roll": abs(big?.roll?.doubleValue ?? 0), "w": image.width, "h": image.height]
        })
    case "look":                                                     // 看一眼每张图：有没有正脸，画面里是什么（Mac 自带，离线）
        let paths = Array(args[2...]); var out = [[String: Any]](repeating: ["n": -1], count: paths.count); let gate = NSLock()
        DispatchQueue.concurrentPerform(iterations: paths.count) { i in
            autoreleasepool {
                guard let image = try? load(paths[i], limit: 640) else { return }
                let face = VNDetectFaceRectanglesRequest(), kind = VNClassifyImageRequest(); try? VNImageRequestHandler(cgImage: image).perform([face, kind])
                let all = face.results ?? [], big = all.max { $0.boundingBox.height < $1.boundingBox.height }
                let labels = (kind.results ?? []).filter { $0.confidence > 0.18 }.prefix(14).map { $0.identifier }
                let row: [String: Any] = ["n": all.count, "tall": Double(big?.boundingBox.height ?? 0), "yaw": abs(big?.yaw?.doubleValue ?? 0), "roll": abs(big?.roll?.doubleValue ?? 0), "labels": labels]
                gate.lock(); out[i] = row; gate.unlock()
            }
        }
        try print(json: out)
    case "text": FileHandle.standardOutput.write(Data(try text(arg(2)).utf8))
    case "trash": for path in args[2...] { try FileManager.default.trashItem(at: URL(fileURLWithPath: path), resultingItemURL: nil) }   // 放进废纸篓，用户还能拿回来
    case "copy":
        let board = NSPasteboard.general; board.clearContents()
        if args.count == 3, let image = NSImage(contentsOfFile: args[2]), let tiff = image.tiffRepresentation {   // 单张图：文件和画面一起放，访达、微信、修图软件都能贴
            let item = NSPasteboardItem(); item.setString(URL(fileURLWithPath: args[2]).absoluteString, forType: .fileURL); item.setData(tiff, forType: .tiff)
            guard board.writeObjects([item]) else { throw Fail("无法复制图片到剪贴板") }
            break
        }
        guard board.writeObjects(args[2...].map { URL(fileURLWithPath: $0) as NSURL }) else { throw Fail("无法复制图片到剪贴板") }
    case "paste":
        let board = NSPasteboard.general, folder = URL(fileURLWithPath: try arg(2)); var names: [String] = []
        if let urls = board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL], !urls.isEmpty { names = urls.map(\.path) }
        else if let image = NSImage(pasteboard: board), let tiff = image.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
            let file = folder.appendingPathComponent("粘贴图片.png"); try png.write(to: file); names = [file.path]
        }
        try print(json: names)
    default: throw Fail("不支持的操作")
    }
} catch { FileHandle.standardError.write(Data("\(error is Fail ? "\(error)" : error.localizedDescription)".utf8)); exit(1) }
