import AppKit
import Foundation
import Darwin

// Local human-facing Trusted Host permission selector.
// No LocalAuthentication, Secure Enclave, Keychain item, paid team,
// provisioning profile, cloud enrollment or mandatory timeout.
@MainActor
final class PersonalControlPanel: NSObject, NSApplicationDelegate {
    private var window: NSWindow!
    private var statusLabel: NSTextField!
    private var enableButton: NSButton!
    private var restrictButton: NSButton!
    private var trustGitButton: NSButton!
    private var emergencyStatusLabel: NSTextField!
    private var stopButton: NSButton!
    private var resumeButton: NSButton!
    private var busy = true

    private enum EmergencyState: Equatable {
        case normal, stoppedByLocalUI, orphanedValidation, unrecognized, unavailable
    }
    private var emergencyMarker: URL {
        stateDir.appendingPathComponent("KILL_SWITCH")
    }

    private var releaseRoot: URL {
        Bundle.main.bundleURL.resolvingSymlinksInPath()
            .deletingLastPathComponent().deletingLastPathComponent()
    }
    private var stateDir: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent(".komlan-agent", isDirectory: true)
    }
    private var preference: URL {
        stateDir.appendingPathComponent("full-control.json")
    }
    private var isVerifiedRelease: Bool {
        let name=releaseRoot.lastPathComponent
        return name.count == 40 &&
            name.allSatisfy { "0123456789abcdef".contains($0) } &&
            releaseRoot.deletingLastPathComponent().lastPathComponent == "releases" &&
            releaseRoot.deletingLastPathComponent()
              .deletingLastPathComponent().lastPathComponent == "PersonalCommandsReleases" &&
            FileManager.default.fileExists(atPath:releaseRoot.appendingPathComponent("RELEASE.json").path)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Do not expose an unattended CLI/URL scheme to set the permission.
        if CommandLine.arguments.count > 1 { NSApp.terminate(nil); return }
        NSApp.setActivationPolicy(.regular)
        if let iconURL=Bundle.main.url(forResource:"AppIcon",withExtension:"icns"),
           let icon=NSImage(contentsOf:iconURL) {
            NSApp.applicationIconImage=icon
        }
        window=NSWindow(contentRect:NSRect(x:0,y:0,width:610,height:660),
            styleMask:[.titled,.closable,.miniaturizable],backing:.buffered,defer:false)
        window.title="Personal Commands — Control"
        window.center()
        window.backgroundColor = .windowBackgroundColor
        let header=NSTextField(labelWithString:"Personal Commands")
        header.font = .systemFont(ofSize:26,weight:.semibold)
        let brandImage=NSImageView()
        if let imageURL=Bundle.main.url(forResource:"BrandMark",withExtension:"png"),
           let image=NSImage(contentsOf:imageURL) { brandImage.image=image }
        brandImage.imageScaling = .scaleProportionallyUpOrDown
        brandImage.translatesAutoresizingMaskIntoConstraints=false
        NSLayoutConstraint.activate([
          brandImage.widthAnchor.constraint(equalToConstant:52),
          brandImage.heightAnchor.constraint(equalToConstant:52)
        ])
        let brandHeader=NSStackView(views:[brandImage,header])
        brandHeader.orientation = .horizontal
        brandHeader.alignment = .centerY
        brandHeader.spacing=14
        let subtitle=NSTextField(wrappingLabelWithString:
            "Choose what Personal Commands may do on this Mac. You can change your selection at any time.")
        subtitle.font = .systemFont(ofSize:14)
        statusLabel=NSTextField(wrappingLabelWithString:"Reading local settings…")
        statusLabel.font = .systemFont(ofSize:14,weight:.semibold)
        statusLabel.textColor=NSColor(calibratedRed:0.04,green:0.46,blue:0.56,alpha:1)
        enableButton=NSButton(title:"Enable Full Control",target:self,action:#selector(enableClicked))
        enableButton.bezelStyle = .rounded
        enableButton.bezelColor=NSColor(calibratedRed:0.05,green:0.19,blue:0.28,alpha:1)
        restrictButton=NSButton(title:"Restricted",target:self,action:#selector(restrictClicked))
        restrictButton.bezelStyle = .rounded
        let buttons=NSStackView(views:[enableButton,restrictButton])
        buttons.orientation = .horizontal
        buttons.spacing=12
        trustGitButton=NSButton(title:"Optional: approve external Git branch…",target:self,action:#selector(approveGitClicked))
        trustGitButton.bezelStyle = .rounded
        let gitNote=NSTextField(wrappingLabelWithString:
            "Your verified GitHub development branches work from your phone. This optional Mac action is a fallback for other remote targets; protected actions remain guarded.")
        gitNote.font = .systemFont(ofSize:12)
        let disclosure=NSTextField(wrappingLabelWithString:
            "Full Control lets connected AI tools read and change files, run commands, use approved apps, send email and modify cloud resources with your macOS account permissions. It is not a sandbox. Only enable it if you trust the connected AI and the instructions it receives.")
        disclosure.font = .systemFont(ofSize:13)
        let privacy=NSTextField(wrappingLabelWithString:
            "Private Human, the emergency stop and macOS privacy permissions continue to apply. High-risk actions and provider-owned verification may still require your involvement.")
        privacy.font = .systemFont(ofSize:13)
        let emergencyTitle=NSTextField(labelWithString:"Emergency stop")
        emergencyTitle.font = .systemFont(ofSize:16,weight:.semibold)
        emergencyStatusLabel=NSTextField(wrappingLabelWithString:"Checking stop state…")
        emergencyStatusLabel.font = .systemFont(ofSize:13)
        stopButton=NSButton(title:"Stop AI, automation and remote tools",target:self,action:#selector(stopToolsClicked))
        stopButton.bezelStyle = .rounded
        stopButton.contentTintColor = NSColor.systemRed
        resumeButton=NSButton(title:"Resume tools…",target:self,action:#selector(resumeToolsClicked))
        resumeButton.bezelStyle = .rounded
        let emergencyButtons=NSStackView(views:[stopButton,resumeButton])
        emergencyButtons.orientation = .horizontal
        emergencyButtons.spacing=12
        let note=NSTextField(wrappingLabelWithString:
            "No certificate, developer account, weekly renewal or repeated password is required. This setting stays until you change it.")
        note.font = .systemFont(ofSize:12)
        let stack=NSStackView(views:[brandHeader,subtitle,statusLabel,buttons,trustGitButton,gitNote,disclosure,privacy,emergencyTitle,emergencyStatusLabel,emergencyButtons,note])
        stack.translatesAutoresizingMaskIntoConstraints=false
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing=13
        window.contentView?.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo:window.contentView!.topAnchor,constant:25),
            stack.leadingAnchor.constraint(equalTo:window.contentView!.leadingAnchor,constant:26),
            stack.trailingAnchor.constraint(equalTo:window.contentView!.trailingAnchor,constant:-26)
        ])
        let menu=NSMenu()
        let appItem=NSMenuItem()
        let appMenu=NSMenu()
        appMenu.addItem(withTitle:"Quit",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        appItem.submenu=appMenu
        menu.addItem(appItem)
        NSApp.mainMenu=menu
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        refresh()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication)->Bool { true }

    private func setBusy(_ value:Bool){
        busy=value
        enableButton.isEnabled = !value && isVerifiedRelease
        restrictButton.isEnabled = !value && isVerifiedRelease
        trustGitButton.isEnabled = !value && isVerifiedRelease
        updateEmergencyUI()
    }

    private func checkedFileData() throws -> Data? {
        let fm=FileManager.default
        if !fm.fileExists(atPath:preference.path) {return nil}
        let attributes=try fm.attributesOfItem(atPath:preference.path)
        guard attributes[.type] as? FileAttributeType == .typeRegular else {
            throw NSError(domain:"PersonalControl",code:5)
        }
        return try Data(contentsOf:preference)
    }

    private func currentSelection() throws -> String {
        guard let data=try checkedFileData() else {return "restricted"}
        guard let object=try JSONSerialization.jsonObject(with:data) as? [String:Any],
              object.count == 5,
              object["version"] as? Int == 1,
              object["noticeVersion"] as? Int == 1,
              object["confirmedOnDevice"] as? Bool == true,
              let mode=object["mode"] as? String,
              ["restricted","full"].contains(mode),
              object["updatedAt"] as? String != nil else {
            throw NSError(domain:"PersonalControl",code:6)
        }
        return mode
    }

    private func refresh() {
        setBusy(true)
        guard isVerifiedRelease else {
            statusLabel.stringValue="This is a development build, not the installed control panel. Install the verified release first."
            return
        }
        do {
            let mode=try currentSelection()
            statusLabel.stringValue = mode == "full"
                ? "Full Control selected — checking the running agent…"
                : "Restricted mode selected — checking the running agent…"
            Task {
                let actual = await queryHealth()
                if actual == mode {
                    statusLabel.stringValue=mode=="full" ? "Full Control is enabled." : "Restricted mode is active."
                } else {
                    statusLabel.stringValue="Settings and the running service do not match. Use the buttons to restart and verify."
                }
                setBusy(false)
            }
        } catch {
            statusLabel.stringValue="Local control settings could not be verified. No change was made."
            setBusy(false)
        }
    }

    @objc private func enableClicked(){
        guard !busy && isVerifiedRelease else {return}
        let alert=NSAlert()
        alert.messageText="Enable Full Control?"
        alert.informativeText="Personal Commands will be able to run commands, modify files, send authorized communications and use connected accounts with your Mac permissions. You accept the risks of running trusted computer automation. Private Human and emergency stop remain available."
        alert.alertStyle = .warning
        alert.addButton(withTitle:"Enable Full Control")
        alert.addButton(withTitle:"Cancel")
        if alert.runModal() == .alertFirstButtonReturn {
            Task{await applySelection("full")}
        }
    }

    @objc private func restrictClicked(){
        guard !busy && isVerifiedRelease else {return}
        Task{await applySelection("restricted")}
    }

    private func localGit(_ directory:String,_ arguments:[String]) throws -> String {
        let task=Process()
        task.executableURL=URL(fileURLWithPath:"/usr/bin/git")
        task.arguments=["-C",directory]+arguments
        task.standardError=FileHandle.nullDevice
        task.standardInput=FileHandle.nullDevice
        let pipe=Pipe()
        task.standardOutput=pipe
        try task.run()
        let data=pipe.fileHandleForReading.readDataToEndOfFile()
        task.waitUntilExit()
        guard task.terminationStatus == 0,data.count < 8192,
              let output=String(data:data,encoding:.utf8) else {
            throw NSError(domain:"GitTarget",code:1)
        }
        return output.trimmingCharacters(in:.whitespacesAndNewlines)
    }

    private func gitGrantDetails(_ selected:URL) throws -> (root:String,remote:String,branch:String) {
        let chosen=selected.resolvingSymlinksInPath().path
        let root=URL(fileURLWithPath:try localGit(chosen,["rev-parse","--show-toplevel"]))
            .resolvingSymlinksInPath().path
        let remotes=try localGit(root,["remote","get-url","--push","--all","origin"])
            .split(separator:"\n").map(String.init)
        guard remotes.count == 1 else {throw NSError(domain:"GitTarget",code:2)}
        let remote=remotes[0]
        let https=remote.hasPrefix("https://github.com/") &&
            !remote.contains("@") && !remote.contains("?") && !remote.contains("#")
        let ssh=remote.hasPrefix("git@github.com:") && !remote.contains("?")
        guard (https || ssh),remote.count < 512 else {throw NSError(domain:"GitTarget",code:3)}
        let branch=try localGit(root,["branch","--show-current"])
        guard !branch.isEmpty,branch.count <= 140,
              branch.range(of:"^[A-Za-z0-9][A-Za-z0-9._/-]*$",options:.regularExpression) != nil,
              branch != "main",branch != "master" else {
            throw NSError(domain:"GitTarget",code:4)
        }
        return (root,remote,branch)
    }

    private func saveGitGrant(root:String,remote:String,branch:String) throws -> Data? {
        let fm=FileManager.default
        let file=stateDir.appendingPathComponent("owner-settings.json")
        guard fm.fileExists(atPath:stateDir.path) else {throw NSError(domain:"GitTarget",code:5)}
        var previous:Data?
        if fm.fileExists(atPath:file.path) {
            let kind=try file.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey])
            guard kind.isRegularFile == true && kind.isSymbolicLink != true else {
                throw NSError(domain:"GitTarget",code:6)
            }
            previous=try Data(contentsOf:file)
            guard previous!.count < 512*1024 else {throw NSError(domain:"GitTarget",code:7)}
        }
        var settings:[String:Any]=["version":1,"trustedTargets":[],"standingPermissions":[:]]
        if let current=previous {
            guard let object=try JSONSerialization.jsonObject(with:current) as? [String:Any],
                  object["version"] as? Int == 1,
                  object["trustedTargets"] is [[String:Any]],
                  object["standingPermissions"] is [String:String],
                  object.keys.count == 3 else {throw NSError(domain:"GitTarget",code:8)}
            settings=object
        }
        var targets=(settings["trustedTargets"] as? [[String:Any]]) ?? []
        targets.removeAll { ($0["provider"] as? String) == "git" &&
          ($0["workspaceRoot"] as? String) == root }
        targets.append(["provider":"git","id":remote,"workspaceRoot":root,
            "environment":"development","remoteName":"origin",
            "protectedBranches":["main","master"],"allowedBranches":[branch]])
        guard targets.count <= 1000 else {throw NSError(domain:"GitTarget",code:9)}
        settings["trustedTargets"]=targets
        let data=try JSONSerialization.data(withJSONObject:settings,options:[.sortedKeys])
        try data.write(to:file,options:.atomic)
        try fm.setAttributes([.posixPermissions:0o600],ofItemAtPath:file.path)
        return previous
    }

    @objc private func approveGitClicked() {
        guard !busy && isVerifiedRelease else {return}
        let panel=NSOpenPanel()
        panel.message="Select the local Git repo whose current branch may be pushed."
        panel.canChooseDirectories=true
        panel.canChooseFiles=false
        panel.allowsMultipleSelection=false
        guard panel.runModal() == .OK,let folder=panel.url else {return}
        do {
            let details=try gitGrantDetails(folder)
            let alert=NSAlert()
            alert.messageText="Approve this exact Git push target?"
            alert.informativeText="Repository: \(details.root)\nPush URL: \(details.remote)\nBranch: \(details.branch)\n\nOnly this branch is authorized. Protected and force pushes remain separately guarded."
            alert.alertStyle = .warning
            alert.addButton(withTitle:"Approve This Branch")
            alert.addButton(withTitle:"Cancel")
            guard alert.runModal() == .alertFirstButtonReturn else {return}
            let confirmed=try gitGrantDetails(folder)
            guard confirmed.root==details.root && confirmed.remote==details.remote &&
                  confirmed.branch==details.branch else {throw NSError(domain:"GitTarget",code:10)}
            setBusy(true)
            let previous=try saveGitGrant(root:details.root,remote:details.remote,branch:details.branch)
            statusLabel.stringValue="Applying exact Git trust for the selected branch…"
            Task {
                let mode=(try? currentSelection()) ?? "restricted"
                if await restartAndVerify(expected:mode) {
                    statusLabel.stringValue="Git target locally approved. Full Control selection preserved."
                } else {
                    let file=stateDir.appendingPathComponent("owner-settings.json")
                    if let previous=previous {
                        try? previous.write(to:file,options:.atomic)
                        try? FileManager.default.setAttributes([.posixPermissions:0o600],ofItemAtPath:file.path)
                    } else {try? FileManager.default.removeItem(at:file)}
                    _=await restartAndVerify(expected:mode)
                    statusLabel.stringValue="Git approval could not be verified. Previous settings restored."
                }
                setBusy(false)
            }
        } catch {
            statusLabel.stringValue="Target not approved. Select a valid unprotected GitHub branch."
            setBusy(false)
        }
    }

    private func saveSelection(_ mode:String) throws {
        let fm=FileManager.default
        if fm.fileExists(atPath:stateDir.path) {
            let attr=try fm.attributesOfItem(atPath:stateDir.path)
            guard attr[.type] as? FileAttributeType == .typeDirectory else {
                throw NSError(domain:"PersonalControl",code:2)
            }
        } else {
            try fm.createDirectory(at:stateDir,withIntermediateDirectories:false,
                attributes:[.posixPermissions:0o700])
        }
        if fm.fileExists(atPath:preference.path) {
            let attr=try fm.attributesOfItem(atPath:preference.path)
            guard attr[.type] as? FileAttributeType == .typeRegular else {
                throw NSError(domain:"PersonalControl",code:3)
            }
        }
        let record:[String:Any]=[
            "version":1,"mode":mode,"noticeVersion":1,
            "confirmedOnDevice":true,
            "updatedAt":ISO8601DateFormatter().string(from:Date())
        ]
        let bytes=try JSONSerialization.data(withJSONObject:record,options:[.sortedKeys])
        try bytes.write(to:preference,options:.atomic)
        try fm.setAttributes([.posixPermissions:0o600],ofItemAtPath:preference.path)
    }

    private func applySelection(_ mode:String) async {
        setBusy(true)
        statusLabel.stringValue="Applying your choice and restarting Personal Commands…"
        let previous:Data?
        do {previous=try checkedFileData()} catch {
            statusLabel.stringValue="Local settings are invalid; the previous selection was not changed."
            setBusy(false)
            return
        }
        do {
            try saveSelection(mode)
            guard await restartAndVerify(expected:mode) else {
                throw NSError(domain:"PersonalControl",code:7)
            }
            statusLabel.stringValue=mode=="full"
                ? "Full Control enabled. You can return to ChatGPT."
                : "Restricted mode enabled."
        } catch {
            do {
                if let previous=previous {
                    try previous.write(to:preference,options:.atomic)
                    try FileManager.default.setAttributes([.posixPermissions:0o600],ofItemAtPath:preference.path)
                } else {
                    try? FileManager.default.removeItem(at:preference)
                }
                _ = await restartAndVerify(expected:previous == nil ? "restricted" : (try? currentSelection()) ?? "restricted")
                statusLabel.stringValue="The change could not be verified; the previous setting was restored."
            } catch {
                statusLabel.stringValue="The change could not be verified. Review the service before using Full Control."
            }
        }
        setBusy(false)
    }

    private func queryHealth() async -> String? {
        let root=releaseRoot.path
        let info=Bundle.main.url(forResource:"runtime",withExtension:"json")
        guard let resource=info,let data=try? Data(contentsOf:resource),
              let settings=try? JSONSerialization.jsonObject(with:data) as? [String:Any],
              let node=settings["nodePath"] as? String,node.hasPrefix("/") else{return nil}
        return await Task.detached {
            let task=Process()
            task.executableURL=URL(fileURLWithPath:node)
            task.arguments=[root+"/scripts/local-control-status.mjs"]
            task.currentDirectoryURL=URL(fileURLWithPath:root)
            task.standardError=FileHandle.nullDevice
            task.standardInput=FileHandle.nullDevice
            let pipe=Pipe();task.standardOutput=pipe
            do{
                try task.run()
                let data=pipe.fileHandleForReading.readDataToEndOfFile()
                task.waitUntilExit()
                guard task.terminationStatus == 0 && data.count < 4096,
                      let object=try JSONSerialization.jsonObject(with:data) as? [String:Any],
                      object["ok"] as? Bool == true,
                      object["releaseVerified"] as? Bool == true else {return nil}
                return object["mode"] as? String
            }catch{return nil}
        }.value
    }

    private func restartAndVerify(expected:String) async -> Bool {
        let success=await Task.detached {
            let task=Process()
            task.executableURL=URL(fileURLWithPath:"/bin/launchctl")
            task.arguments=["kickstart","-k","gui/\(getuid())/com.komlan.computer-agent"]
            task.standardOutput=FileHandle.nullDevice
            task.standardError=FileHandle.nullDevice
            task.standardInput=FileHandle.nullDevice
            do {try task.run();task.waitUntilExit();return task.terminationStatus == 0}
            catch {return false}
        }.value
        guard success else{return false}
        for _ in 0..<25 {
            if await queryHealth()==expected {return true}
            try? await Task.sleep(nanoseconds:400_000_000)
        }
        return false
    }
}

@main
struct PersonalControlApplication {
    @MainActor static func main(){
        let app=NSApplication.shared
        let delegate=PersonalControlPanel()
        app.delegate=delegate
        withExtendedLifetime(delegate){app.run()}
    }
}
