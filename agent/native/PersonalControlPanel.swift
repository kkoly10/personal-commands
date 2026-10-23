import AppKit
import Foundation
import Darwin
import Security
import CryptoKit

// BEGIN LOCAL CONTROL CONNECTION
// Pure connection parsing, also compiled by the disposable native regression.
// Read the same installed .env as the service; never enroll/read a credential
// until the destination has been checked as loopback.
enum PersonalControlConnection {
    enum ConnectionError: Error {case invalidConfiguration}
    private final class NoRedirect: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session:URLSession,task:URLSessionTask,
                        willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,
                        completionHandler:@escaping @Sendable (URLRequest?)->Void) {
            // An authenticated human request must stay at the checked address.
            completionHandler(nil)
        }
    }
    static let session:URLSession = {
        let configuration=URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage=nil
        configuration.urlCredentialStorage=nil
        return URLSession(configuration:configuration,delegate:NoRedirect(),delegateQueue:nil)
    }()

    static func settings(_ text:String) -> [String:String] {
        var values=[String:String]()
        for line in text.components(separatedBy:"\n") {
            let trimmed=line.trimmingCharacters(in:.whitespacesAndNewlines)
            guard !trimmed.hasPrefix("#"),let eq=trimmed.firstIndex(of:"=") else {continue}
            let key=trimmed[..<eq].trimmingCharacters(in:.whitespacesAndNewlines)
            guard !key.isEmpty,values[key]==nil else {continue}
            var value=String(trimmed[trimmed.index(after:eq)...]).trimmingCharacters(in:.whitespacesAndNewlines)
            if value.count>=2 && ((value.first=="\"" && value.last=="\"") || (value.first=="'" && value.last=="'")) {value=String(value.dropFirst().dropLast())}
            values[key]=value
        }
        return values
    }

    static func port(_ raw:String?) -> Int {
        // Match config.mjs clampInt: decimal parseInt prefix, fallback, clamp.
        let value=(raw ?? "").trimmingCharacters(in:.whitespacesAndNewlines)
        guard let range=value.range(of:"^[+-]?[0-9]+",options:.regularExpression),
              let number=Double(value[range]),number.isFinite else {return 8790}
        return Int(max(1,min(65535,number)))
    }

    static func routineURL(releaseRoot:URL,route:String,queryItems:[URLQueryItem]=[]) throws -> URL {
        // A missing/unreadable installed config is not permission to contact
        // a different agent at the default address.
        let text=try String(contentsOf:releaseRoot.appendingPathComponent(".env"),encoding:.utf8)
        return try routineURL(settings:settings(text),route:route,queryItems:queryItems)
    }

    static func routineURL(settings:[String:String],route:String,queryItems:[URLQueryItem]=[]) throws -> URL {
        let host=settings["MCP_HOST"] ?? "127.0.0.1"
        guard ["127.0.0.1","localhost","::1"].contains(host),!route.isEmpty,
              route.unicodeScalars.allSatisfy({CharacterSet(charactersIn:"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-").contains($0)})
        else {throw ConnectionError.invalidConfiguration}
        var components=URLComponents()
        components.scheme="http"
        components.host=host=="::1" ? "[::1]" : host
        components.port=port(settings["MCP_PORT"])
        components.path="/personal/"+route
        components.queryItems=queryItems.isEmpty ? nil : queryItems
        guard let url=components.url else {throw ConnectionError.invalidConfiguration}
        return url
    }
}
// END LOCAL CONTROL CONNECTION

