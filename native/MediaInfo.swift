import Foundation
import AVFoundation
import ImageIO
import CoreGraphics
import SoundAnalysis
import CoreText

// 读本机视频、音频的信息。media-info 文件；加 --thumbnail 出图：取一张封面；加 --strip 出图 张数 列数 每格宽：按时间均匀取几张，拼成一张；加 --sheet 出图 秒数,秒数… 列数 每格宽：取指定的几秒，左上角写着是第几秒；加 --scan：片段里面第几秒换镜头、哪里几乎不动、声音起伏、哪里有人说话，全在本机算。
let arguments = CommandLine.arguments
let thumbnail = arguments.count == 4 && arguments[2] == "--thumbnail", sheet = arguments.count == 7 && arguments[2] == "--sheet", strip = sheet || arguments.count == 7 && arguments[2] == "--strip", scan = arguments.count == 3 && arguments[2] == "--scan"
guard arguments.count == 2 || thumbnail || strip || scan else { exit(1) }
let asset = AVURLAsset(url: URL(fileURLWithPath: arguments[1]))
let seconds = CMTimeGetSeconds(asset.duration)
guard seconds.isFinite && seconds > 0 else { exit(2) }
var result: [String: Any] = ["duration": seconds, "audio": !asset.tracks(withMediaType: .audio).isEmpty]
func jpeg(_ image: CGImage, _ path: String) throws {
    let output = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(output, "public.jpeg" as CFString, 1, nil) else { exit(3) }
    CGImageDestinationAddImage(destination, image, [kCGImageDestinationLossyCompressionQuality: 0.82] as CFDictionary)
    guard CGImageDestinationFinalize(destination) else { exit(3) }
    try (output as Data).write(to: URL(fileURLWithPath: path), options: .atomic)
}
final class Ear: NSObject, SNResultsObserving {
    var talk: [[Double]] = []
    func request(_ request: SNRequest, didProduce made: SNResult) {
        guard let r = made as? SNClassificationResult, let speech = r.classification(forIdentifier: "speech"), speech.confidence > 0.5 else { return }
        let from = r.timeRange.start.seconds, to = from + r.timeRange.duration.seconds
        if let last = talk.last, from <= last[1] + 0.15 { talk[talk.count - 1][1] = to } else { talk.append([from, to]) }
    }
}
func two(_ n: Double) -> Double { (n * 100).rounded() / 100 }
func look() {
    // 缩成很小的灰图，比前后两格差多少：猛地一跳是换镜头，一直很小是几乎不动
    guard let track = asset.tracks(withMediaType: .video).first, let reader = try? AVAssetReader(asset: asset) else { return }
    let w = 64, h = 36, output = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h])
    output.alwaysCopiesSampleData = false; guard reader.canAdd(output) else { return }; reader.add(output); guard reader.startReading() else { return }
    var before: [Int] = [], old: [Int] = [], rows: [(Double, Double, Double)] = []
    while let sample = output.copyNextSampleBuffer(), let image = CMSampleBufferGetImageBuffer(sample) {
        CVPixelBufferLockBaseAddress(image, .readOnly); defer { CVPixelBufferUnlockBaseAddress(image, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddress(image)?.assumingMemoryBound(to: UInt8.self) else { continue }
        let line = CVPixelBufferGetBytesPerRow(image); var gray = [Int](repeating: 0, count: w * h), bins = [Int](repeating: 0, count: 64)
        for y in 0..<h { for x in 0..<w { let p = base + y * line + x * 4, b = Int(p[0]), g = Int(p[1]), r = Int(p[2]); gray[y * w + x] = (b * 29 + g * 150 + r * 77) >> 8; bins[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)] += 1 } }
        if !before.isEmpty {
            var d = 0, c = 0; for i in 0..<gray.count { d += abs(gray[i] - before[i]) }; for i in 0..<64 { c += abs(bins[i] - old[i]) }
            rows.append((CMSampleBufferGetPresentationTimeStamp(sample).seconds, Double(d) / Double(w * h), Double(c) / Double(2 * w * h)))
        }
        before = gray; old = bins
    }
    var cuts: [Double] = []
    for i in rows.indices {
        let near = rows[max(0, i - 8)...min(rows.count - 1, i + 8)].enumerated().filter { $0.offset + max(0, i - 8) != i }.map { $0.element.1 }.sorted(), usual = near.isEmpty ? 0 : near[near.count / 2]
        if rows[i].1 > max(9, usual * 4), rows[i].2 > 0.12 || rows[i].1 > 26, rows[i].0 - (cuts.last ?? -1) > 0.4 { cuts.append(two(rows[i].0)) }
    }
    var still: [[Double]] = [], begin = -1.0
    for (t, d, _) in rows + [(seconds, 99, 0)] { if d < 0.35 { if begin < 0 { begin = t } } else { if begin >= 0 && t - begin >= 0.6 { still.append([two(begin), two(t)]) }; begin = -1 } }
    result["shots"] = cuts; result["still"] = still
}
func listen() {
    guard let track = asset.tracks(withMediaType: .audio).first, let reader = try? AVAssetReader(asset: asset), let form = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16000, channels: 1, interleaved: false) else { return }
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16000, AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true, AVLinearPCMIsNonInterleaved: false, AVLinearPCMIsBigEndianKey: false])
    guard reader.canAdd(output) else { return }; reader.add(output); guard reader.startReading() else { return }
    let analyzer = SNAudioStreamAnalyzer(format: form), ear = Ear()
    if let ask = try? SNClassifySoundRequest(classifierIdentifier: .version1) { ask.windowDuration = CMTime(seconds: 0.5, preferredTimescale: 600); ask.overlapFactor = 0.5; try? analyzer.add(ask, withObserver: ear) }
    var wave: [Int] = [], sum: Float = 0, held = 0, at: AVAudioFramePosition = 0
    while let sample = output.copyNextSampleBuffer() {
        let count = CMSampleBufferGetNumSamples(sample); guard count > 0, let buffer = AVAudioPCMBuffer(pcmFormat: form, frameCapacity: AVAudioFrameCount(count)) else { continue }
        buffer.frameLength = AVAudioFrameCount(count); guard CMSampleBufferCopyPCMDataIntoAudioBufferList(sample, at: 0, frameCount: Int32(count), into: buffer.mutableAudioBufferList) == noErr, let data = buffer.floatChannelData?[0] else { continue }
        for i in 0..<count { sum += data[i] * data[i]; held += 1; if held == 1600 { wave.append(Int(max(-60, 10 * log10(max(sum / 1600, 1e-9))).rounded())); sum = 0; held = 0 } }
        analyzer.analyze(buffer, atAudioFramePosition: at); at += AVAudioFramePosition(count)
    }
    analyzer.completeAnalysis()
    result["wave"] = wave; result["talk"] = ear.talk.map { [two($0[0]), two(min(seconds, $0[1]))] }
}
if let track = asset.tracks(withMediaType: .video).first {
    result["fps"] = track.nominalFrameRate
    let size = track.naturalSize.applying(track.preferredTransform)
    result["width"] = abs(size.width)
    result["height"] = abs(size.height)
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    if thumbnail {
        // One cached still replaces the gallery's dozens of live video decoders.
        generator.maximumSize = CGSize(width: 680, height: 680)
        do { try jpeg(generator.copyCGImage(at: CMTime(seconds: seconds * 0.6, preferredTimescale: 600), actualTime: nil), arguments[3]) } catch { exit(3) }
    }
    if strip {
        // 第 n 格取的是「总长 ÷ 张数 × n」这一秒的画面
        let times = sheet ? arguments[4].split(separator: ",").compactMap { Double($0) } : [], count = sheet ? max(1, times.count) : max(1, Int(arguments[4]) ?? 1), cols = max(1, Int(arguments[5]) ?? 1), w = max(16, Int(arguments[6]) ?? 160), h = max(9, Int((Double(w) * abs(size.height) / max(1, abs(size.width))).rounded())), rows = (count + cols - 1) / cols
        generator.maximumSize = CGSize(width: w * 2, height: h * 2); generator.requestedTimeToleranceBefore = CMTime(seconds: sheet ? 0.02 : 0.1, preferredTimescale: 600); generator.requestedTimeToleranceAfter = generator.requestedTimeToleranceBefore
        guard let board = CGContext(data: nil, width: w * cols, height: h * rows, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { exit(3) }
        board.interpolationQuality = .high
        for n in 0..<count {
            let at = sheet ? (n < times.count ? times[n] : 0) : seconds * Double(n) / Double(count), left = n % cols * w, low = (rows - 1 - n / cols) * h
            guard let frame = try? generator.copyCGImage(at: CMTime(seconds: min(at, max(0, seconds - 0.05)), preferredTimescale: 600), actualTime: nil) else { continue }
            board.draw(frame, in: CGRect(x: left, y: low, width: w, height: h))
            if sheet {
                let size = CGFloat(max(12, w / 14)), text = NSAttributedString(string: String(format: "%.1f", at), attributes: [kCTFontAttributeName as NSAttributedString.Key: CTFontCreateWithName("Menlo-Bold" as CFString, size, nil), kCTForegroundColorAttributeName as NSAttributedString.Key: CGColor(red: 1, green: 1, blue: 1, alpha: 1)]), line = CTLineCreateWithAttributedString(text), wide = CTLineGetTypographicBounds(line, nil, nil, nil)
                board.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 0.72)); board.fill(CGRect(x: CGFloat(left), y: CGFloat(low + h) - size * 1.45, width: CGFloat(wide) + size * 0.8, height: size * 1.45))
                board.textPosition = CGPoint(x: CGFloat(left) + size * 0.4, y: CGFloat(low + h) - size * 1.08); CTLineDraw(line, board)
            }
        }
        do { guard let image = board.makeImage() else { exit(3) }; try jpeg(image, arguments[3]) } catch { exit(3) }
    }
} else if thumbnail || strip {
    exit(3)
}
if scan { look(); listen() }
let data = try JSONSerialization.data(withJSONObject: result)
FileHandle.standardOutput.write(data)
