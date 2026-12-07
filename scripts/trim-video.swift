// Trim a video to [start, end) seconds, keeping audio, with a 0.3s audio fade-out at the end.
// Usage: swift trim-video.swift <in.mp4> <out.mp4> <startSec> <endSec>
import AVFoundation
let a = CommandLine.arguments
guard a.count == 5, let s = Double(a[3]), let e = Double(a[4]) else { print("usage: trim-video.swift in out start end"); exit(2) }
let asset = AVURLAsset(url: URL(fileURLWithPath: a[1]))
let range = CMTimeRange(start: CMTime(seconds: s, preferredTimescale: 600), end: CMTime(seconds: e, preferredTimescale: 600))
var params: [AVMutableAudioMixInputParameters] = []
for t in asset.tracks(withMediaType: .audio) {
  let p = AVMutableAudioMixInputParameters(track: t)
  p.setVolumeRamp(fromStartVolume: 1, toEndVolume: 0, timeRange: CMTimeRange(start: CMTime(seconds: e - 0.3, preferredTimescale: 600), duration: CMTime(seconds: 0.3, preferredTimescale: 600)))
  params.append(p)
}
let mix = AVMutableAudioMix(); mix.inputParameters = params
try? FileManager.default.removeItem(atPath: a[2])
let ex = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetHighestQuality)!
ex.outputURL = URL(fileURLWithPath: a[2]); ex.outputFileType = .mp4; ex.timeRange = range; ex.audioMix = mix
let sem = DispatchSemaphore(value: 0); ex.exportAsynchronously { sem.signal() }; sem.wait()
if ex.status == .completed { print("ok", a[2], e - s, "s") } else { print("export failed:", ex.error?.localizedDescription ?? "?"); exit(1) }
