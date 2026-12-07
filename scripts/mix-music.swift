// Mix a music track under a video's original audio (for platforms whose API can't add music, e.g. Instagram).
// Usage: swift mix-music.swift <in.mp4> <music.mp3> <out.mp4> [musicVolume=0.3] [originalVolume=1.0]
// Music starts at 0s, is trimmed to the video length, and fades out over the last 0.4s.
// Volumes are linear gains in 0...1 (0.3 ≈ -10 dB). The video stream is passed through without re-encoding.
import AVFoundation

let a = CommandLine.arguments
guard a.count >= 4 else { print("usage: mix-music.swift in.mp4 music.mp3 out.mp4 [musicVol] [origVol]"); exit(2) }
let video = AVURLAsset(url: URL(fileURLWithPath: a[1]))
let music = AVURLAsset(url: URL(fileURLWithPath: a[2]))
let outPath = a[3]
let musicVol = Float(a.count > 4 ? Double(a[4])! : 0.3)
let origVol = Float(a.count > 5 ? Double(a[5])! : 1.0)

let dur = video.duration
let range = CMTimeRange(start: .zero, duration: dur)
let comp = AVMutableComposition()
let vSrc = video.tracks(withMediaType: .video)[0]
let v = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)!
try! v.insertTimeRange(range, of: vSrc, at: .zero)
v.preferredTransform = vSrc.preferredTransform

var params: [AVMutableAudioMixInputParameters] = []
if let oSrc = video.tracks(withMediaType: .audio).first {
    let o = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)!
    try! o.insertTimeRange(range, of: oSrc, at: .zero)
    let p = AVMutableAudioMixInputParameters(track: o); p.setVolume(origVol, at: .zero); params.append(p)
}
let mSrc = music.tracks(withMediaType: .audio)[0]
guard music.duration >= dur else { print("music shorter than video"); exit(1) }
let m = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)!
try! m.insertTimeRange(range, of: mSrc, at: .zero)
let mp = AVMutableAudioMixInputParameters(track: m)
let fade = CMTime(seconds: 0.4, preferredTimescale: 600)
mp.setVolume(musicVol, at: .zero)
mp.setVolumeRamp(fromStartVolume: musicVol, toEndVolume: 0, timeRange: CMTimeRange(start: dur - fade, duration: fade))
params.append(mp)
let mix = AVMutableAudioMix(); mix.inputParameters = params

try? FileManager.default.removeItem(atPath: outPath)
let ex = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetHighestQuality)!
ex.outputURL = URL(fileURLWithPath: outPath); ex.outputFileType = .mp4; ex.audioMix = mix
let sem = DispatchSemaphore(value: 0); ex.exportAsynchronously { sem.signal() }; sem.wait()
if ex.status == .completed { print("ok", outPath) } else { print("export failed:", ex.error?.localizedDescription ?? "?"); exit(1) }
