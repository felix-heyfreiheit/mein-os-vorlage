import AppKit

// Das eine Hauptfenster. Größe und Position merkt sich macOS über den Autosave-Namen.
final class MainWindow: NSObject, NSWindowDelegate {
  let web = WebController()
  private let window: NSWindow

  override init() {
    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1360, height: 880),
      styleMask: [.titled, .closable, .miniaturizable, .resizable],
      backing: .buffered,
      defer: false
    )
    super.init()
    window.title = Config.appName
    // Titelleiste ohne eigene Farbe: Sie übernimmt den Hintergrund der Seite (siehe WebController, „theme“)
    window.titlebarAppearsTransparent = true
    window.titleVisibility = .hidden
    window.backgroundColor = NSColor(red: 0x0c / 255, green: 0x0c / 255, blue: 0x0d / 255, alpha: 1)
    window.appearance = NSAppearance(named: .darkAqua)
    window.minSize = NSSize(width: 760, height: 560)
    window.isReleasedWhenClosed = false
    window.tabbingMode = .disallowed
    window.contentView = web.view
    window.delegate = self
    if !window.setFrameUsingName("MeinOSMain") { window.center() }
    window.setFrameAutosaveName("MeinOSMain")
    web.window = window
    web.start()
  }

  // Nach jedem Größen- oder Bildschirmwechsel prüfen, ob die Seite die richtige Größe kennt (siehe fixViewportIfStale)
  func windowDidEnterFullScreen(_ notification: Notification) {
    web.fixViewportIfStale()
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in self?.web.fixViewportIfStale() }
  }
  func windowDidExitFullScreen(_ notification: Notification) { web.fixViewportIfStale() }
  func windowDidChangeScreen(_ notification: Notification) { web.fixViewportIfStale() }
  func windowDidEndLiveResize(_ notification: Notification) { web.fixViewportIfStale() }
  func windowDidBecomeKey(_ notification: Notification) { web.fixViewportIfStale() }

  func show() {
    window.makeKeyAndOrderFront(nil)
  }
}
