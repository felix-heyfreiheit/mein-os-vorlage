import Foundation
import LocalAuthentication
import Security
import WebKit

// Touch ID für gesperrte Notizen (26.11.2026). Passkeys gehen in der eingebetteten Ansicht ohne Apple-Entwicklerkonto nicht,
// deshalb übernimmt die App: Nach Touch ID gibt sie der Seite einen zufälligen Geräteschlüssel (32 Byte) aus dem
// Schlüsselbund. Die Seite verpackt damit ihren Notizschlüssel (siehe src/lib/notiz-schloss.ts im Haupt-Repo).
// Der Schlüsselbund-Eintrag gehört dieser App; andere Programme lösen beim Lesen eine Rückfrage von macOS aus.
//
// Seite → App: window.webkit.messageHandlers.meinosTouchId.postMessage(...)
//   { action: "available" }                          → true/false
//   { action: "secret", ids: [..], create, reason }  → { id, secret } (base64url) nach Touch ID
final class TouchIdBridge: NSObject, WKScriptMessageHandlerWithReply {
  static let service = "mein-os-notizen-touchid"

  func userContentController(_ u: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    // Nur die eigene Seite darf fragen
    guard message.frameInfo.isMainFrame,
          message.frameInfo.securityOrigin.host == Config.baseURL.host,
          let body = message.body as? [String: Any],
          let action = body["action"] as? String
    else { return replyHandler(nil, "nicht erlaubt") }

    switch action {
    case "available":
      var err: NSError?
      replyHandler(LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &err), nil)
    case "secret":
      let ids = ((body["ids"] as? [String]) ?? []).filter(Self.validId)
      guard !ids.isEmpty else { return replyHandler(nil, "ungültig") }
      let create = (body["create"] as? Bool) ?? false
      let reason = (body["reason"] as? String).map { String($0.prefix(120)) } ?? "gesperrte Notizen öffnen"
      let ctx = LAContext()
      ctx.localizedFallbackTitle = "" // kein „Passwort eingeben“ von macOS, das Notizen-Passwort steht auf der Seite
      ctx.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason) { ok, error in
        DispatchQueue.main.async {
          guard ok else {
            let code = (error as? LAError)?.code
            let text: String
            switch code {
            case .userCancel?, .appCancel?, .systemCancel?: text = "abgebrochen"
            case .biometryNotEnrolled?: text = "Touch ID ist auf diesem Mac nicht eingerichtet."
            case .biometryLockout?: text = "Touch ID ist gesperrt. Einmal das Mac-Passwort eingeben, dann geht es wieder."
            default: text = error?.localizedDescription ?? "Touch ID ging nicht."
            }
            return replyHandler(nil, text)
          }
          for id in ids {
            if let s = Self.read(id) { return replyHandler(["id": id, "secret": s], nil) }
          }
          guard create, let id = ids.first else { return replyHandler(nil, "kein Schlüssel") }
          var bytes = [UInt8](repeating: 0, count: 32)
          guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return replyHandler(nil, "Zufall fehlgeschlagen") }
          let secret = Self.b64(Data(bytes))
          guard Self.write(id, secret) else { return replyHandler(nil, "Schlüsselbund nicht beschreibbar") }
          replyHandler(["id": id, "secret": secret], nil)
        }
      }
    default:
      replyHandler(nil, "unbekannt")
    }
  }

  private static func validId(_ s: String) -> Bool {
    s.range(of: "^mac_[A-Za-z0-9_-]{8,64}$", options: .regularExpression) != nil
  }

  private static func b64(_ d: Data) -> String {
    d.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
  }

  private static func read(_ id: String) -> String? {
    let q: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: id,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var out: CFTypeRef?
    guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
    return String(data: data, encoding: .utf8)
  }

  private static func write(_ id: String, _ secret: String) -> Bool {
    let q: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: id,
      kSecAttrLabel as String: "Mein OS: Touch ID für gesperrte Notizen",
      kSecValueData as String: Data(secret.utf8),
    ]
    return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
  }
}
