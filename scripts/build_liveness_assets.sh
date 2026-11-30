#!/usr/bin/env bash
set -euo pipefail

# Bundle the open-source runtime into each app target. Model/WASM assets are
# fetched from the version-pinned public npm CDN; camera frames stay on-device.
npm install --no-save --no-package-lock --no-audit --no-fund open-face-liveness@0.1.0 esbuild@0.25.12

npx --no-install esbuild shared/js/qr-liveness-sdk-entry.js \
  --bundle --format=iife --platform=browser --target=es2020 \
  --outfile=docs/js/qr-liveness-sdk.js

mkdir -p docs/licenses/open-face-liveness app/src/main/assets/js app/src/main/assets/licenses/open-face-liveness
cp node_modules/open-face-liveness/LICENSE docs/licenses/open-face-liveness/LICENSE
cp node_modules/open-face-liveness/THIRD_PARTY_NOTICES.md docs/licenses/open-face-liveness/
cp -R node_modules/open-face-liveness/licenses/. docs/licenses/open-face-liveness/
printf "open-face-liveness@0.1.0\\nhttps://github.com/abhigyaan-jha/open-face-liveness\\n" > docs/licenses/open-face-liveness/SDK-SOURCE.txt

cp docs/js/qr-liveness-sdk.js app/src/main/assets/js/qr-liveness-sdk.js
cp -R docs/licenses/open-face-liveness/. app/src/main/assets/licenses/open-face-liveness/

echo "Open-source liveness runtime and license notices prepared for Web and Android."
