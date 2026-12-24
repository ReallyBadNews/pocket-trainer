import AVFoundation
import CoreMedia
import ExpoModulesCore
import Foundation

public class CardScannerModule: Module {
  // One at a time: a chosen photo can arrive during a live frame, and closing must not overtake the next opening.
  private static let figures = DispatchQueue(label: "card-scanner.figures", qos: .userInitiated)

  public func definition() -> ModuleDefinition {
    Name("CardScanner")
    AsyncFunction("recognize") { (uri: String, language: String, words: [String], crop: [Double], fromCamera: Bool) -> [String: Any] in
      guard let url = URL(string: uri) else { throw CardVision.failure("The card photo could not be opened.") }
      return try CardVision.recognize(url, language: language, words: words, crop: crop, fromCamera: fromCamera)
    }.runOnQueue(.global(qos: .userInitiated))
    AsyncFunction("refine") { (uri: String, language: String, words: [String]) -> [String: String] in
      guard let url = URL(string: uri) else { throw CardVision.failure("The card photo could not be opened.") }
      return try CardVision.refine(CardVision.open(url), language: language, words: words)
    }.runOnQueue(.global(qos: .userInitiated))
    // Call as the camera opens: loads Vision's models so the first frame isn't seconds slow. Resolves
    // false instead of rejecting when it can't.
    AsyncFunction("warmUp") { (language: String?) -> Bool in
      CardVision.warmUp(language: language ?? "en")
    }.runOnQueue(.global(qos: .userInitiated))
    // expo-camera uses this default back lens; the viewfinder zooms so cards stay within its focus range.
    Function("backCameraOptics") { () -> [String: Double] in
      guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) else { return [:] }
      let format = device.activeFormat
      let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
      guard size.width > 0, size.height > 0 else { return [:] }
      return [
        "minimumFocusDistance": Double(device.minimumFocusDistance),
        "fieldOfView": Double(format.videoFieldOfView),
        "aspect": Double(min(size.width, size.height)) / Double(max(size.width, size.height)),
        "maxZoom": Double(format.videoMaxZoomFactor),
      ]
    }
    // Names a Pokémon figure. `crop` is the camera's guide; without one the photo's main subject is used.
    AsyncFunction("identifyFigure") { (uri: String, crop: [Double]) -> [String: Any] in
      guard let url = URL(string: uri) else { throw CardVision.failure("The figure photo could not be opened.") }
      return try FigureVision.identify(url, crop: crop, model: FigureVision.model(at: Self.figureModel()))
    }.runOnQueue(Self.figures)
    // Call as the figure scanner opens, and `closeFigures` as it closes: the model is large and slow to load.
    AsyncFunction("warmUpFigures") { () -> Bool in
      (try? FigureVision.model(at: Self.figureModel())) != nil
    }.runOnQueue(Self.figures)
    AsyncFunction("closeFigures") { FigureVision.unload() }.runOnQueue(Self.figures)
    AsyncFunction("compare") { (uri: String, urls: [String]) async throws -> [Double] in
      return try await CardArtwork.compare(uri, urls: urls)
    }
  }

  private static func figureModel() throws -> URL {
    let bundles = [Bundle(for: CardScannerModule.self), Bundle.main]
    for bundle in bundles {
      if let models = bundle.url(forResource: "CardScannerModels", withExtension: "bundle").flatMap(Bundle.init(url:)),
        let model = models.url(forResource: "PokemonFigures", withExtension: "mlmodelc") { return model }
    }
    throw CardVision.failure("The figure scanner is missing from this app.")
  }
}
