# 思绪思维导图资源

插件使用上游已发布的完整 ESM 包，不需要前端编译工具。不使用带 `eval` 的 UMD 开发包。

固定资源：

| npm 包 | 资源 | SHA-256 |
| --- | --- | --- |
| simple-mind-map@0.14.0-fix.3 | dist/simpleMindMap.esm.min.js | 411e7070c212801c447158d218b6d073d8fe37944ce08eb6641a18adc3070e32 |
| simple-mind-map@0.14.0-fix.3 | dist/simpleMindMap.esm.min.css | 03b2e175936dc13438fb9cb5c4562d3183ecd090410c6bfdb81d65e07e28ca0e |
| dompurify@3.3.0 | dist/purify.es.mjs | a7c4b48b42b670f06207d4020f470550731790044975654ac2c18fa8f37e26df |
| katex@0.16.22 | dist/fonts/*.woff2 | 原始字体，随包保留许可证 |

`vendor/mind-map.js` 和 `vendor/purify.js` 只是上述文件改名，未修改上游代码。`editor.js` 注册自有主题，并禁用将图片改成私有键引用的 NodeBase64ImageStorage 插件，改为可移植的内嵌图片；读取外部导图时仍会展开原有 `imgMap`。公式导出时运行时嵌入本地字体，未改动引擎资源。

需要重新获取资源时，在仓库根目录手动执行：

```powershell
./scripts/mind-map/update-vendor.ps1
```

该脚本将固定版本 npm 包下载并解压到系统临时目录，只复制发布资源及许可证，不编译、不测试、不打包、不发布插件，也不删除项目文件。`simple-mind-map-LICENSE.txt` 保留自上游 GitHub LICENSE；引擎文件末尾的第三方版权声明保留不变。

`collect-licenses.ps1` 从依赖包补充完整许可证文本，来源版本记录在 `vendor/licenses/sources.json`，仅用于版权声明，不安装或更换引擎依赖；这些声明包的版本不代表上游构建的精确依赖锁文件。

插件使用 `window.wtools` 的公开接口，具体能力参见根 README 链接的宿主开发指南；不借用其他官方工具的原生私有路由。
