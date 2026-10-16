#if OWNER_CONTROL_GUI
import AppKit
import Foundation

// First-party native owner control. Launching the app does not elevate anything.
// Only a local button followed by LocalAuthentication can sign persistent trust.
@MainActor
final class OwnerControlDelegate: NSObject, NSApplicationDelegate {
    private var window: NSWindow!
    private var statusLabel: NSTextField!
    private var enableButton: NSButton!
    private var disableButton: NSButton!
    private var busy = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 570, height: 380),
            styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        window.title = "Personal Commands — Owner Controls"
        window.center()
        let title = NSTextField(labelWithString: "Your personal Mac assistant")
        title.font = NSFont.boldSystemFont(ofSize: 23)
        let description = NSTextField(wrappingLabelWithString:
            "Trusted Owner allows routine coding, terminal, Git, browser and approved cloud work automatically. It stays enabled until you turn it off; there is no mandatory timeout.")
        description.font = NSFont.systemFont(ofSize: 14)
        let safety = NSTextField(wrappingLabelWithString:
            "Private Human and emergency stop always take priority. Exceptional high-impact actions still need approval. Passwords, passkeys and CAPTCHA remain protected.")
        safety.font = NSFont.systemFont(ofSize: 13)
        statusLabel = NSTextField(wrappingLabelWithString: "Checking the installed release…")
        statusLabel.font = NSFont.systemFont(ofSize: 13)
        enableButton = NSButton(title: "Enable Trusted Owner", target: self, action: #selector(enableClicked))
        enableButton.bezelStyle = .rounded
        disableButton = NSButton(title: "Turn Off Trusted Owner", target: self, action: #selector(disableClicked))
        disableButton.bezelStyle = .rounded
        let buttons = NSStackView(views: [enableButton, disableButton])
        buttons.orientation = .horizontal
        buttons.spacing = 12
        let note = NSTextField(wrappingLabelWithString:
            "Authenticate only in the macOS dialog. Never type your Mac password into a chat. Enabling briefly restarts Personal Commands; the connection should recover automatically.")
        note.font = NSFont.systemFont(ofSize: 12)
        let stack = NSStackView(views: [title, description, safety, statusLabel, buttons, note])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 20
        stack.translatesAutoresizingMaskIntoConstraints = false
        window.contentView!.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: window.contentView!.leadingAnchor, constant: 28),
            stack.trailingAnchor.constraint(equalTo: window.contentView!.trailingAnchor, constant: -28),
            stack.topAnchor.constraint(equalTo: window.contentView!.topAnchor, constant: 25)
        ])
        let menu = NSMenu()
        let item = NSMenuItem()
        menu.addItem(item)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Quit Owner Controls", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        item.submenu = appMenu
        NSApp.mainMenu = menu
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        setBusy(true)
        Task { await refreshStatus(); setBusy(false) }
    }

    private func setBusy(_ value: Bool) {
        busy = value
        enableButton.isEnabled = !value
        disableButton.isEnabled = !value
    }

    private func control(_ operation: String) async -> (Bool, String) {
        let bundle = Bundle.main.bundleURL
        let root = bundle.deletingLastPathComponent().deletingLastPathComponent()
        guard let resource = Bundle.main.url(forResource: "runtime", withExtension: "json"),
              let data = try? Data(contentsOf: resource),
              let options = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let node = options["nodePath"] as? String, node.hasPrefix("/") else {
            return (false, "Owner controls are not configured for this installation.")
        }
        return await Task.detached {
            let child = Process()
            child.executableURL = URL(fileURLWithPath: node)
            child.arguments = [root.appendingPathComponent("scripts/owner-control.mjs").path, operation]
            child.currentDirectoryURL = root
            let output = Pipe()
            child.standardOutput = output
            child.standardError = FileHandle.nullDevice
            child.standardInput = FileHandle.nullDevice
            do {
                try child.run()
                let reply = output.fileHandleForReading.readDataToEndOfFile()
                child.waitUntilExit()
                guard reply.count < 16384,
                      let body = try JSONSerialization.jsonObject(with: reply) as? [String: Any] else {
                    return (false, "The installed service could not return a verified status.")
                }
                return (child.terminationStatus == 0, body["message"] as? String ?? "Owner control completed.")
            } catch {
                return (false, "Unable to reach the installed owner-control service.")
            }
        }.value
    }

    private func refreshStatus() async {
        let (_, message) = await control("status")
        statusLabel.stringValue = message
    }

    @objc private func enableClicked() {
        guard !busy else { return }
        setBusy(true)
        statusLabel.stringValue = "Checking the installed release before authentication…"
        Task {
            let (ready, message) = await control("preflight")
            guard ready else { statusLabel.stringValue = message; setBusy(false); return }
            statusLabel.stringValue = "Complete the macOS authentication dialog to enable persistent Trusted Owner."
            do {
                try await enable(requireTerminal: false)
                statusLabel.stringValue = "Owner verified. Activating the installed profile…"
                let (_, result) = await control("activate")
                statusLabel.stringValue = result
            } catch {
                statusLabel.stringValue = "Trusted Owner was not activated. Authentication was cancelled or the device could not verify it."
            }
            setBusy(false)
        }
    }

    @objc private func disableClicked() {
        guard !busy else { return }
        setBusy(true)
        Task {
            do {
                try disable()
                let (_, result) = await control("deactivate")
                statusLabel.stringValue = result
            } catch {
                statusLabel.stringValue = "Revocation could not be confirmed. Use the local emergency stop and review the installation."
            }
            setBusy(false)
        }
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        busy ? .terminateCancel : .terminateNow
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

@main
struct OwnerControlApplication {
    @MainActor static func main() {
        // The same signed executable that enrolled the key also handles silent status.
        // CLI arguments cannot remotely press the enable button.
        if let command = CommandLine.arguments.dropFirst().first {
            if command == "status" {
                let active = checkSignedRecord()
                emit(["active": active, "profile": active ? appProfile : "developer", "persistent": active])
                return
            }
            if command == "version" { emit(["name": "PersonalCommandsOwner", "version": "0.2.0"]); return }
            emit(["active": false, "error": "LOCAL_OWNER_UI_REQUIRED"])
            exit(1)
        }
        let app = NSApplication.shared
        let delegate = OwnerControlDelegate()
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }
}
#endif
