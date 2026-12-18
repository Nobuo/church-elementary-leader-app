// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "LeaderMCPCore",
    platforms: [
        .iOS(.v17),
        .watchOS(.v10),
        .macOS(.v14)
    ],
    products: [
        .library(
            name: "LeaderMCPCore",
            targets: ["LeaderMCPCore"]
        )
    ],
    targets: [
        .target(
            name: "LeaderMCPCore"
        ),
        .testTarget(
            name: "LeaderMCPCoreTests",
            dependencies: ["LeaderMCPCore"]
        )
    ]
)
