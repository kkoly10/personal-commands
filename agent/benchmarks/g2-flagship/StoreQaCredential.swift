import Foundation
import Security
let input=FileHandle.standardInput.readDataToEndOfFile()
guard let data=try? JSONSerialization.jsonObject(with:input) as? [String:String],
      let service=data["service"],let account=data["account"],let value=data["value"],
      service=="com.personalcommands.g2.qa",account=="pc_g2_qa_20261017" else {exit(2)}
let key:[String:Any]=[kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:service,kSecAttrAccount as String:account]
var item=key
item[kSecValueData as String]=Data(value.utf8)
guard SecItemAdd(item as CFDictionary,nil)==errSecSuccess else {print("KEYCHAIN_WRITE_FAILED");exit(1)}
print("KEYCHAIN_SAVED")
