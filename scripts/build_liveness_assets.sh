#!/usr/bin/env bash
set -euo pipefail

# Build a browser bundle and copy the verified, license-noted model assets for
# both GitHub Pages and the Android WebView. All inference remains on-device.
npm install --no-save --no-package-lock --no-audit --no-fund open-face-liveness@0.1.0 esbuild@0.25.12

rm -rf docs/open-face-liveness
npx --no-install open-face-liveness init docs/open-face-liveness
npx --no-install esbuild shared/js/qr-liveness-sdk-entry.js \
  --bundle --format=iife --platform=browser --target=es2020 \
  --outfile=docs/js/qr-liveness-sdk.js

rm -rf app/src/main/assets/open-face-liveness
mkdir -p app/src/main/assets/open-face-liveness app/src/main/assets/js
cp -R docs/open-face-liveness/. app/src/main/assets/open-face-liveness/
cp docs/js/qr-liveness-sdk.js app/src/main/assets/js/qr-liveness-sdk.js

echo "Open-source liveness SDK and model assets prepared for Web and Android."
