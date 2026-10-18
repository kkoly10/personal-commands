// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "PersonalCommandsMacHelper",
    platforms: [.macOS(.v14)],
    products: [
        .executable(name: "personal-commands-mac-helper", targets: ["PersonalCommandsMacHelper"])
    ],
    targets: [
        .executableTarget(
            name: "PersonalCommandsMacHelper",
            linkerSettings: [
                .linkedFramework("ScreenCaptureKit"),
                .linkedFramework("AppKit"),
                .linkedFramework("ApplicationServices")
            ]
        )
    ]
)
