# 词光 Word Atlas（安卓版）

designfuchen/word-atlas 的个人 fork，加了 Capacitor 9 安卓外壳，完全离线。Vite + React + TypeScript。

## 目录
- `src/`：Web 应用，朗读入口 `src/lib/audio.ts`
- `public/atlas/`：词库与媒体，约 710 MB，全部打包进 APK。不要整目录读取或搜索
- `android/app/src/main/java/com/hz/wordatlas/`：离线朗读插件 `AtlasVoicePlugin`
- `android/app/src/main/assets/public`：`npx cap sync android` 的产物，不入库，不要手改

## 命令
Node ≥ 24。
- `npm ci && npm run dev`：浏览器预览，端口 5188
- `npm test`
- `npx tsc -b`
- `npm run check:atlas`：改了 `public/atlas/` 才需要

改代码后，`npm test` 和 `npx tsc -b` 都通过再推送。只改文档不用跑。改了 `android/` 要说明哪些没有在手机上验证。

## 不能破坏的约束
- 不要更换 `android/app/word-atlas.keystore` 或 appId `com.hz.wordatlas`：否则无法覆盖安装，学习进度（WebView 的 localStorage）会丢失。
- sherpa-onnx 固定在 1.13.8，不要升到 2.x。
- 声音模型和 AAR 由 `scripts/fetch-voices.sh` 在构建时下载，不入库；只打包 arm64-v8a。

## 约定
- 朗读：有录音的播 mp3；没有的走 APK 内置 Piper 声音；手机系统 TTS 只做后备。安卓 WebView 没有 `speechSynthesis`。
- 只在安卓生效的逻辑用 `"Capacitor" in window` 判断，例子见 `src/main.tsx`。
- 需要原生能力时装对应的 `@capacitor/*` 插件，再运行 `npx cap sync android`。
- 尽量少改上游文件，方便合并。

## 发布与上游更新
- 推送到 `main` 会自动构建签名 APK 并发布到 GitHub Releases（只改 `.md` 或 `docs/` 不会触发），只保留最新 3 个。versionCode 用 Actions 的 run_number。
- 合并上游：`git remote add upstream https://github.com/designfuchen/word-atlas`（第一次），然后 `git fetch upstream && git merge upstream/main`。
