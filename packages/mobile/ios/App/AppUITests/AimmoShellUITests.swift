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
        _ = connection(in: app)
        XCTAssertFalse(web.buttons["Me déconnecter"].exists)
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
}
