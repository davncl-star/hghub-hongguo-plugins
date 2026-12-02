# Android build and device acceptance

## Toolchain used

- Windows x64
- Node.js from `C:\Program Files\nodejs\node.exe`
- JDK 21
- Android SDK `C:\Users\davnc\AppData\Local\Android\sdk`
- NDK `28.2.13676358`
- Rust target `aarch64-linux-android`
- Portable libclang 18.1.1 from the `libclang` Python wheel

The portable libclang path in this workspace is `.build-deps/python/clang/native`. It is a build dependency only and is not included in the public plugin ZIP.

## Build

Apply `host-patch/hghub-cenc.patch` to HGhub `9a2585e`, then:

```powershell
pnpm install --frozen-lockfile
$env:PATH = 'C:\Program Files\nodejs;' + $env:PATH
$env:ANDROID_HOME = 'C:\Users\davnc\AppData\Local\Android\sdk'
$env:NDK_HOME = 'C:\Users\davnc\AppData\Local\Android\sdk\ndk\28.2.13676358'
$env:JAVA_HOME = 'C:\Program Files\Eclipse Adoptium\jdk-21.0.10.7-hotspot'
$env:LIBCLANG_PATH = 'E:\ObsidianProjects\ziyun\hghub-hongguo\.build-deps\python\clang\native'
$bin = "$env:NDK_HOME\toolchains\llvm\prebuilt\windows-x86_64\bin"
$env:PATH = "$bin;$env:PATH"
$env:CC_aarch64_linux_android = "$bin\aarch64-linux-android21-clang.cmd"
$env:CXX_aarch64_linux_android = "$bin\aarch64-linux-android21-clang++.cmd"
$env:AR_aarch64_linux_android = "$bin\llvm-ar.exe"
node node_modules/@tauri-apps/cli/tauri.js android init --ci
node node_modules/@tauri-apps/cli/tauri.js android build --debug --target aarch64 --apk --ci
```

If the shell resolves `node` to the DSH Desktop executable, call `C:\Program Files\nodejs\node.exe` explicitly.

On Windows without Developer Mode, Tauri can compile the Rust library and then fail while creating the jniLibs symlink. Copy the compiled library instead, then run Gradle directly:

```powershell
$src = 'src-tauri/target/aarch64-linux-android/debug/libhuangguo_client_lib.so'
$dst = 'src-tauri/gen/android/app/src/main/jniLibs/arm64-v8a'
New-Item -ItemType Directory -Force $dst | Out-Null
Copy-Item -LiteralPath $src -Destination "$dst/libhuangguo_client_lib.so" -Force
Set-Location src-tauri/gen/android
.\gradlew.bat assembleDebug --no-daemon -x :app:rustBuildArm64Debug
```

The generated Gradle Rust task may invoke `node tauri` instead of the local Tauri JS entry point. Because the library is already copied into jniLibs, excluding `:app:rustBuildArm64Debug` avoids that duplicate invocation and the Windows symlink step.

## Device acceptance

1. Install the generated debug APK on an ARM64 Android device.
2. Push the plugin `dist` directory to `/sdcard/Android/data/com.hghub.player/files/hghub-hongguo/`; `/sdcard/Download/` previously returned `Permission denied (os error 13)`.
3. Import a single JS through HGhub plugin center. If the app still shows the old version, overwrite its internal `hpp/<plugin-id>/plugin.js` as described in `TROUBLESHOOTING.md`.
4. Verify the plugin is ready with the `cenc` host feature.
5. Open a real drama, play an episode, seek, switch episodes and background/restore the app.
6. Record the screen and confirm changing video frames; do not treat a still preview or mock response as playback acceptance.
