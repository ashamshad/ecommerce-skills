// Burn a TikTok-style hook caption (white, black outline) into a video or an image.
// Usage:
//   swift overlay-text.swift video <in.mp4> <out.mp4> "<text>" [yFromTop=0.13]
//   swift overlay-text.swift image <in.jpg> <out.jpg> "<text>" [yFromTop=0.13] [ig4x5=0|1]
// Video keeps its original audio. Text is centred horizontally, wrapped at 82% width,
// with its vertical centre at yFromTop * height (the top third keeps clear of TikTok/IG UI).
import AVFoundation
import AppKit

let a = CommandLine.arguments
guard a.count >= 5 else { print("usage: overlay-text.swift video|image in out text [y] [crop4x5]"); exit(2) }
let mode = a[1], inPath = a[2], outPath = a[3], text = a[4]
let yFrac = a.count > 5 ? Double(a[5])! : 0.13
let crop45 = a.count > 6 && a[6] == "1"

func overlay(size: CGSize, text: String, yFromTop: Double) -> CGImage {
    let w = Int(size.width), h = Int(size.height)
    let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                        space: CGColorSpaceCreateDeviceRGB(),
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
    let fontSize = size.width * 0.078
    let font = NSFont(name: "HelveticaNeue-Bold", size: fontSize) ?? NSFont.boldSystemFont(ofSize: fontSize)
    let para = NSMutableParagraphStyle(); para.alignment = .center; para.lineHeightMultiple = 0.95
    let shadow = NSShadow(); shadow.shadowColor = NSColor.black.withAlphaComponent(0.55)
    shadow.shadowBlurRadius = fontSize * 0.12; shadow.shadowOffset = .zero
    let maxW = size.width * 0.82
    let base: [NSAttributedString.Key: Any] = [.font: font, .paragraphStyle: para]
    let bounds = (text as NSString).boundingRect(with: CGSize(width: maxW, height: .greatestFiniteMagnitude),
                                                 options: [.usesLineFragmentOrigin], attributes: base)
    let rect = CGRect(x: (size.width - maxW) / 2,
                      y: size.height * (1 - yFromTop) - bounds.height / 2,
                      width: maxW, height: bounds.height + 4)
    // Pass 1: thick black outline. Pass 2: white fill on top (keeps letters crisp).
    var outline = base; outline[.strokeColor] = NSColor.black; outline[.strokeWidth] = 22.0
    outline[.foregroundColor] = NSColor.black; outline[.shadow] = shadow
    (text as NSString).draw(with: rect, options: [.usesLineFragmentOrigin], attributes: outline)
    var fill = base; fill[.foregroundColor] = NSColor.white
    (text as NSString).draw(with: rect, options: [.usesLineFragmentOrigin], attributes: fill)
    NSGraphicsContext.restoreGraphicsState()
    return ctx.makeImage()!
}

if mode == "image" {
    guard let src = NSImage(contentsOfFile: inPath),
          let cg = src.cgImage(forProposedRect: nil, context: nil, hints: nil) else { print("bad image"); exit(1) }
    let outSize = crop45 ? CGSize(width: 1080, height: 1350) : CGSize(width: cg.width, height: cg.height)
    let ctx = CGContext(data: nil, width: Int(outSize.width), height: Int(outSize.height), bitsPerComponent: 8,
                        bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.interpolationQuality = .high
    if crop45 {
        // Instagram feed 4:5 (1080x1350) without cutting the outfit: blurred, darkened fill behind,
        // the full 9:16 image fitted in the centre.
        let ci = CIImage(cgImage: cg)
        let fillScale = max(outSize.width / CGFloat(cg.width), outSize.height / CGFloat(cg.height))
        let blurred = ci.clampedToExtent()
            .applyingFilter("CIGaussianBlur", parameters: [kCIInputRadiusKey: 40])
            .applyingFilter("CIColorControls", parameters: [kCIInputBrightnessKey: -0.18])
            .cropped(to: ci.extent)
        let bg = CIContext().createCGImage(blurred, from: ci.extent)!
        let fw = CGFloat(cg.width) * fillScale, fh = CGFloat(cg.height) * fillScale
        ctx.draw(bg, in: CGRect(x: (outSize.width - fw) / 2, y: (outSize.height - fh) / 2, width: fw, height: fh))
        let fitScale = outSize.height / CGFloat(cg.height)
        let w = CGFloat(cg.width) * fitScale
        ctx.draw(cg, in: CGRect(x: (outSize.width - w) / 2, y: 0, width: w, height: outSize.height))
    } else {
        ctx.draw(cg, in: CGRect(origin: .zero, size: outSize))
    }
    if !text.isEmpty { ctx.draw(overlay(size: outSize, text: text, yFromTop: yFrac), in: CGRect(origin: .zero, size: outSize)) }
    let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
    try! rep.representation(using: .jpeg, properties: [.compressionFactor: 0.92])!.write(to: URL(fileURLWithPath: outPath))
    print("ok", outPath, Int(outSize.width), "x", Int(outSize.height))
    exit(0)
}

// Video
let asset = AVURLAsset(url: URL(fileURLWithPath: inPath))
let comp = AVMutableComposition()
let vSrc = asset.tracks(withMediaType: .video)[0]
let range = CMTimeRange(start: .zero, duration: asset.duration)
let vTrack = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)!
try! vTrack.insertTimeRange(range, of: vSrc, at: .zero)
vTrack.preferredTransform = vSrc.preferredTransform
for aSrc in asset.tracks(withMediaType: .audio) {
    let t = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)!
    try! t.insertTimeRange(range, of: aSrc, at: .zero)
}
let size = vSrc.naturalSize.applying(vSrc.preferredTransform)
let renderSize = CGSize(width: abs(size.width), height: abs(size.height))

let parent = CALayer(); parent.frame = CGRect(origin: .zero, size: renderSize)
let videoLayer = CALayer(); videoLayer.frame = parent.frame
let textLayer = CALayer(); textLayer.frame = parent.frame
textLayer.contents = overlay(size: renderSize, text: text, yFromTop: yFrac)
parent.addSublayer(videoLayer); parent.addSublayer(textLayer)

let vc = AVMutableVideoComposition()
vc.renderSize = renderSize
vc.frameDuration = vSrc.minFrameDuration.seconds > 0 ? vSrc.minFrameDuration : CMTime(value: 1, timescale: 30)
let instr = AVMutableVideoCompositionInstruction(); instr.timeRange = range
let li = AVMutableVideoCompositionLayerInstruction(assetTrack: vTrack)
li.setTransform(vSrc.preferredTransform, at: .zero)
instr.layerInstructions = [li]; vc.instructions = [instr]
vc.animationTool = AVVideoCompositionCoreAnimationTool(postProcessingAsVideoLayer: videoLayer, in: parent)

try? FileManager.default.removeItem(atPath: outPath)
let ex = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetHighestQuality)!
ex.outputURL = URL(fileURLWithPath: outPath); ex.outputFileType = .mp4; ex.videoComposition = vc
let sem = DispatchSemaphore(value: 0)
ex.exportAsynchronously { sem.signal() }
sem.wait()
if ex.status == .completed { print("ok", outPath, Int(renderSize.width), "x", Int(renderSize.height)) }
else { print("export failed:", ex.error?.localizedDescription ?? "?"); exit(1) }
