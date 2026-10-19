import AppKit
import ApplicationServices
import CryptoKit

struct DialogFailure: Error { let code: String; let message: String }
func stop(_ code: String, _ message: String) throws -> Never { throw DialogFailure(code:code,message:message) }
func attribute(_ e:AXUIElement,_ name:String)->CFTypeRef? {
    var value:CFTypeRef?;return AXUIElementCopyAttributeValue(e,name as CFString,&value) == .success ? value:nil
}
func label(_ e:AXUIElement,_ name:String)->String { attribute(e,name) as? String ?? "" }
func axElement(_ e:AXUIElement,_ name:String)->AXUIElement? {
    guard let value=attribute(e,name),CFGetTypeID(value)==AXUIElementGetTypeID() else{return nil}
    return unsafeBitCast(value,to:AXUIElement.self)
}
func frame(_ e:AXUIElement)->CGRect? {
    guard let p=attribute(e,kAXPositionAttribute),CFGetTypeID(p)==AXValueGetTypeID(),
          let s=attribute(e,kAXSizeAttribute),CFGetTypeID(s)==AXValueGetTypeID() else{return nil}
    var origin=CGPoint.zero,size=CGSize.zero
    guard AXValueGetValue(unsafeBitCast(p,to:AXValue.self),.cgPoint,&origin),
          AXValueGetValue(unsafeBitCast(s,to:AXValue.self),.cgSize,&size) else{return nil}
    return CGRect(origin:origin,size:size)
}
func sameFrame(_ a:CGRect,_ b:CGRect)->Bool {
    abs(a.minX-b.minX)<2 && abs(a.minY-b.minY)<2 && abs(a.width-b.width)<2 && abs(a.height-b.height)<2
}
func rectangle(_ r:CGRect)->[String:Double] { ["x":r.minX,"y":r.minY,"width":r.width,"height":r.height] }
func visibleWindows()->[[String:Any]] {
    CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] ?? []
}
let securityAgentPath="/System/Library/Frameworks/Security.framework/Versions/A/MachServices/SecurityAgent.bundle/Contents/MacOS/SecurityAgent"
struct Candidate {
    let pid:pid_t;let number:UInt32;let bounds:CGRect;let app:NSRunningApplication
    let window:AXUIElement?;let cancel:AXUIElement?;let token:String
    var summary:[String:Any] { ["app":"SecurityAgent","expectedPid":Int(pid),"expectedWindowNumber":Int(number),
        "dialogId":token,"kind":"system_authentication","authenticationRequired":true,"bounds":rectangle(bounds),
        "accessibilityAvailable":window != nil,"cancelAvailable":cancel != nil,
        "reasonCode":cancel != nil ? "CANCEL_AVAILABLE" : (window == nil ? "SYSTEM_DIALOG_ACCESSIBILITY_UNAVAILABLE":"CANCEL_CONTROL_UNAVAILABLE")] }
}
func cancelButton(_ window:AXUIElement)->AXUIElement? {
    // Never substitute a default/Allow/Install/password control. A semantic
    // cancel attribute supports localization; the exact-label fallback is bounded.
    if let e=axElement(window,"AXCancelButton"),label(e,kAXRoleAttribute)=="AXButton",
       attribute(e,kAXEnabledAttribute) as? Bool == true {return e}
    var queue=[window],seen=Set<CFHashCode>(),found=[AXUIElement]()
    while !queue.isEmpty && seen.count<300 {
        let e=queue.removeFirst();if !seen.insert(CFHash(e)).inserted {continue}
        if label(e,kAXRoleAttribute)=="AXButton",label(e,kAXTitleAttribute)=="Cancel",
           attribute(e,kAXEnabledAttribute) as? Bool == true {found.append(e)}
        queue.append(contentsOf:attribute(e,kAXChildrenAttribute) as? [AXUIElement] ?? [])
    }
    return found.count==1 ? found[0]:nil
}
func candidates()->[Candidate] {
    var result=[Candidate]()
    for row in visibleWindows() {
        guard result.count<16,let pid=(row[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value,
              let app=NSRunningApplication(processIdentifier:pid),
              app.executableURL?.resolvingSymlinksInPath().path==securityAgentPath,
              let number=(row[kCGWindowNumber as String] as? NSNumber)?.uint32Value,
              let data=row[kCGWindowBounds as String] as? [String:Any],
              let bounds=CGRect(dictionaryRepresentation:data as CFDictionary),bounds.width>40,bounds.height>40 else {continue}
        let root=AXUIElementCreateApplication(pid);AXUIElementSetMessagingTimeout(root,0.5)
        var windows=attribute(root,kAXWindowsAttribute) as? [AXUIElement] ?? []
        if let focused=axElement(root,kAXFocusedWindowAttribute),!windows.contains(where:{CFEqual($0,focused)}) {windows.append(focused)}
        let matching=windows.filter { frame($0).map{sameFrame($0,bounds)} ?? false }
        let window=matching.count==1 ? matching[0]:nil
        let cancel=window.flatMap{cancelButton($0)}
        let cancelFrame=cancel.flatMap{frame($0)}.map{String(describing:$0)} ?? ""
        let cancelIdentifier=cancel.map{label($0,kAXIdentifierAttribute)} ?? ""
        let fields="\(pid)|\(number)|\(app.launchDate?.timeIntervalSince1970 ?? 0)|\(bounds)|\(cancelIdentifier)|\(cancelFrame)"
        let token=SHA256.hash(data:Data(fields.utf8)).map{String(format:"%02x",$0)}.joined()
        result.append(Candidate(pid:pid,number:number,bounds:bounds,app:app,window:window,cancel:cancel,token:token))
    }
    return result
}
func main(_ request:[String:Any])throws->[String:Any] {
    let action=request["action"] as? String ?? "status"
    guard ["status","cancel"].contains(action) else {try stop("INVALID_ARGUMENT","Unsupported dialog action.")}
    if let file=request["killSwitchFile"] as? String,FileManager.default.fileExists(atPath:file) {try stop("KILL_SWITCH_ACTIVE","Computer control is stopped.")}
    if let file=request["privateHumanFile"] as? String,FileManager.default.fileExists(atPath:file) {try stop("PRIVATE_HUMAN_ACTIVE","Computer access is private.")}
    let rows=candidates()
    if action=="status" {
        return ["accessibilityTrusted":AXIsProcessTrusted(),"screenRecordingGranted":CGPreflightScreenCaptureAccess(),
                "runsAsRoot":getuid()==0,"dialogs":rows.map{$0.summary},"count":rows.count,
                "inspectionScope":"known_apple_authentication_process","otherSystemDialogsQualified":false,
                "displays":NSScreen.screens.map{screen->[String:Any] in
                    let id=(screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value ?? 0
                    let mode=CGDisplayCopyDisplayMode(id)
                    return ["displayId":Int(id),"bounds":rectangle(CGDisplayBounds(id)),"pixelWidth":mode?.pixelWidth ?? CGDisplayPixelsWide(id),"pixelHeight":mode?.pixelHeight ?? CGDisplayPixelsHigh(id),"backingScaleFactor":screen.backingScaleFactor]
                }]
    }
    guard AXIsProcessTrusted() else {try stop("ACCESSIBILITY_REQUIRED","The dialog helper has no Accessibility access.")}
    guard let pid=request["expectedPid"] as? Int,let number=request["expectedWindowNumber"] as? Int,
          let token=request["dialogId"] as? String,token.count==64 else {try stop("INVALID_ARGUMENT","An inspected exact dialog is required.")}
    let matching=rows.filter{Int($0.pid)==pid && Int($0.number)==number && $0.token==token}
    guard matching.count==1,let chosen=matching.first else {try stop("SYSTEM_DIALOG_CHANGED","The inspected dialog is gone or changed; inspect again.")}
    guard let button=chosen.cancel else {try stop("SYSTEM_DIALOG_CANCEL_UNAVAILABLE","macOS did not expose a unique Cancel control. Human dismissal is required.")}
    // Recheck the exact process/window/control immediately before this one press.
    guard let current=candidates().first(where:{$0.pid==chosen.pid && $0.number==chosen.number && $0.token==chosen.token}),
          let live=current.cancel,CFEqual(live,button) else {try stop("SYSTEM_DIALOG_CHANGED","The Cancel target changed.")}
    var buttonPid:pid_t=0
    guard AXUIElementGetPid(live,&buttonPid) == .success,buttonPid==chosen.pid else {try stop("SYSTEM_DIALOG_CHANGED","The Cancel process changed.")}
    if let file=request["killSwitchFile"] as? String,FileManager.default.fileExists(atPath:file) {try stop("KILL_SWITCH_ACTIVE","Computer control is stopped.")}
    if let file=request["privateHumanFile"] as? String,FileManager.default.fileExists(atPath:file) {try stop("PRIVATE_HUMAN_ACTIVE","Computer access is private.")}
    guard AXUIElementPerformAction(live,kAXPressAction as CFString) == .success else {try stop("SYSTEM_DIALOG_CANCEL_FAILED","macOS did not accept Cancel.")}
    for _ in 0..<20 {
        if !visibleWindows().contains(where:{($0[kCGWindowOwnerPID as String] as? NSNumber)?.intValue==pid && ($0[kCGWindowNumber as String] as? NSNumber)?.intValue==number}) {
            return ["status":"dismissed","dismissalVerified":true,"authenticationGranted":false,"expectedPid":pid,"expectedWindowNumber":number]
        }
        RunLoop.current.run(until:Date(timeIntervalSinceNow:0.1))
    }
    return ["status":"unverified","dismissalVerified":false,"authenticationGranted":false,"retryAutomatically":false,"reasonCode":"DIALOG_STILL_VISIBLE"]
}
do {
    let data=FileHandle.standardInput.readDataToEndOfFile()
    guard let request=try JSONSerialization.jsonObject(with:data) as? [String:Any] else {try stop("INVALID_ARGUMENT","Expected a JSON object.")}
    let output=try main(request);FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:output,options:[.sortedKeys]))
} catch let e as DialogFailure {
    let output=["error":["code":e.code,"message":e.message]];FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject:output));exit(1)
} catch {FileHandle.standardOutput.write(Data("{\"error\":{\"code\":\"SYSTEM_DIALOG_HELPER_FAILED\",\"message\":\"Dialog helper failed.\"}}".utf8));exit(1)}
