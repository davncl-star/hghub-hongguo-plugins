# HGhub CENC host patch

Base commit: `9a2585edd21ed6117625d97894290d6c6558f2b5` (HGhub 0.0.6).

The plugin requires the `cenc` host feature. Stock HGhub will keep it disabled.

## Apply

```powershell
git apply --check host-patch/hghub-cenc.patch
git apply host-patch/hghub-cenc.patch
cargo test --manifest-path src-tauri/crates/hpp/Cargo.toml --lib
cargo build --manifest-path src-tauri/crates/hpp/Cargo.toml --example dev_host
```

For Android, apply the patch before the normal Tauri Android build. No companion server or external process is required.

## Verified scope

- Real Hongguo HEVC/AAC CENC MP4 decrypted by the Rust host.
- FFprobe reports HEVC 1080x1920, AAC, 158.104671 seconds.
- FFmpeg decodes the first two seconds without errors.
- Host proxy returns correct 206 Range and full-body SHA256.
- Android ARM64 APK builds with NDK 28.2, Rust aarch64 target and a workspace-local libclang wheel.
- Android device playback verified on MI 8 (Android 10, arm64-v8a): real HEVC CENC playback, episode switching, seek and background/resume.
