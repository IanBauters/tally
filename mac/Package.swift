// swift-tools-version:5.9
import PackageDescription
let package = Package(name: "TallyScan", platforms: [.macOS(.v14)], targets: [.executableTarget(name: "TallyScan", path: "Sources/TallyScan")])
