import Carbon
import Foundation

// Systemweites Tastenkürzel (auch wenn eine andere App vorne ist). Braucht keine Bedienungshilfen-Freigabe.
final class GlobalHotkey {
  private var ref: EventHotKeyRef?
  private var handler: EventHandlerRef?
  private let action: () -> Void

  init?(keyCode: UInt32, controlOption: Bool, action: @escaping () -> Void) {
    self.action = action
    var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
    let me = Unmanaged.passUnretained(self).toOpaque()
    let status = InstallEventHandler(GetApplicationEventTarget(), { _, _, user in
      guard let user else { return noErr }
      let hk = Unmanaged<GlobalHotkey>.fromOpaque(user).takeUnretainedValue()
      DispatchQueue.main.async { hk.action() }
      return noErr
    }, 1, &spec, me, &handler)
    guard status == noErr else { return nil }
    let mods = UInt32(controlOption ? (controlKey | optionKey) : cmdKey)
    let id = EventHotKeyID(signature: OSType(0x464F_5344) /* FOSD */, id: 1)
    guard RegisterEventHotKey(keyCode, mods, id, GetApplicationEventTarget(), 0, &ref) == noErr else { return nil }
  }

  deinit {
    if let ref { UnregisterEventHotKey(ref) }
    if let handler { RemoveEventHandler(handler) }
  }
}
