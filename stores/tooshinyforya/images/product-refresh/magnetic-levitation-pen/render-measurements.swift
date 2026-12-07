import AppKit
import Foundation

let root = URL(fileURLWithPath: #file).deletingLastPathComponent()
let source = root.appendingPathComponent("concepts/07-measurements-photo.png")
let output = root.appendingPathComponent("concepts/07-measurements-card.png")
guard let photo = NSImage(contentsOf: source) else { fatalError("Missing photo") }

let side = 1254
guard let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side,
    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true,
    isPlanar: false, colorSpaceName: .deviceRGB,
    bytesPerRow: 0, bitsPerPixel: 0
), let graphics = NSGraphicsContext(bitmapImageRep: bitmap) else { fatalError("Canvas failed") }

NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = graphics
graphics.imageInterpolation = .high
photo.draw(in: NSRect(x: 0, y: 0, width: side, height: side))

let panel = NSBezierPath(roundedRect: NSRect(x: 754, y: 64, width: 448, height: 1126), xRadius: 24, yRadius: 24)
NSColor(calibratedRed: 0.10, green: 0.09, blue: 0.09, alpha: 0.83).setFill()
panel.fill()
NSColor(calibratedRed: 0.72, green: 0.66, blue: 0.59, alpha: 0.36).setStroke()
panel.lineWidth = 1.5
panel.stroke()

let ivory = NSColor(calibratedRed: 0.96, green: 0.94, blue: 0.90, alpha: 1)
let muted = NSColor(calibratedRed: 0.76, green: 0.73, blue: 0.69, alpha: 1)
let gold = NSColor(calibratedRed: 0.82, green: 0.69, blue: 0.52, alpha: 1)

func write(_ text: String, x: CGFloat, y: CGFloat, size: CGFloat, weight: NSFont.Weight, color: NSColor, tracking: CGFloat = 0) {
    let attributes: [NSAttributedString.Key: Any] = [
        .font: NSFont.systemFont(ofSize: size, weight: weight),
        .foregroundColor: color,
        .kern: tracking,
    ]
    (text as NSString).draw(at: NSPoint(x: x, y: y), withAttributes: attributes)
}

func rule(_ y: CGFloat) {
    let p = NSBezierPath()
    p.move(to: NSPoint(x: 794, y: y))
    p.line(to: NSPoint(x: 1162, y: y))
    p.lineWidth = 1
    NSColor(calibratedRed: 0.85, green: 0.80, blue: 0.72, alpha: 0.27).setStroke()
    p.stroke()
}

write("DIMENSIONS", x: 794, y: 1104, size: 24, weight: .semibold, color: gold, tracking: 4)
rule(1072)

let specs: [(String, String, CGFloat)] = [
    ("PEN LENGTH", "150 mm", 990),
    ("PEN DIAMETER", "12 mm", 804),
    ("BASE DIAMETER", "77 mm", 618),
    ("BASE HEIGHT", "45 mm", 432),
]
for (label, value, y) in specs {
    write(label, x: 794, y: y, size: 18, weight: .medium, color: muted, tracking: 2.5)
    write(value, x: 790, y: y - 76, size: 63, weight: .light, color: ivory)
    rule(y - 119)
}

write("APPROX. WEIGHT", x: 794, y: 232, size: 18, weight: .medium, color: muted, tracking: 2.5)
write("480 g", x: 791, y: 160, size: 52, weight: .light, color: ivory)

graphics.flushGraphics()
NSGraphicsContext.restoreGraphicsState()
guard let data = bitmap.representation(using: .png, properties: [:]) else { fatalError("PNG encode failed") }
try data.write(to: output)
print(output.path)
