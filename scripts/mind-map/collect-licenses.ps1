$ErrorActionPreference = 'Stop'
$mindMapVendor = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../plugins/wtools-mind-map/vendor'))
$mindMapLicenses = Join-Path $mindMapVendor 'licenses'
$mindMapCache = Join-Path ([IO.Path]::GetTempPath()) ('wtools-mind-map-notices-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force $mindMapCache, $mindMapLicenses | Out-Null
# Supplement the original bundle banners with complete license texts. The source
# bundle is authoritative; these versions provide the same dependency license families.
$packages = @(
  '@pdf-lib/standard-fonts@1.0.0', '@pdf-lib/upng@1.0.1', '@svgdotjs/svg.js@3.2.0',
  'deepmerge@1.5.2', 'eventemitter3@4.0.7', 'fast-diff@1.3.0', 'jszip@3.10.1',
  'katex@0.16.22', 'lodash-es@4.17.21', 'lodash.clonedeep@4.5.0', 'lodash.isequal@4.5.0',
  'mdast-util-from-markdown@1.3.1', 'mdast-util-to-string@3.2.0', 'micromark@3.2.0',
  'micromark-core-commonmark@1.1.0', 'micromark-factory-destination@1.1.0',
  'micromark-factory-label@1.1.0', 'micromark-factory-space@1.1.0',
  'micromark-factory-title@1.1.0', 'micromark-factory-whitespace@1.1.0',
  'micromark-util-character@1.2.0', 'micromark-util-chunked@1.1.0',
  'micromark-util-classify-character@1.1.0', 'micromark-util-combine-extensions@1.1.0',
  'micromark-util-decode-numeric-character-reference@1.1.0', 'micromark-util-decode-string@1.1.0',
  'micromark-util-html-tag-name@1.2.0', 'micromark-util-normalize-identifier@1.1.0',
  'micromark-util-resolve-all@1.1.0', 'micromark-util-subtokenize@1.1.0',
  'decode-named-character-reference@1.1.0', 'pako@1.0.11', 'parchment@3.0.0',
  'pdf-lib@1.17.1', 'quill@2.0.3', 'quill-delta@5.1.0', 'safe-buffer@5.2.1',
  'sax@1.4.1', 'string_decoder@1.3.0', 'tslib@1.14.1',
  'unist-util-stringify-position@3.0.3', 'uuid@9.0.1', 'xml-js@1.6.11'
)
$metadata = (& npm pack @packages --json --pack-destination $mindMapCache --silent) -join "`n"
if ($LASTEXITCODE -ne 0) { throw '无法下载依赖的许可证源包' }
$entries = $metadata | ConvertFrom-Json
$sources = @()
foreach ($entry in $entries) {
  $name = $entry.name.Replace('@', '').Replace('/', '-')
  $folder = Join-Path $mindMapCache $name
  New-Item -ItemType Directory -Force $folder | Out-Null
  & tar -xzf (Join-Path $mindMapCache $entry.filename) -C $folder
  if ($LASTEXITCODE -ne 0) { throw "无法解压 $($entry.name)" }
  $licenseFiles = @(Get-ChildItem -LiteralPath (Join-Path $folder 'package') -File | Where-Object { $_.Name -match '^(LICENSE|LICENCE|COPYING|NOTICE)' })
  foreach ($file in $licenseFiles) {
    Copy-Item -LiteralPath $file.FullName -Destination (Join-Path $mindMapLicenses "$name-$($file.Name).txt") -Force
  }
  $sources += [ordered]@{name=$entry.name; noticeSourceVersion=$entry.version; files=@($licenseFiles.Name)}
}
$sources | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $mindMapLicenses 'sources.json') -Encoding utf8NoBOM
Write-Output "已保留 $($entries.Count) 个依赖的许可证来源；未修改引擎代码。"
