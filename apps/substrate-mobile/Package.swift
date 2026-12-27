// swift-tools-version: 6.0

import PackageDescription

let package = Package(
    name: "SubstrateMobile",
    platforms: [
        .macOS(.v14),
        .iOS(.v17)
    ],
    products: [
        .library(name: "SubstrateTunnelKit", targets: ["SubstrateTunnelKit"]),
        .library(name: "SubstrateMobileUI", targets: ["SubstrateMobileUI"]),
        .executable(name: "substrate-tunnel-daemon", targets: ["SubstrateTunnelDaemon"])
    ],
    targets: [
        .target(
            name: "SubstrateTunnelKit",
            path: "Sources/SubstrateTunnelKit"
        ),
        .target(
            name: "SubstrateMobileUI",
            dependencies: ["SubstrateTunnelKit"],
            path: "Sources/SubstrateMobileUI"
        ),
        .executableTarget(
            name: "SubstrateTunnelDaemon",
            dependencies: ["SubstrateTunnelKit"],
            path: "Sources/SubstrateTunnelDaemon",
            exclude: ["README.md"]
        ),
        .testTarget(
            name: "SubstrateDaemonTests",
            dependencies: ["SubstrateTunnelKit", "SubstrateTunnelDaemon"]
        ),
        .testTarget(
            name: "SubstrateTunnelKitTests",
            dependencies: ["SubstrateTunnelKit", "SubstrateMobileUI"],
            path: "Tests/SubstrateTunnelKitTests"
        )
    ]
)
