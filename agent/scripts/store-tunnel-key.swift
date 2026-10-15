import Foundation
import Security

// Input is stdin or a user-selected local file. Never pass the secret in argv.
let raw: Data
if CommandLine.arguments.count == 3 && CommandLine.arguments[1] == "--file" {
    guard let data = try? Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2])) else {
        fputs("Cannot read selected key file.\n", stderr); exit(1)
    }
    raw = data
} else if CommandLine.arguments.count == 1 {
    raw = FileHandle.standardInput.readDataToEndOfFile()
} else {
    fputs("Usage: store-tunnel-key.swift [--file local-path]\n", stderr); exit(1)
}
guard let key = String(data: raw, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines),
      key.range(of: "^sk-[A-Za-z0-9_-]{20,}$", options: .regularExpression) != nil else {
    fputs("Invalid key format.\n", stderr); exit(1)
}
let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "personal-commands-openai-tunnel", kSecAttrAccount as String: NSUserName()]
let value = key.data(using: .utf8)!
// The runner reads through Apple's security executable; allow that exact binary.
var trusted: SecTrustedApplication?
guard SecTrustedApplicationCreateFromPath("/usr/bin/security", &trusted) == errSecSuccess,
      let trusted = trusted else { fputs("Cannot resolve trusted Keychain reader.\n", stderr); exit(1) }
var access: SecAccess?
guard SecAccessCreate("Personal Commands OpenAI Tunnel" as CFString, [trusted] as CFArray, &access) == errSecSuccess,
      let access = access else { fputs("Cannot create Keychain access policy.\n", stderr); exit(1) }
var status = SecItemUpdate(query as CFDictionary, [kSecValueData as String: value, kSecAttrAccess as String: access] as CFDictionary)
if status == errSecItemNotFound {
    var add = query; add[kSecValueData as String] = value; add[kSecAttrAccess as String] = access
    status = SecItemAdd(add as CFDictionary, nil)
}
guard status == errSecSuccess else { fputs("Keychain write failed (\(status)).\n", stderr); exit(1) }
print("Stored tunnel runtime key in macOS Keychain.")
