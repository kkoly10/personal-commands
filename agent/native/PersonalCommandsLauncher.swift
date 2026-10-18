import AppKit
import Foundation

// Stable, Dock-pinnable launcher. It never changes permissions or opens
// credentials. It locates the current versioned app from the installed,
// per-user LaunchAgent and hands off the launch to macOS.
@main
struct PersonalCommandsLauncher {
    static func main() {
        let home=FileManager.default.homeDirectoryForCurrentUser
        let label="com.komlan.computer-agent.plist"
        let plist=home.appendingPathComponent("Library/LaunchAgents/"+label)
        let releases=home.appendingPathComponent("Library/Application Support/PersonalCommandsReleases/releases",isDirectory:true).standardizedFileURL
        guard let bytes=try? Data(contentsOf:plist),
              let options=try? PropertyListSerialization.propertyList(from:bytes,format:nil) as? [String:Any],
              let args=options["ProgramArguments"] as? [String],
              args.count>=2 else {
            fail("Personal Commands is not installed or its local service is unavailable.")
        }
        let entry=URL(fileURLWithPath:args[1]).standardizedFileURL
        guard entry.lastPathComponent=="index.mjs" &&
              entry.deletingLastPathComponent().lastPathComponent=="src" &&
              entry.deletingLastPathComponent().deletingLastPathComponent().lastPathComponent=="mcp-http" &&
              entry.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().lastPathComponent=="apps" else {
            fail("The installed Personal Commands service location is not recognized.")
        }
        let release=entry.deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent().standardizedFileURL
        let hash=release.lastPathComponent
        guard release.deletingLastPathComponent().standardizedFileURL==releases &&
              hash.count==40 && hash.allSatisfy({ "0123456789abcdef".contains($0) }) else {
            fail("Personal Commands release could not be verified.")
        }
        let metadata=release.appendingPathComponent("RELEASE.json")
        guard let data=try? Data(contentsOf:metadata),
              let details=try? JSONSerialization.jsonObject(with:data) as? [String:Any],
              details["schemaVersion"] as? Int == 1,
              details["sourceCommit"] as? String == hash else {
            fail("Personal Commands release metadata is missing or incompatible.")
        }
        let control=release.appendingPathComponent("bin/Personal Commands Control.app",isDirectory:true)
        guard FileManager.default.fileExists(atPath:control.appendingPathComponent("Contents/MacOS/PersonalCommandsControl").path) else {
            fail("The installed Personal Commands control window could not be found.")
        }
        let action=Process()
        action.executableURL=URL(fileURLWithPath:"/usr/bin/open")
        action.arguments=["-a",control.path]
        action.standardOutput=FileHandle.nullDevice
        action.standardError=FileHandle.nullDevice
        do {try action.run();action.waitUntilExit()} catch {
            fail("macOS could not open the Personal Commands window.")
        }
        if action.terminationStatus != 0 {
            fail("macOS could not open the Personal Commands window.")
        }
    }
    static func fail(_ message:String) -> Never {
        let alert=NSAlert()
        alert.messageText="Personal Commands"
        alert.informativeText=message
        alert.alertStyle = .warning
        alert.addButton(withTitle:"OK")
        _=alert.runModal()
        exit(1)
    }
}
