$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($env:TEMP)) { $env:TEMP = $env:TMP }
if ([string]::IsNullOrWhiteSpace($env:TEMP)) { $env:TEMP = $env:TMPDIR }
if ([string]::IsNullOrWhiteSpace($env:TEMP)) { $env:TEMP = Join-Path $PSScriptRoot '..\backend\data\.tmp' }
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
[void][IO.Directory]::CreateDirectory($env:TEMP)

$desktopDir = $PSScriptRoot
$repoDir = Split-Path -Parent $desktopDir
$iconFile = Join-Path $desktopDir 'seal.ico'
$srcFile = Join-Path $desktopDir 'Program.cs'
$outExe = Join-Path $repoDir '巷口小馆.exe'
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'

if (-not (Test-Path $csc)) {
  throw "未找到 Windows 内置 C# 编译器: $csc"
}

& (Join-Path $desktopDir 'gen-icon.ps1') -OutFile $iconFile

& $csc `
  /nologo `
  /utf8output `
  /codepage:65001 `
  /target:winexe `
  /optimize+ `
  /platform:anycpu `
  /win32icon:$iconFile `
  /out:$outExe `
  /reference:System.dll `
  /reference:System.Core.dll `
  /reference:System.Drawing.dll `
  /reference:System.Management.dll `
  /reference:System.Windows.Forms.dll `
  $srcFile

if ($LASTEXITCODE -ne 0) {
  throw "编译失败，退出码 $LASTEXITCODE"
}

$item = Get-Item -LiteralPath $outExe
Write-Output ("Built desktop launcher: " + $item.FullName + " (" + $item.Length + " bytes)")
