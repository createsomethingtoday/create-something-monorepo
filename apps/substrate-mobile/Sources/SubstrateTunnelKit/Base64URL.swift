import Foundation

public enum Base64URLError: Error, Sendable, Equatable {
    case invalidCharacters
    case invalidLength
    case decodeFailed
}

public enum Base64URL {
    public static func encode(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    public static func decode(_ string: String) throws -> Data {
        guard !string.isEmpty else {
            throw Base64URLError.invalidLength
        }
        for scalar in string.unicodeScalars {
            let v = scalar.value
            let isAlphaNum = (v >= 65 && v <= 90) || (v >= 97 && v <= 122) || (v >= 48 && v <= 57)
            let isUrlSafe = v == 45 || v == 95
            guard isAlphaNum || isUrlSafe else {
                throw Base64URLError.invalidCharacters
            }
        }
        let remainder = string.count % 4
        guard remainder != 1 else {
            throw Base64URLError.invalidLength
        }
        let padded = string
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
            + (remainder == 0 ? "" : String(repeating: "=", count: 4 - remainder))
        guard let decoded = Data(base64Encoded: padded) else {
            throw Base64URLError.decodeFailed
        }
        return decoded
    }
}
