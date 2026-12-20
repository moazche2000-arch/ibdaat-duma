#!/bin/bash
set -euo pipefail
: "${ANDROID_HOME:?}" "${KEYSTORE:?}" "${STORE_PASS:?}"
export STORE_PASS
bt="$ANDROID_HOME/build-tools/35.0.0"
jar="$ANDROID_HOME/platforms/android-35/android.jar"
node build.mjs
out=$(mktemp -d "$PWD/build/apk.XXXXXX")
"$bt/aapt2" compile --dir android/res -o "$out/res.zip"
"$bt/aapt2" link -I "$jar" --manifest android/AndroidManifest.xml -A build/assets -o "$out/app.apk" "$out/res.zip"
if [[ -n "${ECJ:-}" ]]; then
  java -jar "$ECJ" -1.8 -proc:none -nowarn -encoding UTF-8 -bootclasspath "$jar:$bt/core-lambda-stubs.jar" -d "$out/classes" android/MainActivity.java
else
  javac -encoding UTF-8 -source 8 -target 8 -bootclasspath "$jar:$bt/core-lambda-stubs.jar" -d "$out/classes" android/MainActivity.java
fi
"$bt/d8" --min-api 24 --lib "$jar" --output "$out" "$out"/classes/com/ibdaatduma/cartoncost/cleaninstall/*.class
(cd "$out" && zip -q app.apk classes.dex)
"$bt/zipalign" -f 4 "$out/app.apk" "$out/aligned.apk"
apk=build/Ibdaat-Duma-2.0.2.apk
"$bt/apksigner" sign --ks "$KEYSTORE" --ks-pass env:STORE_PASS --out "$apk" "$out/aligned.apk"
"$bt/apksigner" verify --verbose "$apk"
"$bt/aapt" dump badging "$apk" > "$out/badging.txt"
grep -Fq "package: name='com.ibdaatduma.cartoncost.cleaninstall'" "$out/badging.txt"
grep -Fq "launchable-activity: name='com.ibdaatduma.cartoncost.cleaninstall.MainActivity'" "$out/badging.txt"
