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
        // WebKit expose aussi le texte comme un bouton enfant : toucher le volet entier,
        // dont le signe change à l'ouverture, puis le même volet pour le refermer.
        let disclosure = web.buttons.matching(NSPredicate(format: "label == %@ OR label == %@", "+ J’ai une clé personnelle", "– J’ai une clé personnelle")).firstMatch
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
}
