// Gesperrte Notizen: Form der Schlüssel-Einstellungen (app_settings.notiz_schloss), für Server und Browser.
//
// Ein zufälliger Notizschlüssel (AES-256-GCM) verschlüsselt alle gesperrten Notizen. Er liegt nie im Klartext
// auf dem Server, nur verpackt:
//   pw        mit einem Schlüssel aus deinem Passwort (PBKDF2-SHA256)
//   passkeys  je Passkey mit dem Geheimnis aus der PRF-Erweiterung (Touch ID / Face ID)
// Wer an die Datenbank kommt (auch Claude per Server-Zugang), sieht nur Zufallsdaten.

export const LOCK_SETTING = "notiz_schloss";

export type LockPasskey = { credId: string; wrapped: string; label: string; createdAt: string };

export type LockConfig = {
  v: 1;
  keyId: string;
  pw: { salt: string; iter: number; wrapped: string };
  hint: string;
  passkeys: LockPasskey[];
};

const b64 = (v: unknown, max = 400) => typeof v === "string" && v.length > 0 && v.length <= max && /^[A-Za-z0-9_-]+$/.test(v);

export function isLockConfig(c: unknown): c is LockConfig {
  if (!c || typeof c !== "object") return false;
  const x = c as LockConfig;
  return (
    x.v === 1 &&
    b64(x.keyId, 64) &&
    !!x.pw &&
    b64(x.pw.salt) &&
    b64(x.pw.wrapped) &&
    Number.isInteger(x.pw.iter) &&
    x.pw.iter >= 100000 &&
    x.pw.iter <= 5000000 &&
    typeof x.hint === "string" &&
    x.hint.length <= 200 &&
    Array.isArray(x.passkeys) &&
    x.passkeys.length <= 20 &&
    x.passkeys.every((p) => b64(p.credId, 1400) && b64(p.wrapped) && typeof p.label === "string" && p.label.length <= 80 && typeof p.createdAt === "string")
  );
}
