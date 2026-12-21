#!/usr/bin/env bash
# Test and sign a parallel-install preview only. Never import a production key.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
umask 077
app=com.hz.wordatlas.listenlab4
root=$PWD
apk="$root/WordAtlas-1.1.0-listen4.apk"
candidate="$root/android/app/build/outputs/apk/release/app-release-unsigned.apk"
export PATH="$ANDROID_HOME/build-tools/36.0.0:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
work="$(mktemp -d "$RUNNER_TEMP/word-atlas.XXXXXXXX")"
cd "$work"
aapt dump badging "$candidate" > identity
grep -F "package: name='$app' versionCode='14' versionName='1.1.0-listen4'" identity
grep -Fx "native-code: 'arm64-v8a'" identity
grep -F '词光 · 听读 4' identity | head -1 || true
python3 - "$candidate" <<'PY'
import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    files=z.namelist()
    assert not any(x.endswith(('.jks','.keystore','.p12','.pk8')) for x in files)
    assert sum(x.startswith('assets/public/pronunciation/targets/') for x in files)>=256
    assert z.getinfo('assets/public/pronunciation/model.onnx').file_size>45000000
    assert sum(x.endswith('.mp3') for x in files)>21800
PY
mkdir -p classes avds
export ANDROID_AVD_HOME="$work/avds" ANDROID_SERIAL=emulator-5554
printf 'no\n' | avdmanager create avd -n listen -k 'system-images;android-36;google_apis;x86_64' --force
emulator -avd listen -memory 4096 -cores 2 -port 5554 -no-window -no-boot-anim -no-snapshot -no-audio -gpu swiftshader_indirect -no-metrics -partition-size 7168 >emulator.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; rm -f "$work/listen.p12"' EXIT
diagnose() {
    tail -10 emulator.log || true
    adb logcat -b crash -d | tail -70 || true
    adb logcat -d -s libc:F DEBUG:F ndk_translation:E AtlasAudio:W | tail -70 || true
    adb logcat -d -s AndroidRuntime:E Capacitor/Console:E lmkd:I ActivityManager:I | tail -40 || true
    adb shell dumpsys activity exit-info "$app" | head -36 || true
}
trap diagnose ERR
jar="$ANDROID_HOME/platforms/android-36/android.jar"
javac --release 11 -classpath "$jar" -d classes "$root/scripts/CheckListen.java"
d8 --lib "$jar" --min-api 26 --output . classes/test/listen/*.class
cat > AndroidManifest.xml <<XML
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="test.listen" android:versionCode="1">
  <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="36"/>
  <application android:allowBackup="false"/>
  <instrumentation android:name=".CheckListen" android:targetPackage="$app"/>
</manifest>
XML
aapt2 link -I "$jar" --manifest AndroidManifest.xml -o base.apk
zip -q -0 base.apk classes.dex
zipalign -f 4 base.apk test.apk
export PREVIEW_PASS="$(openssl rand -hex 24)"
keytool -genkeypair -keystore listen.p12 -storetype PKCS12 -storepass:env PREVIEW_PASS -keyalg RSA -keysize 3072 -validity 3650 -alias preview -dname "CN=Word Atlas Listen Lab 4 Preview"
sign() {
  apksigner sign --min-sdk-version 23 --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --v4-signing-enabled false --ks listen.p12 --ks-pass env:PREVIEW_PASS --out "$2" "$1"
}
sign test.apk signed-test.apk
sign "$candidate" "$apk"
unset PREVIEW_PASS
rm -f listen.p12
apksigner verify --verbose --print-certs --min-sdk-version 23 --max-sdk-version 36 "$apk" > verification
for v in 1 2 3; do grep -E "^Verified using v$v scheme .*: true$" verification; done
grep -F 'certificate SHA-256 digest:' verification
zipalign -c -P 16 4 "$apk"
timeout 180 adb wait-for-device
timeout 240 bash -c 'until [[ "$(adb shell getprop sys.boot_completed | tr -d "\r")" == 1 ]]; do sleep 2; done'
adb shell wm dismiss-keyguard
adb install --no-incremental "$apk"
adb install --no-incremental signed-test.apk
timeout 280 adb shell am instrument -w test.listen/.CheckListen | tee result.log
grep -q 'result=LISTEN_OK' result.log
echo 'PASS Android 16 preview, local word and phrase playback with no mic permission'
cd "$root"
sha256sum WordAtlas-1.1.0-listen4.apk | tee WordAtlas-1.1.0-listen4.apk.sha256
