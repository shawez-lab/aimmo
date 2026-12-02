#if DEBUG && targetEnvironment(simulator)
import UIKit

// Parcours natif isolé sur le simulateur neuf du lanceur. Le marqueur précède toute valeur d'essai.
final class AimmoKeychainProbe: UIViewController {
    private enum Marker: Equatable { case absent, present, unreadable }
    private let stage: String
    private static var markerURL: URL? {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
            .appendingPathComponent("aimmo-keychain-probe-active")
    }
    private static func marker() -> Marker {
        guard let url = markerURL else { return .unreadable }
        do { return try Data(contentsOf: url) == Data([1]) ? .present : .unreadable }
        catch let error as NSError {
            return error.domain == NSCocoaErrorDomain && [NSFileNoSuchFileError, NSFileReadNoSuchFileError].contains(error.code) ? .absent : .unreadable
        }
    }
    static func controllerIfNeeded() -> UIViewController? {
        let prefix = "--aimmo-keychain-probe="
        let argument = ProcessInfo.processInfo.arguments.first { $0.hasPrefix(prefix) }
        if argument == nil && marker() == .absent { return nil }
        return AimmoKeychainProbe(stage: argument.map { String($0.dropFirst(prefix.count)) } ?? "recover")
    }
    private init(stage: String) { self.stage = stage; super.init(nibName: nil, bundle: nil) }
    required init?(coder: NSCoder) { fatalError("init non utilisé") }
    private func failure() -> NSError { NSError(domain: "coffre_essai_refuse", code: 1) }
    private func arm() throws {
        guard let url = Self.markerURL else { throw failure() }
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data([1]).write(to: url, options: [.atomic, .completeFileProtection])
    }
    private func disarm() throws {
        guard let url = Self.markerURL else { throw failure() }
        try FileManager.default.removeItem(at: url)
    }
    private func expectedPair() throws -> [String: Any] {
        let env = ProcessInfo.processInfo.environment
        guard let primary = env["AIMMO_PROBE_PRIMARY"], let management = env["AIMMO_PROBE_MANAGEMENT"], primary != management,
              primary.count >= 32, management.count >= 32 else { throw failure() }
        return ["primary": primary, "management": management]
    }
    private func same(_ actual: [String: Any], _ expected: [String: Any]) -> Bool {
        actual["initialized"] as? Bool == true && actual["primary"] as? String == expected["primary"] as? String && actual["management"] as? String == expected["management"] as? String
    }
    private func empty(_ actual: [String: Any]) -> Bool {
        actual["initialized"] as? Bool == true && actual["primary"] is NSNull && actual["management"] is NSNull
    }
    private func execute() throws {
        if Self.marker() == .unreadable {
            // Une relance ordinaire ne remplace jamais un marqueur refusé. Seul le nettoyage explicite
            // peut tenter la purge, en gardant ce marqueur en place jusqu’à sa confirmation.
            guard stage == "erase" else { throw failure() }
        } else {
            try arm()
        }
        let store = AimmoSessionStore()
        switch stage {
        case "write":
            let pair = try expectedPair()
            try store.write(pair)
            guard same(try store.read(), pair) else { throw failure() }
            try store.verifyProbeAttributes()
        case "read":
            guard same(try store.read(), try expectedPair()) else { throw failure() }
            try store.verifyProbeAttributes()
        case "corrupt":
            try store.corruptProbeRecord()
            var refused = false
            do { _ = try store.read() } catch { refused = true }
            guard refused else { throw failure() }
        case "corrupt-marker":
            guard let url = Self.markerURL else { throw failure() }
            try Data([0]).write(to: url, options: [.atomic, .completeFileProtection])
        case "erase", "recover":
            if ProcessInfo.processInfo.environment["AIMMO_PROBE_REFUSE_KEYCHAIN"] == "1" {
                try store.refuseProbeUpdate()
            }
            try store.write(["primary": NSNull(), "management": NSNull()])
            guard empty(try store.read()) else { throw failure() }
            try store.verifyProbeAttributes()
            try disarm()
        case "empty":
            guard empty(try store.read()) else { throw failure() }
            try store.verifyProbeAttributes()
            try disarm()
        default: throw failure()
        }
    }
    override func loadView() {
        let root = UIView()
        root.backgroundColor = .systemBackground
        let state = UILabel()
        state.accessibilityIdentifier = "aimmo-keychain-probe-state"
        state.isAccessibilityElement = true
        do { try execute(); state.text = stage + ":ok" } catch { state.text = "échec" }
        state.translatesAutoresizingMaskIntoConstraints = false
        root.addSubview(state)
        NSLayoutConstraint.activate([state.centerXAnchor.constraint(equalTo: root.centerXAnchor), state.centerYAnchor.constraint(equalTo: root.centerYAnchor)])
        view = root
    }
}
#endif
