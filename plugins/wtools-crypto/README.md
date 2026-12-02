# 加解密助手

适用于 Windows WTools 0.6.7 及更新版本的离线文本加解密插件。原生 HTML / CSS / JavaScript，无需构建、联网或额外原生权限。

在 WTools「设置中心 → 已安装插件」注册本目录，重新加载后搜索「加解密助手」或「加解密」打开。也可以通过 `AES`、`DES`、`3DES`、`RSA` 及相应「加密 / 解密」关键词直接进入指定模式。

## 功能

| 模式 | 密钥与参数 | 密文格式 |
| --- | --- | --- |
| AES 密码 | AES-256-GCM，PBKDF2-SHA256 派生密钥；随机盐 16 字节、IV 12 字节、128 位认证标签 | 本插件完整 JSON 密文包 |
| AES 原始密钥 | 16 / 24 / 32 字节密钥，CBC / ECB，PKCS#7 / 无填充；CBC IV 为 16 字节 | 标准 Base64 / Hex |
| DES 兼容 | 8 字节密钥，CBC / ECB，PKCS#7 / 无填充；CBC IV 为 8 字节 | 标准 Base64 / Hex |
| 3DES 兼容 | 16 / 24 字节密钥（双密钥 / 三密钥 EDE），CBC / ECB，PKCS#7 / 无填充；CBC IV 为 8 字节 | 标准 Base64 / Hex |
| RSA | OAEP SHA-256，MGF1 SHA-256，空 label；生成 2048 / 3072 / 4096 位密钥对 | 标准 Base64 / Hex，公钥 SPKI PEM，私钥 PKCS#8 PEM |

输入文本以 UTF-8 处理，支持中文及 Emoji。单次文本上限为 512 KiB，空文本也可加密（无填充模式除外）。密钥和 IV 可选择 Hex、Base64、UTF-8；长度按字节计算。格式切换会转换现有值，无法表示为 UTF-8 时保留原值并提示。随机密钥同时生成新的 IV，使用 Hex 格式；随机密码采用 24 字节安全随机数的 Base64 表示。

点击「加密 / 解密」或按 `Ctrl / Command + Enter` 执行。结果可复制，也可点击「结果带回输入」反转方向进行下一次处理。参数或输入变化后清空旧结果，避免复制过期内容。耗时操作期间锁定输入，「清空全部」可以清除数据并丢弃尚未完成的操作结果。

## AES 密码模式

密码按原文使用，不裁剪空格或做 Unicode 归一化。密钥通过 PBKDF2-SHA256、600,000 次迭代派生，每次加密使用新的随机盐和 IV。

输出 JSON 包含 `format: "wtools-crypto"`、`version: 1`、`algorithm: "AES-256-GCM"`、`kdf: "PBKDF2-SHA256"`、`iterations: 600000`，以及 Base64 的 `salt`、`iv`、`ciphertext`。`ciphertext` 为 Web Crypto 输出的密文与末尾 16 字节认证标签。解密只接受上述版本和参数，需保留完整 JSON。密码错误或密文被修改时不会输出明文。

此格式用于本插件的密码加密，不等同于 CryptoJS / OpenSSL 的 `Salted__` 密码格式。与外部工具互通时，需对齐派生参数与 GCM 标签位置，或使用原始密钥模式。

## 兼容模式

AES / DES / 3DES 接受原始密钥，不从密码派生、不添加盐值或 OpenSSL 包头。CBC 密文不附带 IV，解密须另行输入加密时的 IV。每次加密应重新生成随机 IV。ECB 不使用 IV。

PKCS#7 填充会在解密时严格校验每个填充字节；对于 DES / 3DES 的 8 字节分组，与 PKCS#5 一致。无填充模式要求非空明文字节数为分组大小的整数倍。Base64 使用标准字母表及末尾 `=` 补位，Base64 / Hex 允许分行与空白。

DES / 3DES 仅为旧系统兼容，ECB 会暴露重复数据特征。这些兼容模式不提供完整性校验：即使密钥或参数错误，也可能解出无意义的有效文本，填充校验成功不代表内容真实。新数据推荐 AES 密码模式。

## RSA

加密使用公钥，解密使用配对私钥。支持 `BEGIN PUBLIC KEY` 的 SPKI 公钥及 `BEGIN PRIVATE KEY` 的未加密 PKCS#8 私钥；不支持 PKCS#1、加密 PEM、PKCS#1 v1.5 填充或 OAEP SHA-1。

RSA 单次明文上限为 `密钥位数 / 8 - 66` 字节：2048 位为 190 字节、3072 位为 318 字节、4096 位为 446 字节。插件不会将长文本拆段做 RSA 加密，长文本请使用 AES。

生成密钥对会替换当前编辑区的公私钥，请先复制保留需要的旧密钥。密钥不会自动保存。

## 隐私与运行环境

- 运行资源全部随插件提供，无网络调用。CSP 禁止网络连接、外部脚本、内联脚本和表单提交。
- 只保存主题偏好；不记录输入、密码、密钥、结果或处理历史。退出插件、页面离开或点击「清空全部」时清空编辑区，丢弃进行中的操作结果。JavaScript 运行时不保证内存安全擦除。
- 密码与对称密钥默认隐藏，可手动显示；RSA 私钥编辑区为明文，复制后系统剪贴板可能保留副本。
- AES 密码模式、RSA 使用浏览器原生 Web Crypto，需宿主提供安全上下文；不支持时明确报错，不降级到弱随机数。兼容算法使用 CryptoJS，随机数同样来自 `crypto.getRandomValues`。
- 支持跟随系统、浅色、深色主题，适配最小 410 × 300 窗口；窗口较小时可折叠参数区，页面支持纵向滚动。

## 文件与依赖

- `plugin.json`：插件清单、窗口配置与五组启动器入口。
- `index.html`、`style.css`、`index.js`：界面、交互、主题与宿主生命周期。
- `crypto-tools.js`：字节格式转换、AES 密码包、分组兼容模式和 RSA。
- `vendor/crypto-js.js`：复用仓库已有的 CryptoJS **4.2.0** 发布文件，MIT 许可证见 `vendor/LICENSE.crypto-js`。原始来源：<https://registry.npmjs.org/crypto-js/-/crypto-js-4.2.0.tgz>。

插件已登记至仓库根目录 `plugins.json`，沿用统一目录打包流程。
