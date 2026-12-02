# Android device acceptance — PASS

Date: 2026-11-30
Device: MI 8 (62e1d64c), Android 10 (API 29), arm64-v8a, HEVC hardware decode.
Build: patched HGhub `9a2585e` + `host-patch/hghub-cenc.patch`, debug ARM64 APK.

## Evidence

| Check | Result | Evidence |
|---|---|---|
| APK install | PASS | MIUI USB-install dialog confirmed then installed `com.hghub.player` |
| Plugin import | PASS | `真果鑑·紅果` v0.1.0 listed as installed and enabled (toggle on) |
| Home catalog | PASS | Real work `nova：新星` loaded, 71 episodes |
| Detail | PASS | Synopsis, tags (成長/女性成長/姐妹情/…), 71-episode grid |
| Playback ep1 | PASS | Two frames 5s apart differ (stage → close-up), subtitles and progress advance |
| Playback ep2 | PASS | 1080p frame with subtitles and advancing progress |
| Seek | PASS | Progress jumps forward, frame changes, buffers then resumes |
| Background/resume | PASS | App resumed playing ep3 (auto-next) with normal frame |

Screenshots are in `android/`: `play-t1.png`, `play-t2.png`, `ep2-playing.png`, `seeked.png`, `resumed.png`.

## Notes

- The plugin must be staged under `/sdcard/Android/data/com.hghub.player/files/hghub-hongguo/`; `/sdcard/Download/` is not readable by the app on this device (Permission denied, os error 13).
- CENC decryption happens in the patched host proxy before handing MP4 to the WebView player. No companion server or external process is used.
