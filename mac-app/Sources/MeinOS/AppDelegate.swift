import AppKit
import ServiceManagement

final class AppDelegate: NSObject, NSApplicationDelegate {
  private var main: MainWindow!
  private let updater = Updater()
  private var hotkey: GlobalHotkey?
  private var notifier: Notifier!
  private var loginItem: NSMenuItem!

  func applicationDidFinishLaunching(_ notification: Notification) {
    NSApp.mainMenu = buildMenu()
    main = MainWindow()
    main.show()
    NSApp.activate(ignoringOtherApps: true)

    // Braindump von überall: Control + Option + D
    hotkey = GlobalHotkey(keyCode: 2 /* D */, controlOption: true) { [weak self] in
      self?.main.show()
      NSApp.activate(ignoringOtherApps: true)
      self?.main.web.openBraindump()
    }

    notifier = Notifier(web: main.web) { [weak self] path in
      self?.main.show()
      NSApp.activate(ignoringOtherApps: true)
      self?.main.web.open(path: path)
    }
    notifier.start()

    updater.startAutomaticChecks()
  }

  // Klick aufs Dock-Symbol bei geschlossenem Fenster: wieder zeigen
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
    if !flag { main.show() }
    return true
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

  // ---------- Menü ----------

  private func buildMenu() -> NSMenu {
    let bar = NSMenu()

    let appMenu = NSMenu()
    appMenu.addItem(withTitle: "Über \(Config.appName)", action: #selector(about), keyEquivalent: "").target = self
    appMenu.addItem(withTitle: "Nach Updates suchen …", action: #selector(checkUpdates), keyEquivalent: "").target = self
    loginItem = appMenu.addItem(withTitle: "Beim Anmelden öffnen", action: #selector(toggleLoginItem), keyEquivalent: "")
    loginItem.target = self
    loginItem.state = SMAppService.mainApp.status == .enabled ? .on : .off
    appMenu.addItem(.separator())
    appMenu.addItem(withTitle: "\(Config.appName) ausblenden", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    let others = appMenu.addItem(withTitle: "Andere ausblenden", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
    others.keyEquivalentModifierMask = [.command, .option]
    appMenu.addItem(.separator())
    appMenu.addItem(withTitle: "\(Config.appName) beenden", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    bar.addItem(submenu: appMenu, title: Config.appName)

    let edit = NSMenu(title: "Bearbeiten")
    edit.addItem(withTitle: "Widerrufen", action: Selector(("undo:")), keyEquivalent: "z")
    let redo = edit.addItem(withTitle: "Wiederholen", action: Selector(("redo:")), keyEquivalent: "z")
    redo.keyEquivalentModifierMask = [.command, .shift]
    edit.addItem(.separator())
    edit.addItem(withTitle: "Ausschneiden", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
    edit.addItem(withTitle: "Kopieren", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    edit.addItem(withTitle: "Einsetzen", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    edit.addItem(withTitle: "Alles auswählen", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
    bar.addItem(submenu: edit, title: "Bearbeiten")

    let view = NSMenu(title: "Ansicht")
    view.addItem(withTitle: "Neu laden", action: #selector(reload), keyEquivalent: "r").target = self
    view.addItem(withTitle: "Zurück", action: #selector(goBack), keyEquivalent: "[").target = self
    view.addItem(withTitle: "Vorwärts", action: #selector(goForward), keyEquivalent: "]").target = self
    view.addItem(.separator())
    view.addItem(withTitle: "Größer", action: #selector(zoomIn), keyEquivalent: "+").target = self
    view.addItem(withTitle: "Kleiner", action: #selector(zoomOut), keyEquivalent: "-").target = self
    view.addItem(withTitle: "Originalgröße", action: #selector(zoomReset), keyEquivalent: "0").target = self
    bar.addItem(submenu: view, title: "Ansicht")

    let go = NSMenu(title: "Gehe zu")
    for (title, path, key) in [("Home", "/", "1"), ("Entscheidungen", "/inbox", "2"), ("Tasks", "/tasks", "3"), ("Projekte", "/projekte", "4"),
                               ("Kalender", "/kalender", "5"), ("Notizen", "/notizen", "6"), ("Journal", "/journal", "7"), ("Ziele", "/ziele", "8")] {
      let item = go.addItem(withTitle: title, action: #selector(goTo(_:)), keyEquivalent: key)
      item.target = self
      item.representedObject = path
    }
    go.addItem(.separator())
    let bd = go.addItem(withTitle: "Braindump (überall: ⌃⌥D)", action: #selector(braindump), keyEquivalent: "d")
    bd.target = self
    bar.addItem(submenu: go, title: "Gehe zu")

    let window = NSMenu(title: "Fenster")
    window.addItem(withTitle: "Minimieren", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    window.addItem(withTitle: "Zoomen", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
    window.addItem(withTitle: "Fenster schließen", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    bar.addItem(submenu: window, title: "Fenster")
    NSApp.windowsMenu = window

    return bar
  }

  @objc private func about() {
    NSApp.orderFrontStandardAboutPanel(options: [.applicationName: Config.appName, .version: "\(Config.version) (\(Config.build))"])
  }
  @objc private func checkUpdates() { updater.check(userInitiated: true) }

  // Mit dem Mac starten, damit keine Mitteilung verloren geht
  @objc private func toggleLoginItem() {
    do {
      if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() } else { try SMAppService.mainApp.register() }
    } catch {
      let a = NSAlert()
      a.messageText = "Ging gerade nicht"
      a.informativeText = "Du kannst \(Config.appName) auch in den Systemeinstellungen unter Allgemein, Anmeldeobjekte eintragen."
      a.runModal()
    }
    loginItem.state = SMAppService.mainApp.status == .enabled ? .on : .off
  }
  @objc private func reload() { main.web.view.reload() }
  @objc private func goBack() { main.web.view.goBack() }
  @objc private func goForward() { main.web.view.goForward() }
  @objc private func zoomIn() { main.web.view.pageZoom = min(main.web.view.pageZoom + 0.1, 2) }
  @objc private func zoomOut() { main.web.view.pageZoom = max(main.web.view.pageZoom - 0.1, 0.6) }
  @objc private func zoomReset() { main.web.view.pageZoom = 1 }
  @objc private func goTo(_ sender: NSMenuItem) {
    guard let path = sender.representedObject as? String else { return }
    main.show()
    main.web.open(path: path)
  }
  @objc private func braindump() { main.web.openBraindump() }
}

extension NSMenu {
  func addItem(submenu: NSMenu, title: String) {
    let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
    item.submenu = submenu
    submenu.title = title
    addItem(item)
  }
}
