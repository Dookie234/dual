import XCTest

final class SkyTokTests: XCTestCase {
    func testNativeSettings() { checkSettings(native: true) }
    func testClassicSettings() { checkSettings(native: false) }

    private func checkSettings(native: Bool) {
        continueAfterFailure = false
        let app = XCUIApplication()
        let link = "http://127.0.0.1:47822/#t=" + String(repeating: "a", count: 48)
        // Start on the sidebar or home screen. Never preselect Settings or SkyTok.
        app.launchArguments = ["-url", link, "-native", native ? "YES" : "NO",
                               "-shot", native ? "sidebar" : "none"]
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
        XCTAssertFalse(open.isEnabled)
        let warning = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Use it smartly.")).firstMatch
        XCTAssertTrue(warning.waitForExistence(timeout: 8))
        // A coordinate tap reaches the screen even though the control is disabled.
        open.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        XCTAssertEqual(app.state, .runningForeground)
        XCTAssertTrue(open.exists)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.lifetime = .keepAlways
        add(shot)

        button(home).tap()
        let hidden = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: open)
        XCTAssertEqual(XCTWaiter.wait(for: [hidden], timeout: 8), .completed)
        button("SkyTok").tap()
        XCTAssertFalse(button("Open SkyTok").isEnabled)
    }
}
