# Dual LC for iPhone

This is an experimental standalone build of Dual (shown as **Dual** on the home screen) using the LiveContainer 3.8.0 window manager. It has its own app ID, `app.dual.remote.live`. No TikTok app, SkyTok tweak, account, certificate or guest package is supplied. The app ID identifies a candidate, but cannot verify that an app is genuine or that it contains the SkyTok tweak.

## For Omar

1. Keep regular Dual installed. This build installs next to it as a separate app, also named **Dual**, with Dual's icon. Install it with SideStore or AltStore and keep its app extensions. Sideloadly is unsupported.
2. Pair it with the PC, turn on **Settings → Experimental → Native app**, then open **Settings → SkyTok** and tap **Open SkyTok**.
3. If no TikTok or SkyTok app is installed in it yet, the alert offers **Manage apps**. Add the IPA there, keep it visible, unlocked and shared, choose **Back to Dual** and try again. The App Store TikTok elsewhere on the phone can't be used here.
4. Close the TikTok window with its close control. Tap **Copy logs** on the SkyTok tab. Report whether a real, interactive feed appeared, whether it closed back to Dual, and the copied log. A window request alone is not evidence that the guest loaded.

## Troubleshooting

- **Sound but no picture:** fixed in build 6. Guest windows are now attached above Dual instead of inside the hidden LiveContainer screen.
- **Open SkyTok always errors:** fixed in build 5. Private (unshared) guests are allowed.

## Privacy and limitations

LiveContainer warns that guests are not isolated from one another. Only use trusted guests. At the owner's request, the experimental build saves its pairing link in the host app's private preferences (not the app group or keychain, which guests share). Guests opened through Open SkyTok run in the separate LiveProcess extension and cannot read it. Do not launch guests in-process from Manage apps: an in-process guest could read the saved link. Classic mode uses a nonpersistent website data store. These measures do not make a hostile guest safe. Normal Dual retains its existing pairing and Classic settings. The host retains its own app management and signing screens. Standard Dual notification handling is not wired into the host delegate.

## Source and build

The LiveContainer project is licensed under GNU AGPL version 3. Preserve the accompanying license and attribution. This experimental build changes the root scene, app identity and in-app launch routing. The artifact includes the modified host source, the Dual iOS sources, and the build scripts. The original host is [LiveContainer at e370a92](https://github.com/LiveContainer/LiveContainer/tree/e370a92dfc03ce109ebce00ed4a7cfc64ad1c801).

Use a clean checkout of that revision with submodules initialized. From the Dual checkout, run `bash ios/LiveHost/build.sh /path/to/clean/LiveContainer` on macOS with Xcode 26.2. The script edits the disposable host checkout. Use the unmodified upstream checkout for this command since the supplied host source archive already includes the integration changes.
