#!/usr/bin/env bash
# Download the bundled offline voices for the Android app (about 60 MB, not committed).
# They read aloud every text that has no recording (IELTS examples, collocations):
#   - sherpa-onnx Android library 1.13.8 (Apache-2.0); 1.13.x still has the espeak front end,
#     2.x does not, so do not upgrade without checking that unknown words are still spoken
#   - Piper en_US lessac medium int8 -> assets/models/tts-us
#   - Piper en_GB alba medium int8   -> assets/models/tts-gb
#   - espeak-ng-data (GPL-3.0)       -> assets/models/espeak-ng-data
set -euo pipefail
SHERPA=1.13.8
BASE=https://github.com/k2-fsa/sherpa-onnx/releases/download
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LIBS="$ROOT/android/app/libs"
ASSETS="$ROOT/android/app/src/main/assets/models"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$LIBS" "$ASSETS"

if [ ! -f "$LIBS/sherpa-onnx.aar" ]; then
  curl -fsSL --retry 3 -o "$LIBS/sherpa-onnx.aar" "$BASE/v$SHERPA/sherpa-onnx-static-link-onnxruntime-$SHERPA.aar"
fi

voice() { # model dir
  if [ ! -f "$ASSETS/$2/tokens.txt" ]; then
    curl -fsSL --retry 3 "$BASE/tts-models/vits-piper-$1.tar.bz2" | tar xj -C "$TMP"
    mkdir -p "$ASSETS/$2"
    cp "$TMP/vits-piper-$1"/*.onnx "$TMP/vits-piper-$1"/tokens.txt "$ASSETS/$2/"
    if [ ! -d "$ASSETS/espeak-ng-data" ]; then cp -r "$TMP/vits-piper-$1/espeak-ng-data" "$ASSETS/"; fi
  fi
}
voice en_US-lessac-medium-int8 tts-us
voice en_GB-alba-medium-int8 tts-gb
du -sh "$LIBS/sherpa-onnx.aar" "$ASSETS"/*
