import AppKit
import CoreImage
import UniformTypeIdentifiers
import Vision

/// A piece of recognised text with its position in pixels, y downwards.
struct Piece: Codable { var t: String; var x, y, w, h: Double }
struct Receipt: Codable { var image: Data; var text: [Piece] }

/// Finds the receipts in a scan, puts each one straight and reads its text with Apple's text recognition.
enum Reader {
    struct Found { var piece: Piece; var angle: Double }

    static func receipts(in image: CGImage) throws -> [Receipt] {
        let image = clear(image)
        let all = try recognise(image, scale: 1)
        var out: [Receipt] = []
        for group in columns(all, width: Double(image.width)) {
            var box = group.reduce(CGRect.null) { $0.union(CGRect(x: $1.piece.x, y: $1.piece.y, width: $1.piece.w, height: $1.piece.h)) }
            box = box.insetBy(dx: -45, dy: -45).intersection(CGRect(x: 0, y: 0, width: image.width, height: image.height)).integral
            guard let cut = image.cropping(to: box) else { continue }
            // Quarter turns come from the recognition; it does not report small angles, so those are measured.
            let quarter = (slope(group) / (.pi / 2)).rounded() * .pi / 2
            let upright = turned(cut, by: quarter)
            let straight = turned(upright, by: tilt(upright))
            let text = try recognise(straight, scale: straight.width < 1500 ? 1.6 : 1).map(\.piece)
            guard let jpeg = jpeg(straight) else { continue }
            out.append(Receipt(image: jpeg, text: text))
        }
        return out
    }

    /// Thermal paper is often pale. Makes the paper white and the print black, in grey.
    static func clear(_ image: CGImage) -> CGImage {
        let w = image.width, h = image.height
        var px = [UInt8](repeating: 255, count: w * h)
        return px.withUnsafeMutableBytes { raw -> CGImage in
            guard let c = CGContext(data: raw.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return image }
            c.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
            c.flush()
            let p = raw.bindMemory(to: UInt8.self)
            var count = [Int](repeating: 0, count: 256)
            for v in p { count[Int(v)] += 1 }
            func level(_ part: Double) -> Double { var n = 0; for i in 0..<256 { n += count[i]; if Double(n) >= part * Double(w * h) { return Double(i) } }; return 255 }
            let paper = level(0.5) - 6, ink = min(level(0.004), paper - 40) // half of a scan is paper; a small part is print
            var table = [UInt8](repeating: 0, count: 256)
            for i in 0..<256 { table[i] = UInt8(pow(min(1, max(0, (Double(i) - ink) / (paper - ink))), 1.5) * 255) }
            for i in p.indices { p[i] = table[Int(p[i])] }
            return c.makeImage() ?? image
        }
    }

