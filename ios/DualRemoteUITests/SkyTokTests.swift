import XCTest

final class SkyTokTests: XCTestCase {
    func testNativeSettings() { checkSettings(native: true) }
    func testClassicSettings() { checkSettings(native: false) }
    func testNativePresentationWithTestScreen() { checkSettings(native: true, withTestScreen: true) }
    func testClassicPresentationWithTestScreen() { checkSettings(native: false, withTestScreen: true) }

    private func checkSettings(native: Bool, withTestScreen: Bool = false) {
        continueAfterFailure = false
        let app = XCUIApplication()
        let link = "http://127.0.0.1:47822/#t=" + String(repeating: "a", count: 48)
        // Start on the sidebar or home screen. Never preselect Settings or SkyTok.
        app.launchArguments = ["-url", link, "-native", native ? "YES" : "NO",
                               "-shot", native ? "sidebar" : "none"]
        if withTestScreen { app.launchArguments.append("-testHostedScreen") }
        app.launch()

        func button(_ label: String) -> XCUIElement {
            let element = app.buttons[label].firstMatch
            XCTAssertTrue(element.waitForExistence(timeout: 30), "Missing \(label): \(app.debugDescription)")
            return element
        }

        button(native ? "Settings" : "Settings (Ctrl+,)").tap()
        let home = native ? "General" : "Appearance"
        XCTAssertTrue(button(home).exists)
        button("SkyTok").tap()
        let open = button("Open SkyTok")
        XCTAssertEqual(open.isEnabled, withTestScreen)
        let warning = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Use it smartly.")).firstMatch
        XCTAssertTrue(warning.waitForExistence(timeout: 8))
        if withTestScreen {
            // Reopen to ensure dismissal releases the previous presentation and keeps Settings intact.
            for _ in 0..<2 {
                button("Open SkyTok").tap()
                button("Check interaction").tap()
                XCTAssertTrue(button("Interaction confirmed").exists)
                XCTAssertEqual(app.state, .runningForeground)
                button("Done").tap()
                XCTAssertTrue(warning.waitForExistence(timeout: 8))
                XCTAssertTrue(button("Open SkyTok").isHittable)
            }
        } else {
            // A coordinate tap reaches the screen even though the control is disabled.
            open.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        }
        XCTAssertEqual(app.state, .runningForeground)
        XCTAssertTrue(open.exists)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.lifetime = .keepAlways
        add(shot)

        button(home).tap()
        let hidden = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: open)
        XCTAssertEqual(XCTWaiter.wait(for: [hidden], timeout: 8), .completed)
        button("SkyTok").tap()
        XCTAssertEqual(button("Open SkyTok").isEnabled, withTestScreen)
    }
}
