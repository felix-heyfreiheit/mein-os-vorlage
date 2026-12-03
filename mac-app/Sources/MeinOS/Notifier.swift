import AppKit
import UserNotifications

// Mac-Mitteilungen. Web-Push kommt in der eingebetteten Ansicht nicht an, deshalb fragt die App jede Minute
// beim Server nach (GET /api/app/notifications?after=<nummer>). Der Abruf läuft über die Seite selbst
// (fetch in der WebKit-Ansicht), damit die Anmeldung automatisch mitkommt.
// Gleiche Kennung (tag) ersetzt eine ältere Mitteilung, wie beim Web-Push.
final class Notifier: NSObject, UNUserNotificationCenterDelegate {
  private let web: WebController
  private let onOpen: (String) -> Void
  private var timer: Timer?
  private let lastKey = "notificationsLast"

  init(web: WebController, onOpen: @escaping (String) -> Void) {
    self.web = web
    self.onOpen = onOpen
    super.init()
  }

  func start() {
    let center = UNUserNotificationCenter.current()
    center.delegate = self
    center.requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
    DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in self?.poll() }
    timer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in self?.poll() }
    // Nach dem Aufwachen sofort nachsehen
    NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
      DispatchQueue.main.asyncAfter(deadline: .now() + 5) { self?.poll() }
    }
  }

  func poll() {
    let last = UserDefaults.standard.object(forKey: lastKey) as? Int
    let query = last.map { "?after=\($0)" } ?? ""
    let js = """
    try {
      const r = await fetch('/api/app/notifications\(query)', { cache: 'no-store', credentials: 'same-origin' });
      if (!r.ok) return null;
      return await r.text();
    } catch (e) { return null; }
    """
    web.view.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { [weak self] result in
      guard let self, case .success(let value) = result, let text = value as? String, let data = text.data(using: .utf8),
            let feed = try? JSONDecoder().decode(Feed.self, from: data) else { return }
      for item in feed.items { self.show(item) }
      UserDefaults.standard.set(max(feed.last, feed.items.last?.id ?? 0), forKey: self.lastKey)
    }
  }

  private struct Item: Decodable { let id: Int; let title: String; let body: String; let url: String; let tag: String }
  private struct Feed: Decodable { let items: [Item]; let last: Int }

  private func show(_ item: Item) {
    let content = UNMutableNotificationContent()
    content.title = item.title
    content.body = item.body
    content.sound = .default
    content.threadIdentifier = item.tag
    content.userInfo = ["url": item.url]
    let request = UNNotificationRequest(identifier: "meinos-\(item.tag)", content: content, trigger: nil)
    UNUserNotificationCenter.current().add(request)
  }

  // Auch zeigen, wenn die App gerade vorne ist
  func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                              withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
    completionHandler([.banner, .list, .sound])
  }

  // Klick auf die Mitteilung: passende Seite öffnen
  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                              withCompletionHandler completionHandler: @escaping () -> Void) {
    let url = response.notification.request.content.userInfo["url"] as? String ?? "/"
    DispatchQueue.main.async { self.onOpen(url.hasPrefix("/") ? url : "/") }
    completionHandler()
  }
}
