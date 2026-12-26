param(
  [string]$OutFile = (Join-Path $PSScriptRoot 'seal.ico')
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function New-SealPngBytes([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  try {
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.Clear([System.Drawing.Color]::Transparent)

    $pad = [Math]::Max(1.0, $size * 0.04)
    $rectSize = $size - $pad * 2
    $radius = [Math]::Max(2.0, $size * 0.08)

    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $radius * 2
    $path.AddArc($pad, $pad, $d, $d, 180, 90)
    $path.AddArc($pad + $rectSize - $d, $pad, $d, $d, 270, 90)
    $path.AddArc($pad + $rectSize - $d, $pad + $rectSize - $d, $d, $d, 0, 90)
    $path.AddArc($pad, $pad + $rectSize - $d, $d, $d, 90, 90)
    $path.CloseFigure()

    $cinnabar = [System.Drawing.Color]::FromArgb(255, 178, 58, 43)   # #B23A2B
    $paper = [System.Drawing.Color]::FromArgb(255, 251, 249, 244)    # #FBF9F4
    $fillBrush = New-Object System.Drawing.SolidBrush($cinnabar)
    $textBrush = New-Object System.Drawing.SolidBrush($paper)
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center

    $g.FillPath($fillBrush, $path)

    $fontFamilyName = 'SimSun'
    try {
      $testFam = New-Object System.Drawing.FontFamily('SimSun')
      $testFam.Dispose()
    } catch {
      $fontFamilyName = 'Microsoft YaHei'
    }

    if ($size -lt 40) {
      # 小尺寸图标使用单字“巷”保证托盘与小列表清晰辨识
      $font = New-Object System.Drawing.Font($fontFamilyName, [float]($size * 0.56), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
      $rect = New-Object System.Drawing.RectangleF(0, [float]($size * 0.03), [float]$size, [float]$size)
      $g.DrawString('巷', $font, $textBrush, $rect, $sf)
      $font.Dispose()
    } else {
      # 传统 2x2 白文印：右列“巷/口”，左列“小/馆”
      $font = New-Object System.Drawing.Font($fontFamilyName, [float]($size * 0.36), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
      $cells = @(
        @{ Ch = '巷'; X = 0.50; Y = 0.06 },
        @{ Ch = '口'; X = 0.50; Y = 0.50 },
        @{ Ch = '小'; X = 0.06; Y = 0.06 },
        @{ Ch = '馆'; X = 0.06; Y = 0.50 }
      )
      foreach ($c in $cells) {
        $rect = New-Object System.Drawing.RectangleF(
          [float]($size * $c.X),
          [float]($size * $c.Y),
          [float]($size * 0.44),
          [float]($size * 0.44)
        )
        $g.DrawString($c.Ch, $font, $textBrush, $rect, $sf)
      }
      $font.Dispose()
    }

    $fillBrush.Dispose()
    $textBrush.Dispose()
    $sf.Dispose()
    $path.Dispose()

    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    return $ms.ToArray()
  } finally {
    $g.Dispose()
    $bmp.Dispose()
  }
}

$sizes = @(256, 128, 64, 48, 32, 16)
$images = @()
foreach ($s in $sizes) {
  $images += ,@($s, (New-SealPngBytes $s))
}

$outStream = [System.IO.File]::Open($OutFile, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write)
$bw = New-Object System.IO.BinaryWriter($outStream)
try {
  # ICONDIR header
  $bw.Write([UInt16]0)
  $bw.Write([UInt16]1)
  $bw.Write([UInt16]$images.Count)

  $offset = 6 + 16 * $images.Count
  foreach ($img in $images) {
    $s = [int]$img[0]
    $bytes = [byte[]]$img[1]
    $bw.Write([byte]$(if ($s -ge 256) { 0 } else { $s }))
    $bw.Write([byte]$(if ($s -ge 256) { 0 } else { $s }))
    $bw.Write([byte]0)
    $bw.Write([byte]0)
    $bw.Write([UInt16]1)
    $bw.Write([UInt16]32)
    $bw.Write([UInt32]$bytes.Length)
    $bw.Write([UInt32]$offset)
    $offset += $bytes.Length
  }
  foreach ($img in $images) {
    $bw.Write([byte[]]$img[1])
  }
} finally {
  $bw.Dispose()
  $outStream.Dispose()
}

Write-Output "Generated icon: $OutFile"