// Local human-facing Trusted Host permission selector.
// No LocalAuthentication, Secure Enclave, paid team,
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
    private var routinesWindow: NSWindow?
    private var routineStatus: NSTextField?
    private var lastDownloadID: String?
    private var savedRoutinesWindow:NSWindow?
    private var savedRoutineMenu:NSPopUpButton?
    private var savedRoutineStatus:NSTextField?
    private var savedRoutineItems=[[String:Any]]()

    private enum EmergencyState: Equatable {
        case normal, stoppedByLocalUI, orphanedValidation, unrecognized, unavailable
    }
    private var emergencyMarker: URL {
        configuredPath("KILL_SWITCH_FILE", fallback:stateDir.appendingPathComponent("KILL_SWITCH"))
    }

    private var releaseRoot: URL {
        Bundle.main.bundleURL.resolvingSymlinksInPath()
            .deletingLastPathComponent().deletingLastPathComponent()
    }
    private var stateDir: URL {
        configuredPath("AGENT_STATE_DIR", fallback:FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent(".komlan-agent", isDirectory:true))
    }
    private func configuredPath(_ key:String, fallback:URL) -> URL {
        // Match the installed .env. LaunchAgent does not override these paths.
        guard let text=try? String(contentsOf:releaseRoot.appendingPathComponent(".env"),encoding:.utf8) else {return fallback}
        for line in text.components(separatedBy:.newlines) {
            let trimmed=line.trimmingCharacters(in:.whitespaces)
            guard !trimmed.hasPrefix("#"),let eq=trimmed.firstIndex(of:"=") else {continue}
            guard trimmed[..<eq].trimmingCharacters(in:.whitespaces)==key else {continue}
            var value=String(trimmed[trimmed.index(after:eq)...]).trimmingCharacters(in:.whitespaces)
            if value.count>=2 && ((value.first=="\"" && value.last=="\"") || (value.first=="'" && value.last=="'")) {value=String(value.dropFirst().dropLast())}
            if value=="~" {value=FileManager.default.homeDirectoryForCurrentUser.path}
            else if value.hasPrefix("~/") {value=FileManager.default.homeDirectoryForCurrentUser.path+String(value.dropFirst())}
            return URL(fileURLWithPath:value,relativeTo:releaseRoot).standardizedFileURL
        }
        return fallback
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
        window=NSWindow(contentRect:NSRect(x:0,y:0,width:610,height:710),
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
        let routinesButton=NSButton(title:"Personal routines… (no AI required)",target:self,action:#selector(routinesClicked))
        routinesButton.bezelStyle = .rounded
        let stack=NSStackView(views:[brandHeader,subtitle,statusLabel,buttons,trustGitButton,gitNote,disclosure,privacy,emergencyTitle,emergencyStatusLabel,emergencyButtons,routinesButton,note])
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
        Timer.scheduledTimer(withTimeInterval:0.5,repeats:true) { [weak self] _ in
            Task { @MainActor in self?.updateEmergencyUI() }
        }
    }


    // Human-only enrollment is performed from a physical action in this
    // protected Control app. No secret enters a URL, shell argument or log.
    private func routineCredential() throws -> String {
        let query:[String:Any]=[kSecClass as String:kSecClassGenericPassword,
            kSecAttrService as String:"com.personalcommands.local-human",
            kSecAttrAccount as String:NSUserName()]
        var result:CFTypeRef?
        var lookup=query;lookup[kSecReturnData as String]=true
        let status=SecItemCopyMatching(lookup as CFDictionary,&result)
        var token:String
        if status==errSecSuccess,let data=result as? Data,let value=String(data:data,encoding:.utf8) {token=value}
        else if status==errSecItemNotFound {
            var bytes=[UInt8](repeating:0,count:32)
            guard SecRandomCopyBytes(kSecRandomDefault,bytes.count,&bytes)==errSecSuccess else {throw NSError(domain:"PersonalRoutines",code:1)}
            token=Data(bytes).base64EncodedString()
            var item=query;item[kSecValueData as String]=Data(token.utf8)
            item[kSecAttrAccessible as String]=kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            guard SecItemAdd(item as CFDictionary,nil)==errSecSuccess else {throw NSError(domain:"PersonalRoutines",code:2)}
        } else {throw NSError(domain:"PersonalRoutines",code:Int(status))}
        let file=stateDir.appendingPathComponent("clients.json")
        let lock=file.path+".lock"
        guard Darwin.mkdir(lock,0o700)==0 else {throw NSError(domain:"PersonalRoutines",code:3)}
        defer {_ = Darwin.rmdir(lock)}
        let fd=Darwin.open(file.path,O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
        guard fd>=0 else {throw NSError(domain:"PersonalRoutines",code:4)}
        defer {_ = Darwin.close(fd)}
        var st=stat();guard Darwin.fstat(fd,&st)==0,(st.st_mode & 0o170000)==0o100000,st.st_size<=65536,st.st_uid==getuid(),(st.st_mode & 0o077)==0 else {throw NSError(domain:"PersonalRoutines",code:5)}
        var bytes=[UInt8](repeating:0,count:Int(st.st_size)+1)
        let count=Darwin.read(fd,&bytes,bytes.count)
        guard count==st.st_size,var doc=try JSONSerialization.jsonObject(with:Data(bytes.prefix(count))) as? [String:Any],doc["version"] as? Int==1,var clients=doc["clients"] as? [[String:Any]] else {throw NSError(domain:"PersonalRoutines",code:6)}
        let digest=SHA256.hash(data:Data(token.utf8)).map{String(format:"%02x",$0)}.joined()
        let old=clients.first{($0["clientId"] as? String)=="local-human"}
        if old?["digest"] as? String != digest || old?["revoked"] as? Bool != false || old?["kind"] as? String != "human" {
            clients.removeAll{($0["clientId"] as? String)=="local-human"}
            clients.append(["clientId":"local-human","kind":"human","digest":digest,"generation":(old?["generation"] as? Int ?? 0)+1,"revoked":false])
            doc["clients"]=clients
            let temporary=stateDir.appendingPathComponent("clients.json.tmp-"+UUID().uuidString)
            let data=try JSONSerialization.data(withJSONObject:doc)
            guard FileManager.default.createFile(atPath:temporary.path,contents:data,attributes:[.posixPermissions:0o600]) else {throw NSError(domain:"PersonalRoutines",code:7)}
            guard Darwin.rename(temporary.path,file.path)==0 else {try? FileManager.default.removeItem(at:temporary);throw NSError(domain:"PersonalRoutines",code:8)}
        }
        return token
    }
    private func routineRequest(_ route:String, queryItems:[URLQueryItem]=[], payload:[String:Any]?=nil, completion:@escaping ([String:Any]?,String?)->Void) {
        guard isVerifiedRelease else {completion(nil,"Open the installed Control app.");return}
        do {
            let url=try PersonalControlConnection.routineURL(releaseRoot:releaseRoot,route:route,queryItems:queryItems)
            let token=try routineCredential()
            // This is loopback only; the human credential is never sent through
            // the tunnel or given to an MCP session.
            var request=URLRequest(url:url)
            request.setValue("Bearer "+token,forHTTPHeaderField:"Authorization")
            request.timeoutInterval=60
            if let payload=payload {request.httpMethod="POST";request.setValue("application/json",forHTTPHeaderField:"Content-Type");request.httpBody=try JSONSerialization.data(withJSONObject:payload)}
            PersonalControlConnection.session.dataTask(with:request){data,response,error in
                Task { @MainActor in
                    guard error==nil,let http=response as? HTTPURLResponse,(200..<300).contains(http.statusCode),let data=data,let object=try? JSONSerialization.jsonObject(with:data) as? [String:Any] else {completion(nil,"Connection outcome unknown. Check the existing job or Mail before retrying.");return}
                    if let e=object["error"] as? [String:Any] {completion(nil,e["code"] as? String ?? "Routine failed");return}
                    completion(object,nil)
                }
            }.resume()
        } catch {completion(nil,"Local routine setup needs attention in Keychain or the agent connection. No action was submitted.")}
    }
    @objc private func routinesClicked() {
        if let w=routinesWindow {w.makeKeyAndOrderFront(nil);refreshRoutines();return}
        let w=NSWindow(contentRect:NSRect(x:0,y:0,width:570,height:490),styleMask:[.titled,.closable],backing:.buffered,defer:false)
        w.title="Personal Commands — Personal routines";w.isReleasedWhenClosed=false;w.center();routinesWindow=w
        let title=NSTextField(labelWithString:"Personal routines")
        title.font = .systemFont(ofSize:23,weight:.semibold)
        let note=NSTextField(wrappingLabelWithString:"Send email or download a file directly. These commands use your Mac’s existing permissions and continue to work in Private Human. Emergency Stop still applies.")
        let state=NSTextField(wrappingLabelWithString:"Reading connection…");routineStatus=state
        let mail=NSButton(title:"Send email…",target:self,action:#selector(routineMailClicked))
        let download=NSButton(title:"Download HTTPS file…",target:self,action:#selector(routineDownloadClicked))
        let enter=NSButton(title:"Enter Private Human",target:self,action:#selector(routinePrivateClicked))
        let leave=NSButton(title:"Allow AI tools again",target:self,action:#selector(routineHandbackClicked))
        let refresh=NSButton(title:"Refresh status",target:self,action:#selector(refreshRoutines))
        let saveMail=NSButton(title:"Save email routine…",target:self,action:#selector(saveEmailRoutine))
        let saveDownload=NSButton(title:"Save download routine…",target:self,action:#selector(saveDownloadRoutine))
        let saved=NSButton(title:"Saved routines and schedules…",target:self,action:#selector(showSavedRoutines))
        let stack=NSStackView(views:[title,note,state,mail,download,saveMail,saveDownload,saved,enter,leave,refresh]);stack.orientation = .vertical;stack.alignment = .leading;stack.spacing=12;stack.translatesAutoresizingMaskIntoConstraints=false
        w.contentView?.addSubview(stack)
        NSLayoutConstraint.activate([stack.topAnchor.constraint(equalTo:w.contentView!.topAnchor,constant:22),stack.leadingAnchor.constraint(equalTo:w.contentView!.leadingAnchor,constant:24),stack.trailingAnchor.constraint(equalTo:w.contentView!.trailingAnchor,constant:-24)])
        w.makeKeyAndOrderFront(nil);refreshRoutines()
    }
    @objc private func refreshRoutines(){
        if let id=lastDownloadID {routineRequest("download-status",queryItems:[URLQueryItem(name:"id",value:id)]){[weak self] object,error in
            self?.routineStatus?.stringValue=error ?? ("Download: "+(object?["status"] as? String ?? "unknown")+" — "+String(object?["bytesReceived"] as? Int ?? 0)+" bytes. Job: "+id)
        };return}
        routineRequest("status"){[weak self] object,error in
        guard let object=object else {self?.routineStatus?.stringValue=error ?? "Unavailable";return}
        let privacy=object["privacy"] as? [String:Any]
        self?.routineStatus?.stringValue=(privacy?["privateHuman"] as? Bool == true) ? "Connected — Private Human. AI tools are blocked." : "Connected — AI tools permitted by your current settings."
    }}
    @objc private func routinePrivateClicked(){lastDownloadID=nil;routineRequest("privacy",payload:["privateHuman":true]){[weak self] _,error in if let error=error {self?.routineStatus?.stringValue=error}else{self?.refreshRoutines()}}}
    @objc private func routineHandbackClicked(){lastDownloadID=nil;routineRequest("privacy",payload:["privateHuman":false]){[weak self] _,error in if let error=error {self?.routineStatus?.stringValue=error}else{self?.refreshRoutines()}}}
    private func routineForm(_ title:String,fields:[(String,String)],submit:String)->[String]? {
        let alert=NSAlert();alert.messageText=title;alert.addButton(withTitle:submit);alert.addButton(withTitle:"Cancel")
        let stack=NSStackView();stack.orientation = .vertical;stack.alignment = .leading;stack.spacing=8
        var inputs=[NSTextField]()
        for (label,placeholder) in fields {stack.addArrangedSubview(NSTextField(labelWithString:label));let input=NSTextField(string:"");input.placeholderString=placeholder;input.frame.size=NSSize(width:430,height:24);input.widthAnchor.constraint(equalToConstant:430).isActive=true;stack.addArrangedSubview(input);inputs.append(input)}
        stack.frame=NSRect(x:0,y:0,width:430,height:CGFloat(fields.count)*60);alert.accessoryView=stack
        guard alert.runModal() == .alertFirstButtonReturn else {return nil};return inputs.map{$0.stringValue}
    }
    @objc private func routineMailClicked(){
        guard let f=routineForm("Send an email",fields:[("From (optional configured account)","you@icloud.com"),("To","name@example.com"),("Subject","Subject"),("Message","Message"),("Attachments (optional, one absolute path)","/Users/…/file.pdf")],submit:"Send email") else {return}
        var input:[String:Any]=["to":f[1],"subject":f[2],"body":f[3],"attachments":f[4].isEmpty ? [] : [f[4]]];if !f[0].isEmpty {input["from"]=f[0]};submitRoutine("email.send",input:input)
    }
    @objc private func routineDownloadClicked(){
        guard let f=routineForm("Download a file",fields:[("HTTPS URL","https://…"),("Save to absolute path","/Users/…/Downloads/file"),("SHA-256 (optional)","64 hexadecimal characters")],submit:"Download") else {return}
        var input:[String:Any]=["url":f[0],"destination":f[1]];if !f[2].isEmpty {input["expectedSha256"]=f[2]};submitRoutine("download.https",input:input)
    }
    private func submitRoutine(_ name:String,input:[String:Any]) {
        let operationId=UUID().uuidString
        routineStatus?.stringValue="Submitting… Reference: "+operationId
        routineRequest("workflow",payload:["workflow":name,"operationId":operationId,"input":input]){[weak self] object,error in
            if let error=error {self?.routineStatus?.stringValue=error+" Reference: "+operationId;return}
            if let id=object?["id"] as? String {self?.lastDownloadID=id;self?.routineStatus?.stringValue="Download started. Use Refresh status to check progress. Job: "+id}
            else {self?.routineStatus?.stringValue="Mail accepted the send request. Check Sent and the recipient inbox. Reference: "+operationId}
        }
    }
    private func saveRoutine(_ workflow:String,input:[String:Any]) {
        guard let details=routineForm("Name this routine",fields:[("Name","Morning download"),("Run only when this file exists (optional)","/Users/…/ready.txt")],submit:"Next") else {return}
        let alert=NSAlert();alert.messageText="When should it run?";alert.addButton(withTitle:"Continue");alert.addButton(withTitle:"Cancel")
        let menu=NSPopUpButton(frame:NSRect(x:0,y:0,width:350,height:28));menu.addItems(withTitles:["Only when I run it","Once at a chosen time","Repeat every few minutes","When a file changes","When a named event arrives"]);alert.accessoryView=menu
        guard alert.runModal() == .alertFirstButtonReturn else {return}
        var trigger:[String:Any]=["type":"manual"]
        switch menu.indexOfSelectedItem {
        case 1:
            let date=NSDatePicker(frame:NSRect(x:0,y:0,width:350,height:28));date.datePickerStyle = .textFieldAndStepper;date.datePickerElements=[.yearMonthDay,.hourMinuteSecond];date.dateValue=Date().addingTimeInterval(300)
            let a=NSAlert();a.messageText="Choose the run date and time";a.addButton(withTitle:"Save");a.addButton(withTitle:"Cancel");a.accessoryView=date
            guard a.runModal() == .alertFirstButtonReturn else {return};trigger=["type":"once","at":ISO8601DateFormatter().string(from:date.dateValue)]
        case 2:
            guard let f=routineForm("Repeat routine",fields:[("Minutes between runs","60")],submit:"Save"),let minutes=Double(f[0]),minutes.isFinite,minutes>=1,minutes<=527040,minutes*60000==floor(minutes*60000) else {return};trigger=["type":"interval","everyMs":Int(minutes*60000)]
        case 3:
            guard let f=routineForm("Watch a file",fields:[("File to watch","/Users/…/source.txt")],submit:"Save") else {return};trigger=["type":"file.changed","path":f[0]]
        case 4:
            guard let f=routineForm("Named event",fields:[("Event name","report.ready")],submit:"Save") else {return};trigger=["type":"event","name":f[0]]
        default:break
        }
        var args:[String:Any]=["operationId":UUID().uuidString,"name":details[0],"workflow":workflow,"input":input,"trigger":trigger]
        if !details[1].isEmpty {args["condition"]=["type":"file.exists","path":details[1]]}
        routineRequest("routines",payload:["action":"save","args":args]){[weak self] object,error in
            self?.routineStatus?.stringValue=error ?? ("Saved routine: "+(object?["name"] as? String ?? "Routine"))
        }
    }
    @objc private func saveEmailRoutine(){
        guard let f=routineForm("Email for a saved routine",fields:[("From (optional configured account)","you@icloud.com"),("To","name@example.com"),("Subject","Subject"),("Message","Message"),("Attachment (optional absolute path)","/Users/…/file.pdf")],submit:"Next") else {return}
        var input:[String:Any]=["to":f[1],"subject":f[2],"body":f[3],"attachments":f[4].isEmpty ? [] : [f[4]]];if !f[0].isEmpty {input["from"]=f[0]};saveRoutine("email.send",input:input)
    }
    @objc private func saveDownloadRoutine(){
        guard let f=routineForm("Download for a saved routine",fields:[("HTTPS URL","https://…"),("Save to absolute path","/Users/…/Downloads/file"),("SHA-256 (optional)","64 hexadecimal characters")],submit:"Next") else {return}
        var input:[String:Any]=["url":f[0],"destination":f[1]];if !f[2].isEmpty {input["expectedSha256"]=f[2]};saveRoutine("download.https",input:input)
    }
    @objc private func showSavedRoutines(){
        if let w=savedRoutinesWindow {w.makeKeyAndOrderFront(nil);refreshSavedRoutines();return}
        let w=NSWindow(contentRect:NSRect(x:0,y:0,width:590,height:360),styleMask:[.titled,.closable],backing:.buffered,defer:false);w.title="Personal Commands — Saved routines";w.isReleasedWhenClosed=false;w.center();savedRoutinesWindow=w
        let title=NSTextField(labelWithString:"Saved routines and schedules");title.font = .systemFont(ofSize:22,weight:.semibold)
        let note=NSTextField(wrappingLabelWithString:"These are your local human routines. Connected AI clients manage their own routines. Pausing cancels queued work; an action already submitted may still complete.")
        let menu=NSPopUpButton(frame:.zero);menu.target=self;menu.action=#selector(savedRoutineSelected);menu.widthAnchor.constraint(equalToConstant:530).isActive=true;savedRoutineMenu=menu
        let state=NSTextField(wrappingLabelWithString:"Reading saved routines…");savedRoutineStatus=state
        let row=NSStackView(views:[NSButton(title:"Run now",target:self,action:#selector(runSavedRoutine)),NSButton(title:"Pause",target:self,action:#selector(pauseSavedRoutine)),NSButton(title:"Enable",target:self,action:#selector(enableSavedRoutine))]);row.spacing=10
        let second=NSStackView(views:[NSButton(title:"Recent runs",target:self,action:#selector(savedRoutineHistory)),NSButton(title:"Remove",target:self,action:#selector(removeSavedRoutine)),NSButton(title:"Refresh",target:self,action:#selector(refreshSavedRoutines))]);second.spacing=10
        let stack=NSStackView(views:[title,note,menu,state,row,second]);stack.orientation = .vertical;stack.alignment = .leading;stack.spacing=14;stack.translatesAutoresizingMaskIntoConstraints=false;w.contentView?.addSubview(stack)
        NSLayoutConstraint.activate([stack.topAnchor.constraint(equalTo:w.contentView!.topAnchor,constant:22),stack.leadingAnchor.constraint(equalTo:w.contentView!.leadingAnchor,constant:24),stack.trailingAnchor.constraint(equalTo:w.contentView!.trailingAnchor,constant:-24)])
        w.makeKeyAndOrderFront(nil);refreshSavedRoutines()
    }
    @objc private func refreshSavedRoutines(){routineRequest("routines",payload:["action":"list","args":[:]]){[weak self] object,error in
        guard let self=self else {return};if let error=error {self.savedRoutineStatus?.stringValue=error;return}
        self.savedRoutineItems=object?["routines"] as? [[String:Any]] ?? [];self.savedRoutineMenu?.removeAllItems()
        for item in self.savedRoutineItems {self.savedRoutineMenu?.addItem(withTitle:(item["name"] as? String ?? "Routine")+((item["enabled"] as? Bool == true) ? " — Enabled" : " — Paused"))}
        if let fault=object?["fault"] as? String {self.savedRoutineStatus?.stringValue=fault}else{self.savedRoutineSelected()}
    }}
    private func selectedSavedRoutine()->[String:Any]? {let i=savedRoutineMenu?.indexOfSelectedItem ?? -1;return i>=0 && i<savedRoutineItems.count ? savedRoutineItems[i] : nil}
    @objc private func savedRoutineSelected(){guard let item=selectedSavedRoutine() else {savedRoutineStatus?.stringValue="No saved human routines yet.";return};let next=item["nextAt"] as? String ?? "Manual, event or file trigger";savedRoutineStatus?.stringValue="Next: "+next+"\n"+(item["reason"] as? String ?? "Ready")}
    private func savedRoutineAction(_ action:String,extra:[String:Any]=[:]){guard let item=selectedSavedRoutine(),let id=item["id"] as? String else {return};var args=extra;args["id"]=id
        routineRequest("routines",payload:["action":action,"args":args]){[weak self] object,error in
            if let error=error {self?.savedRoutineStatus?.stringValue=error;return}
            if action=="history" {let runs=object?["runs"] as? [[String:Any]] ?? [];let text=runs.suffix(10).map{($0["createdAt"] as? String ?? "")+" — "+($0["status"] as? String ?? "unknown")+" "+($0["reason"] as? String ?? "")}.joined(separator:"\n");let a=NSAlert();a.messageText="Recent runs";a.informativeText=text.isEmpty ? "No runs yet." : text;a.addButton(withTitle:"Close");a.runModal()}
            else if action=="run" {self?.savedRoutineStatus?.stringValue="Queued. Refresh Recent runs to check the actual outcome."}
            else {self?.refreshSavedRoutines()}
        }
    }
    @objc private func runSavedRoutine(){savedRoutineAction("run",extra:["operationId":UUID().uuidString])}
    @objc private func pauseSavedRoutine(){savedRoutineAction("set_enabled",extra:["enabled":false])}
    @objc private func enableSavedRoutine(){savedRoutineAction("set_enabled",extra:["enabled":true])}
    @objc private func removeSavedRoutine(){savedRoutineAction("remove")}
    @objc private func savedRoutineHistory(){savedRoutineAction("history")}

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication)->Bool { true }

    private func setBusy(_ value:Bool){
        busy=value
        enableButton.isEnabled = !value && isVerifiedRelease
        restrictButton.isEnabled = !value && isVerifiedRelease
        trustGitButton.isEnabled = !value && isVerifiedRelease
        updateEmergencyUI()
    }

    // The emergency stop has exactly one ordinary activation path: a human
    // pressing Stop in this local Control app. Starting the app, installing
    // releases, refreshing state and running tests NEVER create the marker.
    // The state directory is a same-user local preference boundary, not a
    // security sandbox against arbitrary code already running as that user.
    private func checkedMarkerData() -> Data? {
        var before=stat()
        guard Darwin.lstat(emergencyMarker.path,&before)==0,
              (before.st_mode & 0o170000)==0o100000,
              before.st_uid==getuid(),(before.st_mode & 0o022)==0,
              before.st_size<=2048 else {return nil}
        let fd=Darwin.open(emergencyMarker.path,O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
        guard fd>=0 else {return nil}
        defer {_ = Darwin.close(fd)}
        var checked=stat()
        guard Darwin.fstat(fd,&checked)==0,
              checked.st_dev==before.st_dev && checked.st_ino==before.st_ino,
              (checked.st_mode & 0o170000)==0o100000,
              checked.st_uid==getuid(),(checked.st_mode & 0o022)==0 else {return nil}
        var buffer=[UInt8](repeating:0,count:2049)
        let count=Darwin.read(fd,&buffer,buffer.count)
        guard count>=0 && count<=2048 else {return nil}
        return Data(buffer.prefix(count))
    }

    private func localEmergencyState() -> EmergencyState {
        var metadata=stat()
        if Darwin.lstat(emergencyMarker.path,&metadata) != 0 {
            return errno == ENOENT ? .normal : .unavailable
        }
        guard (metadata.st_mode & 0o170000) == 0o100000,
              metadata.st_uid == getuid(),
              (metadata.st_mode & 0o022) == 0,
              metadata.st_size <= 2048 else {return .unavailable}
        guard let data=checkedMarkerData() else {return .unavailable}
        if data == Data("live-validation".utf8) {return .orphanedValidation}
        guard let object=try? JSONSerialization.jsonObject(with:data) as? [String:Any],
              object.count == 5,
              object["version"] as? Int == 1,
              object["action"] as? String == "stop_ai_and_automation",
              object["initiatedBy"] as? String == "local_control_ui",
              object["confirmedOnDevice"] as? Bool == true,
              let time=object["createdAt"] as? String,
              ISO8601DateFormatter().date(from:time) != nil else {return .unrecognized}
        return .stoppedByLocalUI
    }

    private func updateEmergencyUI() {
        guard emergencyStatusLabel != nil, stopButton != nil, resumeButton != nil else {return}
        let state=localEmergencyState()
        switch state {
        case .normal:
            emergencyStatusLabel.stringValue="Running — no local emergency stop or abnormal safety hold."
            resumeButton.title="Resume tools…"
        case .stoppedByLocalUI:
            emergencyStatusLabel.stringValue="STOPPED by a recorded local Control UI action. AI and remote tools are blocked."
            resumeButton.title="Resume tools…"
        case .orphanedValidation:
            emergencyStatusLabel.stringValue="SAFETY HOLD: legacy automated QA marker, not an owner UI stop."
            resumeButton.title="Review & clear QA hold…"
        case .unrecognized:
            emergencyStatusLabel.stringValue="ABNORMAL HOLD: unverified stop marker at \(emergencyMarker.path). No human action is established."
            resumeButton.title="Review & clear unknown hold…"
        case .unavailable:
            emergencyStatusLabel.stringValue="SAFETY HOLD: stop state cannot be safely inspected; local diagnosis required."
            resumeButton.title="Resume unavailable"
        }
        stopButton.isEnabled = isVerifiedRelease && state == .normal
        resumeButton.isEnabled = !busy && isVerifiedRelease &&
            (state == .stoppedByLocalUI || state == .orphanedValidation || state == .unrecognized)
    }

    private func verifyPrivateStateDir() throws {
        var metadata=stat()
        guard Darwin.lstat(stateDir.path,&metadata) == 0,
              (metadata.st_mode & 0o170000) == 0o040000,
              metadata.st_uid == getuid(),
              (metadata.st_mode & 0o022) == 0 else {
            throw NSError(domain:"PersonalEmergencyStop",code:10)
        }
    }

    // Best-effort local audit. The emergency stop must work even when
    // writing an optional audit event fails.
    private func recordStopEvent(_ event:String) {
        let history=stateDir.appendingPathComponent("emergency-stop-events.jsonl")
        let line:[String:Any]=["event":event,"source":"local_control_ui",
            "at":ISO8601DateFormatter().string(from:Date())]
        guard let data=try? JSONSerialization.data(withJSONObject:line,options:[.sortedKeys]),
              let newline="\n".data(using:.utf8) else {return}
        let fd=Darwin.open(history.path,O_WRONLY | O_APPEND | O_CREAT | O_NOFOLLOW | O_NONBLOCK,0o600)
        guard fd >= 0 else {return}
        defer { _ = Darwin.close(fd) }
        var metadata=stat()
        guard Darwin.fstat(fd,&metadata)==0,
              (metadata.st_mode & 0o170000)==0o100000,
              metadata.st_uid==getuid(),(metadata.st_mode & 0o022)==0 else {return}
        var bytes=data
        bytes.append(newline)
        _ = bytes.withUnsafeBytes { Darwin.write(fd,$0.baseAddress,$0.count) }
    }

    private func writeLocalStopRecord() throws {
        try verifyPrivateStateDir()
        guard localEmergencyState() == .normal else {
            throw NSError(domain:"PersonalEmergencyStop",code:11)
        }
        let record:[String:Any]=[
            "version":1,"action":"stop_ai_and_automation",
            "initiatedBy":"local_control_ui","confirmedOnDevice":true,
            "createdAt":ISO8601DateFormatter().string(from:Date())
        ]
        let data=try JSONSerialization.data(withJSONObject:record,options:[.sortedKeys])
        // Exclusive creation prevents overwriting a genuine or anomalous hold.
        let fd=Darwin.open(emergencyMarker.path,O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW,0o600)
        guard fd >= 0 else {throw NSError(domain:"PersonalEmergencyStop",code:12)}
        defer { _ = Darwin.close(fd) }
        let count=data.withUnsafeBytes { Darwin.write(fd,$0.baseAddress,$0.count) }
        guard count == data.count, Darwin.fsync(fd) == 0,
              localEmergencyState() == .stoppedByLocalUI else {
            throw NSError(domain:"PersonalEmergencyStop",code:13)
        }
        recordStopEvent("human_stop")
    }

    @objc private func stopToolsClicked() {
        guard isVerifiedRelease && localEmergencyState() == .normal else {return}
        // Deliberately one click: a human emergency stop must take effect
        // immediately, without AI, tunnel, authentication or a modal delay.
        do {
            try writeLocalStopRecord()
            updateEmergencyUI()
        } catch {
            updateEmergencyUI()
            statusLabel.stringValue="Emergency stop could not be verified. Inspect its status before continuing."
        }
    }

    private func clearObservedStop(current:EmergencyState,original:stat,recordedBytes:Data) throws {
        try verifyPrivateStateDir()
        var latest=stat()
        guard Darwin.lstat(emergencyMarker.path,&latest)==0,
              original.st_dev==latest.st_dev && original.st_ino==latest.st_ino,
              original.st_mtimespec.tv_sec==latest.st_mtimespec.tv_sec &&
              original.st_mtimespec.tv_nsec==latest.st_mtimespec.tv_nsec,
              localEmergencyState() == current,
              let currentBytes=checkedMarkerData(),
              currentBytes == recordedBytes else {
            throw NSError(domain:"PersonalEmergencyStop",code:14)
        }
        try FileManager.default.removeItem(at:emergencyMarker)
        guard localEmergencyState() == .normal else {
            throw NSError(domain:"PersonalEmergencyStop",code:15)
        }
        recordStopEvent(current == .stoppedByLocalUI ? "human_resume" : "human_clear_legacy_hold")
    }

    @objc private func resumeToolsClicked() {
        guard !busy && isVerifiedRelease else {return}
        let current=localEmergencyState()
        guard current == .stoppedByLocalUI ||
              current == .orphanedValidation ||
              current == .unrecognized else {return}
        var original=stat()
        guard Darwin.lstat(emergencyMarker.path,&original)==0,
              let recordedBytes=checkedMarkerData() else {return}
        let alert=NSAlert()
        alert.alertStyle = .warning
        if current == .stoppedByLocalUI {
            alert.messageText="Resume Personal Commands?"
            alert.informativeText="This clears your locally activated emergency stop. Connected AI, automation and remote tools may run again under your existing permissions."
        } else {
            alert.messageText="Clear an unverified safety hold?"
            alert.informativeText="This marker does not verify a human Stop button action. Only clear it if you personally know the stop is accidental. Inspect the local cause before resuming AI tools."
        }
        alert.addButton(withTitle:current == .stoppedByLocalUI ? "Resume tools" : "Review & clear hold")
        alert.addButton(withTitle:"Keep stopped")
        guard alert.runModal() == .alertFirstButtonReturn else {return}
        do {
            try clearObservedStop(current:current,original:original,recordedBytes:recordedBytes)
            statusLabel.stringValue="Local stop cleared. Existing Full/Restricted selection was preserved."
            updateEmergencyUI()
        } catch {
            statusLabel.stringValue="Stop state changed or could not be cleared; no resume is claimed."
            updateEmergencyUI()
        }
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
