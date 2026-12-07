// Join video clips end to end (hard cut), keeping their audio.
// Usage: swift concat-videos.swift <out.mp4> <clip1.mp4> <clip2.mp4> [...]
// Clips should share size/orientation (e.g. all Kling 9:16 outputs).
import AVFoundation

let a = CommandLine.arguments
guard a.count >= 4 else { print("usage: concat-videos.swift out.mp4 clip1 clip2 ..."); exit(2) }
let outPath = a[1]
let comp = AVMutableComposition()
let v = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)!
let au = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)!
var cursor = CMTime.zero
for p in a.dropFirst(2) {
    let asset = AVURLAsset(url: URL(fileURLWithPath: p))
    let range = CMTimeRange(start: .zero, duration: asset.duration)
    let vs = asset.tracks(withMediaType: .video)[0]
    try! v.insertTimeRange(range, of: vs, at: cursor)
    v.preferredTransform = vs.preferredTransform
    if let s = asset.tracks(withMediaType: .audio).first { try! au.insertTimeRange(range, of: s, at: cursor) }
    cursor = cursor + asset.duration
}
try? FileManager.default.removeItem(atPath: outPath)
let ex = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetHighestQuality)!
ex.outputURL = URL(fileURLWithPath: outPath); ex.outputFileType = .mp4
let sem = DispatchSemaphore(value: 0); ex.exportAsynchronously { sem.signal() }; sem.wait()
if ex.status == .completed { print("ok", outPath, String(format: "%.1fs", cursor.seconds)) }
else { print("export failed:", ex.error?.localizedDescription ?? "?"); exit(1) }
