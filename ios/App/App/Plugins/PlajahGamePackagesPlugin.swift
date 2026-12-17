import Foundation
import WebKit
import Capacitor

/// Phase 4A — iOS Native Game Packages Plugin (`PlajahGamePackages`) + `plajah-pkg://` WKURLSchemeHandler.
/// Mirrors Android's `PlajahGamePackagesPlugin.kt` and satisfies `NativePackageStorageBridge` in
/// `services/gamePackages/mobileNativePipeline.ts` so iPhone/iPad games load verified 32 MB B2 chunks
/// straight from local NVMe storage (Application Support/PlajahPackages/<gameId>) with zero web egress.
@objc(PlajahGamePackagesPlugin)
public class PlajahGamePackagesPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PlajahGamePackagesPlugin"
    public let jsName = "PlajahGamePackages"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getInstalledBundle", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listVerifiedChunks", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writeChunkBase64", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readChunkSliceBase64", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writeInstalledIndex", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearUpdates", returnType: CAPPluginReturnPromise),
    ]

    private let ioQueue = DispatchQueue(label: "com.plajah.gamepackages.io", qos: .userInitiated)

    static func safeId(_ raw: String) -> String {
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "._-"))
        return raw.unicodeScalars.map { allowed.contains($0) ? Character($0) : "_" }.reduce("") { $0 + String($1) }
    }

    static func gameRootUrl(gameId: String) -> URL {
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let root = appSupport
            .appendingPathComponent("PlajahPackages", isDirectory: true)
            .appendingPathComponent(safeId(gameId), isDirectory: true)
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        // Exclude cached HQ game packages from iCloud backup per Apple App Store guideline 2.23
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var mutableRoot = root
        try? mutableRoot.setResourceValues(values)
        return root
    }

    @objc func getInstalledBundle(_ call: CAPPluginCall) {
        guard let gameId = call.getString("gameId") else { call.reject("gameId required"); return }
        ioQueue.async {
            let root = Self.gameRootUrl(gameId: gameId)
            let indexUrl = root.appendingPathComponent("index.json")
            var installed = false
            var version = ""
            var build = 0
            var groups: [String] = []
            if let data = try? Data(contentsOf: indexUrl),
               let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                installed = true
                version = obj["version"] as? String ?? ""
                build = obj["build"] as? Int ?? 0
                groups = obj["groups"] as? [String] ?? []
            }
            let diskBytes = Self.directorySize(url: root)
            call.resolve([
                "gameId": gameId,
                "bundledInApk": false,
                "installedUpdate": installed,
                "installedVersion": version,
                "installedBuild": build,
                "installedGroups": groups,
                "diskBytes": diskBytes,
                "activeSource": installed ? "local-ios-package" : "web",
                "localBaseUrl": installed ? "plajah-pkg://local/\(Self.safeId(gameId))/" : "",
            ])
        }
    }

    @objc func listVerifiedChunks(_ call: CAPPluginCall) {
        guard let gameId = call.getString("gameId") else { call.reject("gameId required"); return }
        ioQueue.async {
            let chunksDir = Self.gameRootUrl(gameId: gameId).appendingPathComponent("chunks", isDirectory: true)
            let files = (try? FileManager.default.contentsOfDirectory(at: chunksDir, includingPropertiesForKeys: nil)) ?? []
            let chunks = files
                .filter { $0.pathExtension == "bin" }
                .map { "sha256:" + $0.deletingPathExtension().lastPathComponent }
            call.resolve(["chunks": chunks])
        }
    }

    @objc func writeChunkBase64(_ call: CAPPluginCall) {
        guard let gameId = call.getString("gameId"),
              let chunkId = call.getString("chunkId"),
              let base64 = call.getString("base64"),
              let data = Data(base64Encoded: base64) else {
            call.reject("gameId, chunkId, and valid base64 required")
            return
        }
        let hex = chunkId.replacingOccurrences(of: "sha256:", with: "")
        guard hex.count == 64 else { call.reject("Invalid sha256 chunkId"); return }

        ioQueue.async {
            do {
                let chunksDir = Self.gameRootUrl(gameId: gameId).appendingPathComponent("chunks", isDirectory: true)
                try FileManager.default.createDirectory(at: chunksDir, withIntermediateDirectories: true)
                let dest = chunksDir.appendingPathComponent("\(hex).bin")
                try data.write(to: dest, options: .atomic)
                call.resolve(["ok": true, "bytes": data.count])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    @objc func readChunkSliceBase64(_ call: CAPPluginCall) {
        guard let gameId = call.getString("gameId"),
              let chunkId = call.getString("chunkId") else {
            call.reject("gameId and chunkId required")
            return
        }
        let offset = call.getInt("offset") ?? 0
        let length = call.getInt("length") ?? 0
        let hex = chunkId.replacingOccurrences(of: "sha256:", with: "")

        ioQueue.async {
            let fileUrl = Self.gameRootUrl(gameId: gameId)
                .appendingPathComponent("chunks", isDirectory: true)
                .appendingPathComponent("\(hex).bin")
            guard offset >= 0, length > 0, let handle = try? FileHandle(forReadingFrom: fileUrl) else {
                call.resolve(["base64": ""])
                return
            }
            defer { try? handle.close() }
            do {
                try handle.seek(toOffset: UInt64(offset))
                let slice = handle.readData(ofLength: length)
                call.resolve(["base64": slice.base64EncodedString()])
            } catch {
                call.resolve(["base64": ""])
            }
        }
    }

    @objc func writeInstalledIndex(_ call: CAPPluginCall) {
        guard let gameId = call.getString("gameId"),
              let indexJson = call.getString("indexJson"),
              let data = indexJson.data(using: .utf8) else {
            call.reject("gameId and indexJson required")
            return
        }
        ioQueue.async {
            do {
                let root = Self.gameRootUrl(gameId: gameId)
                try data.write(to: root.appendingPathComponent("index.json"), options: .atomic)
                let localBase = "plajah-pkg://local/\(Self.safeId(gameId))/"
                call.resolve(["ok": true, "localBaseUrl": localBase])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    @objc func clearUpdates(_ call: CAPPluginCall) {
        guard let gameId = call.getString("gameId") else { call.reject("gameId required"); return }
        ioQueue.async {
            let root = Self.gameRootUrl(gameId: gameId)
            try? FileManager.default.removeItem(at: root)
            call.resolve(["ok": true])
        }
    }

    private static func directorySize(url: URL) -> Int64 {
        guard let enumerator = FileManager.default.enumerator(at: url, includingPropertiesForKeys: [.fileSizeKey]) else {
            return 0
        }
        var total: Int64 = 0
        for case let fileUrl as URL in enumerator {
            if let size = try? fileUrl.resourceValues(forKeys: [.fileSizeKey]).fileSize {
                total += Int64(size)
            }
        }
        return total
    }
}

/// Custom WKURLSchemeHandler serving verified local HQ game assets at `plajah-pkg://local/<gameId>/<relPath>`.
final class PlajahPackageSchemeHandler: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(NSError(domain: "PlajahPkg", code: 400))
            return
        }
        let comps = url.pathComponents.filter { $0 != "/" }
        guard comps.count >= 2 else {
            urlSchemeTask.didFailWithError(NSError(domain: "PlajahPkg", code: 404))
            return
        }
        let gameId = PlajahGamePackagesPlugin.safeId(comps[0])
        let relPath = comps.dropFirst().joined(separator: "/")
        if relPath.contains("..") {
            urlSchemeTask.didFailWithError(NSError(domain: "PlajahPkg", code: 403))
            return
        }
        let root = PlajahGamePackagesPlugin.gameRootUrl(gameId: gameId)
        let fileUrl = root.appendingPathComponent(relPath).standardizedFileURL
        guard fileUrl.path.hasPrefix(root.standardizedFileURL.path),
              let data = try? Data(contentsOf: fileUrl) else {
            urlSchemeTask.didFailWithError(NSError(domain: "PlajahPkg", code: 404))
            return
        }
        let mime = Self.mimeType(for: fileUrl.pathExtension)
        let response = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: [
                "Content-Type": mime,
                "Content-Length": "\(data.count)",
                "Access-Control-Allow-Origin": "*",
                "Cache-Control": "public, max-age=31536000, immutable",
            ])!
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    private static func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "ktx2": return "image/ktx2"
        case "webp": return "image/webp"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "glb": return "model/gltf-binary"
        case "gltf": return "model/gltf+json"
        case "json": return "application/json"
        case "mp3": return "audio/mpeg"
        case "ogg": return "audio/ogg"
        case "wav": return "audio/wav"
        default: return "application/octet-stream"
        }
    }
}
