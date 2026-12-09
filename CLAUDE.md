# 词光 Word Atlas — HZ 的安卓版

这是 designfuchen/word-atlas 的个人 fork，加了 Capacitor 安卓外壳，用于在 HZ 自己的安卓手机上使用。

## 结构
- Web 应用：Vite + React + TypeScript，代码在 `src/`，词库与媒体在 `public/atlas/`（约 710 MB，全部打包进 APK，完全离线）。
- 安卓外壳：Capacitor 9，配置 `capacitor.config.json`（appId `com.hz.wordatlas`），工程在 `android/`。
- `android/app/src/main/assets/public` 是构建产物，不入库；由 `npx cap sync android` 生成。
- 签名：`android/app/word-atlas.keystore` 固定签名（密码在 `android/app/build.gradle`）。不要更换，否则手机上无法覆盖安装、学习进度会丢失。
- 学习进度存在 WebView 的 localStorage 里，跟着 appId + 签名走。
- 朗读：有录音的（单词、日常例句）播 mp3；没有录音的（雅思语境、常用搭配）在安卓里走自写插件 `AtlasVoicePlugin`（`android/app/src/main/java/com/hz/wordatlas/`），用 APK 内置的 Piper 离线声音（sherpa-onnx 1.13.8，en_US lessac / en_GB alba，**不要升 2.x**），手机系统 TTS 只做后备。WebView 没有 speechSynthesis。JS 入口 `src/lib/audio.ts`。声音模型和 AAR 由 `scripts/fetch-voices.sh` 在构建时下载，不入库；只打包 arm64-v8a。

## 构建与发布
- `.github/workflows/android.yml`：push 到 main 自动构建；产物发布为 GitHub Release（`apk-1.0.<run_number>`），只保留最新 3 个。
- versionCode = Actions run_number，保证每次新版本能覆盖安装。
- 本地开发：Node ≥ 24，`npm ci && npm run dev`（浏览器预览，端口 5188）。

## 加功能时
- 改 `src/`，在浏览器里用 `npm run dev` 验证，`npm test` 和 `npx tsc -b` 通过后再推 main。
- 只在安卓里生效的逻辑用 `"Capacitor" in window` 判断（见 `src/main.tsx`）。
- 需要原生能力（通知、文件等）时装对应的 `@capacitor/*` 插件，然后 `npx cap sync android`。
- 上游更新：`git fetch upstream && git merge upstream/main`（upstream = designfuchen/word-atlas）。
