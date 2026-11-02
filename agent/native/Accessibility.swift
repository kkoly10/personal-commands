import AppKit
import ApplicationServices
import Security

struct Failure: Error { let code: String; let message: String }
func fail(_ code: String, _ message: String) throws -> Never { throw Failure(code: code, message: message) }
func attr(_ e: AXUIElement, _ name: String) -> AnyObject? {
    var v: CFTypeRef?; return AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success ? v : nil
}
func text(_ e: AXUIElement, _ name: String) -> String { attr(e, name) as? String ?? "" }
func element(_ e: AXUIElement, _ name: String) -> AXUIElement? {
    guard let v = attr(e, name), CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }
    return unsafeBitCast(v, to: AXUIElement.self)
}
func children(_ e: AXUIElement) -> [AXUIElement] { attr(e, kAXChildrenAttribute) as? [AXUIElement] ?? [] }
func secure(_ e: AXUIElement) -> Bool { text(e, kAXSubroleAttribute) == kAXSecureTextFieldSubrole }
func frameOf(_ e: AXUIElement) -> CGRect? {
    guard let position = attr(e,kAXPositionAttribute), CFGetTypeID(position) == AXValueGetTypeID(),
          let size = attr(e,kAXSizeAttribute), CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
    let p = unsafeBitCast(position,to:AXValue.self)
    let z = unsafeBitCast(size,to:AXValue.self)
    var origin=CGPoint.zero, dimensions=CGSize.zero
    guard AXValueGetValue(p,.cgPoint,&origin),AXValueGetValue(z,.cgSize,&dimensions) else {return nil}
    return CGRect(origin:origin,size:dimensions)
}
// Window titles are not identities: two browser windows can have the same
// title and bounds. CoreGraphics orders on-screen windows front to back.
// Match the focused AX window's PID and frame, then bind its server window ID.
func focusedWindowNumber(_ window:AXUIElement,pid:pid_t)->NSNumber? {
    if let number=attr(window,"AXWindowNumber") as? NSNumber,number.intValue>0 {return number}
    guard let frame=frameOf(window),let rows=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] else {return nil}
    for row in rows {
        guard (row[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value==pid,
              (row[kCGWindowLayer as String] as? NSNumber)?.intValue==0,
              let data=row[kCGWindowBounds as String] as? [String:Any],
              let bounds=CGRect(dictionaryRepresentation:data as CFDictionary),
              abs(bounds.minX-frame.minX)<2,abs(bounds.minY-frame.minY)<2,
              abs(bounds.width-frame.width)<2,abs(bounds.height-frame.height)<2,
              let number=row[kCGWindowNumber as String] as? NSNumber else {continue}
        return number
    }
    return nil
}
func isChromeWebButton(_ app: NSRunningApplication, _ control: AXUIElement) -> Bool {
    guard app.bundleIdentifier == "com.google.Chrome", text(control,kAXRoleAttribute) == "AXButton" else { return false }
    var ancestor = element(control,kAXParentAttribute)
    for _ in 0..<30 {
        guard let current = ancestor else { return false }
        if text(current,kAXRoleAttribute) == "AXWebArea" { return true }
        ancestor = element(current,kAXParentAttribute)
    }
    return false
}
// Chrome's AX tree sometimes exposes two wrappers for the exact same visible
// page button. A duplicate is safe to disambiguate ONLY when every candidate
// has the same nonempty frame, parent role and exact label, fully within the
// currently focused window. Never weaken password/credential targeting.
func sameVisibleChromeButton(_ matches:[AXUIElement], _ window:AXUIElement) -> Bool {
    guard matches.count>=2 && matches.count<=4,
          let outer=frameOf(window),
          let first=frameOf(matches[0]),
          first.width>=8 && first.height>=8,
          outer.contains(first) else {return false}
    let parentRole=element(matches[0],kAXParentAttribute).map{text($0,kAXRoleAttribute)} ?? ""
    guard !parentRole.isEmpty else {return false}
    for e in matches {
        guard let candidate=frameOf(e),outer.contains(candidate),
              text(e,kAXRoleAttribute)=="AXButton",
              (element(e,kAXParentAttribute).map{text($0,kAXRoleAttribute)} ?? "")==parentRole,
              attr(e,kAXEnabledAttribute) as? Bool ?? true,
              abs(candidate.minX-first.minX)<=0.5,
              abs(candidate.minY-first.minY)<=0.5,
              abs(candidate.width-first.width)<=0.5,
              abs(candidate.height-first.height)<=0.5 else {return false}
    }
    return true
}
func walk(_ e: AXUIElement, _ limit: Int) -> [AXUIElement] {
    var out = [AXUIElement](), queue = [e]; var seen = Set<CFHashCode>()
    while !queue.isEmpty && out.count < limit {
        let v = queue.removeFirst(); if !seen.insert(CFHash(v)).inserted { continue }
        out.append(v); queue.append(contentsOf: children(v))
    }
    return out
}
func front() throws -> NSRunningApplication {
    guard let a = NSWorkspace.shared.frontmostApplication else { try fail("TARGET_MISSING", "No frontmost application.") }
    return a
}
func checkKill(_ req: [String: Any]) throws {
    if let p = req["killSwitchFile"] as? String, FileManager.default.fileExists(atPath: p) { try fail("KILL_SWITCH_ACTIVE", "Kill switch is active.") }
}
func context(_ req: [String: Any], inspectOther: Bool = false) throws -> (NSRunningApplication, AXUIElement, AXUIElement) {
    let app = try front()
    let expected = req["app"] as? String ?? app.localizedName ?? ""
    let chosen: NSRunningApplication
    if inspectOther {
        guard let a = NSWorkspace.shared.runningApplications.first(where: { $0.localizedName == expected }) else { try fail("APP_NOT_RUNNING", "Expected application is not running.") }; chosen = a
    } else {
        guard app.localizedName == expected else { try fail("TARGET_MISMATCH", "Frontmost application changed.") }; chosen = app
    }
    let ax = AXUIElementCreateApplication(chosen.processIdentifier)
    AXUIElementSetMessagingTimeout(ax, 2)
    // Chromium starts native page accessibility lazily when an assistive
    // client requests the application's role. Window-only inspection leaves
    // a fresh profile's web fields absent. This reads metadata, changes no
    // macOS permission, and uses the already selected exact application PID.
    if chosen.bundleIdentifier == "com.google.Chrome" { _ = attr(ax,kAXRoleAttribute) }
    guard let window = element(ax, kAXFocusedWindowAttribute) ?? (attr(ax, kAXWindowsAttribute) as? [AXUIElement])?.first else { try fail("WINDOW_MISSING", "No accessible window. Check Accessibility permission and app readiness.") }
    if let expectedWindow = req["expectedWindow"] as? String, !text(window, kAXTitleAttribute).contains(expectedWindow) { try fail("TARGET_MISMATCH", "Frontmost window changed.") }
    return (chosen, ax, window)
}
func browserOrigin(_ app: String) throws -> String {
    let (_, ax, window) = try context(["app":app])
    let focused = element(ax,kAXFocusedUIElementAttribute)
    var node = focused
    var raw = ""
    for _ in 0..<30 {
        guard let current = node else { break }
        if text(current,kAXRoleAttribute) == "AXWebArea" {
            let value = attr(current,"AXURL")
            raw = (value as? String) ?? (value as? NSURL)?.absoluteString ?? ""
            break
        }
        node = element(current,kAXParentAttribute)
    }
    if raw.isEmpty {
        let value = attr(window,kAXDocumentAttribute)
        raw = (value as? String) ?? (value as? NSURL)?.absoluteString ?? ""
    }
    guard let u=URLComponents(string:raw), let scheme=u.scheme, let host=u.host, scheme=="http" || scheme=="https" else {try fail("ORIGIN_UNAVAILABLE", "Browser document origin could not be verified through native Accessibility.")}
    let port=u.port.map {":\($0)"} ?? "";return "\(scheme)://\(host)\(port)"
}

func normalizedRecipient(_ raw: String) -> String {
    let clean=raw.unicodeScalars.filter { ![0x200e,0x200f,0x202a,0x202b,0x202c,0x202d,0x202e,0x2066,0x2067,0x2068,0x2069].contains(Int($0.value)) }.map(String.init).joined()
    let s=clean.replacingOccurrences(of: ", Not registered", with: "").trimmingCharacters(in:.whitespacesAndNewlines)
    if s.contains("@") {return s.lowercased()}
    if s.range(of:"^[+0-9 ()-]+$",options:.regularExpression) != nil {return s.filter {$0.isNumber}}
    return s.lowercased()
}
// Recover only two macOS Chrome-crash dialogs with exact system process identity
// and expected text. Never press an unknown modal, authentication or TCC prompt.
func dismissStaleChromeSystemDialogs() throws -> [String: Any] {
    let targets: [(name:String,executable:String,marker:String)] = [
      ("CoreServicesUIAgent",
       "/System/Library/CoreServices/CoreServicesUIAgent.app/Contents/MacOS/CoreServicesUIAgent",
       "You can’t open the application “Google Chrome” because it is not responding."),
      ("Problem Reporter",
       "/System/Library/CoreServices/Problem Reporter.app/Contents/MacOS/Problem Reporter",
       "Google Chrome quit unexpectedly.")
    ]
    var attempts=[[String:Any]]()
    for target in targets {
        guard let app=NSWorkspace.shared.runningApplications.first(where:{
            $0.localizedName==target.name &&
            $0.executableURL?.resolvingSymlinksInPath().path==target.executable
        }) else { continue }
        let root=AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(root,2)
        guard let window=element(root,kAXFocusedWindowAttribute) ??
            (attr(root,kAXWindowsAttribute) as? [AXUIElement])?.first else {continue}
        let cells=walk(window,180)
        let verified=cells.contains { row in
            let body=text(row,kAXValueAttribute).isEmpty ? text(row,kAXTitleAttribute) : text(row,kAXValueAttribute)
            return text(row,kAXRoleAttribute) == "AXStaticText" && body.contains(target.marker)
        }
        if !verified { continue }
        guard let button=cells.first(where:{ text($0,kAXRoleAttribute)=="AXButton" &&
                text($0,kAXTitleAttribute)=="OK" }) else {
            attempts.append(["app":target.name,"matched":true,"buttonMissing":true]);continue
        }
        let result=AXUIElementPerformAction(button,kAXPressAction as CFString)
        attempts.append(["app":target.name,"matched":true,"okPressed":result == .success])
    }
    return ["recovery":"verified_chrome_crash_dialogs_only","attempts":attempts]
}

// Read browser chrome only. Never activate a window, select a tab, inspect page
// contents, or invent a scripting ID from an AX/WindowServer identifier.
func browserDiscovery(_ req:[String:Any]) throws -> [String:Any] {
    guard AXIsProcessTrusted() else {try fail("ACCESSIBILITY_REQUIRED","Accessibility permission is required.")}
    let identities=["Safari":"com.apple.Safari","Google Chrome":"com.google.Chrome","Chromium":"org.chromium.Chromium","Brave Browser":"com.brave.Browser","Microsoft Edge":"com.microsoft.edgemac"]
    guard let pid=req["processId"] as? Int32, let name=req["browser"] as? String,
          let bundle=identities[name],let app=NSRunningApplication(processIdentifier:pid),
          !app.isTerminated,app.localizedName==name,app.bundleIdentifier==bundle,
          let bundlePath=app.bundleURL?.path,let executable=app.executableURL?.path,
          executable.hasPrefix(bundlePath+"/Contents/MacOS/") else {try fail("APP_INSTANCE_CHANGED","Browser process identity changed.")}
    let launched=app.launchDate
    if let expected=req["processStart"] as? String,let launched=launched,
       String(format:"%.6f",launched.timeIntervalSince1970) != expected {try fail("APP_INSTANCE_CHANGED","Browser lifetime changed.")}
    let ax=AXUIElementCreateApplication(pid);AXUIElementSetMessagingTimeout(ax,0.5)
    _ = attr(ax,kAXRoleAttribute)
    var raw:CFTypeRef?
    let status=AXUIElementCopyAttributeValue(ax,kAXWindowsAttribute as CFString,&raw)
    guard status == .success,let windows=raw as? [AXUIElement] else {try fail("BROWSER_ACCESSIBILITY_UNAVAILABLE","Browser windows could not be read.")}
    let focused=element(ax,kAXFocusedWindowAttribute)
    let cg=CGWindowListCopyWindowInfo([.optionAll,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] ?? []
    var rows=[[String:Any]](),windowRows=[[String:Any]](),active:[String:Any]?,activeWindow:AXUIElement?,activeTab:AXUIElement?,remaining=3000
    for (wi,window) in windows.prefix(50).enumerated() {
        var number=attr(window,"AXWindowNumber") as? NSNumber
        if number == nil,let frame=frameOf(window) {
            let candidates=cg.filter { row in
                guard (row[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value==pid,
                      (row[kCGWindowLayer as String] as? NSNumber)?.intValue==0,
                      let b=row[kCGWindowBounds as String] as? [String:Any],let rect=CGRect(dictionaryRepresentation:b as CFDictionary) else {return false}
                return abs(rect.minX-frame.minX)<2 && abs(rect.minY-frame.minY)<2 && abs(rect.width-frame.width)<2 && abs(rect.height-frame.height)<2
            }
            if candidates.count==1 {number=candidates[0][kCGWindowNumber as String] as? NSNumber}
        }
        var nodes=[AXUIElement](),queue=[window],seen=Set<CFHashCode>()
        while !queue.isEmpty && remaining>0 && nodes.count<1500 {
            let node=queue.removeFirst();if !seen.insert(CFHash(node)).inserted {continue}
            remaining-=1;nodes.append(node)
            if text(node,kAXRoleAttribute) != "AXWebArea" {queue.append(contentsOf:children(node))}
        }
        let tabs=nodes.filter {text($0,kAXSubroleAttribute)=="AXTabButton" || text($0,kAXRoleAttribute)=="AXTab"}
        windowRows.append(["windowIndex":wi+1,"windowNumber":number as Any? ?? NSNull(),"title":text(window,kAXTitleAttribute),"observedTabCount":tabs.count,"traversalLimited":!queue.isEmpty])
        let document=text(window,kAXDocumentAttribute)
        let foreground=NSWorkspace.shared.frontmostApplication?.processIdentifier==pid && focused.map{CFEqual($0,window)}==true
        let selected=tabs.filter {(attr($0,kAXValueAttribute) as? NSNumber)?.boolValue==true || (attr($0,kAXSelectedAttribute) as? NSNumber)?.boolValue==true}
        for (ti,tab) in tabs.enumerated() {
            let rawTitle=text(tab,kAXTitleAttribute).isEmpty ? text(tab,kAXDescriptionAttribute) : text(tab,kAXTitleAttribute)
            let title=rawTitle.replacingOccurrences(of:" - Memory usage - .*$",with:"",options:.regularExpression)
            let isSelected=selected.count==1 && CFEqual(selected[0],tab)
            let url=isSelected && !document.isEmpty ? document : ""
            let row:[String:Any]=["windowIndex":wi+1,"tabIndex":ti+1,"windowNumber":number as Any? ?? NSNull(),"windowId":NSNull(),"tabId":NSNull(),"title":title,"accessibilityLabel":rawTitle,"url":url,"urlAvailable":!url.isEmpty,"selected":isSelected,"readOnly":true]
            rows.append(row)
            if foreground && isSelected && !url.isEmpty && number != nil {active=row;activeWindow=window;activeTab=tab}
        }
    }
    if let observed=active,let window=activeWindow,let tab=activeTab {
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier==pid,
              element(ax,kAXFocusedWindowAttribute).map({CFEqual($0,window)})==true,
              text(window,kAXDocumentAttribute)==observed["url"] as? String,
              (attr(tab,kAXValueAttribute) as? NSNumber)?.boolValue==true || (attr(tab,kAXSelectedAttribute) as? NSNumber)?.boolValue==true else {try fail("BROWSER_TAB_STALE","Active browser document changed during observation.")}
    }
    guard let after=NSRunningApplication(processIdentifier:pid),!after.isTerminated,after==app,after.launchDate==launched else {try fail("APP_INSTANCE_CHANGED","Browser process changed during observation.")}
    return ["pid":pid,"app":name,"bundleId":bundle,"bundlePath":bundlePath,"executablePath":executable,"provider":"ACCESSIBILITY","readOnly":true,"complete":false,"tabs":rows,"active":active as Any? ?? NSNull(),"windowCount":windows.count,"windows":windowRows,"reason":"Accessibility does not expose stable scripting tab IDs or every inactive tab URL."]
}

func main(_ req: [String: Any]) throws -> [String: Any] {
    let action = req["action"] as? String ?? "snapshot"
    if action == "browser_discovery" {return try browserDiscovery(req)}
    if action == "trash" {
        try checkKill(req)
        guard let path = req["path"] as? String else { try fail("PATH_REQUIRED", "Path is required.") }
        var resulting: NSURL?
        try FileManager.default.trashItem(at: URL(fileURLWithPath:path), resultingItemURL:&resulting)
        return ["movedToTrash":true,"path":path]
    }
    if action == "app_list" {
        // NSWorkspace does not depend on an Apple Events request to every
        // application. Closing a stale GUI cannot break remote app discovery.
        let apps=NSWorkspace.shared.runningApplications
            .filter { !$0.isTerminated && $0.activationPolicy == .regular }
            .compactMap { $0.localizedName }
        return ["apps":Array(Set(apps)).sorted(),"provider":"NSWorkspace"]
    }
    if action == "dismiss_stale_chrome_dialogs" {
        try checkKill(req)
        guard AXIsProcessTrusted() else {
            try fail("ACCESSIBILITY_REQUIRED","Accessibility permission is required.")
        }
        return try dismissStaleChromeSystemDialogs()
    }
    if action == "frontmost" {
        let a=try front();let ax=AXUIElementCreateApplication(a.processIdentifier)
        let window=element(ax,kAXFocusedWindowAttribute)
        var result:[String:Any]=["app":a.localizedName ?? "","pid":a.processIdentifier,"window":window.map{text($0,kAXTitleAttribute)} ?? ""]
        if let window=window,let number=focusedWindowNumber(window,pid:a.processIdentifier) {result["windowNumber"]=number}
        return result
    }
    if action == "focus_app" {
        try checkKill(req)
        guard let name=req["app"] as? String,let chosen=NSWorkspace.shared.runningApplications.first(where:{$0.localizedName==name}) else {try fail("APP_NOT_RUNNING","Requested app is not running.")}
        chosen.activate(options:[.activateAllWindows])
        for _ in 0..<100 {
            RunLoop.current.run(until:Date(timeIntervalSinceNow:0.05))
            if NSWorkspace.shared.frontmostApplication?.processIdentifier==chosen.processIdentifier {return ["app":name,"pid":chosen.processIdentifier]}
        }
        try fail("TARGET_MISMATCH","Application did not become frontmost.")
    }
    guard AXIsProcessTrusted() else { try fail("ACCESSIBILITY_REQUIRED", "Grant Accessibility to the installed komlan-ax helper, then retry.") }
    let (app, ax, window) = try context(req, inspectOther: action == "inspect")
    // Deep web editors (including Supabase SQL results) often expose the
    // target text area after >500 accessibility elements. The snapshot API may
    // explicitly request a larger traversal, while semantic press/focus/set
    // operations must find those same controls without a separate hidden limit.
    // Keep ordinary reads/keyboard operations at 500 for responsiveness.
    let semanticTarget = ["press","focus","set_text"].contains(action)
    let defaultLimit = semanticTarget ? 1200 : 500
    let limit = max(1,min(req["maxElements"] as? Int ?? defaultLimit,2000))
    let elems = walk(window,limit)
    if action == "inspect_candidates" {
        let role=req["role"] as? String ?? "AXButton"
        let name=req["name"] as? String ?? ""
        let matches=elems.filter {
            text($0,kAXRoleAttribute)==role &&
              (text($0,kAXTitleAttribute)==name || text($0,kAXDescriptionAttribute)==name ||
               text($0,kAXIdentifierAttribute)==name)
        }
        let rows=matches.map { e -> [String:Any] in
            var row:[String:Any]=["role":role,"name":name,
              "enabled":attr(e,kAXEnabledAttribute) as? Bool ?? true,
              "focused":attr(e,kAXFocusedAttribute) as? Bool ?? false,
              "parentRole":element(e,kAXParentAttribute).map {text($0,kAXRoleAttribute)} ?? ""]
            if let frame=frameOf(e) {
                row["x"]=frame.minX;row["y"]=frame.minY
                row["width"]=frame.width;row["height"]=frame.height
            }
            return row
        }
        return ["window":text(window,kAXTitleAttribute),"matchingCount":rows.count,
          "sameVisibleChromeButton":sameVisibleChromeButton(matches,window),
          "webButtonMatches":matches.filter{isChromeWebButton(app,$0)}.count,
          "candidates":rows]
    }
    if action == "snapshot" || action == "inspect" {
        let values = req["includeValues"] as? Bool ?? false
        let rows: [[String:Any]] = elems.enumerated().map { i,e in
            var row: [String:Any] = ["index":i+1,"role":text(e,kAXRoleAttribute),"subrole":text(e,kAXSubroleAttribute),"name":text(e,kAXTitleAttribute),"description":text(e,kAXDescriptionAttribute),"identifier":text(e,kAXIdentifierAttribute),"enabled":attr(e,kAXEnabledAttribute) as? Bool ?? true,"focused":attr(e,kAXFocusedAttribute) as? Bool ?? false]
            if text(e,kAXRoleAttribute)=="AXStaticText",text(e,kAXTitleAttribute).isEmpty,text(e,kAXDescriptionAttribute).isEmpty {row["name"]=text(e,kAXValueAttribute)}
            // Placeholder strings are non-secret metadata. They distinguish
            // unlabeled login fields and iMessage from SMS while values in
            // secure input controls remain redacted.
            if text(e,kAXRoleAttribute)=="AXTextField" {
                row["placeholder"]=text(e,kAXPlaceholderValueAttribute)
            }
            if values { row["value"] = secure(e) ? "[REDACTED]" : text(e,kAXValueAttribute) }
            return row
        }
        return ["app":app.localizedName ?? "","pid":app.processIdentifier,"window":text(window,kAXTitleAttribute),"focusedDescription":element(ax,kAXFocusedUIElementAttribute).map {text($0,kAXDescriptionAttribute)} ?? "","focusedRole":element(ax,kAXFocusedUIElementAttribute).map {text($0,kAXRoleAttribute)} ?? "","focusedSubrole":element(ax,kAXFocusedUIElementAttribute).map {text($0,kAXSubroleAttribute)} ?? "","count":rows.count,"document":text(window,kAXDocumentAttribute),"webURLs":elems.filter {text($0,kAXRoleAttribute)=="AXWebArea"}.map {text($0,"AXURL")},"elements":rows]
    }
    try checkKill(req)
    if action == "type" || action == "key" {
        let focused=element(ax,kAXFocusedUIElementAttribute)
        func verify() throws {
            let (a,x,w)=try context(req)
            guard a.processIdentifier==app.processIdentifier, CFEqual(w,window) else {try fail("TARGET_CHANGED","Input target changed.")}
            if let f=focused {guard let now=element(x,kAXFocusedUIElementAttribute),CFEqual(f,now) else {try fail("TARGET_CHANGED","Focused input changed.")}}
            try checkKill(req)
        }
        func send(_ code:CGKeyCode,_ unicode:[UniChar]?=nil,_ flags:CGEventFlags=[]) throws {
            try verify()
            guard let down=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:true),let up=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:false) else {try fail("INPUT_FAILED","Cannot construct keyboard event.")}
            down.flags=flags;up.flags=flags
            if let chars=unicode {chars.withUnsafeBufferPointer {p in down.keyboardSetUnicodeString(stringLength:chars.count,unicodeString:p.baseAddress!);up.keyboardSetUnicodeString(stringLength:chars.count,unicodeString:p.baseAddress!)}}
            down.postToPid(app.processIdentifier);up.postToPid(app.processIdentifier)
        }
        if action=="type" {
            guard focused != nil else {try fail("CONTROL_MISSING","No focused input control.")}
            let units=Array((req["text"] as? String ?? "").utf16)
            // One bounded event keeps focus stable; large text should use semantic set_text.
            guard units.count<=1000 else {try fail("INPUT_TOO_LONG","Use ui.set_text for text over 1000 UTF-16 units.")}
            if !units.isEmpty {try send(0,units)}
        } else {
            let key=(req["key"] as? String ?? "").lowercased()
            let codes:[String:CGKeyCode]=["return":36,"enter":36,"tab":48,"escape":53,"esc":53,"space":49,"delete":51,"backspace":51,"left":123,"right":124,"down":125,"up":126,"page_down":121,"page_up":116,"home":115,"end":119,"forward_delete":117,
                "a":0,"s":1,"d":2,"f":3,"h":4,"g":5,"z":6,"x":7,"c":8,"v":9,"b":11,"q":12,"w":13,"e":14,"r":15,"y":16,"t":17,"1":18,"2":19,"3":20,"4":21,"6":22,"5":23,"=":24,"9":25,"7":26,"-":27,"8":28,"0":29,
                "]":30,"o":31,"u":32,"[":33,"i":34,"p":35,"l":37,"j":38,"'":39,"k":40,";":41,"\\":42,",":43,"/":44,"n":45,"m":46,".":47,"`":50,
                "f1":122,"f2":120,"f3":99,"f4":118,"f5":96,"f6":97,"f7":98,"f8":100,"f9":101,"f10":109,"f11":103,"f12":111]
            guard let code=codes[key] else {try fail("INVALID_ARGUMENT","Unsupported keyboard key.")}
            var flags:CGEventFlags=[]
            for m in req["modifiers"] as? [String] ?? [] {switch m {case "command":flags.insert(.maskCommand);case "option":flags.insert(.maskAlternate);case "shift":flags.insert(.maskShift);case "control":flags.insert(.maskControl);default:try fail("INVALID_ARGUMENT","Unsupported modifier.")}}
            try send(code,nil,flags)
        }
        RunLoop.current.run(until:Date(timeIntervalSinceNow:0.2))
        return ["acted":true,"app":app.localizedName ?? "","pid":app.processIdentifier]
    }
    if action == "fill_credential" {
        guard let focused = element(ax,kAXFocusedUIElementAttribute), secure(focused) else { try fail("SECURE_FIELD_REQUIRED", "Credential fill requires a focused secure password field.") }
        let browsers = ["Safari","Google Chrome","Chromium","Brave Browser","Microsoft Edge","Firefox"]
        let appName = app.localizedName ?? ""
        let expected = req["expectedOrigin"] as? String
        if browsers.contains(appName) {
            guard let expected = expected, !expected.isEmpty else { try fail("ORIGIN_REQUIRED", "Browser origin is required.") }
            guard try browserOrigin(appName) == expected else { try fail("ORIGIN_MISMATCH", "Browser origin did not match; no secret was retrieved.") }
        }
        guard req["kind"] as? String == "internet" ? !(req["server"] as? String ?? "").isEmpty : !(req["service"] as? String ?? "").isEmpty else { try fail("INVALID_ARGUMENT", "Keychain service or server is required.") }
        let reader = Process(); reader.executableURL=URL(fileURLWithPath:"/usr/bin/security")
        let kind=req["kind"] as? String ?? "generic"
        reader.arguments=kind=="internet" ? ["find-internet-password","-w","-s",req["server"] as? String ?? ""] : ["find-generic-password","-w","-s",req["service"] as? String ?? ""]
        if let account=req["account"] as? String {reader.arguments!.append(contentsOf:["-a",account])}
        let pipe=Pipe();reader.standardOutput=pipe;reader.standardError=FileHandle.nullDevice
        try reader.run();let data=pipe.fileHandleForReading.readDataToEndOfFile();reader.waitUntilExit()
        guard reader.terminationStatus==0, let rawSecret=String(data:data,encoding:.utf8), !rawSecret.isEmpty else {try fail("KEYCHAIN_ACCESS_FAILED","Keychain access was denied or the item was not found.")}
        let secret=rawSecret.hasSuffix("\n") ? String(rawSecret.dropLast()) : rawSecret
        let (reApp,reAX,reWindow) = try context(req)
        guard reApp.processIdentifier == app.processIdentifier, CFEqual(reWindow,window), let reFocus = element(reAX,kAXFocusedUIElementAttribute), CFEqual(reFocus,focused), secure(reFocus) else { try fail("TARGET_CHANGED", "Focused field changed during Keychain access.") }
        if let expected = expected { guard try browserOrigin(appName) == expected else { try fail("ORIGIN_CHANGED", "Browser origin changed during Keychain access.") } }
        try checkKill(req)
        guard AXUIElementSetAttributeValue(reFocus,kAXValueAttribute as CFString,secret as CFString) == .success else { try fail("SECURE_FILL_FAILED", "Secure field did not accept Accessibility value setting.") }
        return ["filled":true,"valueVerified":text(reFocus,kAXValueAttribute)==secret,"clipboardRestored":true,"clipboardTouched":false]
    }
    let name = req["name"] as? String ?? "", role = req["role"] as? String ?? "AXButton"
    let matches = elems.filter { text($0,kAXRoleAttribute) == role &&
        (text($0,kAXTitleAttribute) == name ||
         text($0,kAXDescriptionAttribute) == name ||
         text($0,kAXIdentifierAttribute) == name ||
         (role=="AXTextField" && !name.isEmpty && text($0,kAXPlaceholderValueAttribute)==name) ||
         (role=="AXStaticText" && text($0,kAXValueAttribute)==name)) }
    guard !matches.isEmpty else {try fail("CONTROL_MISSING","Expected matching control is missing.")}
    let duplicatePageButton=(action=="press" && role=="AXButton" &&
        matches.count>1 && sameVisibleChromeButton(matches,window) &&
        matches.allSatisfy{isChromeWebButton(app,$0)})
    guard matches.count==1 || duplicatePageButton else {
        try fail("CONTROL_AMBIGUOUS","Multiple distinct matching controls; no action was taken.")
    }
    var control=matches[0]
    guard attr(control,kAXEnabledAttribute) as? Bool ?? true else { try fail("CONTROL_DISABLED", "Control is disabled.") }
    let (_,_,reWindow) = try context(req)
    guard CFEqual(reWindow,window) else { try fail("TARGET_CHANGED", "Window changed before action.") }
    if let target = req["visibleTarget"] as? String {
        let recipients = elems.filter { text($0,kAXRoleAttribute) == "AXPopUpButton" && text($0,kAXDescriptionAttribute) != "call-options-dropdown" }.map { text($0,kAXDescriptionAttribute) }
        guard recipients.count == 1, recipients[0].replacingOccurrences(of: ", Not registered", with: "").components(separatedBy:",").allSatisfy({ normalizedRecipient($0) == normalizedRecipient(target) }) else { try fail("FACETIME_TARGET_MISMATCH", "Prepared recipient is not the exact requested target.") }
    }
    try checkKill(req)
    if action == "press", isChromeWebButton(app,control) {
        // Chrome can acknowledge AXPress without activating a page button.
        // Choose one keyboard activation up front, never retry an ambiguous press.
        var focusedButton=false
        // Focus one candidate at a time but NEVER send a key until the exact
        // candidate is independently confirmed focused. Only one activation
        // event is emitted, even for identical AX wrappers.
        for candidate in matches {
            if AXUIElementSetAttributeValue(candidate,kAXFocusedAttribute as CFString,kCFBooleanTrue) != .success {continue}
            for _ in 0..<12 {
                RunLoop.current.run(until:Date(timeIntervalSinceNow:0.05))
                let (currentApp,currentAX,currentWindow)=try context(req)
                guard currentApp.processIdentifier==app.processIdentifier,CFEqual(currentWindow,window) else {
                    try fail("TARGET_CHANGED","Page window changed before activation.")
                }
                try checkKill(req)
                if let focused=element(currentAX,kAXFocusedUIElementAttribute),CFEqual(focused,candidate) {
                    control=candidate;focusedButton=true;break
                }
            }
            if focusedButton {break}
        }
        guard focusedButton else {try fail("TARGET_CHANGED","Page button focus changed before activation.")}
        try checkKill(req)
        guard let down = CGEvent(keyboardEventSource:nil,virtualKey:49,keyDown:true),
              let up = CGEvent(keyboardEventSource:nil,virtualKey:49,keyDown:false) else {try fail("INPUT_FAILED","Cannot construct button activation.")}
        down.postToPid(app.processIdentifier); up.postToPid(app.processIdentifier)
        RunLoop.current.run(until:Date(timeIntervalSinceNow:0.2))
        return ["acted":true,"app":app.localizedName ?? "","activationMethod":"focused-space"]
    }
    var result: AXError
    if action == "focus" {result=AXUIElementSetAttributeValue(control,kAXFocusedAttribute as CFString,kCFBooleanTrue)}
    else if action == "set_text" { result = AXUIElementSetAttributeValue(control,kAXValueAttribute as CFString,(req["text"] as? String ?? "") as CFString) }
    else if action=="press",role=="AXStaticText" {result = .actionUnsupported}
    else { result = AXUIElementPerformAction(control,kAXPressAction as CFString) }
    // Some SwiftUI static labels report AXPress success without doing anything.
    // Route row labels to their enclosing row's exposed default action instead.
    if action=="press",role=="AXStaticText" {
        var parent=element(control,kAXParentAttribute)
        var rowFound=false
        for _ in 0..<6 {
            guard let row=parent else {break}
            if text(row,kAXRoleAttribute)=="AXRow" {
                rowFound=true
                let (_,_,currentWindow)=try context(req)
                guard CFEqual(currentWindow,window) else {try fail("TARGET_CHANGED","Window changed before row selection.")}
                try checkKill(req)
                var actions:CFArray?
                AXUIElementCopyActionNames(row,&actions)
                if let outline=element(row,kAXParentAttribute),text(outline,kAXRoleAttribute)=="AXOutline" {
                    result=AXUIElementSetAttributeValue(outline,kAXSelectedRowsAttribute as CFString,[row] as CFArray)
                } else if (actions as? [String] ?? []).contains("AXShowDefaultUI") {
                    result=AXUIElementPerformAction(row,"AXShowDefaultUI" as CFString)
                } else {
                    result=AXUIElementSetAttributeValue(row,kAXSelectedAttribute as CFString,kCFBooleanTrue)
                }
                break
            }
            parent=element(row,kAXParentAttribute)
        }
        if !rowFound {result=AXUIElementPerformAction(control,kAXPressAction as CFString)}
    }
    guard result == .success else { try fail("AX_ACTION_FAILED", "Accessibility action failed (\(result.rawValue)).") }
    RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.2))
    return ["acted":true,"app":app.localizedName ?? ""]
}
do {
    let data = FileHandle.standardInput.readDataToEndOfFile()
    let req = try JSONSerialization.jsonObject(with:data) as? [String:Any] ?? [:]
    let out = try main(req); let body = try JSONSerialization.data(withJSONObject:out,options:[.sortedKeys]); FileHandle.standardOutput.write(body)
} catch {
    let e = error as? Failure; let body = try! JSONSerialization.data(withJSONObject:["error":["code":e?.code ?? "NATIVE_ERROR","message":e?.message ?? "Native Accessibility operation failed."]]); FileHandle.standardOutput.write(body); exit(1)
}
