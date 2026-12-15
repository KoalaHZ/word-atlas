#!/usr/bin/env bash
# Android 16: real released and candidate app code, disposable keys and synthetic data only.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
umask 077
src="$(cd "$(dirname "$0")" && pwd)"
candidate="$(realpath android/app/build/outputs/apk/release/app-release-unsigned.apk)"
export PATH="$ANDROID_HOME/build-tools/36.0.0:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
work="$(mktemp -d "$RUNNER_TEMP/upgrade.XXXXXXXX")"
cd "$work"
app=com.hz.wordatlas
curl -fsSL --retry 3 -o previous.apk 'https://github.com/KoalaHZ/word-atlas/releases/download/apk-1.0.2/word-atlas-1.0.2.apk'
echo "a4434e0dc9306986d7c3b4bf1feaf8ae18bcc721549f84ccb9fa6be5dcf25dbb  previous.apk" | sha256sum -c -
apksigner verify --print-certs previous.apk | grep 'certificate SHA-256 digest'
for apk in previous.apk "$candidate"; do
  aapt2 dump badging "$apk" > "$apk.info"
  head -n 1 "$apk.info"
  grep -Fq "package: name='$app'" "$apk.info"
done
version() { sed -n "1s/.*versionCode='\([0-9]*\)'.*/\1/p" "$1.info"; }
[[ "$(version "$candidate")" -gt "$(version previous.apk)" ]]
sha256sum "$candidate"
mkdir -p classes avds
export ANDROID_AVD_HOME="$work/avds" ANDROID_SERIAL=emulator-5554
printf 'no\n' | avdmanager create avd -n upgrade -k 'system-images;android-36;google_apis;x86_64' --force
emulator -avd upgrade -port 5554 -no-window -no-boot-anim -no-snapshot -no-audio -gpu swiftshader_indirect -no-metrics -partition-size 7168 >emulator.log 2>&1 &
pid=$!
cleanup() {
  kill "$pid" 2>/dev/null || true
  rm -f "$work/before.p12" "$work/after.p12"
}
trap cleanup EXIT
trap 'tail -10 emulator.log; adb logcat -d -s AndroidRuntime:E | tail -22' ERR
jar="$ANDROID_HOME/platforms/android-36/android.jar"
javac --release 11 -classpath "$jar" -d classes "$src/Check.java"
d8 --lib "$jar" --min-api 26 --output . classes/test/upgrade/*.class
cat > AndroidManifest.xml <<XML
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="test.upgrade" android:versionCode="1">
  <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="36"/>
  <application android:allowBackup="false"/>
  <instrumentation android:name=".Check" android:targetPackage="$app"/>
</manifest>
XML
aapt2 link -I "$jar" --manifest AndroidManifest.xml -o base.apk
zip -q -0 base.apk classes.dex
zipalign -f 4 base.apk test.apk
export FIXTURE_PASS="$(openssl rand -hex 24)"
for label in before after; do
  keytool -genkeypair -keystore "$label.p12" -storetype PKCS12 -storepass:env FIXTURE_PASS \
    -keyalg RSA -keysize 2048 -validity 2 -alias test -dname "CN=Temporary $label"
  apksigner sign --ks "$label.p12" --ks-pass env:FIXTURE_PASS --out "test-$label.apk" test.apk
done
old=(--ks before.p12 --ks-pass env:FIXTURE_PASS)
new=(--ks after.p12 --ks-pass env:FIXTURE_PASS)
apksigner sign "${old[@]}" --out old.apk previous.apk
apksigner rotate --out proof --old-signer "${old[@]}" --new-signer "${new[@]}"
apksigner sign "${old[@]}" --next-signer "${new[@]}" --lineage proof --rotation-min-sdk-version 33 --out upgraded.apk "$candidate"
apksigner verify --verbose upgraded.apk
timeout 180 adb wait-for-device
timeout 240 bash -c 'until [[ "$(adb shell getprop sys.boot_completed | tr -d "\r")" == 1 ]]; do sleep 2; done'
[[ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" == 36 ]]
adb shell getprop ro.product.cpu.abilist
adb shell wm dismiss-keyguard
check() {
  adb install --no-incremental -r "$1"
  adb install --no-incremental -r "$2"
  timeout 110 adb shell am instrument -w -e mode "$3" test.upgrade/.Check | tee result.log
  grep -q "result=$4" result.log
  adb shell am force-stop "$app"
}
check old.apk test-before.apk seed SEED_OK
adb uninstall test.upgrade
check upgraded.apk test-after.apk verify RESTORE_OK
echo "PASS $app Android 16 signed upgrade and WebView storage"
