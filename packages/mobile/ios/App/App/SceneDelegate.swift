import UIKit
import Capacitor
import Security
import WebKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        #if DEBUG && targetEnvironment(simulator)
        if let probe = AimmoKeychainProbe.controllerIfNeeded() {
            window?.rootViewController = probe
            window?.makeKeyAndVisible()
            return
        }
        #endif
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
    private static var active = Set<ObjectIdentifier>()
    private static let phases = Set(["url", "load", "ready", "collect", "fetch", "decode", "write"])
    private static let causes = Set(["pending", "ok", "timeout", "refused", "outside", "encoding", "javascript-exception", "result-type-unsupported"])
    // NAT06_NATIVE_CAUSE_BEGIN
    private static func nativeFailureCause(_ error: Error, phase: String) -> String {
        guard phase == "collect" else { return "refused" }
        let failure = error as NSError
        guard failure.domain == WKErrorDomain else { return "refused" }
        switch failure.code {
        case WKError.Code.javaScriptExceptionOccurred.rawValue: return "javascript-exception"
        case WKError.Code.javaScriptResultTypeIsUnsupported.rawValue: return "result-type-unsupported"
        default: return "refused"
        }
    }
    // NAT06_NATIVE_CAUSE_END
    private static func diagnostic(_ phase: String, _ cause: String) {
        guard phases.contains(phase), causes.contains(cause), phase == "collect" || (cause != "javascript-exception" && cause != "result-type-unsupported") else { return }
        do {
            let cache = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            let data = try JSONSerialization.data(withJSONObject: ["format": 1, "phase": phase, "cause": cause])
            try data.write(to: cache.appendingPathComponent("aimmo-startup-ios-diagnostic.json"), options: .atomic)
        } catch { /* L’absence de diagnostic sera un refus du collecteur hôte, jamais un faux succès. */ }
    }
    private static func pollDiagnostic(_ webView: WKWebView, attempt: Int = 0) {
        guard attempt < 120, !["aimmo-startup-recorded", "aimmo-startup-failed"].contains(webView.accessibilityIdentifier ?? "") else { return }
        webView.evaluateJavaScript("globalThis.__aimmoStartupDiagnostic ? {phase: globalThis.__aimmoStartupDiagnostic.phase, cause: globalThis.__aimmoStartupDiagnostic.cause} : null") { value, _ in
            guard !["aimmo-startup-recorded", "aimmo-startup-failed"].contains(webView.accessibilityIdentifier ?? "") else { return }
            if let state = value as? [String: Any], let phase = state["phase"] as? String, let cause = state["cause"] as? String { diagnostic(phase, cause) }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak webView] in
            if let webView = webView { pollDiagnostic(webView, attempt: attempt + 1) }
        }
    }
    static func record(_ webView: WKWebView, attempt: Int = 0, previous: String? = nil) {
        if webView.accessibilityIdentifier == "aimmo-startup-recorded" { return }
        guard !active.contains(ObjectIdentifier(webView)) else { return }
        let local = webView.url.map { $0.scheme == "capacitor" && $0.host == "localhost" && ($0.path == "/app" || $0.path.hasPrefix("/app/")) } ?? false
        let phase = !local ? "url" : (webView.isLoading ? "load" : "ready")
        if phase != previous { diagnostic(phase, "pending") }
        guard attempt < 120 else { diagnostic(phase, "timeout"); webView.accessibilityIdentifier = "aimmo-startup-failed"; return }
        guard phase == "ready" else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak webView] in
                if let webView = webView { record(webView, attempt: attempt + 1, previous: phase) }
            }
            return
        }
        active.insert(ObjectIdentifier(webView))
        let scripts = webView.configuration.userContentController.userScripts.map { ["kind": "wkUserScript", "source": $0.source] }
        let script = #"""
        // NAT06_PROBE_BEGIN
        const phases = new Set(['url', 'load', 'ready', 'collect', 'fetch', 'decode', 'write']);
        const causes = new Set(['pending', 'ok', 'timeout', 'refused', 'outside', 'encoding']);
        const mark = (phase, cause = 'pending') => { globalThis.__aimmoStartupDiagnostic = { format: 1, phase, cause }; };
        const refuse = (phase, cause) => { mark(phase, cause); throw new Error('Mesure refusée'); };
        try {
          const required = ['/app/', '/app/app.css', '/app/app.js', '/app/native.css', '/app/native.js'];
          mark('url');
          if (location.hostname !== 'localhost' || location.protocol !== 'capacitor:') refuse('url', 'outside');
          mark('load');
          if (document.readyState !== 'complete') await new Promise((resolve) => addEventListener('load', resolve, { once: true }));
          mark('ready');
          if (!globalThis.AIMMO_NATIVE_AUTH || !globalThis.AIMMO_NATIVE_READY) refuse('ready', 'refused');
          let readyTimer;
          try { await Promise.race([globalThis.AIMMO_NATIVE_READY, new Promise((_, reject) => { readyTimer = setTimeout(() => { mark('ready', 'timeout'); reject(new Error('Mesure refusée')); }, 15000); })]); }
          catch { if (globalThis.__aimmoStartupDiagnostic.cause !== 'timeout') mark('ready', 'refused'); throw new Error('Mesure refusée'); }
          finally { clearTimeout(readyTimer); }
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          mark('collect');
          const requested = ['/app/'];
          for (const entry of performance.getEntriesByType('resource')) {
            const url = new URL(entry.name, location.href);
            if ((url.pathname.startsWith('/v1/') || url.pathname.startsWith('/medias/')) && ['fetch', 'xmlhttprequest', 'img'].includes(entry.initiatorType)) continue;
            if (url.protocol !== location.protocol || url.host !== location.host || !url.pathname.startsWith('/app/') || url.search || url.hash) refuse('collect', 'outside');
            requested.push(url.pathname);
          }
          const paths = [...new Set([...required, ...requested])];
          if (paths.length > 128) refuse('collect', 'refused');
          const served = [];
          for (const path of paths) {
            if (!/^\/app\/(?:[A-Za-z0-9_-]+\/?)*(?:\.[A-Za-z0-9]+)?$/.test(path) || path.includes('..')) refuse('collect', 'outside');
            mark('fetch');
            let response;
            try { response = await fetch(path, { cache: 'no-store', credentials: 'omit' }); }
            catch { refuse('fetch', 'refused'); }
            if (!response.ok) refuse('fetch', 'refused');
            let bytes;
            try { bytes = await response.arrayBuffer(); } catch { refuse('fetch', 'refused'); }
            mark('decode');
            let source;
            try { source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
            catch { refuse('decode', 'encoding'); }
            served.push({ path, source });
          }
          mark('collect', 'ok');
          return { format: 1, platform: 'ios', scenario: 'connexion-sans-acces', served, requested, pluginNames: (globalThis.Capacitor.PluginHeaders || []).map((plugin) => plugin.name) };
        } catch {
          const state = globalThis.__aimmoStartupDiagnostic;
          return { diagnostic: { format: 1, phase: phases.has(state?.phase) ? state.phase : 'collect', cause: causes.has(state?.cause) && state.cause !== 'pending' ? state.cause : 'refused' } };
        }
        // NAT06_PROBE_END
        """#
        pollDiagnostic(webView)
        webView.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
            defer { active.remove(ObjectIdentifier(webView)) }
            var phase = "collect"
            do {
                var value = try result.get() as? [String: Any]
                guard value != nil else { throw NSError(domain: "mesure_indisponible", code: 1) }
                if let state = value?["diagnostic"] as? [String: Any] {
                    if let phase = state["phase"] as? String, let cause = state["cause"] as? String { diagnostic(phase, cause) }
                    webView.accessibilityIdentifier = "aimmo-startup-failed"
                    return
                }
                phase = "write"
                diagnostic(phase, "pending")
                value?["injected"] = scripts
                let data = try JSONSerialization.data(withJSONObject: value!)
                let cache = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
                try data.write(to: cache.appendingPathComponent("aimmo-startup-ios.json"), options: .atomic)
                diagnostic(phase, "ok")
                webView.accessibilityIdentifier = "aimmo-startup-recorded"
            } catch {
                // Texte fixe de diagnostic, jamais la valeur de l’exception ou un corps de réponse.
                diagnostic(phase, nativeFailureCause(error, phase: phase))
                webView.accessibilityIdentifier = "aimmo-startup-failed"
            }
        }
    }
}
#endif

#if DEBUG && targetEnvironment(simulator)
// Ces vérifications relisent les attributs et altèrent seulement l'item du vrai rangement sur le simulateur d'essai.
extension AimmoSessionStore {
    func verifyProbeAttributes() throws {
        Self.lock.lock(); defer { Self.lock.unlock() }
        var request = query
        request[kSecReturnAttributes as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var raw: CFTypeRef?
        guard SecItemCopyMatching(request as CFDictionary, &raw) == errSecSuccess,
              let attributes = raw as? [String: Any],
              attributes[kSecAttrAccessible as String] as? String == kSecAttrAccessibleWhenUnlockedThisDeviceOnly as String else { throw failure() }
        var synced = query
        synced[kSecAttrSynchronizable as String] = true
        guard SecItemCopyMatching(synced as CFDictionary, nil) == errSecItemNotFound else { throw failure() }
    }
    func corruptProbeRecord() throws {
        Self.lock.lock(); defer { Self.lock.unlock() }
        guard SecItemUpdate(query as CFDictionary, [kSecValueData as String: Data([0])] as CFDictionary) == errSecSuccess else { throw failure() }
    }
    func refuseProbeUpdate() throws {
        Self.lock.lock(); defer { Self.lock.unlock() }
        // Security reçoit une valeur d’attribut invalide, uniquement sur l’item du simulateur d’essai.
        // S’il ne la refuse pas, la récupération continue et le XCUITest attendant « échec » devient rouge.
        let invalid = [kSecAttrAccessible as String: "aimmo-probe-invalid-accessibility"]
        let status = SecItemUpdate(query as CFDictionary, invalid as CFDictionary)
        guard status == errSecSuccess else { throw failure() }
    }
}
#endif
