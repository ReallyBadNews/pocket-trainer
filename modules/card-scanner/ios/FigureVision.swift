// Names a Pokémon figure from its picture. Shared by the iOS module and the macOS harness in scripts/figure-eval.
import CoreImage
import CoreML
import Foundation
import Vision

/// SigLIP 2's image model with a table of species names built in: a square picture goes in, and one similarity per
/// species comes out, followed by similarities for scenes without a Pokémon (a carpet, a hand, a trading card). The
/// app decides what the numbers mean in src/lib/figure-match.ts. See docs/figure-scanning.md.
struct FigureVision {
  static let speciesCount = 1025
  static let side: CGFloat = 224

  private static let loading = NSLock()
  private static var loaded: MLModel?

  /// `url` is the compiled model. It takes a second or more to load, so it is kept until the scanner closes.
  static func model(at url: URL) throws -> MLModel {
    loading.lock()
    defer { loading.unlock() }
    if let loaded { return loaded }
    let configuration = MLModelConfiguration()
    #if targetEnvironment(simulator)
    // The simulator's GPU returns wrong numbers for this model.
    configuration.computeUnits = .cpuOnly
    #else
    configuration.computeUnits = .cpuAndNeuralEngine
    #endif
    let model = try MLModel(contentsOf: url, configuration: configuration)
    loaded = model
    return model
  }

  static func unload() {
    loading.lock()
    defer { loading.unlock() }
    loaded = nil
  }

  /// `crop` is the camera's guide, normalized from the top left. Without one (a chosen photo) the main subject is
  /// found first, and the middle of the photo is used when there isn't one.
  static func identify(_ url: URL, crop: [Double], model: MLModel) throws -> [String: Any] {
    let photo = try CardVision.open(url)
    let area: CGRect
    if crop.count == 4 {
      guard crop.allSatisfy({ $0.isFinite }), crop[2] > 0.02, crop[3] > 0.02 else {
        throw CardVision.failure("The figure's position in the photo is not valid.")
      }
      let e = photo.extent
      area = CGRect(x: crop[0] * e.width, y: (1 - crop[1] - crop[3]) * e.height, width: crop[2] * e.width, height: crop[3] * e.height)
    } else {
      area = subject(photo) ?? photo.extent
    }
    let picture = CardVision.zeroOrigin(photo.cropped(to: square(area, within: photo.extent)))
    let scores = try similarities(picture, model: model)
    return [
      "species": Array(scores.prefix(speciesCount)),
      "scenes": Array(scores.dropFirst(speciesCount)),
      "photoUri": try CardVision.savePreview(picture, folder: "figure-scanner").absoluteString,
    ]
  }

  static func similarities(_ picture: CIImage, model: MLModel) throws -> [Double] {
    let scaled = picture.transformed(by: CGAffineTransform(scaleX: side / picture.extent.width, y: side / picture.extent.height))
    var buffer: CVPixelBuffer?
    CVPixelBufferCreate(nil, Int(side), Int(side), kCVPixelFormatType_32BGRA, [
      kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferIOSurfacePropertiesKey: [:]
    ] as CFDictionary, &buffer)
    guard let buffer else { throw CardVision.failure("The figure photo could not be read.") }
    CardVision.context.render(scaled, to: buffer, bounds: CGRect(x: 0, y: 0, width: side, height: side), colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
    let input = try MLDictionaryFeatureProvider(dictionary: ["image": MLFeatureValue(pixelBuffer: buffer)])
    guard let scores = try model.prediction(from: input).featureValue(for: "scores")?.multiArrayValue,
      scores.count > speciesCount else { throw CardVision.failure("The figure photo could not be read.") }
    return (0..<scores.count).map { scores[$0].doubleValue }
  }

  /// The main subject's box, in the photo's coordinates. A group of figures comes back as one subject.
  static func subject(_ photo: CIImage) -> CGRect? {
    guard #available(iOS 17.0, macOS 14.0, *) else { return nil }
    let scale = min(1, 1024 / max(photo.extent.width, photo.extent.height))
    let small = CardVision.zeroOrigin(photo.transformed(by: CGAffineTransform(scaleX: scale, y: scale)))
    let request = VNGenerateForegroundInstanceMaskRequest()
    try? VNImageRequestHandler(ciImage: small, options: [:]).perform([request])
    guard let found = request.results?.first else { return nil }
    // `instanceMask` is a small map of which subject each pixel belongs to; 0 is the background.
    let mask = found.instanceMask
    CVPixelBufferLockBaseAddress(mask, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(mask, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(mask)?.assumingMemoryBound(to: UInt8.self) else { return nil }
    let width = CVPixelBufferGetWidth(mask), height = CVPixelBufferGetHeight(mask), stride = CVPixelBufferGetBytesPerRow(mask)
    var boxes: [UInt8: (minX: Int, minY: Int, maxX: Int, maxY: Int, count: Int)] = [:]
    for y in 0..<height {
      for x in 0..<width where base[y * stride + x] != 0 {
        let label = base[y * stride + x]
        let box = boxes[label] ?? (x, y, x, y, 0)
        boxes[label] = (min(box.minX, x), min(box.minY, y), max(box.maxX, x), max(box.maxY, y), box.count + 1)
      }
    }
    guard let box = boxes.values.max(by: { $0.count < $1.count }), box.count * 200 > width * height else { return nil }
    let e = photo.extent, w = CGFloat(width), h = CGFloat(height)
    return CGRect(x: CGFloat(box.minX) / w * e.width, y: (1 - CGFloat(box.maxY + 1) / h) * e.height,
      width: CGFloat(box.maxX - box.minX + 1) / w * e.width, height: CGFloat(box.maxY - box.minY + 1) / h * e.height)
  }

  /// The square around `area`, with a little room, slid and shrunk to stay inside the photo.
  static func square(_ area: CGRect, within photo: CGRect) -> CGRect {
    let side = min(max(area.width, area.height) * 1.08, photo.width, photo.height)
    let x = min(max(area.midX - side / 2, photo.minX), photo.maxX - side)
    let y = min(max(area.midY - side / 2, photo.minY), photo.maxY - side)
    return CGRect(x: x, y: y, width: side, height: side)
  }
}
