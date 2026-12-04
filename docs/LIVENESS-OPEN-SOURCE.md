# E-24 Hisab — Open-source Liveness Detection

## Implementation choice

- Browser/runtime: `open-face-liveness@0.1.0`, bundled locally for both GitHub Pages and Android WebView.
- Face detection, landmarks and blendshapes: MediaPipe-derived TensorFlow.js models.
- Passive presentation-attack detection: MiniFASNet V2 and MiniFASNet V1SE models from Silent-Face-Anti-Spoofing.
- Runtime: TensorFlow.js WASM backend.
- All inference runs in the user's browser/WebView. Camera frames are not uploaded by this liveness module.

## Licensing

The `open-face-liveness` source is MIT. Its third-party notice identifies the MediaPipe models, MiniFASNet models and TensorFlow.js WASM runtime as Apache-2.0. The build script bundles the pinned runtime into both app targets. Version-pinned model and WASM assets are fetched from jsDelivr's public npm CDN; no camera frames are sent to that CDN. Keep the upstream `THIRD_PARTY_NOTICES.md` and `licenses/` files with the copied assets.

Upstream:
- https://github.com/abhigyaan-jha/open-face-liveness
- https://github.com/minivision-ai/Silent-Face-Anti-Spoofing

## Build

Run `bash scripts/build_liveness_assets.sh` before the Pages assembly or Android Gradle build. It creates:
- `docs/js/qr-liveness-sdk.js`
- `docs/licenses/open-face-liveness/`
- `app/src/main/assets/js/qr-liveness-sdk.js`
- `app/src/main/assets/licenses/open-face-liveness/`

Generated SDK/model files are build artifacts and are not committed as duplicate binaries.

## Security and limitations

This is an on-device open-source liveness and presentation-attack-detection layer, not a regulated KYC certification. RGB passive anti-spoof models can fail against unseen attack types, camera variations, lighting and sophisticated replay/deepfake attacks. Results are computed client-side; without a trusted server-side verification step, a technically capable attacker can modify the client or bypass the UI gate. Do not treat a client-side pass as a tamper-proof identity proof.

NID-to-selfie face matching and secure server-side result binding are separate future work. This change does not upload or persist raw selfie frames and does not change Firebase, Cloudflare Workers or the database.
