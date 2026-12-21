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
        func checkDismissed(_ element: XCUIElement) {
            let hidden = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: element)
            XCTAssertEqual(XCTWaiter.wait(for: [hidden], timeout: 8), .completed)
        }

        button(native ? "Settings" : "Settings (Ctrl+,)").tap()
        let home = native ? "General" : "Appearance"
        XCTAssertTrue(button(home).exists)
        button("SkyTok").tap()
        let open = button("Open SkyTok")
        XCTAssertTrue(open.isEnabled)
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
            // Both dismissal paths should leave the tab usable for another attempt.
            for action in ["Copy logs", "OK"] {
                open.tap()
                let failure = app.alerts["Couldn’t open SkyTok"]
                XCTAssertTrue(failure.waitForExistence(timeout: 8))
                let missing = failure.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "native SkyTok screen")).firstMatch
                XCTAssertTrue(missing.waitForExistence(timeout: 8))
                if action == "Copy logs" {
                    failure.buttons["Try again"].tap()
                    XCTAssertTrue(missing.waitForExistence(timeout: 8))
                    XCTAssertEqual(app.state, .runningForeground)
                    if native { XCTAssertFalse(app.webViews.firstMatch.exists) }
                    let shot = XCTAttachment(screenshot: app.screenshot())
                    shot.name = "Missing component after retry"
                    shot.lifetime = .keepAlways
                    add(shot)
                }
                failure.buttons[action].tap()
                checkDismissed(failure)
            }
        }
        XCTAssertEqual(app.state, .runningForeground)
        XCTAssertTrue(open.exists)
        button("Copy logs").tap()
        let report = app.alerts["Logs copied"]
        XCTAssertTrue(report.waitForExistence(timeout: 8))
        let expected = withTestScreen ? "Returned to Dual" : "Missing native SkyTok component"
        let mode = native ? "Native" : "Classic"
        let text = report.staticTexts.allElementsBoundByIndex.map { $0.label }.joined(separator: " ")
        let normalized = text.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        XCTAssertTrue(normalized.contains("\(mode) \(expected)"), text)
        if !withTestScreen {
            let attempts = normalized.components(separatedBy: "\(mode) Open requested")
            guard attempts.count >= 3 else { return XCTFail(text) }
            let first = attempts[attempts.count - 2].components(separatedBy: "\(mode) Retry requested")
            XCTAssertEqual(first.count, 2, text)
            for attempt in first { XCTAssertTrue(attempt.contains("\(mode) \(expected)"), text) }
            XCTAssertTrue(attempts.last?.contains("\(mode) \(expected)") == true, text)
        }
        XCTAssertTrue(text.contains("iOS "))
        XCTAssertFalse(text.contains("127.0.0.1"))
        XCTAssertFalse(text.contains("#t="))
        report.buttons["OK"].tap()
        checkDismissed(report)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.lifetime = .keepAlways
        add(shot)

        button(home).tap()
        checkDismissed(open)
        button("SkyTok").tap()
        XCTAssertTrue(button("Open SkyTok").isEnabled)
    }
}
