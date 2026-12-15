# word-atlas Android 发布与迁移

应用 ID 为 `com.hz.wordatlas`。旧证书对应的签名材料曾经公开。把旧版视作已泄露，改私有或删文件均不能撤销历史副本。不要再用旧密钥单独签发更新。不要把私钥或口令贴到聊天、日志或仓库。

## 先保护现有用户

1. 暂停分发，记录可信安装来源、设备 Android 版本和已安装 versionCode。保留原安装和原始数据。先在隔离测试机放入合成学习记录，验证升级。
2. 不要假定旧版本有导出按钮。优先在可信离线主机用 Android SDK 的 apksigner rotate 创建新旧证书轮换证明，并按设备版本签名、验证。历史 signer 已泄露，证明不能使旧版本重新可信。不能安全覆盖安装的旧设备不要强行卸载。新签名直接签的包仅供全新安装。先在自己控制的测试机验证，再向每位用户确认迁移方式。
3. 使用应用内备份，在另一台测试设备或隔离用户空间完成恢复、重启与数据核对。备份文件没有加密，选用受保护的位置，勿放入公共分享目录。未验证恢复前保留旧安装和备份。
4. 验证三项后才发布：已安装版可按计划迁移、备份可恢复、签名指纹通过独立可信渠道核对。仅从项目所有人取得新版本。

## 构建和签名

PR 只验证。手动运行 Android verification 获取未签名 APK，下载后解压。检查构建来源和版本号。构建任务不接触私钥，不创建 Release，不清理旧版本。另行检查所有历史分支与工作流，避免重跑旧发布任务。

在装有 JDK 21 和 Android SDK build-tools 的受信任机器、仓库外的私有目录中使用以下命令。每个应用用独立的新密钥和唯一强密码，交互输入密码，离线加密备份密钥并记录证书指纹。仅首次生成密钥。以下示例仅供全新安装，不能覆盖历史安装。

```sh
keytool -genkeypair -keystore word-atlas-v2.p12 -storetype PKCS12 -alias word-atlas-v2 -keyalg RSA -keysize 4096 -validity 10000
apksigner sign --ks word-atlas-v2.p12 --ks-key-alias word-atlas-v2 --out word-atlas-new.apk app-release-unsigned.apk
apksigner verify --verbose --print-certs word-atlas-new.apk
```

旧版迁移另行依照 [Android 签名轮换文档](https://developer.android.com/tools/apksigner) 和 [v3.1 兼容性说明](https://source.android.com/docs/security/features/apksigning/v3-1) 做设备分组验证。Android 13 以下不能假定 v3.1 的新证书已生效。
