"""Apply the Dual UI integration to a disposable, pinned LiveContainer checkout."""
from pathlib import Path
import json
import os
import plistlib
import shutil
import subprocess
import sys

here = Path(__file__).resolve().parent
root = Path(sys.argv[1]).resolve()
rev = subprocess.check_output(["git", "-C", root, "rev-parse", "HEAD"], text=True).strip()
if rev != "e370a92dfc03ce109ebce00ed4a7cfc64ad1c801":
    raise SystemExit("Unexpected LiveContainer source revision")


def edit(path, old, new, count=1):
    target = root / path
    text = target.read_text()
    if text.count(old) != count:
        raise SystemExit(f"Unexpected source layout in {path}")
    target.write_text(text.replace(old, new))


# Leave the upstream app, scene lifecycle, extension and signing settings in place.
# Only the main scene gets a new root. Additional guest scenes are unchanged.
ui = Path("LiveContainerSwiftUI")
shutil.copyfile(here / "DualContainerRoot.swift", root / ui / "App/DualContainerRoot.swift")
edit(ui / "App/LiveContainerSwiftUIApp.swift", "LCTabView(appDataFolderNames:",
     "DualContainerRoot(appDataFolderNames:")

# Upstream normally opens another container's URL when the guest is busy.
# Make this an error for Dual, without affecting the stock app manager.
model = ui / "Models/LCAppModel.swift"
edit(model, "forceJIT: Bool? = nil) async throws{",
     "forceJIT: Bool? = nil, dualWindowOnly: Bool = false) async throws{")
edit(model, "runningLC = (runningLC as NSString).deletingPathExtension",
     "if dualWindowOnly { throw DualWindowError.inUse }\n"
     "            runningLC = (runningLC as NSString).deletingPathExtension")
edit(model, "dualWindowOnly: Bool = false) async throws{",
     "dualWindowOnly: Bool = false) async throws{\n"
     "        if dualWindowOnly && isAppRunning { throw DualWindowError.inUse }")

# Guest windows: upstream puts the virtual-window host view inside the root view's first
# subview. In Dual LC that is the hidden (opacity 0) LiveContainer screen, so TikTok ran
# and played sound but stayed invisible. Attach it to the key window instead, like the
# dock. VirtualWindowsHostView passes touches through when no window is hit.
edit("MultitaskSupport/MultitaskDockView.swift",
     "keyWindow!.rootViewController!.view.subviews.first!.addSubview(self.windowHostingView)",
     "keyWindow!.addSubview(self.windowHostingView)")

# No multitask dock in Dual LC. Keep its running-app tracking (bringMultitaskViewToFront
# uses it, so Open SkyTok restores a minimized window) but never show the dock UI.
edit("MultitaskSupport/MultitaskDockView.swift",
     "@objc public func showDock() {\n        guard isDockEnabled() else { return }",
     "@objc public func showDock() {\n        if Bool(\"dual\") == nil { return } // Dual LC: dock hidden\n        guard isDockEnabled() else { return }")

# Build Dual in its own Swift module to avoid clashes with upstream AppDelegate and types.
project = "LiveContainer.xcodeproj/project.pbxproj"
anchor = "PRODUCT_BUNDLE_IDENTIFIER = com.kdtLiveContainerSwiftUI;"
edit(project, anchor, anchor + '\n                SWIFT_INCLUDE_PATHS = "$(inherited) $(SRCROOT)/DualKit";'
     '\n                LIBRARY_SEARCH_PATHS = "$(inherited) $(SRCROOT)/DualKit";'
     '\n                "IPHONEOS_DEPLOYMENT_TARGET[sdk=iphoneos*]" = 17.0;', 2)
edit("xcconfigs/Global.xcconfig", "com.kdt.livecontainer$(DEVELOPMENT_TEAM_SUFFIX)",
     "app.dual.remote.live$(DEVELOPMENT_TEAM_SUFFIX)")
info = root / "Resources/Info.plist"
props = plistlib.loads(info.read_bytes())
props["CFBundleDisplayName"] = "Dual"
# Dual's own version for Dual's logs and screens. LiveContainer keeps its version keys
# so the host and its extensions stay consistent.
package = json.loads((here.parent.parent / "package.json").read_text())
props["DualVersion"] = package["version"]
props["DualBuild"] = os.environ.get("GITHUB_RUN_NUMBER", "1")
# Dual's icon, without LiveContainer's dark and tinted variants.
props.pop("CFBundleIconUsesAutomaticDarkModeVariant", None)
props["NSCameraUsageDescription"] = "Scan the Dual pairing QR code or use camera features in a hosted app."
props["NSLocalNetworkUsageDescription"] = "Connect to Dual on your local network."
info.write_bytes(plistlib.dumps(props, sort_keys=False))
icon = root / "Resources/Assets.xcassets/AppIcon.appiconset"
shutil.rmtree(icon)
shutil.copytree(here.parent / "DualRemote/Assets.xcassets/AppIcon.appiconset", icon)
for font in (here.parent / "DualRemote/Fonts").glob("*.ttf"):
    shutil.copyfile(font, root / "Resources" / font.name)
