import Foundation
import AppKit
import ScreenCaptureKit
import ApplicationServices
import CoreGraphics

struct HelperFailure: Error {
    let code: String
    let message: String
}

func emit(_ object: Any) throws {
    let data = try JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data([0x0a]))
}

func fail(_ code: String, _ message: String) -> Never {
    let body: [String: Any] = ["error": ["code": code, "message": message]]
    if let data = try? JSONSerialization.data(withJSONObject: body, options: [.sortedKeys]) {
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data([0x0a]))
    }
    exit(1)
}

func shareableContent() async throws -> SCShareableContent {
    do {
        return try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    } catch {
        throw HelperFailure(code: "SCREEN_CAPTURE_UNAVAILABLE", message: "ScreenCaptureKit could not enumerate shareable content. Check Screen Recording permission.")
    }
}

func displayJSON(_ display: SCDisplay) -> [String: Any] {
    let frame = display.frame
    let pixelWidth = CGDisplayPixelsWide(display.displayID)
    let pixelHeight = CGDisplayPixelsHigh(display.displayID)
    let scale = display.width > 0 ? Double(pixelWidth) / Double(display.width) : 1.0
    return [
        "displayId": String(display.displayID),
        "originXPoints": Double(frame.origin.x),
        "originYPoints": Double(frame.origin.y),
        "widthPoints": display.width,
        "heightPoints": display.height,
        "pixelWidth": pixelWidth,
        "pixelHeight": pixelHeight,
        "scaleFactor": scale,
        "rotationDegrees": Double(CGDisplayRotation(display.displayID)),
        "isMain": CGDisplayIsMain(display.displayID) != 0
    ]
}

func permissions() throws {
    try emit([
        "screenRecording": CGPreflightScreenCaptureAccess(),
        "accessibility": AXIsProcessTrusted()
    ])
}

func displays() async throws {
    let content = try await shareableContent()
    try emit([
        "count": content.displays.count,
        "displays": content.displays.map(displayJSON)
    ])
}

func capture(displayId: String, outputPath: String) async throws {
    guard let rawId = UInt32(displayId) else {
        throw HelperFailure(code: "DISPLAY_ID_INVALID", message: "displayId must be a numeric Core Graphics display identifier.")
    }
    let content = try await shareableContent()
    guard let display = content.displays.first(where: { $0.displayID == rawId }) else {
        throw HelperFailure(code: "DISPLAY_NOT_FOUND", message: "Requested display is not currently shareable.")
    }

    let filter = SCContentFilter(display: display, excludingWindows: [])
    let configuration = SCStreamConfiguration()
    let scale = CGFloat(max(filter.pointPixelScale, 1))
    configuration.width = max(1, Int(CGFloat(display.width) * scale))
    configuration.height = max(1, Int(CGFloat(display.height) * scale))
    configuration.showsCursor = true

    let image: CGImage
    do {
        image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: configuration)
    } catch {
        throw HelperFailure(code: "SCREEN_CAPTURE_FAILED", message: "ScreenCaptureKit failed to capture the selected display.")
    }

    let url = URL(fileURLWithPath: outputPath)
    try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    let rep = NSBitmapImageRep(cgImage: image)
    guard let png = rep.representation(using: .png, properties: [:]) else {
        throw HelperFailure(code: "SCREEN_ENCODING_FAILED", message: "Captured frame could not be encoded as PNG.")
    }
    try png.write(to: url, options: .atomic)
    try emit([
        "captured": true,
        "path": url.path,
        "display": displayJSON(display),
        "bytes": png.count
    ])
}

@main
struct PersonalCommandsMacHelper {
    static func main() async {
        let args = Array(CommandLine.arguments.dropFirst())
        guard let command = args.first else {
            fail("COMMAND_REQUIRED", "Expected version, permissions, displays, or capture.")
        }
        do {
            switch command {
            case "version":
                try emit(["name": "PersonalCommandsMacHelper", "version": "0.5.0"])
            case "permissions":
                try permissions()
            case "displays":
                try await displays()
            case "capture":
                guard args.count == 3 else {
                    throw HelperFailure(code: "INVALID_ARGUMENT", message: "Usage: capture <displayId> <outputPath>")
                }
                try await capture(displayId: args[1], outputPath: args[2])
            default:
                throw HelperFailure(code: "COMMAND_UNKNOWN", message: "Unknown helper command.")
            }
        } catch let error as HelperFailure {
            fail(error.code, error.message)
        } catch {
            fail("HELPER_ERROR", "Native helper operation failed.")
        }
    }
}
