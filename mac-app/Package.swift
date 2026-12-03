// swift-tools-version:5.9
import PackageDescription

// Mac-App: schlanke Hülle um die Web-App (Adresse in mac.conf).
// Gebaut ohne Xcode mit den Command Line Tools: scripts/build.sh
let package = Package(
  name: "MeinOS",
  platforms: [.macOS(.v14)],
  targets: [
    .executableTarget(
      name: "MeinOS",
      path: "Sources/MeinOS",
      linkerSettings: [.linkedFramework("WebKit"), .linkedFramework("AuthenticationServices"), .linkedFramework("Carbon"), .linkedFramework("UserNotifications"), .linkedFramework("ServiceManagement"), .linkedFramework("LocalAuthentication")]
    ),
  ],
  swiftLanguageVersions: [.v5]
)
