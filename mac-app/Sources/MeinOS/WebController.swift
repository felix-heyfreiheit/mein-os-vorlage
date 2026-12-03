import AppKit
import AuthenticationServices
import CryptoKit
import WebKit

// Zeigt die Web-App in einer WebKit-Ansicht.
// - Daten (Anmeldung, Service Worker für offline, Warteschlange) bleiben dauerhaft im App-eigenen Speicher.
// - Anmeldung: Passkeys gehen in einer eingebetteten Ansicht ohne Apple-Entwicklerkonto nicht. Deshalb
//   öffnet die App für die Anmeldung das Safari-Anmeldefenster und tauscht danach einen Einmal-Code
//   (mit PKCE-Geheimnis) gegen eine eigene Sitzung. Server: /api/auth/app/start und /api/auth/app/exchange.
// - Fremde Links öffnen im Standardbrowser.
// - Zahl am Dock-Symbol: navigator.setAppBadge der Seite wird an das Dock weitergereicht.
final class WebController: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, ASWebAuthenticationPresentationContextProviding {
  let view: WKWebView
  weak var window: NSWindow?
  private var authSession: ASWebAuthenticationSession?
  private var verifier: String?

  override init() {
    let cfg = WKWebViewConfiguration()
    cfg.websiteDataStore = .default()
    cfg.applicationNameForUserAgent = "Version/26.0 Safari/605.1.15 MeinOSMac/\(Config.version)"
    cfg.preferences.isElementFullscreenEnabled = true
    let ucc = WKUserContentController()
    ucc.addUserScript(WKUserScript(source: WebController.bridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    cfg.userContentController = ucc
    view = WKWebView(frame: .zero, configuration: cfg)
    super.init()
    ucc.add(self, name: "meinos")
    ucc.addScriptMessageHandler(TouchIdBridge(), contentWorld: .page, name: "meinosTouchId")
    view.navigationDelegate = self
    view.uiDelegate = self
    view.allowsBackForwardNavigationGestures = true
    view.setValue(false, forKey: "drawsBackground") // kein weißes Aufblitzen im dunklen Design
  }

  // WebKit-Fehler (16.11.2026): Stellt macOS das Fenster beim Start direkt im Vollbild wieder her oder wechselt es
  // den Bildschirm, hat die Ansicht die richtige Größe, die Seite rechnet aber mit der alten (klein unten links,
  // Rest schwarz). Ein kurzes Anstupsen der Größe lässt WebKit neu messen. Nur wenn die Seite wirklich falsch liegt.
  func fixViewportIfStale(attempt: Int = 0) {
    view.evaluateJavaScript("[innerWidth, innerHeight]") { [weak self] r, _ in
      guard let self, let a = r as? [NSNumber], a.count == 2 else { return }
      let zoom = self.view.pageZoom
      let want = (self.view.bounds.width / zoom, self.view.bounds.height / zoom)
      if abs(a[0].doubleValue - want.0) < 2 && abs(a[1].doubleValue - want.1) < 2 { return }
      if attempt >= 2 { return }
      if attempt == 0 {
        // Größe kurz um einen Punkt ändern und zurück
        let size = self.view.frame.size
        self.view.setFrameSize(NSSize(width: size.width - 1, height: size.height))
        DispatchQueue.main.async { self.view.setFrameSize(size) }
      } else if let window = self.window {
        // Reicht das nicht: Ansicht neu ins Fenster hängen
        window.contentView = NSView()
        window.contentView = self.view
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { self.fixViewportIfStale(attempt: attempt + 1) }
    }
  }

  func start() {
    view.load(URLRequest(url: Config.baseURL))
  }

  func open(path: String) {
    view.load(URLRequest(url: URL(string: path, relativeTo: Config.baseURL)!.absoluteURL))
  }

  // Braindump der Seite öffnen (sie hört auf Cmd+D)
  func openBraindump() {
    view.evaluateJavaScript("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', metaKey: true, bubbles: true }))")
  }

  // Seite → App: Dock-Zahl und Anmelde-Knopf der Ersatzseite
  private static let bridgeJS = """
  (() => {
    const post = (m) => { try { window.webkit.messageHandlers.meinos.postMessage(m); } catch (e) {} };
    navigator.setAppBadge = (n) => { post({ type: 'badge', value: Number(n) || 0 }); return Promise.resolve(); };
    navigator.clearAppBadge = () => { post({ type: 'badge', value: 0 }); return Promise.resolve(); };
    window.meinosLogin = () => post({ type: 'login' });
    // Hintergrundfarbe der Seite an das Fenster melden (Titelleiste färbt sich mit, auch beim Umschalten hell/dunkel)
    let last = '';
    const sendTheme = () => {
      if (!document.body) return;
      const pick = (el) => getComputedStyle(el).backgroundColor;
      let bg = pick(document.body);
      if (!bg || bg === 'rgba(0, 0, 0, 0)') bg = pick(document.documentElement);
      if (bg && bg !== last && bg !== 'rgba(0, 0, 0, 0)') { last = bg; post({ type: 'theme', bg }); }
    };
    document.addEventListener('DOMContentLoaded', () => {
      sendTheme();
      new MutationObserver(() => setTimeout(sendTheme, 30)).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setTimeout(sendTheme, 30));
    });
    window.addEventListener('load', sendTheme);
  })();
  """

  func userContentController(_ u: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
    switch type {
    case "badge":
      let n = (body["value"] as? NSNumber)?.intValue ?? 0
      NSApp.dockTile.badgeLabel = n > 0 ? String(n) : nil
    case "login":
      startLogin()
    case "theme":
      if let bg = body["bg"] as? String, let color = Self.color(fromCSS: bg) { applyTheme(color) }
    default:
      break
    }
  }

  // ---------- Fensterfarbe ----------

  private func applyTheme(_ color: NSColor) {
    guard let window else { return }
    window.backgroundColor = color
    let rgb = color.usingColorSpace(.sRGB) ?? color
    let light = 0.2126 * rgb.redComponent + 0.7152 * rgb.greenComponent + 0.0722 * rgb.blueComponent > 0.5
    window.appearance = NSAppearance(named: light ? .aqua : .darkAqua)
  }

  // "rgb(12, 12, 13)" oder "rgba(…)" → NSColor
  static func color(fromCSS s: String) -> NSColor? {
    let nums = s.split(whereSeparator: { !"0123456789.".contains($0) }).compactMap { Double($0) }
    guard nums.count >= 3 else { return nil }
    return NSColor(srgbRed: nums[0] / 255, green: nums[1] / 255, blue: nums[2] / 255, alpha: 1)
  }

  // ---------- Navigation ----------

  private func isOwn(_ url: URL) -> Bool {
    url.host == Config.baseURL.host && url.port == Config.baseURL.port
  }

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    guard let url = action.request.url else { return decisionHandler(.allow) }
    if url.scheme == "about" || url.scheme == "data" || url.scheme == "blob" { return decisionHandler(.allow) }
    if url.scheme == "http" || url.scheme == "https" {
      if !isOwn(url) {
        // Fremde Seiten (Fathom, Google, YouTube …) im Standardbrowser
        if action.targetFrame?.isMainFrame ?? true { NSWorkspace.shared.open(url) ; return decisionHandler(.cancel) }
        return decisionHandler(.allow) // eingebettete Inhalte wie YouTube-Vorschauen
      }
      // Anmeldeseite: stattdessen über das Safari-Anmeldefenster
      if action.targetFrame?.isMainFrame ?? true, url.path.hasPrefix("/anmelden") {
        decisionHandler(.cancel)
        startLogin()
        return
      }
      return decisionHandler(.allow)
    }
    // mailto:, tel:, claude:// und Co.
    NSWorkspace.shared.open(url)
    decisionHandler(.cancel)
  }

  // target="_blank": eigene Seiten im Fenster, fremde im Browser
  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = action.request.url {
      if isOwn(url) { webView.load(URLRequest(url: url)) } else { NSWorkspace.shared.open(url) }
    }
    return nil
  }

  // Server weg und auch kein gespeicherter Stand (z. B. allererster Start ohne Netz)
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    fixViewportIfStale()
  }

  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    let code = (error as NSError).code
    if code == NSURLErrorCancelled || code == 102 /* Frame load interrupted (Abbruch durch uns) */ { return }
    showFallback(title: "Keine Verbindung", text: "\(Config.appName) lädt, sobald du wieder online bist. Seiten, die schon einmal geladen waren, gehen auch offline.", button: "Neu laden", action: "location.href='\(Config.baseURL.absoluteString)'")
  }

  // Datei-Uploads (z. B. Bilder)
  func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.canChooseDirectories = parameters.allowsDirectories
    panel.begin { completionHandler($0 == .OK ? panel.urls : nil) }
  }

  // confirm() und alert() der Seite als echte Mac-Dialoge
  func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
    let a = NSAlert()
    a.messageText = message
    a.runModal()
    completionHandler()
  }

  func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
    let a = NSAlert()
    a.messageText = message
    a.addButton(withTitle: "OK")
    a.addButton(withTitle: "Abbrechen")
    completionHandler(a.runModal() == .alertFirstButtonReturn)
  }

  // ---------- Anmeldung ----------

  private func startLogin() {
    guard authSession == nil else { return }
    let v = Data((0..<48).map { _ in UInt8.random(in: 0...255) }).base64URL
    let challenge = Data(SHA256.hash(data: Data(v.utf8))).base64URL
    verifier = v
    var comps = URLComponents(url: Config.baseURL.appendingPathComponent("api/auth/app/start"), resolvingAgainstBaseURL: false)!
    comps.queryItems = [URLQueryItem(name: "challenge", value: challenge)]
    let session = ASWebAuthenticationSession(url: comps.url!, callbackURLScheme: Config.callbackScheme) { [weak self] callback, error in
      DispatchQueue.main.async { self?.finishLogin(callback: callback, error: error) }
    }
    session.presentationContextProvider = self
    session.prefersEphemeralWebBrowserSession = false // in Safari schon angemeldet? Dann ohne Passkey
    authSession = session
    if !session.start() { finishLogin(callback: nil, error: nil) }
  }

  private func finishLogin(callback: URL?, error: Error?) {
    authSession = nil
    guard let callback, let code = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "code" })?.value,
          let verifier else {
      showFallback(title: "Anmelden", text: "Melde dich mit deinem Passkey an. Dafür öffnet sich kurz ein Anmeldefenster.", button: "Anmelden", action: "window.meinosLogin()")
      return
    }
    self.verifier = nil
    var comps = URLComponents(url: Config.baseURL.appendingPathComponent("api/auth/app/exchange"), resolvingAgainstBaseURL: false)!
    comps.queryItems = [URLQueryItem(name: "code", value: code), URLQueryItem(name: "verifier", value: verifier)]
    view.load(URLRequest(url: comps.url!))
  }

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    window ?? NSApp.keyWindow ?? NSWindow()
  }

  // Schlichte Ersatzseite im Stil der App (hell und dunkel)
  private func showFallback(title: String, text: String, button: String, action: String) {
    let html = """
    <!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
    <style>
      :root { color-scheme: light dark; --bg:#e8e8e6; --card:#fff; --ink:#111; --muted:#5f5f5f; }
      @media (prefers-color-scheme: dark) { :root { --bg:#0c0c0d; --card:#161617; --ink:#f2f2f0; --muted:#9c9c9c; } }
      body { margin:0; height:100vh; display:flex; align-items:center; justify-content:center; background:var(--bg); color:var(--ink);
             font: 15px/1.5 -apple-system, system-ui, sans-serif; }
      main { background:var(--card); border-radius:24px; padding:32px; max-width:380px; display:flex; flex-direction:column; gap:16px; }
      h1 { margin:0; font-size:30px; letter-spacing:-0.02em; } p { margin:0; color:var(--muted); }
      button { align-self:flex-start; border:0; border-radius:999px; padding:12px 20px; font:inherit; font-weight:600;
               background:var(--ink); color:var(--bg); cursor:pointer; }
    </style></head><body><main><h1>\(title)</h1><p>\(text)</p><button onclick="\(action)">\(button)</button></main></body></html>
    """
    view.loadHTMLString(html, baseURL: Config.baseURL)
  }
}

extension Data {
  var base64URL: String {
    base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
  }
}
