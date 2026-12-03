// Werkzeug für den Update-Schlüssel (Ed25519, CryptoKit). Der geheime Schlüssel kommt immer über stdin,
// nie als Argument, und liegt nur im Schlüsselbund (Eintrag „mein-os-mac-update-key“).
//   swift scripts/updatekey.swift new            → neuen Schlüssel: Zeile 1 geheim, Zeile 2 öffentlich
//   swift scripts/updatekey.swift sign <datei>   → Signatur (base64) der Datei, geheimer Schlüssel auf stdin
import CryptoKit
import Foundation

let args = CommandLine.arguments
func readSecret() -> Curve25519.Signing.PrivateKey {
  let line = readLine(strippingNewline: true) ?? ""
  guard let d = Data(base64Encoded: line), let k = try? Curve25519.Signing.PrivateKey(rawRepresentation: d) else {
    FileHandle.standardError.write("Kein gültiger Schlüssel auf stdin\n".data(using: .utf8)!)
    exit(1)
  }
  return k
}
switch args.count > 1 ? args[1] : "" {
case "new":
  let k = Curve25519.Signing.PrivateKey()
  print(k.rawRepresentation.base64EncodedString())
  print(k.publicKey.rawRepresentation.base64EncodedString())
case "sign" where args.count > 2:
  let k = readSecret()
  let data = try Data(contentsOf: URL(fileURLWithPath: args[2]))
  print(try k.signature(for: data).base64EncodedString())
default:
  FileHandle.standardError.write("Aufruf: new | sign <datei>\n".data(using: .utf8)!)
  exit(2)
}
