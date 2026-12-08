import Foundation

/// オフライン閲覧用のローカル JSON キャッシュ。
public final class LocalCache: @unchecked Sendable {
    private let baseURL: URL
    private let fileManager: FileManager
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    public init(directoryURL: URL? = nil, fileManager: FileManager = .default) {
        self.fileManager = fileManager
        if let directoryURL {
            self.baseURL = directoryURL
        } else {
            let caches = fileManager.urls(for: .cachesDirectory, in: .userDomainMask).first
                ?? URL(fileURLWithPath: NSTemporaryDirectory())
            self.baseURL = caches.appendingPathComponent("LeaderAppCache", isDirectory: true)
        }
        try? fileManager.createDirectory(at: self.baseURL, withIntermediateDirectories: true)
    }

    public func save<T: Encodable>(_ value: T, forKey key: String) {
        let url = fileURL(forKey: key)
        if let data = try? encoder.encode(value) {
            try? data.write(to: url, options: .atomic)
        }
    }

    public func load<T: Decodable>(_ type: T.Type, forKey key: String) -> T? {
        let url = fileURL(forKey: key)
        guard let data = try? Data(contentsOf: url) else { return nil }
        return try? decoder.decode(type, from: data)
    }

    public func clearAll() {
        try? fileManager.removeItem(at: baseURL)
        try? fileManager.createDirectory(at: baseURL, withIntermediateDirectories: true)
    }

    private func fileURL(forKey key: String) -> URL {
        let safe = key.replacingOccurrences(of: "[^a-zA-Z0-9_-]", with: "_", options: .regularExpression)
        return baseURL.appendingPathComponent("\(safe).json")
    }
}
