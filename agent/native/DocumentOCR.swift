import Foundation
import Vision
import ImageIO

func output(_ value: [String: Any]) throws { let data = try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]); FileHandle.standardOutput.write(data); FileHandle.standardOutput.write(Data([10])) }
do {
    guard CommandLine.arguments.count == 2 else { throw NSError(domain: "DOCUMENT_OCR_REQUEST_INVALID", code: 1) }
    let input = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))
    guard input.count <= 16384, let request = try JSONSerialization.jsonObject(with: input) as? [String: Any] else { throw NSError(domain: "DOCUMENT_OCR_REQUEST_INVALID", code: 1) }
    let recognizer = VNRecognizeTextRequest(); recognizer.recognitionLevel = .accurate; recognizer.usesLanguageCorrection = false
    let languages = try recognizer.supportedRecognitionLanguages()
    if request["action"] as? String == "status" { try output(["available": true, "engine": "apple-vision", "languages": languages, "confidenceAvailable": true]); exit(0) }
    guard request["action"] as? String == "recognize", let image = request["image"] as? String, let language = request["language"] as? String else { throw NSError(domain: "DOCUMENT_OCR_REQUEST_INVALID", code: 1) }
    guard languages.contains(language) else { throw NSError(domain: "DOCUMENT_OCR_LANGUAGE_UNAVAILABLE", code: 1) }
    recognizer.recognitionLanguages = [language]
    guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: image) as CFURL, nil), let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any], let width = properties[kCGImagePropertyPixelWidth] as? Int, let height = properties[kCGImagePropertyPixelHeight] as? Int, width > 0, height > 0, width <= 16000000 / height else { throw NSError(domain: "DOCUMENT_OCR_PIXEL_LIMIT", code: 1) }
    let handler = VNImageRequestHandler(url: URL(fileURLWithPath: image), options: [:]); try handler.perform([recognizer])
    let observations = recognizer.results ?? []; var lines: [[String: Any]] = []; var truncated = observations.count > 2000
    for observation in observations.prefix(2000) {
        guard let candidate = observation.topCandidates(1).first else { truncated = true; continue }
        let b = observation.boundingBox
        if candidate.string.count > 4000 { truncated = true }
        let text = String(candidate.string.prefix(4000)); var words: [[String: Any]] = []
        let regex = try NSRegularExpression(pattern: "\\S+")
        for match in regex.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
            guard let range = Range(match.range, in: candidate.string), let box = try candidate.boundingBox(for: range)?.boundingBox else { continue }
            words.append(["text": String(candidate.string[range]), "confidence": candidate.confidence, "bounds": [box.minX, 1-box.maxY, box.width, box.height]])
        }
        let alternatives = observation.topCandidates(3).map { ["text": String($0.string.prefix(4000)), "confidence": $0.confidence] as [String: Any] }
        lines.append(["text": text, "confidence": candidate.confidence, "bounds": [b.minX, 1-b.maxY, b.width, b.height], "words": words, "alternatives": alternatives])
    }
    try output(["engine": "apple-vision", "language": language, "width": width, "height": height, "lines": lines, "truncated": truncated, "detectedLines": observations.count, "textAngle": 0])
} catch { let e = error as NSError; try? output(["error": ["code": e.domain.hasPrefix("DOCUMENT_") ? e.domain : "DOCUMENT_OCR_FAILED"]]); exit(1) }