    /// The recognition makes large pictures smaller and then misses small print. So a long picture is read in strips,
    /// each a little enlarged. The strips overlap; a line counts for the strip in which its centre lies.
    static func recognise(_ image: CGImage, scale: Double) throws -> [Found] {
        let core = 900, extra = 90
        var out: [Found] = []
        for top in stride(from: 0, to: image.height, by: core) {
            let from = max(0, top - extra), to = min(image.height, top + core + extra)
            guard let cut = image.cropping(to: CGRect(x: 0, y: from, width: image.width, height: to - from)) else { continue }
            for var f in try recognise(larger(cut, scale)) {
                f.piece.x /= scale; f.piece.y = f.piece.y / scale + Double(from); f.piece.w /= scale; f.piece.h /= scale
                let y = f.piece.y + f.piece.h / 2
                guard y >= Double(top) - 5, y < Double(top + core) + 5 else { continue }
                let twice = out.contains { abs($0.piece.y + $0.piece.h / 2 - y) < f.piece.h / 2 && min($0.piece.x + $0.piece.w, f.piece.x + f.piece.w) - max($0.piece.x, f.piece.x) > min($0.piece.w, f.piece.w) / 2 && y < Double(top) + 12 }
                if !twice { out.append(f) }
            }
        }
        return out
    }
    static func larger(_ image: CGImage, _ k: Double) -> CGImage {
        let w = Int(Double(image.width) * k), h = Int(Double(image.height) * k)
        guard k != 1, let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return image }
        c.interpolationQuality = .high
        c.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
        return c.makeImage() ?? image
    }

    static func recognise(_ image: CGImage) throws -> [Found] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = false // receipts have abbreviations, not sentences
        let can = try request.supportedRecognitionLanguages()
        let want = ["nl-NL", "en-US", "fr-FR"].filter(can.contains)
        if !want.isEmpty { request.recognitionLanguages = want }
        try VNImageRequestHandler(cgImage: image).perform([request])
        let W = Double(image.width), H = Double(image.height)
        return (request.results ?? []).compactMap { o in
            guard let best = o.topCandidates(1).first else { return nil }
            let b = o.boundingBox
            let dx = (o.topRight.x - o.topLeft.x) * W, dy = (o.topRight.y - o.topLeft.y) * H
            return Found(piece: Piece(t: best.string, x: b.minX * W, y: (1 - b.maxY) * H, w: b.width * W, h: b.height * H), angle: atan2(dy, dx))
        }
    }

    /// Receipts that lie next to each other are divided by an empty strip over the full height.
    static func columns(_ all: [Found], width: Double) -> [[Found]] {
        var groups: [(end: Double, items: [Found])] = []
        for f in all.sorted(by: { $0.piece.x < $1.piece.x }) {
            if let last = groups.indices.last, f.piece.x < groups[last].end + max(50, width * 0.022) {
                groups[last].items.append(f)
                groups[last].end = max(groups[last].end, f.piece.x + f.piece.w)
            } else { groups.append((f.piece.x + f.piece.w, [f])) }
        }
        var out: [[Found]] = []
        for g in groups.map(\.items) {
            // A strip with only prices is the right side of the receipt before it.
            let prices = g.filter { !$0.piece.t.contains { $0.isLetter } }.count
            if !out.isEmpty, Double(prices) > Double(g.count) * 0.7 { out[out.count - 1] += g } else { out.append(g) }
        }
        return out.filter { $0.count >= 5 }
    }

    static func slope(_ g: [Found]) -> Double {
        let a = g.filter { $0.piece.t.count >= 8 }.map(\.angle).sorted()
        return a.isEmpty ? 0 : a[a.count / 2]
    }

    /// The small angle at which the text lines are sharpest when all dark pixels are added up line by line.
    static func tilt(_ image: CGImage) -> Double {
        let w = 600, h = max(1, image.height * w / max(1, image.width))
        var px = [UInt8](repeating: 255, count: w * h)
        guard let c = CGContext(data: &px, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return 0 }
        c.interpolationQuality = .high
        c.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
        var dark: [(x: Double, y: Double)] = []
        c.flush()
        for y in 0..<h { for x in 0..<w where px[y * w + x] < 150 { dark.append((Double(x), Double(y))) } }
        guard dark.count > 200 else { return 0 }
        var best = 0.0, top = 0.0
        for k in -50...50 {
            let angle = Double(k) * 0.1 * .pi / 180, s = tan(angle)
            var rows = [Double](repeating: 0, count: h + 120)
            for d in dark { rows[min(h + 119, max(0, Int(d.y + s * d.x + 60)))] += 1 }
            let score = rows.reduce(0) { $0 + $1 * $1 }
            if score > top { top = score; best = angle }
        }
        return best
    }

    static func turned(_ image: CGImage, by angle: Double) -> CGImage {
        guard abs(angle) > 0.004 else { return image }
        let turned = CIImage(cgImage: image).transformed(by: CGAffineTransform(rotationAngle: -angle))
        let area = turned.extent.integral
        return CIContext().createCGImage(turned.composited(over: CIImage(color: .white).cropped(to: area)), from: area) ?? image
    }

    static func jpeg(_ image: CGImage) -> Data? {
        let data = NSMutableData()
        guard let to = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(to, image, [kCGImageDestinationLossyCompressionQuality: 0.6] as CFDictionary)
        return CGImageDestinationFinalize(to) ? data as Data : nil
    }

    /// All pages of an image or a PDF, with the rotation that a camera stored in the file.
    static func images(at url: URL) -> [CGImage] {
        if UTType(filenameExtension: url.pathExtension)?.conforms(to: .pdf) == true, let pdf = CGPDFDocument(url as CFURL) {
            return (1...max(1, pdf.numberOfPages)).compactMap { n in
                guard let page = pdf.page(at: n) else { return nil }
                let box = page.getBoxRect(.mediaBox), k = 300.0 / 72
                guard let c = CGContext(data: nil, width: Int(box.width * k), height: Int(box.height * k), bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
                c.setFillColor(.white); c.fill(CGRect(x: 0, y: 0, width: c.width, height: c.height))
                c.scaleBy(x: k, y: k); c.translateBy(x: -box.minX, y: -box.minY); c.drawPDFPage(page)
                return c.makeImage()
            }
        }
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return [] }
        let options = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 6000] as CFDictionary
        return (0..<CGImageSourceGetCount(source)).compactMap { CGImageSourceCreateThumbnailAtIndex(source, $0, options) }
    }
}
