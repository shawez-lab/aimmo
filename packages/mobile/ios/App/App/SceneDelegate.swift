import UIKit
import Capacitor
import Security
import WebKit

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
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        #if DEBUG && targetEnvironment(simulator)
        if ProcessInfo.processInfo.arguments.contains("--aimmo-startup-budget"), let webView = webView {
            AimmoStartupProbe.record(webView)
        }
        #endif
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

#if DEBUG && targetEnvironment(simulator)
// Aucune installation sur téléphone réel ni dans Release. Aucun corps de donnée ou accès n’est lu.
@MainActor
private enum AimmoStartupProbe {
    static func record(_ webView: WKWebView, attempt: Int = 0) {
        if webView.accessibilityIdentifier == "aimmo-startup-recorded" { return }
        guard attempt < 120 else { webView.accessibilityIdentifier = "aimmo-startup-failed"; return }
        guard let url = webView.url, url.scheme == "capacitor", url.host == "localhost", url.path.hasPrefix("/app/"), !webView.isLoading else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak webView] in
                if let webView = webView { record(webView, attempt: attempt + 1) }
            }
            return
        }
        let scripts = webView.configuration.userContentController.userScripts.map { ["kind": "wkUserScript", "source": $0.source] }
        let script = #"""
        // NAT06_PROBE_BEGIN
        const required = ['/app/', '/app/app.css', '/app/app.js', '/app/native.css', '/app/native.js'];
        if (location.hostname !== 'localhost' || location.protocol !== 'capacitor:') throw new Error('Origine de mesure refusée');
        if (document.readyState !== 'complete') await new Promise((resolve) => addEventListener('load', resolve, { once: true }));
        if (!globalThis.AIMMO_NATIVE_AUTH || !globalThis.AIMMO_NATIVE_READY) throw new Error('Pont absent');
        await Promise.race([globalThis.AIMMO_NATIVE_READY, new Promise((_, reject) => setTimeout(() => reject(new Error('Pont absent')), 15000))]);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const requested = ['/app/'];
        for (const entry of performance.getEntriesByType('resource')) {
          const url = new URL(entry.name, location.href);
          if ((url.pathname.startsWith('/v1/') || url.pathname.startsWith('/medias/')) && ['fetch', 'xmlhttprequest', 'img'].includes(entry.initiatorType)) continue;
          if (url.protocol !== location.protocol || url.host !== location.host || !url.pathname.startsWith('/app/') || url.search || url.hash) throw new Error('Ressource hors mesure');
          requested.push(url.pathname);
        }
        const paths = [...new Set([...required, ...requested])];
        if (paths.length > 128) throw new Error('Trop de ressources');
        const served = [];
        for (const path of paths) {
          if (!/^\/app\/(?:[A-Za-z0-9_-]+\/?)*(?:\.[A-Za-z0-9]+)?$/.test(path) || path.includes('..')) throw new Error('Chemin refusé');
          const response = await fetch(path, { cache: 'no-store', credentials: 'omit' });
          if (!response.ok) throw new Error('Ressource manquante');
          served.push({ path, source: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await response.arrayBuffer()) });
        }
        return { format: 1, platform: 'ios', scenario: 'connexion-sans-acces', served, requested, pluginNames: (globalThis.Capacitor.PluginHeaders || []).map((plugin) => plugin.name) };
        // NAT06_PROBE_END
        """#
        webView.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
            do {
                var value = try result.get() as? [String: Any]
                guard value != nil else { throw NSError(domain: "mesure_indisponible", code: 1) }
                value?["injected"] = scripts
                let data = try JSONSerialization.data(withJSONObject: value!)
                let cache = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
                try data.write(to: cache.appendingPathComponent("aimmo-startup-ios.json"), options: .atomic)
                webView.accessibilityIdentifier = "aimmo-startup-recorded"
            } catch {
                // Texte fixe de diagnostic, jamais la valeur de l’exception ou un corps de réponse.
                webView.accessibilityIdentifier = "aimmo-startup-failed"
            }
        }
    }
}
#endif
