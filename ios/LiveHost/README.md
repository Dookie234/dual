# Dual LC for iPhone

This is an experimental standalone build of Dual using the LiveContainer 3.8.0 window manager. It has its own app ID, `app.dual.remote.live`. No TikTok app, SkyTok tweak, account, certificate or guest package is supplied. The app ID identifies a candidate, but cannot verify that an app is genuine or that it contains the SkyTok tweak.

## For Omar

1. Keep regular Dual installed. Use the [supported installation methods](https://livecontainer.github.io/docs/installation) for the standalone host and retain its app extensions. Sideloadly is unsupported. Avoid installing alongside another LiveContainer instance that uses the same URL scheme and storage groups.
2. Start Dual LC **without pairing it to a PC**. Select **Open SkyTok**. If no eligible guest exists, the alert offers **Manage apps** to inspect LiveContainer’s own library. Use only a trusted app you have permission to run. The ordinary App Store installation elsewhere on the phone is unavailable here.
3. Choose **Back to Dual**. If the library already has one visible, unlocked, shared TikTok or SkyTok guest, use **Open SkyTok**. Dual requests a maximized virtual window. It does not open a TikTok website or redirect to a second container.
4. Close the window with the host's close control. Select **Copy logs** on Dual's setup screen or SkyTok tab. Report whether a real, interactive feed appeared, whether it closed back to Dual, and the copied log. A window request alone is not evidence that the guest loaded.

## Privacy and limitations

LiveContainer warns that guests are not isolated from one another. Only use trusted guests. The experimental build keeps its pairing link in memory, uses a nonpersistent Classic website data store and requires pairing again after restart. These measures do not make a hostile guest safe. Keep the prototype unpaired for guest trials. Normal Dual retains its existing pairing and Classic settings. The host retains its own app management and signing screens. Standard Dual notification handling is not wired into the host delegate.

## Source and build

The LiveContainer project is licensed under GNU AGPL version 3. Preserve the accompanying license and attribution. This experimental build changes the root scene, app identity and in-app launch routing. The artifact includes the modified host source, the Dual iOS sources, and the build scripts. The original host is [LiveContainer at e370a92](https://github.com/LiveContainer/LiveContainer/tree/e370a92dfc03ce109ebce00ed4a7cfc64ad1c801).

Use a clean checkout of that revision with submodules initialized. From the Dual checkout, run `bash ios/LiveHost/build.sh /path/to/clean/LiveContainer` on macOS with Xcode 26.2. The script edits the disposable host checkout. Use the unmodified upstream checkout for this command since the supplied host source archive already includes the integration changes.
