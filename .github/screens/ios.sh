#!/bin/bash
# Screenshots of the iPhone app (classic web view and native view) on the same sample data.
set -x
OUT=shots; mkdir -p $OUT
APP=ios/build/Build/Products/Debug-iphonesimulator/DualRemote.app
UDID=$(xcrun simctl list devices available -j | jq -r '[.devices[][] | select(.name|test("^iPhone 1[4-7]( Pro)?$"))] | sort_by(.name) | reverse | .[0].udid')
echo "sim $UDID"
xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID" -b
xcrun simctl ui "$UDID" appearance dark
xcrun simctl status_bar "$UDID" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 || true
xcrun simctl install "$UDID" "$APP"
LINK="http://127.0.0.1:47822/#t=$(printf 'a%.0s' {1..48})"
shot() { name=$1; wait=$2; shift 2
  xcrun simctl terminate "$UDID" app.dual.remote 2>/dev/null
  xcrun simctl launch "$UDID" app.dual.remote -url "$LINK" "$@"
  sleep $wait; xcrun simctl io "$UDID" screenshot "$OUT/$name.png"
}
shot classic-chat 14 -native NO -open todo -shot none
shot classic-empty 10 -native NO -shot none
shot native-chat 8 -native YES -open todo -shot none
shot native-empty 7 -native YES -shot none
shot native-sidebar 8 -native YES -open todo -shot sidebar
shot native-activity 8 -native YES -open todo -shot activity
shot native-settings 8 -native YES -shot settings
shot native-skytok 8 -native YES -shot skytok
# light theme
kill $(cat mock.pid); THEME=light nohup node .github/screens/mock.cjs > mock2.log 2>&1 & sleep 2
xcrun simctl ui "$UDID" appearance light
shot classic-chat-light 14 -native NO -open todo -shot none
shot native-chat-light 8 -native YES -open todo -shot none
shot native-empty-light 7 -native YES -shot none
shot native-skytok-light 8 -native YES -shot skytok
xcrun simctl spawn "$UDID" log show --last 3m --predicate 'process == "DualRemote"' --style compact 2>/dev/null | tail -80 > $OUT/log.txt
ls -la $OUT
