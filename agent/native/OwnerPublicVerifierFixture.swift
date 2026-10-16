#if OWNER_TRUST_TESTS
import Foundation
import Security

@main
struct OwnerPublicVerifierFixture {
    static func main() throws {
        // An ephemeral software P-256 key is used to validate the signature
        // codec. It is never added to Keychain and never uses the Secure Enclave.
        let parameters: [String: Any] = [
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeySizeInBits as String: 256
        ]
        var creationError: Unmanaged<CFError>?
        guard let privateKey = SecKeyCreateRandomKey(parameters as CFDictionary, &creationError),
              let publicKey = SecKeyCopyPublicKey(privateKey) else {
            fatalError("Synthetic key generation failed")
        }
        let bytes = try publicKeyBytes(publicKey)
        precondition(bytes.count == 65 && bytes.first == 4)
        var importError: Unmanaged<CFError>?
        let attrs: [String: Any] = [
            kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeyClass as String: kSecAttrKeyClassPublic,
            kSecAttrKeySizeInBits as String: 256
        ]
        guard let importedPublic = SecKeyCreateWithData(bytes as CFData, attrs as CFDictionary, &importError) else {
            fatalError("Synthetic public key reconstruction failed")
        }
        let payload: [String: Any] = [
            "schemaVersion": 1,
            "policyVersion": 1,
            "profile": appProfile,
            "persistent": true,
            "host": "synthetic-machine.local",
            "issuedAt": "2026-10-15T22:00:00Z"
        ]
        var signatureError: Unmanaged<CFError>?
        guard let signature = SecKeyCreateSignature(privateKey,
            .ecdsaSignatureMessageX962SHA256, try canonical(payload) as CFData,
            &signatureError) as Data? else {
            fatalError("Synthetic signature generation failed")
        }
        precondition(verifyOwnerRecordPayload(payload, signature: signature,
            publicKey: importedPublic, hostname: "synthetic-machine.local") == .valid)

        var tampered = payload
        tampered["issuedAt"] = "2030-01-01T00:00:00Z"
        precondition(verifyOwnerRecordPayload(tampered, signature: signature,
            publicKey: importedPublic, hostname: "synthetic-machine.local") == .signatureInvalid)

        var stalePolicy = payload
        stalePolicy["policyVersion"] = 0
        precondition(verifyOwnerRecordPayload(stalePolicy, signature: signature,
            publicKey: importedPublic, hostname: "synthetic-machine.local") == .recordInvalid)

        precondition(verifyOwnerRecordPayload(payload, signature: signature,
            publicKey: importedPublic, hostname: "other-host") == .hostMismatch)

        print("OWNER_PUBLIC_VERIFIER_FIXTURE_PASS")
    }
}
#endif
