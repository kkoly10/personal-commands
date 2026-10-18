import Foundation
import Security
guard CommandLine.arguments.count == 2,
      CommandLine.arguments[1].hasPrefix("personal-commands-") else { exit(2) }
let service = CommandLine.arguments[1]
let data = FileHandle.standardInput.readDataToEndOfFile()
guard !data.isEmpty, data.count < 65536 else { exit(2) }
let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
  kSecAttrService as String: service, kSecAttrAccount as String: NSUserName()]
let update = [kSecValueData as String: data]
var status = SecItemUpdate(query as CFDictionary, update as CFDictionary)
if status == errSecItemNotFound {
  var item = query; item[kSecValueData as String] = data
  status = SecItemAdd(item as CFDictionary, nil)
}
guard status == errSecSuccess else { fputs("Connection credential storage failed.\n", stderr); exit(1) }
print("Stored connection credential in the current user's Keychain.")
