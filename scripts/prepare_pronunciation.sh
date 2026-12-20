#!/usr/bin/env bash
# Run after npm ci, with Python 3.12 and pronunciada==1.4.1 installed.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
base=https://huggingface.co/spaces/kimitonatsu/pronunciada/resolve/72972cb12db1f08c947906f96cade9fca1afb680/models
fetch() {
  curl -fsSL --retry 3 "$1" -o "$tmp/$2"
  echo "$3  $tmp/$2" | sha256sum -c -
}
fetch https://registry.npmjs.org/pronunciada/-/pronunciada-1.4.0.tgz engine.tgz 60379892d36eb461159612633cdd4c27e214801fd0b512b92f9c9880d3e2088c
# Use the scoring export with the intermediate layer outputs, not the plain ZIPA backbone.
fetch "$base/model.onnx" model.onnx b1daf6225cd93a792c7ea2b7159eb8fed11945a38a0af4deaabea06884228308
fetch "$base/pronunciada-en.bin" en.bin 06974b2e2d5bee60c047f6360fe2d5c4368c9d0f8a9111425839dffd695cd283
tar xzf "$tmp/engine.tgz" -C "$tmp"
out=public/pronunciation
mkdir -p "$out"
cp "$tmp"/{model.onnx,en.bin} "$tmp"/package/{NOTICE,LICENSE,pronunciada-module.wasm} "$out/"
cp "$tmp/package/pronunciada-module.mjs" "$out/pronunciada-module.js"
sed 's/pronunciada-module.mjs/pronunciada-module.js/' "$tmp/package/index.mjs" > "$out/index.js"
python3 scripts/targets.py
