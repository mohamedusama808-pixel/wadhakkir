#!/usr/bin/env bash
# Patches the generated Capacitor Android project before the build:
#   - minSdk 23 so the APK installs on Android 6.0+ (the test phone is Android 7.1.1)
#   - Arabic launcher label
#   - launcher icon and splash drawn from the web app's icon-512.png
# Run from android-app/ after `npx cap add android`.
set -euo pipefail

AD=android
RES="$AD/app/src/main/res"
ICON="www/icon-512.png"
IM=$(command -v magick || command -v convert || true)
[ -n "$IM" ] || { echo "ImageMagick (magick/convert) is required"; exit 1; }

echo "== min SDK =="
sed -i 's/^\(\s*minSdkVersion\s*=\s*\).*/\123/' "$AD/variables.gradle"
grep -n "minSdkVersion\|compileSdkVersion\|targetSdkVersion" "$AD/variables.gradle"

echo "== app label =="
sed -i 's#<string name="app_name">[^<]*</string>#<string name="app_name">وذَكِّر</string>#' "$RES/values/strings.xml"
sed -i 's#<string name="title_activity_main">[^<]*</string>#<string name="title_activity_main">وذَكِّر</string>#' "$RES/values/strings.xml"
cat "$RES/values/strings.xml"

echo "== launcher icons =="
for spec in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  d="${spec%%:*}"; s="${spec##*:}"
  "$IM" "$ICON" -resize "${s}x${s}" -background none -gravity center -extent "${s}x${s}" "$RES/mipmap-$d/ic_launcher.png"
  "$IM" "$ICON" -resize "${s}x${s}" -background none -gravity center -extent "${s}x${s}" "$RES/mipmap-$d/ic_launcher_round.png"
  f=$(( s * 3 / 2 ))
  "$IM" "$ICON" -resize "${s}x${s}" -background none -gravity center -extent "${f}x${f}" "$RES/mipmap-$d/ic_launcher_foreground.png"
done

echo "== splash: app background + rounded icon badge =="
for f in $(find "$RES" -name splash.png); do
  dims=$(identify -format "%wx%h" "$f"); w="${dims%x*}"; h="${dims#*x}"
  iw=$(( w / 3 )); r=$(( iw / 6 ))
  "$IM" "$ICON" -resize "${iw}x${iw}" \
    \( +clone -alpha extract -fill black -colorize 100 -fill white -draw "roundrectangle 0,0,$((iw-1)),$((iw-1)),$r,$r" \) \
    -alpha off -compose CopyOpacity -composite /tmp/_ico.png
  "$IM" -size "${w}x${h}" "xc:#0d1512" /tmp/_ico.png -gravity center -composite "$f"
done

identify -format "%f %wx%h\n" "$RES/mipmap-xxhdpi/ic_launcher.png" "$RES/drawable-port-xxhdpi/splash.png"
echo "== patched =="
