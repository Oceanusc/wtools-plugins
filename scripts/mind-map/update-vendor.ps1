$ErrorActionPreference = 'Stop'
$mindMapRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../plugins/wtools-mind-map/vendor'))
$mindMapCache = Join-Path ([IO.Path]::GetTempPath()) ('wtools-mind-map-assets-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force $mindMapCache, $mindMapRoot, (Join-Path $mindMapRoot 'fonts') | Out-Null

function Receive-Package([string]$Package, [string]$Version, [string]$Folder) {
  $destination = Join-Path $mindMapCache $Folder
  New-Item -ItemType Directory -Force $destination | Out-Null
  $archive = @(& npm pack "$Package@$Version" --pack-destination $destination --silent)
  if ($LASTEXITCODE -ne 0) { throw "无法获取 $Package@$Version" }
  & tar -xzf (Join-Path $destination $archive[-1]) -C $destination
  if ($LASTEXITCODE -ne 0) { throw "无法解压 $Package@$Version" }
  return Join-Path $destination 'package'
}
function Copy-Resource([string]$Source, [string]$Name, [string]$Sha256) {
  if ((Get-FileHash -LiteralPath $Source -Algorithm SHA256).Hash.ToLowerInvariant() -ne $Sha256) { throw "$Name 的上游资源哈希不匹配" }
  Copy-Item -LiteralPath $Source -Destination (Join-Path $mindMapRoot $Name) -Force
}

$engine = Receive-Package 'simple-mind-map' '0.14.0-fix.3' 'engine'
$purify = Receive-Package 'dompurify' '3.3.0' 'purify'
$katex = Receive-Package 'katex' '0.16.22' 'katex'
Copy-Resource (Join-Path $engine 'dist/simpleMindMap.esm.min.js') 'mind-map.js' '411e7070c212801c447158d218b6d073d8fe37944ce08eb6641a18adc3070e32'
Copy-Resource (Join-Path $engine 'dist/simpleMindMap.esm.min.css') 'mind-map.css' '03b2e175936dc13438fb9cb5c4562d3183ecd090410c6bfdb81d65e07e28ca0e'
Copy-Resource (Join-Path $purify 'dist/purify.es.mjs') 'purify.js' 'a7c4b48b42b670f06207d4020f470550731790044975654ac2c18fa8f37e26df'
Copy-Item -LiteralPath (Join-Path $purify 'LICENSE') -Destination (Join-Path $mindMapRoot 'DOMPurify-LICENSE.txt') -Force
Copy-Item -LiteralPath (Join-Path $katex 'LICENSE') -Destination (Join-Path $mindMapRoot 'KaTeX-LICENSE.txt') -Force
Copy-Item -Path (Join-Path $katex 'dist/fonts/*.woff2') -Destination (Join-Path $mindMapRoot 'fonts') -Force
Write-Output '已复制固定版本发布资源。没有运行构建、测试或发布。'
