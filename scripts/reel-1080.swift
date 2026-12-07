// Re-encode a vertical video to exactly 1080x1920 (9:16), 30 fps, H.264 + AAC, for Facebook Reels
// (Facebook's upload rejects Kling's native 716x1284, which is close to but not exactly 9:16).
// Scales to fill and centre-crops the few overflow pixels. Usage: swift reel-1080.swift <in.mp4> <out.mp4>
import AVFoundation

let a = CommandLine.arguments
guard a.count == 3 else { print("usage: reel-1080.swift in.mp4 out.mp4"); exit(2) }
let asset = AVURLAsset(url: URL(fileURLWithPath: a[1]))
let vt = asset.tracks(withMediaType: .video)[0]
let src = vt.naturalSize.applying(vt.preferredTransform)
let (W, H) = (CGFloat(1080), CGFloat(1920))
let s = max(W / abs(src.width), H / abs(src.height))
let tx = (W - abs(src.width) * s) / 2, ty = (H - abs(src.height) * s) / 2

let comp = AVMutableVideoComposition()
comp.renderSize = CGSize(width: W, height: H)
comp.frameDuration = CMTime(value: 1, timescale: 30)
let ins = AVMutableVideoCompositionInstruction()
ins.timeRange = CMTimeRange(start: .zero, duration: asset.duration)
let li = AVMutableVideoCompositionLayerInstruction(assetTrack: vt)
li.setTransform(vt.preferredTransform.concatenating(CGAffineTransform(scaleX: s, y: s)).concatenating(CGAffineTransform(translationX: tx, y: ty)), at: .zero)
ins.layerInstructions = [li]
comp.instructions = [ins]

try? FileManager.default.removeItem(atPath: a[2])
let ex = AVAssetExportSession(asset: asset, presetName: AVAssetExportPreset1920x1080)!
ex.outputURL = URL(fileURLWithPath: a[2]); ex.outputFileType = .mp4
ex.videoComposition = comp; ex.shouldOptimizeForNetworkUse = true
let sem = DispatchSemaphore(value: 0); ex.exportAsynchronously { sem.signal() }; sem.wait()
if ex.status == .completed { print("ok", a[2]) } else { print("export failed:", ex.error?.localizedDescription ?? "?"); exit(1) }
