import Foundation

// Werte der App. Sie kommen aus mac.conf und stehen nach dem Bauen in der Info.plist (scripts/build.sh).
// Zum Testen gegen einen lokalen Server:
//   defaults write <BUNDLE_ID aus mac.conf> baseURL http://localhost:3000
enum Config {
  private static func info(_ key: String) -> String {
    (Bundle.main.object(forInfoDictionaryKey: key) as? String ?? "").trimmingCharacters(in: .whitespaces)
  }

  static var appName: String {
    let n = info("CFBundleName")
    return n.isEmpty ? "Mein OS" : n
  }

  static var baseURL: URL {
    if let s = UserDefaults.standard.string(forKey: "baseURL"), let u = URL(string: s) { return u }
    return URL(string: info("MeinOSBaseURL")) ?? URL(string: "https://os.example.com")!
  }

  // Updates: Liste und Dateien liegen auf dem Server unter /mac/
  static var updateFeed: URL { baseURL.appendingPathComponent("mac/version.json") }

  // Öffentlicher Schlüssel (Ed25519, base64) zum Prüfen der Updates. Der geheime Teil liegt nur im
  // Schlüsselbund (Eintrag „mein-os-mac-update-key“), nie im Repo. Leer = keine Update-Prüfung.
  static var updatePublicKey: String { info("MeinOSUpdateKey") }

  static var version: String { info("CFBundleShortVersionString").isEmpty ? "0" : info("CFBundleShortVersionString") }
  static var build: Int { Int(info("CFBundleVersion")) ?? 0 }

  static let callbackScheme = "meinos"
}
