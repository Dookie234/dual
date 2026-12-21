#!/bin/bash
# Screenshots of the classic and native views on the same sample data (runs inside the emulator job).
set -x
OUT=shots; mkdir -p $OUT
PKG=app.dual.remote
LINK="http://10.0.2.2:47822/#t=$(printf 'a%.0s' {1..48})"
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS || true
D=$(adb shell wm density | tr -dc '0-9' | tail -c 3); echo "density $D"
prefs() { # $1 = native true/false
  adb shell am force-stop $PKG
  printf '<?xml version="1.0" encoding="utf-8" standalone="yes" ?>\n<map>\n<string name="url">%s</string>\n<boolean name="native" value="%s" />\n</map>\n' "$LINK" "$1" > p.xml
  adb push p.xml /data/local/tmp/p.xml
  adb shell run-as $PKG mkdir -p shared_prefs
  adb shell "cat /data/local/tmp/p.xml | run-as $PKG sh -c 'cat > shared_prefs/dual.xml'"
}
shot() { sleep ${2:-6}; adb exec-out screencap -p > $OUT/$1.png; }
dp() { echo $(( $1 * D / 160 )); }
# status bar height in px
SB=$(adb shell dumpsys window | grep -o 'statusBars.*frame=\[0,0\]\[[0-9]*,[0-9]*\]' | head -1 | grep -o '[0-9]*\]$' | tr -dc '0-9'); [ -z "$SB" ] && SB=$(dp 32); echo "statusbar $SB"
for mode in false true; do
  name=$([ $mode = true ] && echo native || echo classic)
  prefs $mode
  adb shell am start -n $PKG/.MainActivity --es open todo; shot $name-chat 12
  adb shell input tap $(dp 28) $(( SB + $(dp 24) )); shot $name-sidebar 3
  adb shell input keyevent KEYCODE_BACK; sleep 1
  prefs $mode
  adb shell am start -n $PKG/.MainActivity; shot $name-empty 10
  # mode menu
  adb shell input tap $(dp 28) $(( SB + $(dp 24) )); sleep 2; adb shell input keyevent KEYCODE_BACK; sleep 1
done
adb logcat -d | grep -iE "AndroidRuntime|dual" | tail -60 > $OUT/logcat.txt
ls -la $OUT
