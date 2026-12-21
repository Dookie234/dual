#!/bin/bash
# Screenshots of the classic and native views on the same sample data (runs inside the emulator job).
set -x
OUT=shots; mkdir -p $OUT
PKG=app.dual.remote
LINK="http://10.0.2.2:47822/#t=$(printf 'a%.0s' {1..48})"
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS || true
D=$(adb shell wm density | grep -o '[0-9]*' | tail -1); echo "density $D"
dp() { echo $(( $1 * D / 160 )); }
prefs() { # $1 = native true/false
  adb shell am force-stop $PKG
  printf '<?xml version="1.0" encoding="utf-8" standalone="yes" ?>\n<map>\n<string name="url">%s</string>\n<boolean name="native" value="%s" />\n</map>\n' "$LINK" "$1" > p.xml
  adb push p.xml /data/local/tmp/p.xml
  adb shell "run-as $PKG mkdir -p shared_prefs; cat /data/local/tmp/p.xml | run-as $PKG sh -c 'cat > shared_prefs/dual.xml'"
}
shot() { sleep ${2:-6}; adb exec-out screencap -p > $OUT/$1.png; }
SB=$(dp 32)
H=$(adb shell wm size | grep -o '[0-9]*x[0-9]*' | tail -1 | cut -dx -f2)
for mode in false true; do
  name=$([ $mode = true ] && echo native || echo classic)
  prefs $mode
  adb shell am start -n $PKG/.MainActivity --es open todo; shot $name-chat 14
  # scroll to the top of the chat (the sent image)
  for i in 1 2 3; do adb shell input swipe $(dp 200) $(( H / 3 )) $(dp 200) $(( H * 3 / 4 )) 150; sleep 0.5; done
  shot $name-chat-top 3
  if [ $mode = true ]; then
    adb shell input tap $(dp 120) $(( SB + $(dp 200) )); shot native-viewer 3
    adb shell input keyevent KEYCODE_BACK; sleep 1
  fi
  adb shell input tap $(dp 28) $(( SB + $(dp 24) )); shot $name-sidebar 3
  prefs $mode
  adb shell am start -n $PKG/.MainActivity; shot $name-empty 12
done
adb logcat -d | grep -iE "AndroidRuntime|FATAL|dual" | tail -80 > $OUT/logcat.txt
ls -la $OUT
