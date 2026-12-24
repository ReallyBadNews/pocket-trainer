// Runs the production figure recognizer over a folder of photos on macOS, for scripts/figure-eval/evaluate.cjs.
//
//   swiftc -O -parse-as-library scripts/figure-eval/identify.swift modules/card-scanner/ios/FigureVision.swift \
//     modules/card-scanner/ios/CardVision.swift -o /tmp/figure-eval/identify
//   /tmp/figure-eval/identify <model.mlmodelc> <photo folder> <out.jsonl> [--subject]
//
// Each photo is read as if it filled the camera's guide. `--subject` finds the main subject first, as the app does
// for a photo chosen from the library.
import Foundation

@main struct Identify {
  static func main() throws {
    let args = CommandLine.arguments
    let model = try FigureVision.model(at: URL(fileURLWithPath: args[1]))
    let folder = URL(fileURLWithPath: args[2])
    let crop: [Double] = args.contains("--subject") ? [] : [0, 0, 1, 1]
    var lines = ""
    for name in try FileManager.default.contentsOfDirectory(atPath: folder.path).sorted() where name.hasSuffix(".png") || name.hasSuffix(".jpg") {
      let started = Date()
      var result = try FigureVision.identify(folder.appendingPathComponent(name), crop: crop, model: model)
      result["file"] = name
      result["ms"] = Date().timeIntervalSince(started) * 1000
      lines += String(data: try JSONSerialization.data(withJSONObject: result, options: [.sortedKeys]), encoding: .utf8)! + "\n"
    }
    try lines.write(toFile: args[3], atomically: true, encoding: .utf8)
  }
}
