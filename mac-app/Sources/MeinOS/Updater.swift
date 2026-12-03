import AppKit
import CryptoKit
import Foundation

// Eigene Update-Prüfung (statt Sparkle, damit es ohne Apple-Entwicklerkonto und ohne Abhängigkeiten läuft).
// Ablauf: version.json vom Server lesen → neuere Build-Nummer? → Zip laden → Ed25519-Signatur prüfen →
// entpacken → nach dem Beenden die App im Programme-Ordner ersetzen und neu starten.
//
// version.json: { "version": "1.0.1", "build": 2, "url": "https://…/mac/MeinOS-2.zip", "signature": "<base64>", "notes": "…" }
// Die Signatur gilt für die Bytes der Zip-Datei und entsteht in scripts/release.sh mit dem Schlüssel aus dem Schlüsselbund.
final class Updater {
  private struct Feed: Decodable {
    let version: String
    let build: Int
    let url: URL
    let signature: String
    let notes: String?
  }

  private var timer: Timer?
  private var busy = false

  func startAutomaticChecks() {
    // Kurz nach dem Start, dann alle 6 Stunden. Still, außer es gibt etwas Neues.
    DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in self?.check(userInitiated: false) }
    timer = Timer.scheduledTimer(withTimeInterval: 6 * 60 * 60, repeats: true) { [weak self] _ in self?.check(userInitiated: false) }
  }

  func check(userInitiated: Bool) {
    guard !Config.updatePublicKey.isEmpty else {
      if userInitiated { info("Keine Updates eingerichtet", "In mac.conf fehlt der Update-Schlüssel. Neue Versionen baust du mit scripts/install.sh.") }
      return
    }
    guard !busy else { return }
    busy = true
    var req = URLRequest(url: Config.updateFeed)
    req.cachePolicy = .reloadIgnoringLocalCacheData
    URLSession.shared.dataTask(with: req) { [weak self] data, response, _ in
      DispatchQueue.main.async {
        guard let self else { return }
        self.busy = false
        guard let data, (response as? HTTPURLResponse)?.statusCode == 200, let feed = try? JSONDecoder().decode(Feed.self, from: data) else {
          if userInitiated { self.info("Updates gerade nicht erreichbar", "Prüf deine Verbindung und versuch es später noch einmal.") }
          return
        }
        if feed.build <= Config.build {
          if userInitiated { self.info("\(Config.appName) ist aktuell", "Version \(Config.version) (\(Config.build)) ist die neueste.") }
          return
        }
        self.offer(feed)
      }
    }.resume()
  }

  private func offer(_ feed: Feed) {
    let a = NSAlert()
    a.messageText = "Neue Version \(feed.version) verfügbar"
    a.informativeText = (feed.notes.map { $0 + "\n\n" } ?? "") + "Installiert ist \(Config.version). \(Config.appName) startet danach kurz neu."
    a.addButton(withTitle: "Jetzt aktualisieren")
    a.addButton(withTitle: "Später")
    NSApp.activate(ignoringOtherApps: true)
    guard a.runModal() == .alertFirstButtonReturn else { return }
    install(feed)
  }

  private func install(_ feed: Feed) {
    busy = true
    URLSession.shared.downloadTask(with: feed.url) { [weak self] file, response, _ in
      guard let self else { return }
      let fail: (String) -> Void = { text in DispatchQueue.main.async { self.busy = false; self.info("Update fehlgeschlagen", text) } }
      guard let file, (response as? HTTPURLResponse)?.statusCode == 200, let zip = try? Data(contentsOf: file) else { return fail("Die Datei ließ sich nicht laden.") }
      guard Self.verify(zip, signature: feed.signature) else { return fail("Die Signatur stimmt nicht. Aus Sicherheitsgründen nicht installiert.") }

      let fm = FileManager.default
      let work = fm.temporaryDirectory.appendingPathComponent("meinos-update-\(UUID().uuidString)")
      let zipURL = work.appendingPathComponent("update.zip")
      do {
        try fm.createDirectory(at: work, withIntermediateDirectories: true)
        try zip.write(to: zipURL)
      } catch { return fail("Kein Platz zum Entpacken.") }
      guard Self.run("/usr/bin/ditto", ["-x", "-k", zipURL.path, work.path]) == 0 else { return fail("Entpacken hat nicht geklappt.") }
      let newApp = work.appendingPathComponent("\(Config.appName).app")
      guard let info = NSDictionary(contentsOf: newApp.appendingPathComponent("Contents/Info.plist")),
            info["CFBundleIdentifier"] as? String == Bundle.main.bundleIdentifier else { return fail("Das Update passt nicht zu dieser App.") }

      // Nach dem Beenden austauschen und neu starten (die laufende App kann sich nicht selbst überschreiben)
      let target = Bundle.main.bundlePath
      let script = """
      while kill -0 \(ProcessInfo.processInfo.processIdentifier) 2>/dev/null; do sleep 0.2; done
      rm -rf "\(target).alt" && mv "\(target)" "\(target).alt" && mv "\(newApp.path)" "\(target)" && rm -rf "\(target).alt"
      xattr -dr com.apple.quarantine "\(target)" 2>/dev/null
      open "\(target)"
      rm -rf "\(work.path)"
      """
      let p = Process()
      p.executableURL = URL(fileURLWithPath: "/bin/sh")
      p.arguments = ["-c", script]
      do { try p.run() } catch { return fail("Neustart ließ sich nicht vorbereiten.") }
      DispatchQueue.main.async { NSApp.terminate(nil) }
    }.resume()
  }

  static func verify(_ data: Data, signature: String) -> Bool {
    guard let keyData = Data(base64Encoded: Config.updatePublicKey),
          let key = try? Curve25519.Signing.PublicKey(rawRepresentation: keyData),
          let sig = Data(base64Encoded: signature) else { return false }
    return key.isValidSignature(sig, for: data)
  }

  @discardableResult
  private static func run(_ tool: String, _ args: [String]) -> Int32 {
    let p = Process()
    p.executableURL = URL(fileURLWithPath: tool)
    p.arguments = args
    do { try p.run() } catch { return -1 }
    p.waitUntilExit()
    return p.terminationStatus
  }

  private func info(_ title: String, _ text: String) {
    let a = NSAlert()
    a.messageText = title
    a.informativeText = text
    a.runModal()
  }
}
