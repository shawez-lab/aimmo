import XCTest

final class AimmoShellUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    private func connection(in app: XCUIApplication) -> XCUIElement {
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 30), "La vraie WKWebView doit être présente.")
        let heading = web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Connexion")).firstMatch
        XCTAssertTrue(heading.waitForExistence(timeout: 20), "Le contenu HTML embarqué doit être lisible dans la WKWebView.")
        let visible = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hittable == true"), object: heading)
        XCTAssertEqual(XCTWaiter.wait(for: [visible], timeout: 10), .completed)
        // Le titre existe aussi dans le secours d'un pont natif absent : ce secours ne prouve pas le démarrage.
        for failure in ["La connexion sécurisée est indisponible", "Le lien ou la reprise du téléphone est indisponible"] {
            let alert = web.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", failure)).firstMatch
            XCTAssertFalse(alert.exists, "Le bootstrap natif doit avoir réussi, sans afficher son secours.")
        }
        return web
    }

    @MainActor
    private func keepScreenshot(_ app: XCUIApplication, _ name: String) {
        let image = XCTAttachment(screenshot: app.screenshot())
        image.name = name
        image.lifetime = .keepAlways
        add(image)
    }

    @MainActor
    func testBundledWebContentAndInvalidEntry() throws {
        let app = XCUIApplication()
        app.launch()
        let web = connection(in: app)
        keepScreenshot(app, "Connexion embarquée")
        let disclosure = web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "J’ai une clé personnelle")).firstMatch
        XCTAssertTrue(disclosure.waitForExistence(timeout: 10))
        disclosure.tap()
        let key = web.secureTextFields.firstMatch
        XCTAssertTrue(key.waitForExistence(timeout: 10))
        key.tap()
        // Trois caractères : ni une clé d'essai acceptée ni une requête vers l'API officielle.
        // La contrainte HTML ou le refus local garde l'écran de connexion.
        key.typeText("abc")
        web.buttons["Entrer"].tap()
        keepScreenshot(app, "Clé trop courte refusée")
        // La validation WebKit garde le clavier et défile vers le champ. Fermer le vrai volet,
        // puis revenir en haut avant de refaire les mêmes assertions de visibilité.
        disclosure.tap()
        let keyboardGone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "count == 0"), object: app.keyboards)
        XCTAssertEqual(XCTWaiter.wait(for: [keyboardGone], timeout: 10), .completed)
        web.swipeDown()
        _ = connection(in: app)
        XCTAssertFalse(web.buttons["Se déconnecter"].exists)
        keepScreenshot(app, "Saisie trop courte")
        app.terminate()
    }

    @MainActor
    func testFreshShellAfterTerminationAndForegroundReturn() throws {
        let app = XCUIApplication()
        app.launch()
        _ = connection(in: app)
        app.terminate()
        app.launch()
        _ = connection(in: app)
        XCUIDevice.shared.press(.home)
        XCTAssertTrue(app.wait(for: .runningBackground, timeout: 2) || app.wait(for: .runningBackgroundSuspended, timeout: 2))
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        _ = connection(in: app)
        keepScreenshot(app, "Retour dans la WebView")
        app.terminate()
    }
    @MainActor
    func testStartupCodeMeasurementWithoutAccess() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--aimmo-startup-budget"]
        app.launch()
        _ = connection(in: app)
        XCTAssertTrue(app.webViews["aimmo-startup-recorded"].waitForExistence(timeout: 30), "Le relevé de code installé doit être écrit avant effacement du simulateur.")
        XCTAssertFalse(app.webViews["aimmo-startup-failed"].exists)
        keepScreenshot(app, "Mesure du démarrage sans accès")
        app.terminate()
    }

    @MainActor
    func testRealKeychainPairSurvivesTerminationAndIsErased() throws {
        let app = XCUIApplication()
        let primary = UUID().uuidString + UUID().uuidString
        let management = UUID().uuidString + UUID().uuidString
        func probe(_ stage: String, _ expected: String, withPair: Bool = true) -> Bool {
            app.terminate()
            app.launchArguments = ["--aimmo-keychain-probe=" + stage]
            app.launchEnvironment = withPair ? ["AIMMO_PROBE_PRIMARY": primary, "AIMMO_PROBE_MANAGEMENT": management] : [:]
            app.launch()
            defer { app.terminate() }
            let state = app.staticTexts["aimmo-keychain-probe-state"]
            let shown = state.waitForExistence(timeout: 15)
            XCTAssertFalse(app.webViews.firstMatch.exists, "Aucun accès d'essai ne doit ouvrir le parcours réseau.")
            return shown && state.label == expected
        }
        // Même si une assertion interrompt le test, le marqueur bloque le parcours normal tant que l'effacement échoue.
        defer { XCTAssertTrue(probe("erase", "erase:ok", withPair: false), "Le nettoyage du vrai coffre doit être confirmé.") }
        XCTAssertTrue(probe("write", "write:ok"))
        XCTAssertTrue(probe("read", "read:ok"))
        XCTAssertTrue(probe("corrupt", "corrupt:ok", withPair: false))
        XCTAssertTrue(probe("erase", "erase:ok", withPair: false))
        XCTAssertTrue(probe("empty", "empty:ok", withPair: false))
    }

    @MainActor
    private func launchNativeKeychainProbe(_ app: XCUIApplication, stage: String?, expected: String, environment: [String: String] = [:]) {
        app.terminate()
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 10), "Le processus précédent doit être entièrement terminé.")
        app.launchArguments = stage.map { ["--aimmo-keychain-probe=" + $0] } ?? []
        app.launchEnvironment = environment
        app.launch()
        let state = app.staticTexts["aimmo-keychain-probe-state"]
        XCTAssertTrue(state.waitForExistence(timeout: 15), "La récupération doit rester dans le contrôleur natif.")
        XCTAssertFalse(app.webViews.firstMatch.exists, "Le coffre d’essai ne doit jamais ouvrir de WebView.")
        XCTAssertEqual(state.label, expected, "Le diagnostic natif ne doit révéler aucun détail du coffre.")
    }

    @MainActor
    private func cleanKeychainAfterTest(_ app: XCUIApplication) {
        // XCTest exécute ce nettoyage même si une assertion interrompt le corps du test.
        addTeardownBlock { [self] in
            await MainActor.run {
                self.launchNativeKeychainProbe(app, stage: "erase", expected: "erase:ok", environment: [:])
                app.terminate()
            }
        }
    }

    @MainActor
    func testInterruptedKeychainWriteRecoversWithoutArguments() throws {
        let app = XCUIApplication()
        cleanKeychainAfterTest(app)
        let pair = ["AIMMO_PROBE_PRIMARY": UUID().uuidString + UUID().uuidString,
                    "AIMMO_PROBE_MANAGEMENT": UUID().uuidString + UUID().uuidString]
        launchNativeKeychainProbe(app, stage: "write", expected: "write:ok", environment: pair)
        // Interruption après la vraie écriture : aucun passage par erase avant la relance ordinaire.
        app.terminate()
        launchNativeKeychainProbe(app, stage: nil, expected: "recover:ok", environment: [:])
        launchNativeKeychainProbe(app, stage: "empty", expected: "empty:ok", environment: [:])
    }

    @MainActor
    func testUnreadableKeychainMarkerBlocksEveryUnflaggedLaunch() throws {
        let app = XCUIApplication()
        cleanKeychainAfterTest(app)
        let pair = ["AIMMO_PROBE_PRIMARY": UUID().uuidString + UUID().uuidString,
                    "AIMMO_PROBE_MANAGEMENT": UUID().uuidString + UUID().uuidString]
        launchNativeKeychainProbe(app, stage: "write", expected: "write:ok", environment: pair)
        launchNativeKeychainProbe(app, stage: "corrupt-marker", expected: "corrupt-marker:ok", environment: [:])
        launchNativeKeychainProbe(app, stage: nil, expected: "échec", environment: [:])
        launchNativeKeychainProbe(app, stage: nil, expected: "échec", environment: [:])
        launchNativeKeychainProbe(app, stage: "erase", expected: "erase:ok", environment: [:])
        launchNativeKeychainProbe(app, stage: "empty", expected: "empty:ok", environment: [:])
    }

    @MainActor
    func testRejectedKeychainRecoveryStaysNativeUntilPurgeSucceeds() throws {
        let app = XCUIApplication()
        cleanKeychainAfterTest(app)
        let pair = ["AIMMO_PROBE_PRIMARY": UUID().uuidString + UUID().uuidString,
                    "AIMMO_PROBE_MANAGEMENT": UUID().uuidString + UUID().uuidString]
        let refusal = ["AIMMO_PROBE_REFUSE_KEYCHAIN": "1"]
        launchNativeKeychainProbe(app, stage: "write", expected: "write:ok", environment: pair)
        launchNativeKeychainProbe(app, stage: nil, expected: "échec", environment: refusal)
        launchNativeKeychainProbe(app, stage: nil, expected: "échec", environment: refusal)
        // Le refus Security n’a pas effacé la paire ; le processus suivant relit les mêmes valeurs.
        launchNativeKeychainProbe(app, stage: "read", expected: "read:ok", environment: pair)
        launchNativeKeychainProbe(app, stage: nil, expected: "recover:ok", environment: [:])
        launchNativeKeychainProbe(app, stage: "empty", expected: "empty:ok", environment: [:])
    }

}
