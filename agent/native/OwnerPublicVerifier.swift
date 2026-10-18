import Foundation
import Security
import LocalAuthentication

// This-device-only, public verification material. No private key is exported.
// The matching Secure Enclave private key still requires user presence to sign.
let ownerPublicService = "com.personalcommands.owner-verification-key.v1"
let ownerPublicAccount = "trusted-owner-p256"

enum OwnerVerifyCode: String {
    case valid = "OWNER_DEVICE_PROOF_VALID"
    case recordMissing = "OWNER_RECORD_MISSING"
    case recordInvalid = "OWNER_RECORD_INVALID"
    case hostMismatch = "OWNER_RECORD_HOST_MISMATCH"
    case publicKeyMissing = "OWNER_PUBLIC_KEY_MISSING"
    case publicKeyUnavailable = "OWNER_PUBLIC_KEY_UNAVAILABLE"
    case publicKeyMismatch = "OWNER_PUBLIC_KEY_MISMATCH"
    case signatureInvalid = "OWNER_SIGNATURE_INVALID"
}

func publicKeyBytes(_ key: SecKey) throws -> Data {
    var error: Unmanaged<CFError>?
    guard let bytes = SecKeyCopyExternalRepresentation(key, &error) as Data? else {
        throw OwnerTrustError.failed("OWNER_PUBLIC_KEY_EXPORT_FAILED")
    }
    // Uncompressed ANSI X9.63 P-256 point: 0x04 | 32-byte X | 32-byte Y.
    guard bytes.count == 65, bytes.first == 4 else {
        throw OwnerTrustError.failed("OWNER_PUBLIC_KEY_FORMAT_INVALID")
    }
    return bytes
}

func readPinnedPublicBytes() throws -> Data? {
    let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: ownerPublicService,
        kSecAttrAccount as String: ownerPublicAccount,
        kSecReturnData as String: true,
        kSecMatchLimit as String: kSecMatchLimitOne,
        // Never put the owner through another local-authentication dialog
        // just because background policy evaluation queries the public key.
        kSecUseAuthenticationContext as String: {
            let context = LAContext()
            context.interactionNotAllowed = true
            return context
        }()
    ]
    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let data = item as? Data else {
        throw OwnerTrustError.failed("OWNER_PUBLIC_KEY_UNAVAILABLE")
    }
    guard data.count == 65, data.first == 4 else {
        throw OwnerTrustError.failed("OWNER_PUBLIC_KEY_FORMAT_INVALID")
    }
    return data
}

func pinOwnerPublicKey(_ key: SecKey) throws {
    guard let publicKey = SecKeyCopyPublicKey(key) else {
        throw OwnerTrustError.failed("OWNER_PUBLIC_KEY_EXPORT_FAILED")
    }
    let bytes = try publicKeyBytes(publicKey)
    if let existing = try readPinnedPublicBytes() {
        guard existing == bytes else {
            throw OwnerTrustError.failed("OWNER_PUBLIC_KEY_MISMATCH")
        }
        return
    }
    let entry: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: ownerPublicService,
        kSecAttrAccount as String: ownerPublicAccount,
        // This is PUBLIC verification material, not a secret. After first
        // unlock allows the background owner policy to stay active while the
        // Mac screen is locked, without requesting another password.
        kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        kSecValueData as String: bytes
    ]
    let status = SecItemAdd(entry as CFDictionary, nil)
    if status == errSecDuplicateItem {
        // Another activation should never replace the established trust
        // anchor. Read and compare instead.
        guard try readPinnedPublicBytes() == bytes else {
            throw OwnerTrustError.failed("OWNER_PUBLIC_KEY_MISMATCH")
        }
        return
    }
    guard status == errSecSuccess else {
        throw OwnerTrustError.failed("OWNER_PUBLIC_KEY_SAVE_FAILED")
    }
}

func trustedPublicKey() throws -> SecKey? {
    guard let bytes = try readPinnedPublicBytes() else { return nil }
    let attrs: [String: Any] = [
        kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
        kSecAttrKeyClass as String: kSecAttrKeyClassPublic,
        kSecAttrKeySizeInBits as String: 256
    ]
    var error: Unmanaged<CFError>?
    guard let key = SecKeyCreateWithData(bytes as CFData, attrs as CFDictionary, &error) else {
        throw OwnerTrustError.failed("OWNER_PUBLIC_KEY_INVALID")
    }
    return key
}

func verifyOwnerRecordPayload(_ payload: [String: Any], signature: Data,
                              publicKey: SecKey, hostname: String) -> OwnerVerifyCode {
    guard payload["profile"] as? String == appProfile,
          payload["schemaVersion"] as? Int == 1,
          payload["policyVersion"] as? Int == 1,
          payload["persistent"] as? Bool == true,
          let host = payload["host"] as? String else {
        return .recordInvalid
    }
    guard host == hostname else { return .hostMismatch }
    guard let message = try? canonical(payload) else { return .recordInvalid }
    var error: Unmanaged<CFError>?
    return SecKeyVerifySignature(publicKey, .ecdsaSignatureMessageX962SHA256,
                                 message as CFData, signature as CFData, &error)
        ? .valid : .signatureInvalid
}

func ownerRecordStatus() -> OwnerVerifyCode {
    do {
        let url = try recordURL()
        let attrs = try url.resourceValues(forKeys: [.isSymbolicLinkKey, .isRegularFileKey, .fileSizeKey])
        guard attrs.isSymbolicLink != true,
              attrs.isRegularFile == true,
              (attrs.fileSize ?? 0) <= 8192 else {
            return .recordInvalid
        }
        let data = try Data(contentsOf: url)
        guard let record = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let payload = record["payload"] as? [String: Any],
              let raw = record["signature"] as? String,
              let signature = Data(base64Encoded: raw) else {
            return .recordInvalid
        }
        guard let publicKey = try trustedPublicKey() else { return .publicKeyMissing }
        return verifyOwnerRecordPayload(payload, signature: signature,
                                        publicKey: publicKey,
                                        hostname: ProcessInfo.processInfo.hostName)
    } catch let error as CocoaError where error.code == .fileReadNoSuchFile {
        return .recordMissing
    } catch let error as OwnerTrustError {
        if case .failed(let code) = error, code == "OWNER_PUBLIC_KEY_UNAVAILABLE" {
            return .publicKeyUnavailable
        }
        return .recordInvalid
    } catch {
        return .recordInvalid
    }
}

func removePinnedPublicKey() throws {
    let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: ownerPublicService,
        kSecAttrAccount as String: ownerPublicAccount
    ]
    let status = SecItemDelete(query as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else {
        throw OwnerTrustError.failed("OWNER_PUBLIC_KEY_REVOCATION_FAILED")
    }
}
