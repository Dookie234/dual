#!/bin/bash
# Build the standalone host variant from a clean LiveContainer checkout.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$1" && pwd)"
out="$(pwd)"
cd "$root"
python3 "$here/prepare.py" "$root"
mkdir -p DualKit
xcrun --sdk iphoneos swiftc -swift-version 5 -parse-as-library -O -whole-module-optimization \
    -sdk "$(xcrun --sdk iphoneos --show-sdk-path)" -target arm64-apple-ios17.0 \
    -module-name DualRemoteKit -module-link-name DualRemoteKit -D DUAL_LIVE_HOST \
    -emit-module -emit-module-path DualKit/DualRemoteKit.swiftmodule \
    -emit-library -static -o DualKit/libDualRemoteKit.a \
    "$here"/../DualRemote/*.swift "$here"/../DualRemote/Native/*.swift "$here"/DualLiveHost.swift

# Package the modified source and the integration/build files alongside the IPA.
tar --exclude=.git --exclude=DualKit -czf "$out/LiveContainer-source.tar.gz" .
git -C "$out" archive --format=tar.gz -o "$out/Dual-iOS-source.tar.gz" HEAD -- ios .github/workflows/ios-livehost.yml
cp LICENSE "$out/LiveContainer-LICENSE.txt"
xcodebuild archive -project LiveContainer.xcodeproj -scheme LiveContainer \
    -archivePath "$root/host.xcarchive" -sdk iphoneos -arch arm64 -configuration Release \
    2>&1 | tee "$out/host-build.log" | grep -E 'error:|warning:|ARCHIVE (SUCCEEDED|FAILED)' || {
        tail -45 "$out/host-build.log"
        exit 1
    }
# Standalone package only. Do not fetch a store, an app or a guest payload.
mkdir Payload
app=Payload/LiveContainer.app
ditto "$root/host.xcarchive/Products/Applications/LiveContainer.app" "$app"
if [[ -d "$app/Frameworks/SideStore.framework" ]]; then
    mv "$app/Frameworks/SideStore.framework" "$root/SideStore-standalone-unused.framework"
fi
test -d "$app/PlugIns/LiveProcess.appex"
test -f "$app/Frameworks/LiveContainerSwiftUI.framework/LiveContainerSwiftUI"
zip -qry "$out/Dual-LC.ipa" Payload
shasum -a 256 "$out/Dual-LC.ipa"
