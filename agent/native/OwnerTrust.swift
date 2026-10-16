import Foundation
import Security
import LocalAuthentication
import Darwin

// Mac-local owner enrollment. This executable is NOT exported as an MCP tool.
// A one-time physical Mac authentication signs a persistent device-bound record.
// Commercial hardening will place the signer in a signed, isolated XPC service.
enum OwnerTrustError: Error {
    case failed(String)
}
let ownerTag = Data("com.personalcommands.owner-trust.v1.secure-enclave".utf8)
let appProfile = "personal_trusted_owner"

func emit(_ object: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]),
          let line = String(data: data, encoding: .utf8) else {
        print("{\"active\":false}")
        return
    }
    print(line)
}

func trustDirectory() throws -> URL {
    let url = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".komlan-agent", isDirectory: true)
    if let attr = try? FileManager.default.attributesOfItem(atPath: url.path),
       attr[.type] as? FileAttributeType == .typeSymbolicLink {
        throw OwnerTrustError.failed("State directory must not be a symlink.")
    }
    try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    return url
}
func recordURL() throws -> URL { try trustDirectory().appendingPathComponent("owner-trust.json") }

func accessControl() throws -> SecAccessControl {
    var error: Unmanaged<CFError>?
    guard let acl = SecAccessControlCreateWithFlags(nil,
        kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
        [.privateKeyUsage, .userPresence], &error) else {
        throw OwnerTrustError.failed("OWNER_ACL_UNAVAILABLE")
    }
    return acl
}

func ownerKey(create: Bool, context: LAContext? = nil) throws -> SecKey? {
    var query: [String: Any] = [
        kSecClass as String: kSecClassKey,
        kSecAttrApplicationTag as String: ownerTag,
        kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
        kSecReturnRef as String: true,
        kSecMatchLimit as String: kSecMatchLimitOne
    ]
    if let context = context { query[kSecUseAuthenticationContext as String] = context }
    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    if status == errSecSuccess, let key = item { return (key as! SecKey) }
    if status != errSecItemNotFound { throw OwnerTrustError.failed("OWNER_KEY_ACCESS_FAILED") }
    if !create { return nil }

    let attributes: [String: Any] = [
        kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
        kSecAttrKeySizeInBits as String: 256,
        kSecAttrTokenID as String: kSecAttrTokenIDSecureEnclave,
        kSecPrivateKeyAttrs as String: [
            kSecAttrIsPermanent as String: true,
            kSecAttrApplicationTag as String: ownerTag,
            kSecAttrAccessControl as String: try accessControl()
        ]
    ]
    // Key-generation parameters must not contain the Keychain query authentication context.
    var error: Unmanaged<CFError>?
    guard let key = SecKeyCreateRandomKey(attributes as CFDictionary, &error) else {
        throw OwnerTrustError.failed("OWNER_KEY_CREATE_FAILED")
    }
    return key
}

func canonical(_ value: [String: Any]) throws -> Data {
    return try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
}

func checkSignedRecord() -> Bool {
    return ownerRecordStatus() == .valid
}

func enable(requireTerminal: Bool = true) async throws {
    // Explicit local, interactive initiation. This is not a remote MCP action.
    guard !requireTerminal || isatty(STDIN_FILENO) == 1 else {
        throw OwnerTrustError.failed("Open Terminal on the Mac to enable Trusted Owner locally.")
    }
    let auth = LAContext()
    let reason = "Enable Personal Commands Trusted Owner on this Mac until you turn it off"
    let passed = try await auth.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)
    guard passed else { throw OwnerTrustError.failed("OWNER_AUTH_DECLINED") }
    guard let key = try ownerKey(create: true, context: auth) else {
        throw OwnerTrustError.failed("Hardware-backed owner key is unavailable.")
    }
    let payload: [String: Any] = [
        "schemaVersion": 1,
        "profile": appProfile,
        "persistent": true,
        "host": ProcessInfo.processInfo.hostName,
        "issuedAt": ISO8601DateFormatter().string(from: Date()),
        "policyVersion": 1
    ]
    var error: Unmanaged<CFError>?
    guard let signature = SecKeyCreateSignature(key,
        .ecdsaSignatureMessageX962SHA256, try canonical(payload) as CFData, &error) as Data? else {
        throw OwnerTrustError.failed("OWNER_SIGNATURE_CREATION_FAILED")
    }
    // Store the public verification point separately from the protected private key.
    try pinOwnerPublicKey(key)
    let record: [String: Any] = ["payload": payload, "signature": signature.base64EncodedString()]
    let url = try recordURL()
    if let values = try? url.resourceValues(forKeys: [.isSymbolicLinkKey]), values.isSymbolicLink == true {
        throw OwnerTrustError.failed("Owner trust record must not be a symlink.")
    }
    try canonical(record).write(to: url, options: .atomic)
    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
    let verification = ownerRecordStatus()
    guard verification == .valid else {
        try? FileManager.default.removeItem(at: url)
        throw OwnerTrustError.failed(verification.rawValue)
    }
    emit(["active": true, "profile": appProfile, "persistent": true])
}

func disable() throws {
    // Remove the public verification anchor first. A stale signature cannot
    // verify even if private-key deletion has to be retried locally.
    try removePinnedPublicKey()
    let url = try recordURL()
    let query: [String: Any] = [
        kSecClass as String: kSecClassKey,
        kSecAttrApplicationTag as String: ownerTag,
        kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom
    ]
    let status = SecItemDelete(query as CFDictionary)
    if status != errSecSuccess && status != errSecItemNotFound {
        throw OwnerTrustError.failed("Hardware key revocation could not be confirmed.")
    }
    try? FileManager.default.removeItem(at: url)
    emit(["active": false, "profile": "developer", "persistent": false])
}

#if !OWNER_CONTROL_GUI && !OWNER_TRUST_TESTS
@main
struct PersonalCommandsOwnerTrust {
    static func main() async {
        let operation = CommandLine.arguments.dropFirst().first ?? "status"
        do {
            switch operation {
            case "version":
                emit(["name": "PersonalCommandsOwnerTrust", "version": "0.1.0"])
            case "status":
                let result = ownerRecordStatus()
                let active = result == .valid
                emit(["active": active,
                      "profile": active ? appProfile : "developer",
                      "persistent": active,
                      "reasonCode": result.rawValue])
            case "enable":
                try await enable()
            case "disable":
                guard isatty(STDIN_FILENO) == 1 else {
                    throw OwnerTrustError.failed("Trusted Owner can only be revoked locally through Terminal.")
                }
                try disable()
            default:
                throw OwnerTrustError.failed("Only version, status, enable, disable are supported.")
            }
        } catch {
            emit(["active": false, "error": "OWNER_TRUST_UNAVAILABLE"])
            exit(1)
        }
    }
}

#endif
