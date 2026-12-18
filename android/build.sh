#!/usr/bin/env bash
# Builds marsool.apk without Gradle, from the Ubuntu packages:
#   apt-get install android-sdk-platform-23 aapt dalvik-exchange apksigner zipalign
# plus a JDK (8 or newer). Signing key: MARSOOL_KEYSTORE (path) and
# MARSOOL_KS_PASS (password). Keep that keystore safe and out of git:
# Android only installs an update signed with the same key.
set -euo pipefail
cd "$(dirname "$0")"
SDK_JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
: "${MARSOOL_KEYSTORE:?set MARSOOL_KEYSTORE to the signing keystore}"
: "${MARSOOL_KS_PASS:?set MARSOOL_KS_PASS to its password}"

rm -rf build && mkdir -p build/gen build/classes build/dex
[ -f res/mipmap-mdpi/ic_launcher.png ] || python3 make_icons.py

aapt package -f -m -J build/gen -M AndroidManifest.xml -S res -I "$SDK_JAR" -F build/app.unsigned.apk
javac -encoding UTF-8 --release 8 -nowarn -classpath "$SDK_JAR" -d build/classes \
  build/gen/ma/marsool/app/R.java src/ma/marsool/app/*.java
dalvik-exchange --dex --output=build/dex/classes.dex build/classes
(cd build/dex && aapt add ../app.unsigned.apk classes.dex >/dev/null)
zipalign -f 4 build/app.unsigned.apk build/app.aligned.apk
apksigner sign --ks "$MARSOOL_KEYSTORE" --ks-pass env:MARSOOL_KS_PASS --out build/marsool.apk build/app.aligned.apk
apksigner verify build/marsool.apk
echo "built: $(pwd)/build/marsool.apk"
