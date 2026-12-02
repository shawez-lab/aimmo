import UIKit
import Capacitor
import Security

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = AimmoBridgeViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}


final class AimmoBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(AimmoSessionPlugin())
    }
}

// Un seul item Keychain contient les deux accès ; jamais UserDefaults ni un fichier en clair.
final class AimmoSessionStore {
    private static let lock = NSLock()
    private static let launch = UUID().uuidString
    private let service = "fr.aimmo.agent.session.v1"
    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
         kSecAttrAccount as String: "session", kSecAttrSynchronizable as String: false]
    }
    private func failure() -> NSError { NSError(domain: "connexion_indisponible", code: 1) }
    private func installed() throws {
        let manager = FileManager.default
        let directory = try manager.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let marker = directory.appendingPathComponent("session-installed")
        if !manager.fileExists(atPath: marker.path) {
            let status = SecItemDelete(query as CFDictionary)
            guard status == errSecSuccess || status == errSecItemNotFound else { throw failure() }
            try Data([1]).write(to: marker, options: [.atomic, .completeFileProtection])
        }
    }
    private func pair(_ values: [String: Any]) throws -> [String: Any] {
        var result: [String: Any] = [:]
        for slot in ["primary", "management"] {
            guard let value = values[slot] else { throw failure() }
            if value is NSNull { result[slot] = NSNull(); continue }
            guard let text = value as? String, text.count >= 32, text.count <= 4096,
                  !text.unicodeScalars.contains(where: { $0.value < 32 || $0.value == 127 }) else { throw failure() }
            result[slot] = text
        }
        return result
    }
    func read() throws -> [String: Any] {
        Self.lock.lock(); defer { Self.lock.unlock() }
        try installed()
        var request = query
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &item)
        var result: [String: Any] = ["initialized": false, "primary": NSNull(), "management": NSNull(), "launchId": Self.launch]
        if status == errSecItemNotFound { return result }
        guard status == errSecSuccess, let data = item as? Data,
              let object = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw failure() }
        for (slot, value) in try pair(object) { result[slot] = value }
        result["initialized"] = true
        return result
    }
    func write(_ values: [String: Any]) throws {
        Self.lock.lock(); defer { Self.lock.unlock() }
        try installed()
        let data = try JSONSerialization.data(withJSONObject: pair(values))
        let attributes: [String: Any] = [kSecValueData as String: data, kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        let status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound {
            var item = query
            for (key, value) in attributes { item[key] = value }
            guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { throw failure() }
        } else if status != errSecSuccess { throw failure() }
    }
}

@objc(AimmoSessionPlugin)
final class AimmoSessionPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "AimmoSessionPlugin"
    let jsName = "AimmoSession"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise), CAPPluginMethod(name: "write", returnType: CAPPluginReturnPromise)]
    private let store = AimmoSessionStore()
    @objc func read(_ call: CAPPluginCall) {
        do { call.resolve(try store.read()) } catch { call.reject("connexion_indisponible") }
    }
    @objc func write(_ call: CAPPluginCall) {
        guard let values = call.options as? [String: Any] else { call.reject("connexion_indisponible"); return }
        do { try store.write(values); call.resolve() } catch { call.reject("connexion_indisponible") }
    }
}
